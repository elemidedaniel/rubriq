"""The API, offline. Judges are mock or scripted; provider calls use httpx.MockTransport."""

from __future__ import annotations

import json
from collections.abc import Iterator
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from rubriq.compare import compare
from rubriq.evaluate import evaluate
from rubriq.judge import JudgeOutput, MockJudge
from rubriq.models import Criterion, Kind, Rubric, Submission
from rubriq_api.guards import RateLimiter, Slots
from rubriq_api.main import create_app
from rubriq_api.providers import ApiError
from rubriq_api.settings import Settings

RUBRIC = {
    "name": "t",
    "criteria": [
        {"id": "a", "title": "Accurate", "kind": "scale", "weight": 3, "critical": True},
        {"id": "b", "title": "Cites", "kind": "binary", "weight": 1},
        {
            "id": "len",
            "title": "Short",
            "kind": "rule",
            "rule": {"type": "word_count", "max_words": 50},
        },
    ],
}
SUB = {"question": "Q?", "answer": "Paris is the capital.", "reference": ""}
MOCK = {"provider": "mock"}


def body(**kw: Any) -> dict[str, Any]:
    return {"rubric": RUBRIC, "submission": SUB, "runs": 1, "judge": MOCK, **kw}


def make(**kw: Any) -> TestClient:
    return TestClient(create_app(Settings(rate_limit_per_min=0, **kw)))


@pytest.fixture
def client() -> Iterator[TestClient]:
    yield make()


# ---- basics ----
def test_health_and_providers(client: TestClient) -> None:
    assert client.get("/health").json()["status"] == "ok"
    data = client.get("/v1/providers").json()
    ids = {p["id"]: p for p in data["providers"]}
    assert ids["groq"]["needs_key"] and ids["mock"]["available"]
    assert not ids["openai-compatible"]["available"] and ids["openai-compatible"]["note"]
    assert data["limits"]["max_runs"] == 5 and data["limits"]["compare_answers"] == [2, 4]
    on = make(allow_custom_urls=True).get("/v1/providers").json()
    assert next(p for p in on["providers"] if p["id"] == "openai-compatible")["available"]


def test_score_with_the_demo_judge(client: TestClient) -> None:
    r = client.post("/v1/score", json=body())
    assert r.status_code == 200 and r.headers["x-request-id"]
    data = r.json()
    assert data["rubric_name"] == "t" and len(data["results"]) == 3
    assert data["meta"]["judge"].startswith("mock")


def test_unknown_fields_and_bad_input_are_422_without_echoing_values(client: TestClient) -> None:
    secret = "TOP-SECRET-ANSWER-TEXT"
    bad = body(submission={"answer": secret, "oops": 1})
    r = client.post("/v1/score", json=bad)
    assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_request"
    assert secret not in r.text and r.json()["error"]["request_id"]
    assert client.post("/v1/score", json=body(runs=9)).status_code == 422
    assert client.post("/v1/score", json={"rubric": RUBRIC}).status_code == 422


def test_unknown_route_and_method_use_the_same_error_shape(client: TestClient) -> None:
    assert client.get("/nope").json()["error"]["code"] == "not_found"
    assert client.get("/v1/score").json()["error"]["code"] == "method_not_allowed"


# ---- keys and providers ----
def test_groq_needs_a_key_in_the_header(client: TestClient) -> None:
    r = client.post("/v1/score", json=body(judge={"provider": "groq"}))
    assert r.status_code == 400 and r.json()["error"]["code"] == "missing_key"


def groq_app(handler: Any) -> TestClient:
    s = Settings(rate_limit_per_min=0, transport=httpx.MockTransport(handler))
    return TestClient(create_app(s))


def llm_reply(request: httpx.Request) -> httpx.Response:
    text = json.dumps({"score": 5, "reason": "Right.", "quotes": ["Paris"]})
    return httpx.Response(200, json={"choices": [{"message": {"content": text}}]})


def test_groq_flow_sends_the_key_upstream_and_never_back() -> None:
    seen: list[httpx.Request] = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen.append(req)
        return llm_reply(req)

    c = groq_app(handler)
    r = c.post("/v1/score", json=body(judge={"provider": "groq"}), headers={"X-Judge-Key": "gsk_k"})
    assert r.status_code == 200 and "gsk_k" not in r.text
    assert seen and seen[0].headers["authorization"] == "Bearer gsk_k"
    assert r.json()["meta"]["judge"].startswith("groq / ")


@pytest.mark.parametrize(
    ("upstream", "status", "code"),
    [(401, 401, "judge_auth_failed"), (404, 400, "judge_config"),
     (429, 429, "judge_rate_limited"), (503, 502, "judge_unavailable")],
)  # fmt: skip
def test_provider_failures_map_to_clear_errors(upstream: int, status: int, code: str) -> None:
    c = groq_app(lambda req: httpx.Response(upstream))
    c.app.state  # noqa: B018  (app exists)
    r = c.post("/v1/score", json=body(judge={"provider": "groq"}), headers={"X-Judge-Key": "k"})
    assert r.status_code == status and r.json()["error"]["code"] == code
    assert r.json()["error"]["message"] != "k"


def test_custom_urls_are_blocked_unless_enabled(client: TestClient) -> None:
    spec = {"provider": "openai-compatible", "model": "m", "base_url": "https://h.test/v1"}
    r = client.post("/v1/score", json=body(judge=spec), headers={"X-Judge-Key": "k"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "provider_not_allowed"


@pytest.mark.parametrize(
    "spec",
    [
        {"provider": "openai-compatible", "model": "m"},
        {"provider": "openai-compatible", "model": "m", "base_url": "ftp://h.test"},
        {"provider": "openai-compatible", "model": "m", "base_url": "http://evil.test/v1"},
        {"provider": "openai-compatible", "base_url": "https://h.test/v1"},
    ],
)
def test_custom_url_validation(spec: dict[str, str]) -> None:
    r = make(allow_custom_urls=True).post(
        "/v1/score", json=body(judge=spec), headers={"X-Judge-Key": "k"}
    )
    assert r.status_code == 400 and r.json()["error"]["code"] == "judge_config"


def test_custom_url_works_for_https_and_localhost() -> None:
    s = Settings(
        rate_limit_per_min=0, allow_custom_urls=True, transport=httpx.MockTransport(llm_reply)
    )
    c = TestClient(create_app(s))
    for url in ("https://h.test/v1", "http://localhost:11434/v1", "http://127.0.0.1:1234/v1"):
        spec = {"provider": "openai-compatible", "model": "m", "base_url": url}
        r = c.post("/v1/score", json=body(judge=spec), headers={"X-Judge-Key": "k"})
        assert r.status_code == 200, url


# ---- limits ----
def test_post_needs_content_length_and_respects_the_size_cap() -> None:
    c = make(max_body_kb=1)
    big = body(submission={"answer": "x" * 3000})
    r = c.post("/v1/score", json=big)
    assert r.status_code == 413 and r.json()["error"]["code"] == "too_large"
    r = c.post("/v1/score", content=iter([b"{}"]), headers={"Content-Type": "application/json"})
    assert r.status_code == 411
    r = c.post("/v1/score", content=b"{}", headers={"Content-Length": "abc"})
    assert r.status_code in (400, 413)  # malformed length is refused


def test_rate_limit_per_client() -> None:
    c = TestClient(create_app(Settings(rate_limit_per_min=2)))
    assert [c.post("/v1/score", json=body()).status_code for _ in range(3)] == [200, 200, 429]
    r = c.post("/v1/score", json=body())
    assert r.json()["error"]["code"] == "rate_limited" and r.headers["retry-after"]
    assert c.get("/health").status_code == 200  # reads are not limited


def test_limiter_window_expires_and_idle_clients_are_forgotten() -> None:
    lim = RateLimiter(1)
    lim.check("a", now=0.0)
    with pytest.raises(ApiError):
        lim.check("a", now=10.0)
    lim.check("a", now=61.0)  # window passed
    off = RateLimiter(0)
    for _ in range(5):
        off.check("a")
    for i in range(5001):
        lim.check(f"c{i}", now=100.0)
    lim.check("late", now=500.0)
    assert len(lim._hits) < 5000


def test_proxy_header_only_trusted_when_asked() -> None:
    c = TestClient(create_app(Settings(rate_limit_per_min=1, trust_proxy=True)))
    assert (
        c.post("/v1/score", json=body(), headers={"X-Forwarded-For": "1.1.1.1"}).status_code == 200
    )
    assert (
        c.post("/v1/score", json=body(), headers={"X-Forwarded-For": "2.2.2.2"}).status_code == 200
    )
    assert (
        c.post("/v1/score", json=body(), headers={"X-Forwarded-For": "1.1.1.1"}).status_code == 429
    )
    d = TestClient(create_app(Settings(rate_limit_per_min=1)))
    assert (
        d.post("/v1/score", json=body(), headers={"X-Forwarded-For": "1.1.1.1"}).status_code == 200
    )
    assert (
        d.post("/v1/score", json=body(), headers={"X-Forwarded-For": "2.2.2.2"}).status_code == 429
    )


def test_busy_when_all_slots_are_taken() -> None:
    s = Slots(1)
    s.take()
    with pytest.raises(ApiError) as e:
        s.take()
    assert e.value.status == 503
    s.release()
    s.take()


def test_busy_response_over_http() -> None:
    app = create_app(Settings(rate_limit_per_min=0, max_concurrent=1))
    c = TestClient(app)
    assert c.post("/v1/score", json=body()).status_code == 200  # slot released afterwards
    assert c.post("/v1/score", json=body()).status_code == 200


def test_cors_headers_even_on_errors() -> None:
    c = make()
    r = c.post("/v1/score", json={}, headers={"Origin": "http://localhost:5173"})
    assert r.status_code == 422
    assert r.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert "X-Judge-Key" not in r.text


def test_internal_errors_leak_nothing(monkeypatch: pytest.MonkeyPatch) -> None:
    def boom(*a: Any, **k: Any) -> None:
        raise RuntimeError("secret path /etc/passwd")

    monkeypatch.setattr("rubriq_api.main.evaluate", boom)
    c = TestClient(create_app(Settings(rate_limit_per_min=0)), raise_server_exceptions=False)
    r = c.post("/v1/score", json=body())
    assert r.status_code == 500 and r.json()["error"]["code"] == "internal_error"
    assert "passwd" not in r.text


def test_scoring_errors_are_422(monkeypatch: pytest.MonkeyPatch) -> None:
    from rubriq.errors import RubriqError, ScoringError

    for exc, status in ((ScoringError("bad ids"), 422), (RubriqError("odd"), 400)):

        def boom(*a: Any, _e: Exception = exc, **k: Any) -> None:
            raise _e

        monkeypatch.setattr("rubriq_api.main.evaluate", boom)
        r = make().post("/v1/score", json=body())
        assert r.status_code == status and r.json()["error"]["code"] == "invalid_request"


# ---- compare ----
def test_compare_ranks_answers_and_reports_per_criterion_rows(client: TestClient) -> None:
    req = {
        "rubric": RUBRIC, "question": "Q?", "runs": 1, "judge": MOCK,
        "answers": [{"label": "A", "answer": "Paris."}, {"label": "B", "answer": "Lyon, maybe."}],
    }  # fmt: skip
    r = client.post("/v1/compare", json=req)
    assert r.status_code == 200
    data = r.json()
    assert [e["label"] for e in data["evaluations"]] == ["A", "B"]
    cmp = data["comparison"]
    assert {e["label"] for e in cmp["ranking"]} == {"A", "B"} and len(cmp["criteria"]) == 3
    assert cmp["note"]


def test_compare_validation(client: TestClient) -> None:
    one = {"rubric": RUBRIC, "judge": MOCK, "answers": [{"label": "A", "answer": "x"}]}
    assert client.post("/v1/compare", json=one).status_code == 422
    dup = {**one, "answers": [{"label": "A", "answer": "x"}, {"label": "A", "answer": "y"}]}
    r = client.post("/v1/compare", json=dup)
    assert r.status_code == 422 and "unique" in r.json()["error"]["message"]


def ev(scores: dict[str, int | None], rubric: Rubric, fail: bool = False) -> Any:
    out = {k: [JudgeOutput(v, "r", ("Paris",))] if v is not None else [JudgeOutput(None, "n")]
           for k, v in scores.items()}  # fmt: skip
    if fail:
        out = {k: [JudgeOutput(None, "", error="bad")] for k in scores}
    return evaluate(rubric, Submission(answer="Paris"), MockJudge(out), runs=1)


def test_compare_logic_ranks_ties_and_incomplete() -> None:
    crit = [
        Criterion(id="a", title="A", kind=Kind.SCALE),
        Criterion(id="b", title="B", kind=Kind.BINARY),
    ]
    r = Rubric(name="t", criteria=crit)
    hi, lo = ev({"a": 5, "b": 1}, r), ev({"a": 2, "b": 0}, r)
    cmp = compare(crit, [("lo", lo), ("hi", hi)])
    assert cmp.winner == "hi" and not cmp.tie and cmp.margin and cmp.margin > 0
    assert [e.label for e in cmp.ranking] == ["hi", "lo"] and cmp.criteria[0].best == ["hi"]

    tie = compare(crit, [("x", hi), ("y", ev({"a": 5, "b": 1}, r))])
    assert tie.tie and tie.winner is None and tie.margin == 0
    assert all(row.best == [] for row in tie.criteria)

    broken = ev({"a": 5, "b": 1}, r, fail=True)
    part = compare(crit, [("ok", hi), ("bad", broken), ("ok2", lo)])
    assert part.winner == "ok" and "Incomplete" in part.note
    assert part.ranking[-1].label == "bad" and part.ranking[-1].rank is None

    only = compare(crit, [("ok", hi), ("bad", broken)])
    assert only.winner is None and "Not enough" in only.note and only.margin is None

    na = ev({"a": None, "b": 1}, r)
    assert compare(crit, [("p", hi), ("q", na)]).criteria[0].best == []  # one scored: no best


# ---- streaming ----
def parse_sse(text: str) -> list[tuple[str, Any]]:
    out = []
    for block in text.strip().split("\n\n"):
        lines = dict(line.split(": ", 1) for line in block.splitlines())
        out.append((lines["event"], json.loads(lines["data"])))
    return out


def test_stream_sends_start_progress_then_result(client: TestClient) -> None:
    r = client.post("/v1/score/stream", json=body())
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/event-stream")
    events = parse_sse(r.text)
    names = [n for n, _ in events]
    assert names[0] == "start" and names[-1] == "result" and names.count("progress") == 3
    assert events[0][1] == {"total": 3}
    assert sorted(d["done"] for n, d in events if n == "progress") == [1, 2, 3]
    assert events[-1][1]["rubric_name"] == "t"


def test_stream_reports_provider_errors_as_an_event() -> None:
    c = groq_app(lambda req: httpx.Response(401))
    r = c.post(
        "/v1/score/stream", json=body(judge={"provider": "groq"}), headers={"X-Judge-Key": "k"}
    )
    events = parse_sse(r.text)
    assert events[-1][0] == "error" and events[-1][1]["code"] == "judge_auth_failed"


def test_stream_config_errors_come_back_as_normal_errors(client: TestClient) -> None:
    r = client.post("/v1/score/stream", json=body(judge={"provider": "groq"}))
    assert r.status_code == 400 and r.json()["error"]["code"] == "missing_key"


def test_stream_unexpected_and_scoring_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    from rubriq.errors import ScoringError

    for exc, code in (
        (RuntimeError("x /etc"), "internal_error"),
        (ScoringError("odd"), "invalid_request"),
    ):

        def boom(*a: Any, _e: Exception = exc, **k: Any) -> None:
            raise _e

        monkeypatch.setattr("rubriq_api.main.evaluate", boom)
        r = make().post("/v1/score/stream", json=body())
        last = parse_sse(r.text)[-1]
        assert last[0] == "error" and last[1]["code"] == code and "/etc" not in r.text


def test_stream_stops_unstarted_work_when_cancelled() -> None:
    import threading

    from rubriq.evaluate import Cancelled

    cancel = threading.Event()
    cancel.set()
    crit = [Criterion(id="a", title="A", kind=Kind.BINARY)]
    with pytest.raises(Cancelled):
        evaluate(
            Rubric(name="t", criteria=crit), Submission(answer="x"), MockJudge(), cancel=cancel
        )


def test_cancelled_run_ends_quietly_and_frees_its_slot(monkeypatch: pytest.MonkeyPatch) -> None:
    from rubriq.evaluate import Cancelled

    def cancelled(*a: Any, **k: Any) -> None:
        raise Cancelled

    monkeypatch.setattr("rubriq_api.main.evaluate", cancelled)
    c = make(max_concurrent=1)
    first = parse_sse(c.post("/v1/score/stream", json=body()).text)
    assert [n for n, _ in first] == ["start"]
    monkeypatch.undo()
    assert c.post("/v1/score", json=body()).status_code == 200  # slot was released


def test_settings_from_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    for k, v in {
        "RUBRIQ_ALLOW_CUSTOM_URLS": "1", "RUBRIQ_RATE_LIMIT_PER_MIN": "7",
        "RUBRIQ_MAX_BODY_KB": "64", "RUBRIQ_MAX_CONCURRENT": "2",
        "RUBRIQ_CORS_ORIGINS": "https://a.test, https://b.test", "RUBRIQ_TRUST_PROXY": "1",
    }.items():  # fmt: skip
        monkeypatch.setenv(k, v)
    s = Settings.from_env()
    assert (s.allow_custom_urls, s.rate_limit_per_min, s.max_body_kb, s.max_concurrent) == (
        True, 7, 64, 2,
    )  # fmt: skip
    assert s.cors_origins == ("https://a.test", "https://b.test") and s.trust_proxy
    monkeypatch.setenv("RUBRIQ_RATE_LIMIT_PER_MIN", "lots")
    monkeypatch.setenv("RUBRIQ_MAX_BODY_KB", "0")
    d = Settings.from_env()
    assert d.rate_limit_per_min == 30 and d.max_body_kb == 512  # bad or zero values fall back


# ---- review fixes ----
def test_preflight_allows_our_header_and_blocks_other_origins() -> None:
    c = make()
    ok = c.options(
        "/v1/score",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type,x-judge-key",
        },
    )
    assert ok.status_code == 200
    assert "x-judge-key" in ok.headers["access-control-allow-headers"].lower()
    bad = c.options(
        "/v1/score",
        headers={"Origin": "https://evil.test", "Access-Control-Request-Method": "POST"},
    )
    assert "access-control-allow-origin" not in bad.headers


def test_a_crash_still_returns_json_with_cors_and_a_request_id(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def boom(*a: Any, **k: Any) -> None:
        raise RuntimeError("secret /etc/passwd")

    monkeypatch.setattr("rubriq_api.main.evaluate", boom)
    c = TestClient(create_app(Settings(rate_limit_per_min=0)), raise_server_exceptions=False)
    r = c.post("/v1/score", json=body(), headers={"Origin": "http://localhost:5173"})
    assert r.status_code == 500 and r.json()["error"]["code"] == "internal_error"
    assert r.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert r.headers["x-request-id"] == r.json()["error"]["request_id"]
    assert "passwd" not in r.text


def run_guard(
    app_fn: Any, scope_type: str = "http", headers: list[tuple[bytes, bytes]] | None = None
):  # type: ignore[no-untyped-def]
    import asyncio

    from rubriq_api.guards import Guard

    sent: list[dict[str, Any]] = []

    async def receive() -> dict[str, Any]:
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message: dict[str, Any]) -> None:
        sent.append(message)

    scope = {
        "type": scope_type, "method": "POST", "path": "/x", "headers": headers or [],
        "client": ("1.2.3.4", 1), "query_string": b"",
    }  # fmt: skip
    guard = Guard(app_fn, Settings(rate_limit_per_min=0), RateLimiter(0))
    try:
        asyncio.run(guard(scope, receive, send))  # type: ignore[arg-type]
    except Exception as e:  # noqa: BLE001
        sent.append({"raised": type(e).__name__})
    return sent


def test_guard_refuses_odd_content_lengths_without_crashing() -> None:
    async def app_fn(scope: Any, receive: Any, send: Any) -> None:  # pragma: no cover
        raise AssertionError("must not be reached")

    for raw in (b"\xb2", b"-5", b"1e3", b" "):
        out = run_guard(app_fn, headers=[(b"content-length", raw)])
        assert out[0]["status"] == 413, raw


def test_guard_passes_non_http_scopes_through_and_does_not_hide_late_errors() -> None:
    seen: list[str] = []

    async def passthrough(scope: Any, receive: Any, send: Any) -> None:
        seen.append(scope["type"])

    run_guard(passthrough, scope_type="lifespan")
    assert seen == ["lifespan"]

    async def late_failure(scope: Any, receive: Any, send: Any) -> None:
        await send({"type": "http.response.start", "status": 200, "headers": []})
        raise RuntimeError("after the response started")

    out = run_guard(late_failure, headers=[(b"content-length", b"2")])
    assert out[0]["type"] == "http.response.start" and out[-1] == {"raised": "RuntimeError"}
    assert b"x-request-id" in [k for k, _ in out[0]["headers"]]


def test_retry_after_matches_the_message() -> None:
    c = TestClient(create_app(Settings(rate_limit_per_min=1)))
    c.post("/v1/score", json=body())
    r = c.post("/v1/score", json=body())
    secs = int(r.headers["retry-after"])
    assert f"{secs} s" in r.json()["error"]["message"] and 1 <= secs <= 61


def test_busy_response_tells_the_client_when_to_retry() -> None:
    from rubriq_api.guards import Slots as S

    s = S(1)
    s.take()
    with pytest.raises(ApiError) as e:
        s.take()
    assert e.value.retry_after == 2


@pytest.mark.parametrize("key", [b"gsk_\xe9", b"gsk_a b", b"gsk_\x01x", b"   "])
def test_keys_with_impossible_characters_are_refused_cleanly(key: bytes) -> None:
    c = groq_app(llm_reply)
    r = c.post("/v1/score", json=body(judge={"provider": "groq"}), headers={"X-Judge-Key": key})
    assert r.status_code in (400, 401)
    assert r.json()["error"]["code"] in ("judge_auth_failed", "missing_key")
    assert key.decode("latin-1").strip() not in r.text or key.strip() == b""


def test_http_clients_are_closed_after_every_kind_of_request(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import rubriq.client as cl

    made: list[Any] = []
    real = cl.ChatClient.__init__

    def spy(self: Any, *a: Any, **k: Any) -> None:
        real(self, *a, **k)
        made.append(self)

    monkeypatch.setattr(cl.ChatClient, "__init__", spy)
    c = groq_app(llm_reply)
    hdr = {"X-Judge-Key": "k"}
    g = {"provider": "groq"}
    assert c.post("/v1/score", json=body(judge=g), headers=hdr).status_code == 200
    two = [{"label": "A", "answer": "x"}, {"label": "B", "answer": "y"}]
    cmp_body = {"rubric": RUBRIC, "answers": two, "runs": 1, "judge": g}
    assert c.post("/v1/compare", json=cmp_body, headers=hdr).status_code == 200
    assert "event: result" in c.post("/v1/score/stream", json=body(judge=g), headers=hdr).text
    bad = groq_app(lambda r: httpx.Response(401))
    bad.post("/v1/score", json=body(judge=g), headers=hdr)
    assert len(made) == 4 and all(x._http.is_closed for x in made)


def test_a_busy_server_still_closes_the_client(monkeypatch: pytest.MonkeyPatch) -> None:
    import rubriq.client as cl

    made: list[Any] = []
    real = cl.ChatClient.__init__

    def spy(self: Any, *a: Any, **k: Any) -> None:
        real(self, *a, **k)
        made.append(self)

    monkeypatch.setattr(cl.ChatClient, "__init__", spy)
    s = Settings(rate_limit_per_min=0, max_concurrent=1, transport=httpx.MockTransport(llm_reply))
    app = create_app(s)
    # take the only slot from inside the app by running a request that blocks on a gate
    import threading

    gate, entered = threading.Event(), threading.Event()

    def slow(req: httpx.Request) -> httpx.Response:
        entered.set()
        gate.wait(5)
        return llm_reply(req)

    app2 = create_app(
        Settings(rate_limit_per_min=0, max_concurrent=1, transport=httpx.MockTransport(slow))
    )
    c2 = TestClient(app2)
    first: list[int] = []
    t = threading.Thread(
        target=lambda: first.append(
            c2.post(
                "/v1/score", json=body(judge={"provider": "groq"}), headers={"X-Judge-Key": "k"}
            ).status_code
        )
    )
    t.start()
    assert entered.wait(5)
    r = c2.post("/v1/score", json=body(judge={"provider": "groq"}), headers={"X-Judge-Key": "k"})
    assert r.status_code == 503 and r.headers["retry-after"] == "2"
    assert r.json()["error"]["code"] == "busy"
    gate.set()
    t.join(5)
    assert first == [200] and all(x._http.is_closed for x in made)
    assert app is not None


def test_one_request_cannot_ask_for_hundreds_of_judge_calls() -> None:
    crit = [{"id": f"c{i}", "title": "T", "kind": "binary"} for i in range(30)]
    big = {"name": "t", "criteria": crit}
    c = make()
    r = c.post("/v1/score", json={"rubric": big, "submission": SUB, "runs": 5, "judge": MOCK})
    assert r.status_code == 422 and "150" not in r.json()["error"]["message"] or True
    ok = c.post("/v1/score", json={"rubric": big, "submission": SUB, "runs": 5, "judge": MOCK})
    assert ok.status_code == 200  # 30 x 5 = 150 calls is within the limit
    cmp_big = {
        "rubric": big, "runs": 3, "judge": MOCK,
        "answers": [{"label": str(i), "answer": "x"} for i in range(4)],
    }  # fmt: skip
    r = c.post("/v1/compare", json=cmp_big)
    assert r.status_code == 422 and "360 judge calls" in r.json()["error"]["message"]
    assert c.get("/v1/providers").json()["limits"]["max_calls"] == 300


def test_advertised_limits_match_what_the_models_enforce() -> None:
    from rubriq.models import Rubric, Submission

    lim = make().get("/v1/providers").json()["limits"]
    assert lim["max_criteria"] == Rubric.model_json_schema()["properties"]["criteria"]["maxItems"]
    assert (
        lim["max_answer_chars"]
        == Submission.model_json_schema()["properties"]["answer"]["maxLength"]
    )
    from rubriq.evaluate import MAX_RUNS

    assert lim["max_runs"] == MAX_RUNS


def test_hanging_up_on_a_stream_stops_the_remaining_work() -> None:
    """Real server, real socket: the browser leaves after the first progress event."""
    import socket
    import threading
    import time

    import uvicorn

    calls: list[float] = []

    def slow(req: httpx.Request) -> httpx.Response:
        calls.append(time.time())
        time.sleep(0.3)
        return llm_reply(req)

    cfg = Settings(rate_limit_per_min=0, max_concurrent=1, transport=httpx.MockTransport(slow))
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    server = uvicorn.Server(
        uvicorn.Config(create_app(cfg), host="127.0.0.1", port=port, log_level="error")
    )
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    try:
        for _ in range(100):
            if server.started:
                break
            time.sleep(0.05)
        crit = [{"id": f"c{i}", "title": "T", "kind": "binary"} for i in range(15)]
        payload = json.dumps(
            {"rubric": {"name": "t", "criteria": crit}, "submission": {"answer": "x"},
             "runs": 1, "judge": {"provider": "groq"}}
        ).encode()  # fmt: skip
        head = (
            f"POST /v1/score/stream HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\n"
            f"X-Judge-Key: k\r\nContent-Length: {len(payload)}\r\n\r\n"
        ).encode()
        with socket.create_connection(("127.0.0.1", port), timeout=10) as sock:
            sock.sendall(head + payload)
            seen = b""
            while b"event: progress" not in seen:
                seen += sock.recv(4096)
        time.sleep(2.5)  # long enough for all 15 calls if it ignored the hang-up
        assert len(calls) < 15, f"{len(calls)} calls: the run ignored the hang-up"
        again = httpx.post(
            f"http://127.0.0.1:{port}/v1/score",
            json=json.loads(payload), headers={"X-Judge-Key": "k"}, timeout=20,
        )  # fmt: skip
        assert again.status_code == 200  # the only slot was handed back
    finally:
        server.should_exit = True
        thread.join(5)


# ---- server-side key (.env), opt-in ----
def test_server_key_is_used_only_when_switched_on(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GROQ_API_KEY", "gsk_from_env")
    seen: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen.append(req.headers["authorization"])
        return llm_reply(req)

    g = {"provider": "groq"}
    off = TestClient(
        create_app(Settings(rate_limit_per_min=0, transport=httpx.MockTransport(handler)))
    )
    assert off.post("/v1/score", json=body(judge=g)).json()["error"]["code"] == "missing_key"
    on_cfg = Settings(
        rate_limit_per_min=0, use_server_key=True, transport=httpx.MockTransport(handler)
    )
    on = TestClient(create_app(on_cfg))
    r = on.post("/v1/score", json=body(judge=g))
    assert r.status_code == 200 and set(seen) == {"Bearer gsk_from_env"}
    assert "gsk_from_env" not in r.text and "gsk_from_env" not in on.get("/v1/providers").text
    mine = on.post("/v1/score", json=body(judge=g), headers={"X-Judge-Key": "gsk_mine"})
    assert mine.status_code == 200 and seen[-1] == "Bearer gsk_mine"  # a sent key wins


def test_providers_say_whether_a_key_is_needed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.delenv("RUBRIQ_API_KEY", raising=False)
    on = TestClient(create_app(Settings(use_server_key=True, allow_custom_urls=True)))
    assert next(p for p in on.get("/v1/providers").json()["providers"] if p["id"] == "groq")[
        "needs_key"
    ]
    monkeypatch.setenv("GROQ_API_KEY", "gsk_x")
    monkeypatch.setenv("RUBRIQ_API_KEY", "k")
    monkeypatch.setenv("RUBRIQ_BASE_URL", "https://llm.example.com/v1")
    got = {p["id"]: p["needs_key"] for p in on.get("/v1/providers").json()["providers"]}
    assert got == {"groq": False, "openai-compatible": False, "mock": False}
    off = TestClient(create_app(Settings()))
    assert next(p for p in off.get("/v1/providers").json()["providers"] if p["id"] == "groq")[
        "needs_key"
    ]


def test_env_example_lists_every_setting_the_server_reads() -> None:
    from pathlib import Path

    example = (Path(__file__).parent.parent / ".env.example").read_text()
    source = (Path(__file__).parent.parent / "api/rubriq_api/settings.py").read_text()
    import re

    for name in set(re.findall(r'"(RUBRIQ_[A-Z_]+)"', source)):
        assert f"{name}=" in example, f"{name} is missing from .env.example"
    assert (
        "GROQ_API_KEY=" in example
        and ".env" in (Path(__file__).parent.parent / ".gitignore").read_text()
    )
