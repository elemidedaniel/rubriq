"""Build a judge from a request. Keys arrive in a header and go straight to the client."""

from __future__ import annotations

import os
from ipaddress import ip_address
from urllib.parse import urlparse

from rubriq.client import GROQ_DEFAULT_MODEL, groq_client, openai_compatible_client
from rubriq.errors import JudgeConfigError, RubriqError
from rubriq.judge import Judge, MockJudge
from rubriq.llm_judge import LLMJudge

from .schemas import JudgeSpec
from .settings import Settings


class ApiError(RubriqError):
    def __init__(
        self, status: int, code: str, message: str, retry_after: int | None = None
    ) -> None:
        super().__init__(message)
        self.status, self.code, self.message = status, code, message
        self.retry_after = retry_after


def _local(host: str) -> bool:
    if host == "localhost":
        return True
    try:
        return ip_address(host).is_loopback
    except ValueError:
        return False


def server_key(provider: str, settings: Settings) -> str | None:
    """A key kept on the server (from .env), used only when the owner switched that on.
    Never returned to anyone. Off by default: on a public site it would let anyone spend it."""
    if not settings.use_server_key:
        return None
    name = "GROQ_API_KEY" if provider == "groq" else "RUBRIQ_API_KEY"
    return os.environ.get(name, "").strip() or None


def build_judge(spec: JudgeSpec, key: str | None, settings: Settings) -> Judge:
    if spec.provider == "mock":
        return MockJudge()
    key = key if key and key.strip() else server_key(spec.provider, settings)
    if not key:
        raise ApiError(400, "missing_key", "Send your AI provider key in the X-Judge-Key header.")
    kw = {"transport": settings.transport} if settings.transport else {}
    if spec.provider == "groq":
        model = spec.model or GROQ_DEFAULT_MODEL
        return LLMJudge(groq_client(key, model, **kw), name=f"groq / {model}")
    if not settings.allow_custom_urls:
        raise ApiError(
            400,
            "provider_not_allowed",
            "This server does not accept custom provider addresses.",
        )
    if not (spec.base_url and spec.model):
        raise JudgeConfigError("openai-compatible needs a base_url and a model")
    parsed = urlparse(spec.base_url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise JudgeConfigError("base_url must be a full http or https address")
    if parsed.scheme == "http" and not _local(parsed.hostname):
        raise JudgeConfigError("base_url must use https unless it points at this computer")
    name = f"{parsed.hostname} / {spec.model}"
    return LLMJudge(openai_compatible_client(spec.base_url, key, spec.model, **kw), name=name)
