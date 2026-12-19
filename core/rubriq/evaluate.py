"""Evaluate one answer against a rubric: rules by code, the rest by a judge, then the maths."""

from __future__ import annotations

import re
import statistics

from .errors import ScoringError
from .evidence import verify_quote
from .judge import Judge, JudgeOutput
from .models import Criterion, CriterionResult, Evaluation, Evidence, Kind, Rubric, Submission
from .rules import run_rule
from .scoring import check_score, score_evaluation

MAX_RUNS = 5
MAX_EVIDENCE = 3
MAX_REASON_CHARS = 400
UNCERTAIN_SCALE_SPREAD = 2


def limit_reason(text: str) -> str:
    """At most two sentences and 400 characters."""
    sentences = re.split(r"(?<=[.!?])\s+", text.strip())
    short = " ".join(sentences[:2])
    return short if len(short) <= MAX_REASON_CHARS else short[: MAX_REASON_CHARS - 1].rstrip() + "…"


def aggregate(kind: Kind, runs: list[int | None]) -> tuple[int | None, bool]:
    """Median of the runs (the lower middle value if there is an even number), and whether
    the runs disagree enough to call the criterion uncertain."""
    values = [r for r in runs if r is not None]
    if len(values) * 2 <= len(runs):  # not applicable unless more than half the runs gave a score
        return None, len(values) > 0
    score = statistics.median_low(values)
    if kind is Kind.SCALE:
        uncertain = max(values) - min(values) >= UNCERTAIN_SCALE_SPREAD or len(values) != len(runs)
    else:
        uncertain = len(set(runs)) > 1
    return score, uncertain


def _evidence(answer: str, outputs: list[JudgeOutput]) -> list[Evidence]:
    seen: set[str] = set()
    checked: list[Evidence] = []
    for out in outputs:
        for quote in out.quotes:
            if quote not in seen:
                seen.add(quote)
                checked.append(verify_quote(answer, quote))
    checked.sort(key=lambda e: not e.verified)  # verified first, order otherwise kept
    return checked[:MAX_EVIDENCE]


def _judged(
    criterion: Criterion, submission: Submission, judge: Judge, runs: int
) -> CriterionResult:
    outputs = [judge.score(criterion, submission) for _ in range(runs)]
    for out in outputs:
        check_score(criterion.kind, out.score)
    scores = [o.score for o in outputs]
    score, uncertain = aggregate(criterion.kind, scores)
    chosen = next((o for o in outputs if o.score == score), outputs[0])
    return CriterionResult(
        criterion_id=criterion.id,
        score=score,
        reason=limit_reason(chosen.reason),
        evidence=_evidence(submission.answer, outputs),
        source="ai",
        runs=scores,
        uncertain=uncertain,
    )


def evaluate(rubric: Rubric, submission: Submission, judge: Judge, runs: int = 3) -> Evaluation:
    if not 1 <= runs <= MAX_RUNS:
        raise ScoringError(f"runs must be between 1 and {MAX_RUNS}")
    results: list[CriterionResult] = []
    for c in rubric.criteria:
        if c.kind is Kind.RULE:
            assert c.rule is not None  # guaranteed by the Criterion model
            outcome = run_rule(c.rule, submission.answer)
            results.append(
                CriterionResult(
                    criterion_id=c.id,
                    score=int(outcome.passed),
                    reason=outcome.detail,
                    evidence=outcome.evidence[:MAX_EVIDENCE],
                    source="rule",
                )
            )
        else:
            results.append(_judged(c, submission, judge, runs))
    return score_evaluation(rubric, results)
