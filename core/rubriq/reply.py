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
    return _grade(_first_object(text), kind)


def parse_batch(text: str, kinds: list[Kind]) -> list[JudgeOutput | ReplyError]:
    """One entry per criterion, in order. A bad or missing entry spoils only itself."""
    items = _first_object(text).get("results")
    if not isinstance(items, list):
        raise ReplyError('the reply needs a list called "results"')
    found: dict[str, list[dict[str, Any]]] = {}
    for item in items:
        if isinstance(item, dict):
            found.setdefault(str(item.get("key", "")).strip().upper(), []).append(item)
    graded: list[JudgeOutput | ReplyError] = []
    for i, kind in enumerate(kinds, 1):
        matches = found.get(f"C{i}", [])
        if len(matches) != 1:
            graded.append(ReplyError(f"C{i} must appear exactly once"))
            continue
        try:
            graded.append(_grade(matches[0], kind))
        except ReplyError as problem:
            graded.append(ReplyError(f"C{i}: {problem}"))
    return graded


def _grade(data: dict[str, Any], kind: Kind) -> JudgeOutput:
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
