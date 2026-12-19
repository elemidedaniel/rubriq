"""Read a judge reply. Strict on purpose: anything doubtful is an error, never a guess."""

from __future__ import annotations

import json
import re
from typing import Any

from .errors import ReplyError, ScoringError
from .judge import JudgeOutput
from .models import Kind
from .scoring import check_score

MAX_QUOTES = 5
MAX_QUOTE_CHARS = 500
_FENCE = re.compile(r"^```[a-zA-Z]*\s*|\s*```$")


def _first_object(text: str) -> dict[str, Any]:
    body = _FENCE.sub("", text.strip()).strip()
    start = body.find("{")
    if start < 0:
        raise ReplyError("the reply has no JSON object")
    try:
        value, _ = json.JSONDecoder().raw_decode(body[start:])
    except json.JSONDecodeError as exc:
        raise ReplyError(f"the reply is not valid JSON ({exc.msg})") from exc
    return dict(value)  # raw_decode started at "{", so this is always an object


def parse_reply(text: str, kind: Kind) -> JudgeOutput:
    data = _first_object(text)
    score = data.get("score")
    if isinstance(score, bool) or not (score is None or isinstance(score, (int, float))):
        raise ReplyError("score must be a whole number or null")
    if isinstance(score, float):
        if not score.is_integer():
            raise ReplyError("score must be a whole number")
        score = int(score)
    try:
        check_score(kind, score)
    except ScoringError as exc:
        raise ReplyError(str(exc)) from exc
    reason = data.get("reason")
    if not isinstance(reason, str) or not reason.strip():
        raise ReplyError("reason must be a non-empty string")
    raw_quotes = data.get("quotes", [])
    if not isinstance(raw_quotes, list) or not all(isinstance(q, str) for q in raw_quotes):
        raise ReplyError("quotes must be a list of strings")
    quotes = tuple(q.strip() for q in raw_quotes if q.strip())[:MAX_QUOTES]
    if any(len(q) > MAX_QUOTE_CHARS for q in quotes):
        raise ReplyError("a quote is too long")
    return JudgeOutput(score=score, reason=reason.strip(), quotes=quotes)
