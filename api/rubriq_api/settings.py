"""Settings read from the environment once, when the app is built."""

from __future__ import annotations

import os
from dataclasses import dataclass, field

import httpx


def _int(name: str, default: int) -> int:
    try:
        return max(0, int(os.environ.get(name, default)))
    except ValueError:
        return default


@dataclass(frozen=True)
class Settings:
    allow_custom_urls: bool = False
    rate_limit_per_min: int = 30
    max_body_kb: int = 512
    max_concurrent: int = 4
    cors_origins: tuple[str, ...] = ("http://localhost:5173",)
    trust_proxy: bool = False
    use_server_key: bool = False
    transport: httpx.BaseTransport | None = field(default=None, compare=False)  # tests only

    @classmethod
    def from_env(cls) -> Settings:
        origins = os.environ.get("RUBRIQ_CORS_ORIGINS", "http://localhost:5173")
        return cls(
            allow_custom_urls=os.environ.get("RUBRIQ_ALLOW_CUSTOM_URLS") == "1",
            rate_limit_per_min=_int("RUBRIQ_RATE_LIMIT_PER_MIN", 30),
            max_body_kb=_int("RUBRIQ_MAX_BODY_KB", 512) or 512,
            max_concurrent=_int("RUBRIQ_MAX_CONCURRENT", 4) or 4,
            cors_origins=tuple(o.strip() for o in origins.split(",") if o.strip()),
            # Vercel sits in front of every request and sets X-Forwarded-For itself. Without
            # this, all visitors would share one rate limit.
            trust_proxy=os.environ.get("RUBRIQ_TRUST_PROXY", os.environ.get("VERCEL", "")) == "1",
            use_server_key=os.environ.get("RUBRIQ_USE_SERVER_KEY") == "1",
        )
