"""Rubriq API. Stateless: nothing is stored, keys are never logged."""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
import threading
from collections.abc import AsyncIterator
from typing import Any

from fastapi import FastAPI, Header, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from starlette.background import BackgroundTask
from starlette.exceptions import HTTPException as StarletteHTTPException

from rubriq import __version__
from rubriq.client import GROQ_DEFAULT_MODEL
from rubriq.compare import compare
from rubriq.errors import (
    JudgeAuthError,
    JudgeConfigError,
    JudgeRateLimitError,
    JudgeUnavailableError,
    RubriqError,
    ScoringError,
)
from rubriq.evaluate import MAX_RUNS, Cancelled, evaluate
from rubriq.judge import Judge, close_judge
from rubriq.models import Evaluation, Submission
from rubriq.scoring import score_evaluation

from .guards import Guard, RateLimiter, Slots, error_response
from .providers import ApiError, build_judge, server_key
from .schemas import (
    MAX_CALLS,
    CompareRequest,
    CompareResponse,
    LabelledEvaluation,
    Limits,
    ProviderInfo,
    ProvidersResponse,
    RescoreRequest,
    ScoreRequest,
)
from .settings import Settings

_JUDGE_ERRORS: list[tuple[type[RubriqError], int, str, str]] = [
    (JudgeAuthError, 401, "judge_auth_failed", "The AI provider rejected your API key."),
    (JudgeConfigError, 400, "judge_config", ""),
    (JudgeRateLimitError, 429, "judge_rate_limited", ""),
    (JudgeUnavailableError, 502, "judge_unavailable", "The AI provider could not be reached."),
]


def describe(e: RubriqError) -> tuple[int, str, str]:
    """(status, code, message) for an engine error. One place, so routes and streams agree."""
    for cls, status, code, message in _JUDGE_ERRORS:
        if isinstance(e, cls):
            return status, code, message or str(e)
    return (422 if isinstance(e, ScoringError) else 400), "invalid_request", str(e)


def _sse(event: str, data: Any) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def create_app(settings: Settings | None = None) -> FastAPI:
    cfg = settings or Settings.from_env()
    limiter, slots = RateLimiter(cfg.rate_limit_per_min), Slots(cfg.max_concurrent)
    app = FastAPI(
        title="Rubriq API",
        version=__version__,
        description="Score an AI answer against a rubric. Stateless; keys are never stored.",
    )
    # Added last, so CORS is the outermost layer and every reply, errors included, carries it.
    app.add_middleware(Guard, settings=cfg, limiter=limiter)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(cfg.cors_origins),
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type", "X-Judge-Key"],
        expose_headers=["X-Request-ID", "Retry-After"],
    )

    def rid_of(request: Request) -> str:
        return str(request.scope.get("state", {}).get("rid", "-"))

    @app.exception_handler(ApiError)
    async def _api(request: Request, e: ApiError) -> JSONResponse:
        extra = {"Retry-After": str(e.retry_after)} if e.retry_after else None
        return error_response(e.status, e.code, e.message, rid_of(request), extra)

    @app.exception_handler(RequestValidationError)
    async def _invalid(request: Request, e: RequestValidationError) -> JSONResponse:
        # field paths and reasons only; never the submitted values
        parts = []
        for x in e.errors()[:8]:
            path = ".".join(str(p) for p in x["loc"][1:])
            parts.append(f"{path}: {x['msg']}" if path else str(x["msg"]))
        message = "; ".join(parts) or "Invalid request."
        return error_response(422, "invalid_request", message, rid_of(request))

    @app.exception_handler(StarletteHTTPException)
    async def _http(request: Request, e: StarletteHTTPException) -> JSONResponse:
        code = {404: "not_found", 405: "method_not_allowed"}.get(e.status_code, "http_error")
        return error_response(e.status_code, code, str(e.detail), rid_of(request))

    @app.exception_handler(RubriqError)
    async def _rubriq(request: Request, e: RubriqError) -> JSONResponse:
        status, code, message = describe(e)
        return error_response(status, code, message, rid_of(request))

    def lease(judge: Judge) -> None:
        """Take a run slot, or close the judge and say the server is busy."""
        try:
            slots.take()
        except ApiError:
            close_judge(judge)
            raise

    def finish(judge: Judge) -> None:
        slots.release()
        close_judge(judge)

    # ---- routes ----
    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "version": __version__}

    @app.get("/v1/providers", response_model=ProvidersResponse)
    def providers() -> ProvidersResponse:
        own_url = os.environ.get("RUBRIQ_BASE_URL", "")
        return ProvidersResponse(
            providers=[
                ProviderInfo(id="groq", label="Groq", needs_key=not server_key("groq", cfg),
                             default_model=GROQ_DEFAULT_MODEL, available=True),
                ProviderInfo(id="openai-compatible", label="OpenAI-compatible server",
                             needs_key=not server_key("openai-compatible", cfg, own_url),
                             default_model=None,
                             available=cfg.allow_custom_urls,
                             note="" if cfg.allow_custom_urls
                             else "Turned off on this server."),
                ProviderInfo(id="mock", label="Demo judge", needs_key=False, default_model=None,
                             available=True, note="Fake scores for trying the screens only."),
            ],
            limits=Limits(max_runs=MAX_RUNS, max_criteria=30, max_answer_chars=50_000,
                          compare_answers=(2, 4), max_body_kb=cfg.max_body_kb,
                          max_calls=MAX_CALLS),
        )  # fmt: skip

    @app.post("/v1/score", response_model=Evaluation)
    def score(body: ScoreRequest, x_judge_key: str | None = Header(None)) -> Evaluation:
        judge = build_judge(body.judge, x_judge_key, cfg)
        lease(judge)
        try:
            return evaluate(body.rubric, body.submission, judge, body.runs)
        finally:
            finish(judge)

    @app.post("/v1/rescore", response_model=Evaluation)
    def rescore(body: RescoreRequest) -> Evaluation:
        """No judge and no key: the same maths the scorer runs at the end of a request."""
        ev = score_evaluation(body.rubric, body.results)
        ev.meta = body.meta
        return ev

    @app.post("/v1/compare", response_model=CompareResponse)
    def compare_answers(
        body: CompareRequest, x_judge_key: str | None = Header(None)
    ) -> CompareResponse:
        judge = build_judge(body.judge, x_judge_key, cfg)
        lease(judge)
        try:
            labelled = [
                (
                    a.label,
                    evaluate(
                        body.rubric,
                        Submission(
                            question=body.question, answer=a.answer, reference=body.reference
                        ),
                        judge,
                        body.runs,
                    ),
                )
                for a in body.answers
            ]
        finally:
            finish(judge)
        return CompareResponse(
            comparison=compare(body.rubric.criteria, labelled),
            evaluations=[LabelledEvaluation(label=lab, evaluation=ev) for lab, ev in labelled],
        )

    @app.post("/v1/score/stream")
    async def score_stream(
        body: ScoreRequest, x_judge_key: str | None = Header(None)
    ) -> StreamingResponse:
        judge = build_judge(body.judge, x_judge_key, cfg)  # config problems fail before streaming
        lease(judge)
        loop = asyncio.get_running_loop()
        events: asyncio.Queue[tuple[str, Any] | None] = asyncio.Queue()
        cancel = threading.Event()

        def emit(item: tuple[str, Any] | None) -> None:
            with contextlib.suppress(RuntimeError):  # the server is shutting down
                loop.call_soon_threadsafe(events.put_nowait, item)

        def pause(seconds: float) -> None:
            if cancel.wait(seconds):
                raise Cancelled

        watch = getattr(judge, "watch", None)
        if watch:
            watch(lambda s: emit(("waiting", {"seconds": round(s)})), pause)

        def run() -> None:
            try:
                ev = evaluate(
                    body.rubric, body.submission, judge, body.runs, cancel=cancel,
                    progress=lambda done, total, cid: emit(
                        ("progress", {"done": done, "total": total, "criterion_id": cid})
                    ),
                )  # fmt: skip
                emit(("result", ev.model_dump(mode="json")))
            except Cancelled:
                pass
            except RubriqError as e:
                _, code, message = describe(e)
                emit(("error", {"code": code, "message": message}))
            except Exception:
                oops = {"code": "internal_error", "message": "Something went wrong on the server."}
                emit(("error", oops))
            finally:
                emit(None)
                finish(judge)

        async def stream() -> AsyncIterator[str]:
            try:
                yield _sse("start", {"total": len(body.rubric.criteria)})
                while (item := await events.get()) is not None:
                    yield _sse(*item)
            finally:
                cancel.set()  # the client left or we are done; stop criteria not yet started

        # The thread starts here, not inside the stream, so the slot is always handed back
        # even if the client vanishes before the first byte.
        threading.Thread(target=run, daemon=True).start()
        return StreamingResponse(
            stream(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
            background=BackgroundTask(cancel.set),
        )

    return app


app = create_app()
