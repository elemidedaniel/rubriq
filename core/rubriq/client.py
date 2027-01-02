"""A small chat-completions client (Groq and any OpenAI-compatible server).
The key is held privately and never appears in repr, errors or logs."""

from __future__ import annotations

import contextlib
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import httpx

from .errors import (
    JudgeAuthError,
    JudgeConfigError,
    JudgeRateLimitError,
    JudgeUnavailableError,
)

GROQ_BASE_URL = "https://api.groq.com/openai/v1"
GROQ_DEFAULT_MODEL = "openai/gpt-oss-120b"  # model names change; override with --model
MAX_RETRY_WAIT = 65.0
MAX_TOTAL_WAIT = 150.0


@dataclass(frozen=True)
class Completion:
    text: str
    prompt_tokens: int = 0
    completion_tokens: int = 0


def _limit_message(seconds: float) -> str:
    if seconds >= 3600:
        when = f"about {round(seconds / 3600)} h"
    elif seconds >= 90:
        when = f"about {round(seconds / 60)} min"
    else:
        when = f"{max(1, round(seconds))} s"
    return f"The AI provider's usage limit was reached. Try again in {when}."


class ChatClient:
    def __init__(
        self,
        base_url: str,
        api_key: str,
        model: str,
        *,
        timeout: float = 60.0,
        retries: int = 3,
        max_total_wait: float = MAX_TOTAL_WAIT,
        transport: httpx.BaseTransport | None = None,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        api_key = api_key.strip()
        if not api_key:
            raise JudgeAuthError("no API key was given")
        if not api_key.isascii() or not api_key.isprintable() or any(c.isspace() for c in api_key):
            raise JudgeAuthError("the API key has characters that keys never contain")
        self.base_url = base_url.rstrip("/")
        self.model = model
        self._key = api_key
        self._retries = retries
        self._sleep = sleep
        self._waited = 0.0
        self._max_total_wait = max_total_wait
        self.on_wait: Callable[[float], None] | None = None
        self._http = httpx.Client(timeout=timeout, transport=transport)

    def use_sleep(self, sleep: Callable[[float], None]) -> None:
        self._sleep = sleep

    def close(self) -> None:
        self._http.close()

    def __repr__(self) -> str:
        return f"ChatClient(base_url={self.base_url!r}, model={self.model!r})"

    def _post(self, body: dict[str, Any]) -> httpx.Response:
        last = "no response"
        for attempt in range(self._retries + 1):
            wait = min(2.0**attempt, MAX_RETRY_WAIT)
            try:
                resp = self._http.post(
                    f"{self.base_url}/chat/completions",
                    json=body,
                    headers={"Authorization": f"Bearer {self._key}"},
                )
            except httpx.TimeoutException:
                last = "the request timed out"
            except httpx.HTTPError:
                last = "the provider could not be reached"
            else:
                code = resp.status_code
                if code in (401, 403):
                    raise JudgeAuthError("the provider rejected the API key")
                if code == 413:
                    raise JudgeRateLimitError(
                        "This is too long for your provider's per-minute token limit. "
                        "Shorten the answer or reference, or use fewer criteria."
                    )
                if code in (400, 404, 422):
                    return resp
                if code == 429 or code >= 500:
                    last = "rate limited" if code == 429 else f"provider error {code}"
                    asked = None
                    with contextlib.suppress(ValueError):
                        asked = float(resp.headers.get("retry-after", wait))
                    if asked is not None and asked >= 0:  # never sleep a negative or "nan" value
                        if code == 429 and asked > MAX_RETRY_WAIT:
                            raise JudgeRateLimitError(_limit_message(asked))
                        wait = min(asked, MAX_RETRY_WAIT)
                    too_long = code == 429 and self._waited + wait > self._max_total_wait
                    if attempt == self._retries or too_long:
                        if code == 429:
                            raise JudgeRateLimitError(_limit_message(wait))
                        raise JudgeUnavailableError(f"the provider kept failing ({last})")
                    if code == 429:
                        self._waited += wait
                        if self.on_wait:
                            self.on_wait(wait)
                else:
                    return resp
            if attempt < self._retries:
                self._sleep(wait)
        raise JudgeUnavailableError(f"the provider kept failing ({last})")

    def complete(self, messages: list[dict[str, str]], max_tokens: int = 1500) -> Completion:
        body: dict[str, Any] = {
            "model": self.model,
            "messages": messages,
            "temperature": 0,
            "max_tokens": max_tokens,
            "response_format": {"type": "json_object"},
        }
        resp = self._post(body)
        # "json_validate_failed" is Groq's reply when the model fails to produce JSON in JSON
        # mode. Ask again without it; the reply is still parsed strictly.
        if resp.status_code in (400, 422) and (
            "response_format" in resp.text or "json_validate_failed" in resp.text
        ):
            body.pop("response_format")  # some servers do not support JSON mode
            resp = self._post(body)
        if resp.status_code != 200:
            raise JudgeConfigError(
                f"the provider refused the request ({resp.status_code}); check the model name"
                " and address"
            )
        try:
            data = resp.json()
            text = data["choices"][0]["message"]["content"]
            usage = data.get("usage") or {}
            if not isinstance(text, str):
                raise TypeError
            prompt_tokens = int(usage.get("prompt_tokens", 0) or 0)
            completion_tokens = int(usage.get("completion_tokens", 0) or 0)
        except (ValueError, KeyError, IndexError, TypeError, AttributeError) as exc:
            raise JudgeUnavailableError("the provider sent an unexpected reply") from exc
        return Completion(text, prompt_tokens, completion_tokens)


def groq_client(api_key: str, model: str | None = None, **kw: Any) -> ChatClient:
    return ChatClient(GROQ_BASE_URL, api_key, model or GROQ_DEFAULT_MODEL, **kw)


def openai_compatible_client(base_url: str, api_key: str, model: str, **kw: Any) -> ChatClient:
    return ChatClient(base_url, api_key, model, **kw)
