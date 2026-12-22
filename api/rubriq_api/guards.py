"""The outer layer: request ids, size and rate limits, and a safety net for crashes.
Plain ASGI (not Starlette's BaseHTTPMiddleware) so streaming responses pass straight through."""

from __future__ import annotations

import threading
import time
import uuid
from collections import defaultdict, deque
from typing import Any

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .providers import ApiError
from .settings import Settings

# On every reply: no content sniffing, nothing cached (answers and scores can be private), and the
# address of this API is not leaked to whatever a result page links to.
SAFE_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
}


def error_response(
    status: int, code: str, message: str, rid: str, headers: dict[str, str] | None = None
) -> JSONResponse:
    body = {"error": {"code": code, "message": message, "request_id": rid}}
    sent = {**SAFE_HEADERS, "X-Request-ID": rid, **(headers or {})}
    return JSONResponse(body, status_code=status, headers=sent)


class RateLimiter:
    def __init__(self, per_minute: int) -> None:
        self.per_minute = per_minute
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, client: str, now: float | None = None) -> None:
        if self.per_minute <= 0:
            return
        now = time.monotonic() if now is None else now
        with self._lock:
            hits = self._hits[client]
            while hits and now - hits[0] >= 60:
                hits.popleft()
            if len(hits) >= self.per_minute:
                wait = max(1, int(60 - (now - hits[0])) + 1)
                raise ApiError(
                    429, "rate_limited", f"Too many requests. Try again in {wait} s.", wait
                )
            hits.append(now)
            if len(self._hits) > 5000:  # forget idle clients
                for k in [k for k, v in self._hits.items() if not v or now - v[-1] >= 60]:
                    del self._hits[k]


class Slots:
    """At most N runs at once. Non-blocking: a full house answers 503 straight away."""

    def __init__(self, n: int) -> None:
        self._sem = threading.BoundedSemaphore(n)

    def take(self) -> None:
        if not self._sem.acquire(blocking=False):
            raise ApiError(503, "busy", "The server is busy. Try again in a moment.", 2)

    def release(self) -> None:
        self._sem.release()


def client_id(scope: Scope, settings: Settings) -> str:
    request = Request(scope)
    if settings.trust_proxy:
        fwd = request.headers.get("x-forwarded-for", "")
        if fwd.strip():
            return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


class Guard:
    def __init__(self, app: ASGIApp, settings: Settings, limiter: RateLimiter) -> None:
        self.app, self.cfg, self.limiter = app, settings, limiter

    def _precheck(self, scope: Scope, rid: str) -> JSONResponse | None:
        headers = Request(scope).headers
        length = headers.get("content-length")
        if length is None:
            return error_response(411, "length_required", "Send a Content-Length header.", rid)
        if not (length.isascii() and length.isdigit()) or int(length) > self.cfg.max_body_kb * 1024:
            msg = f"The request is over {self.cfg.max_body_kb} KB."
            return error_response(413, "too_large", msg, rid)
        try:
            self.limiter.check(client_id(scope, self.cfg))
        except ApiError as e:
            extra = {"Retry-After": str(e.retry_after or 5)}
            return error_response(e.status, e.code, e.message, rid, extra)
        return None

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        rid = uuid.uuid4().hex[:12]
        scope.setdefault("state", {})["rid"] = rid
        if scope["method"] == "POST":
            early = self._precheck(scope, rid)
            if early is not None:
                await early(scope, receive, send)
                return
        started = False

        async def send_with_id(message: Message) -> None:
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
                out = MutableHeaders(scope=message)
                out.setdefault("X-Request-ID", rid)
                for name, value in SAFE_HEADERS.items():
                    out.setdefault(name, value)
            await send(message)

        try:
            await self.app(scope, receive, send_with_id)
        except Exception:
            if started:
                raise  # the response is already on its way; nothing safe to add
            crash: Any = error_response(
                500, "internal_error", "Something went wrong on the server.", rid
            )
            await crash(scope, receive, send)
