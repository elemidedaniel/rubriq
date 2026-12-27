"""Build a judge from a request. Keys arrive in a header and go straight to the client."""

from __future__ import annotations

import os
import socket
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


PRIVATE_NAME_ENDINGS = (".internal", ".local", ".localdomain", ".lan", ".home.arpa")


def _resolve(host: str) -> list[str]:
    """Every address the name points to. Replaced in tests."""
    try:
        return sorted({str(info[4][0]) for info in socket.getaddrinfo(host, None)})
    except OSError:
        return []


def _internal(address: str) -> bool:
    """Private ranges, link-local (including the cloud metadata address 169.254.169.254),
    unspecified, multicast and reserved addresses. This computer's own loopback is separate:
    it is allowed."""
    ip = ip_address(address.split("%")[0])
    return not ip.is_loopback and (not ip.is_global or ip.is_multicast)


def check_provider_host(host: str, resolve: bool) -> None:
    """A custom provider address lets the caller make this server send requests. Refuse
    addresses on a private network so it cannot be pointed at the machine's neighbours or the
    cloud metadata service. Best effort: a name can be re-pointed between this check and the
    connection (DNS rebinding), which is why custom addresses stay off by default and should
    stay off on a public site."""
    if _local(host):
        return
    refuse = JudgeConfigError("base_url points at a private network address, which is not allowed")
    try:
        if _internal(host):
            raise refuse
        return  # a public IP address
    except ValueError:
        pass  # a name, not an address
    if host.endswith(PRIVATE_NAME_ENDINGS):
        raise refuse
    if not resolve:
        return
    found = _resolve(host)
    if not found:
        raise JudgeConfigError("base_url: that server name cannot be found")
    if any(_internal(a) for a in found):
        raise refuse


def server_key(provider: str, settings: Settings, base_url: str | None = None) -> str | None:
    """A key kept on the server (from .env), used only when the owner switched that on.
    Never returned to anyone. Off by default: on a public site it would let anyone spend it.

    For a custom provider the key is only ever sent to the owner's own RUBRIQ_BASE_URL, never to
    an address chosen by the caller, who could otherwise collect the key on their own server."""
    if not settings.use_server_key:
        return None
    if provider != "groq":
        own = os.environ.get("RUBRIQ_BASE_URL", "").strip().rstrip("/")
        if not own or (base_url or "").strip().rstrip("/") != own:
            return None
    name = "GROQ_API_KEY" if provider == "groq" else "RUBRIQ_API_KEY"
    return os.environ.get(name, "").strip() or None


def build_judge(spec: JudgeSpec, key: str | None, settings: Settings) -> Judge:
    if spec.provider == "mock":
        return MockJudge()
    key = key if key and key.strip() else server_key(spec.provider, settings, spec.base_url)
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
    # tests inject a transport and never touch the network, so there is nothing to look up
    check_provider_host(parsed.hostname, resolve=settings.transport is None)
    name = f"{parsed.hostname} / {spec.model}"
    return LLMJudge(openai_compatible_client(spec.base_url, key, spec.model, **kw), name=name)
