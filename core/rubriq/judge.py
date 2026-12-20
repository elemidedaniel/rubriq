"""The judge interface. Real providers (Groq, OpenAI-compatible) arrive in Phase 2.
The mock judge makes tests and the offline demo work without a key."""

from __future__ import annotations

import hashlib
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Protocol

from .models import Criterion, Kind, Submission


@dataclass(frozen=True)
class JudgeOutput:
    score: int | None  # None means "not applicable"
    reason: str
    quotes: tuple[str, ...] = ()
    error: str | None = None  # set when the reply could not be read; score is then meaningless
    prompt_tokens: int = 0
    completion_tokens: int = 0


class Judge(Protocol):
    name: str

    def score(self, criterion: Criterion, submission: Submission) -> JudgeOutput: ...


def close_judge(judge: Judge) -> None:
    """Close a judge that holds connections (the mock judge holds none)."""
    close = getattr(judge, "close", None)
    if callable(close):
        close()


class MockJudge:
    """Deterministic stand-in. With a script, it replays the given outputs per criterion id
    (cycling if there are more runs than outputs). Without one, it makes up stable demo scores.
    Its reasons say so plainly, so nobody mistakes demo output for a real judgement."""

    name = "mock (demo only)"

    def __init__(self, script: Mapping[str, Sequence[JudgeOutput]] | None = None) -> None:
        self._script = {k: list(v) for k, v in (script or {}).items()}
        self._calls: dict[str, int] = {}

    def score(self, criterion: Criterion, submission: Submission) -> JudgeOutput:
        n = self._calls.get(criterion.id, 0)
        self._calls[criterion.id] = n + 1
        scripted = self._script.get(criterion.id)
        if scripted:
            return scripted[n % len(scripted)]
        digest = hashlib.sha256(f"{criterion.id}|{submission.answer}".encode()).digest()[0]
        score = int(digest % 4 != 0) if criterion.kind is Kind.BINARY else 3 + digest % 3
        sentence = re.split(r"(?<=[.!?])\s+", submission.answer.strip())[0][:80]
        return JudgeOutput(
            score, "Demo score from the mock judge. It is not a real judgement.", (sentence,)
        )
