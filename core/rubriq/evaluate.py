"""Evaluate one answer against a rubric: rules by code, the rest by a judge, then the maths."""

from __future__ import annotations

import re
import statistics
import threading
import time
from collections import Counter
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor

from .errors import JudgeRateLimitError, ScoringError
from .evidence import verify_quote
from .judge import Judge, JudgeOutput
from .models import (
    Criterion,
    CriterionResult,
    Evaluation,
    Evidence,
    Kind,
    Meta,
    Rubric,
    Submission,
)
from .rules import run_rule
from .scoring import check_score, score_evaluation

MAX_RUNS = 5
MAX_EVIDENCE = 3
MAX_REASON_CHARS = 400
UNCERTAIN_SCALE_SPREAD = 2
DEFAULT_WORKERS = 3
BATCH_SIZE = 8

Progress = Callable[[int, int, str], None]  # (done, total, criterion id)


class Cancelled(Exception):
    """Raised inside a run when the caller no longer wants the result."""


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


def _settled(outputs: list[JudgeOutput], runs: int) -> bool:
    """True once one score holds a majority of the runs, so more runs cannot change the median."""
    counts = Counter(o.score for o in outputs if o.error is None)
    return bool(counts) and max(counts.values()) * 2 > runs


def _batched(
    criteria: list[Criterion],
    submission: Submission,
    score_many: Callable[[list[Criterion], Submission], list[JudgeOutput]],
    runs: int,
    cancel: threading.Event | None,
) -> tuple[list[list[JudgeOutput]], int, int]:
    """Grade all criteria together, once per run. Returns outputs per criterion, the number of
    calls made and the number of runs cut off by a rate limit."""
    outputs: list[list[JudgeOutput]] = [[] for _ in criteria]
    calls = missed = 0
    for run in range(runs):
        pending = [i for i, seen in enumerate(outputs) if not _settled(seen, runs)]
        if not pending:
            break
        if cancel is not None and cancel.is_set():
            raise Cancelled
        try:
            replies: list[JudgeOutput] = []
            for start in range(0, len(pending), BATCH_SIZE):
                part = [criteria[i] for i in pending[start : start + BATCH_SIZE]]
                replies += score_many(part, submission)
                calls += 1
        except JudgeRateLimitError:
            if run == 0:
                raise
            missed = runs - run
            break
        for i, reply in zip(pending, replies, strict=True):
            outputs[i].append(reply)
    return outputs, calls, missed


def _judged(criterion: Criterion, outputs: list[JudgeOutput], answer: str) -> CriterionResult:
    readable = [o for o in outputs if o.error is None]
    failed = len(outputs) - len(readable)
    for out in readable:
        check_score(criterion.kind, out.score)
    if len(readable) * 2 <= len(outputs):  # too few readable runs to say anything
        message = next(o.error for o in outputs if o.error)
        return CriterionResult(
            criterion_id=criterion.id, score=None, source="ai", failed_runs=failed,
            error=f"Could not be scored: {message}",
        )  # fmt: skip
    scores = [o.score for o in readable]
    score, uncertain = aggregate(criterion.kind, scores)
    chosen = next((o for o in readable if o.score == score), readable[0])
    result = CriterionResult(
        criterion_id=criterion.id,
        score=score,
        reason=limit_reason(chosen.reason),
        evidence=_evidence(answer, readable),
        source="ai",
        runs=scores,
        uncertain=uncertain or failed > 0,
        failed_runs=failed,
    )
    return result


def evaluate(
    rubric: Rubric,
    submission: Submission,
    judge: Judge,
    runs: int = 3,
    workers: int = DEFAULT_WORKERS,
    progress: Progress | None = None,
    cancel: threading.Event | None = None,
) -> Evaluation:
    if not 1 <= runs <= MAX_RUNS:
        raise ScoringError(f"runs must be between 1 and {MAX_RUNS}")
    started = time.perf_counter()
    judged = [c for c in rubric.criteria if c.kind is not Kind.RULE]
    total, finished, lock = len(rubric.criteria), [0], threading.Lock()

    def tick(criterion_id: str) -> None:
        with lock:
            finished[0] += 1
            n = finished[0]
        if progress:
            progress(n, total, criterion_id)

    def work(c: Criterion) -> list[JudgeOutput]:
        if cancel is not None and cancel.is_set():
            raise Cancelled
        outputs = [judge.score(c, submission) for _ in range(runs)]
        tick(c.id)
        return outputs

    score_many = getattr(judge, "score_many", None)
    missed = 0
    if score_many is not None and len(judged) > 1:
        gathered, calls, missed = _batched(judged, submission, score_many, runs, cancel)
        done = dict(zip((c.id for c in judged), gathered, strict=True))
        for c in judged:
            tick(c.id)
    else:
        with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
            # map keeps rubric order; a provider error raised by the judge propagates from here
            done = dict(zip((c.id for c in judged), pool.map(work, judged), strict=True))
        calls = sum(len(outputs) for outputs in done.values())

    results: list[CriterionResult] = []
    all_outputs: list[JudgeOutput] = []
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
            tick(c.id)
        else:
            outputs = done[c.id]
            results.append(_judged(c, outputs, submission.answer))
            all_outputs.extend(outputs)

    evaluation = score_evaluation(rubric, results)
    evaluation.meta = Meta(
        judge=judge.name,
        model=str(getattr(judge, "model", "")),
        runs=runs - missed,
        requested_runs=runs,
        calls=calls,
        failed_calls=sum(1 for o in all_outputs if o.error),
        prompt_tokens=sum(o.prompt_tokens for o in all_outputs),
        completion_tokens=sum(o.completion_tokens for o in all_outputs),
        elapsed_ms=round((time.perf_counter() - started) * 1000),
    )
    return evaluation
