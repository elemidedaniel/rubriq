"""Regressions for bugs found before the first public deployment."""

from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from rubriq.cli import main
from rubriq.client import ChatClient
from rubriq.errors import JudgeUnavailableError
from rubriq.models import JsonRule
from rubriq.rules import run_rule
from rubriq_api.main import create_app
from rubriq_api.settings import Settings

OWN = "https://llm.example.com/v1"
REPLY = {"choices": [{"message": {"content": '{"score":1,"reason":"ok","quotes":[]}'}}]}


@pytest.mark.parametrize(
    ("own_url", "asked", "sent"),
    [
        (OWN, OWN + "/", True),
        (OWN, "https://attacker.example/v1", False),
        ("", "https://attacker.example/v1", False),
    ],
)
def test_server_key_only_goes_to_the_owners_address(
    monkeypatch: pytest.MonkeyPatch, own_url: str, asked: str, sent: bool
) -> None:
    monkeypatch.setenv("RUBRIQ_API_KEY", "owner-secret")
    monkeypatch.setenv("RUBRIQ_BASE_URL", own_url)
    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request.headers["authorization"])
        return httpx.Response(200, json=REPLY)

    settings = Settings(
        use_server_key=True, allow_custom_urls=True, transport=httpx.MockTransport(handler)
    )
    body = {
        "rubric": {"name": "r", "criteria": [{"id": "a", "title": "A", "kind": "binary"}]},
        "submission": {"answer": "hello there"},
        "runs": 1,
        "judge": {"provider": "openai-compatible", "model": "m", "base_url": asked},
    }
    response = TestClient(create_app(settings)).post("/v1/score", json=body)
    assert response.status_code == (200 if sent else 400)
    assert seen == (["Bearer owner-secret"] if sent else [])


@pytest.mark.parametrize(
    ("env", "trusted"),
    [({"VERCEL": "1"}, True), ({"VERCEL": "1", "RUBRIQ_TRUST_PROXY": "0"}, False), ({}, False)],
)
def test_proxy_is_trusted_on_vercel(
    monkeypatch: pytest.MonkeyPatch, env: dict[str, str], trusted: bool
) -> None:
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.delenv("RUBRIQ_TRUST_PROXY", raising=False)
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    assert Settings.from_env().trust_proxy is trusted


def test_very_deep_json_fails_the_rule_without_crashing() -> None:
    assert not run_rule(JsonRule(type="json"), "[" * 100_000).passed


def client(*replies: httpx.Response, waits: list[float] | None = None) -> ChatClient:
    queue = list(replies)
    return ChatClient(
        OWN,
        "k",
        "m",
        transport=httpx.MockTransport(lambda _: queue.pop(0)),
        sleep=(waits if waits is not None else []).append,
    )


@pytest.mark.parametrize("header", ["-5", "nan"])
def test_nonsense_retry_after_is_ignored(header: str) -> None:
    waits: list[float] = []
    limited = httpx.Response(429, headers={"retry-after": header})
    client(limited, httpx.Response(200, json=REPLY), waits=waits).complete([])
    assert waits == [1.0]


def test_failed_json_mode_is_retried_without_it() -> None:
    failed = httpx.Response(400, json={"error": {"code": "json_validate_failed"}})
    assert client(failed, httpx.Response(200, json=REPLY)).complete([]).text


@pytest.mark.parametrize("usage", [["x"], "lots"])
def test_malformed_usage_is_a_clear_error(usage: object) -> None:
    with pytest.raises(JudgeUnavailableError):
        client(httpx.Response(200, json={**REPLY, "usage": usage})).complete([])


def test_cli_reports_a_file_that_is_not_text(tmp_path: Path) -> None:
    bad = tmp_path / "bad.txt"
    bad.write_bytes(b"\xff\xfe\x00")
    rubric = Path(__file__).parents[1] / "examples" / "sky.rubric.json"
    assert main(["score", "--rubric", str(rubric), "--answer", str(bad)]) == 2
