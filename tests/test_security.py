"""Findings from the Phase 6 security review, each kept as a test so it cannot come back."""

from __future__ import annotations

from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from tests.test_api import MOCK, body, llm_reply, make

from rubriq.errors import RubriqError
from rubriq_api import providers
from rubriq_api.main import create_app
from rubriq_api.settings import Settings

SAFE = {
    "x-content-type-options": "nosniff",
    "cache-control": "no-store",
    "referrer-policy": "no-referrer",
}


def has_safe_headers(r: httpx.Response) -> None:
    for name, value in SAFE.items():
        assert r.headers.get(name) == value, (name, r.status_code, r.url)


# ---- S1: every reply carries the safe headers, including errors and streams


def test_safe_headers_on_success_and_every_kind_of_error(monkeypatch: pytest.MonkeyPatch) -> None:
    c = make(max_body_kb=1)
    has_safe_headers(c.get("/health"))
    has_safe_headers(c.get("/v1/providers"))
    has_safe_headers(c.get("/nothing-here"))  # 404
    has_safe_headers(c.post("/v1/score", json=body()))  # 200
    has_safe_headers(c.post("/v1/score", json={}))  # 422
    has_safe_headers(c.post("/v1/score", json=body(judge={"provider": "groq"})))  # 400 missing key
    has_safe_headers(c.post("/v1/score", json=body(submission={"answer": "x" * 3000})))  # 413
    has_safe_headers(c.post("/v1/score", content=iter([b"{}"])))  # 411
    limited = TestClient(create_app(Settings(rate_limit_per_min=1)))
    limited.post("/v1/score", json=body())
    has_safe_headers(limited.post("/v1/score", json=body()))  # 429

    def boom(*a: Any, **k: Any) -> None:
        raise RuntimeError("x")

    monkeypatch.setattr("rubriq_api.main.evaluate", boom)
    crashed = TestClient(create_app(Settings(rate_limit_per_min=0)), raise_server_exceptions=False)
    has_safe_headers(crashed.post("/v1/score", json=body()))  # 500


def test_safe_headers_on_a_stream_and_a_comparison() -> None:
    c = make()
    with c.stream("POST", "/v1/score/stream", json=body()) as r:
        has_safe_headers(r)
        r.read()
    cmp_body = {
        "rubric": body()["rubric"],
        "submissions": [{"answer": "Paris."}, {"answer": "Lyon."}],
        "runs": 1,
        "judge": MOCK,
    }
    has_safe_headers(c.post("/v1/compare", json=cmp_body))


# ---- S2: a custom provider address cannot reach a private network


def settings_without_transport() -> Settings:
    return Settings(rate_limit_per_min=0, allow_custom_urls=True)


def post_url(url: str) -> httpx.Response:
    spec = {"provider": "openai-compatible", "model": "m", "base_url": url}
    c = TestClient(create_app(settings_without_transport()))
    return c.post("/v1/score", json=body(judge=spec), headers={"X-Judge-Key": "k"})


@pytest.mark.parametrize(
    "url",
    [
        "https://169.254.169.254/latest/meta-data",  # cloud metadata service
        "https://10.0.0.5/v1",
        "https://192.168.1.10/v1",
        "https://172.16.0.9/v1",
        "https://100.64.0.1/v1",  # shared address space
        "https://0.0.0.0/v1",
        "https://224.0.0.1/v1",
        "https://[fd00::1]/v1",
        "https://[fe80::1]/v1",
        "https://metadata.google.internal/v1",
        "https://printer.local/v1",
        "https://nas.lan/v1",
    ],
)
def test_private_addresses_are_refused(url: str, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(providers, "_resolve", lambda host: ["93.184.216.34"])  # names look public
    r = post_url(url)
    assert r.status_code == 400 and r.json()["error"]["code"] == "judge_config", url
    assert "private network" in r.json()["error"]["message"]


def test_a_public_name_that_points_inside_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(providers, "_resolve", lambda host: ["10.1.2.3"])
    assert post_url("https://innocent.example.com/v1").status_code == 400
    monkeypatch.setattr(providers, "_resolve", lambda host: ["93.184.216.34", "192.168.0.7"])
    assert post_url("https://mixed.example.com/v1").status_code == 400  # one bad address is enough
    monkeypatch.setattr(providers, "_resolve", lambda host: ["fd12::1"])
    assert post_url("https://v6.example.com/v1").status_code == 400


def test_an_unknown_name_is_refused_with_a_plain_message(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(providers, "_resolve", lambda host: [])
    r = post_url("https://no-such-server.example/v1")
    assert r.status_code == 400 and "cannot be found" in r.json()["error"]["message"]


@pytest.mark.parametrize(
    "host", ["8.8.8.8", "api.example.com", "localhost", "127.0.0.1", "::1"],
)  # fmt: skip
def test_public_and_this_computer_are_allowed(host: str, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(providers, "_resolve", lambda name: ["93.184.216.34"])
    providers.check_provider_host(host, resolve=True)  # no exception, and no network


def test_the_real_resolver_finds_localhost_and_survives_nonsense() -> None:
    assert "127.0.0.1" in providers._resolve("localhost") or "::1" in providers._resolve(
        "localhost"
    )
    assert providers._resolve("this-name-does-not-exist.invalid") == []


def test_a_link_local_zone_suffix_is_still_seen_as_internal() -> None:
    assert providers._internal("fe80::1%eth0")


def test_tests_with_a_fake_transport_do_not_look_names_up() -> None:
    s = Settings(
        rate_limit_per_min=0, allow_custom_urls=True, transport=httpx.MockTransport(llm_reply)
    )
    spec = {"provider": "openai-compatible", "model": "m", "base_url": "https://h.test/v1"}
    r = TestClient(create_app(s)).post(
        "/v1/score", json=body(judge=spec), headers={"X-Judge-Key": "k"}
    )
    assert r.status_code == 200


# ---- S3: things that were checked and found fine stay fine


def test_a_catastrophic_pattern_cannot_hang_the_server() -> None:
    import time

    rubric = {
        "name": "t",
        "criteria": [
            {
                "id": "p",
                "title": "P",
                "kind": "rule",
                "rule": {"type": "pattern", "pattern": "(a+)+$"},
            }
        ],
    }
    started = time.perf_counter()
    r = make().post(
        "/v1/score", json={**body(), "rubric": rubric, "submission": {"answer": "a" * 40 + "!"}}
    )
    assert time.perf_counter() - started < 10
    assert r.status_code == 200


def test_a_key_never_appears_in_a_reply_or_in_an_error() -> None:
    secret = "gsk_SECRET_VALUE_12345"
    s = Settings(
        rate_limit_per_min=0, transport=httpx.MockTransport(lambda req: httpx.Response(401))
    )
    c = TestClient(create_app(s))
    for payload in (body(judge={"provider": "groq"}), {"nonsense": 1}):
        r = c.post("/v1/score", json=payload, headers={"X-Judge-Key": secret})
        assert secret not in r.text and secret not in str(r.headers)


def test_redirects_from_a_provider_are_not_followed() -> None:
    from rubriq.client import openai_compatible_client

    hits: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        hits.append(str(req.url))
        return httpx.Response(302, headers={"location": "http://169.254.169.254/steal"})

    client = openai_compatible_client(
        "https://h.test/v1", "k", "m", transport=httpx.MockTransport(handler)
    )
    with pytest.raises(RubriqError):
        client.complete("system", "user")
    assert hits == ["https://h.test/v1/chat/completions"]
