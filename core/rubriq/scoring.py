"""The scoring maths. Implements docs/scoring.md exactly, using exact fractions so that
boundaries such as 85.0 are decided without floating-point error."""

from __future__ import annotations

import math
from fractions import Fraction

from .errors import ScoringError
from .models import Agreement, Criterion, CriterionResult, Evaluation, Kind, Rubric, Verdict

CRITICAL_CAP = Fraction(40)
LOW_CONFIDENCE_SHARE = Fraction(3, 10)


def check_score(kind: Kind, score: int | None) -> None:
    if score is None:
        return
    ok = score in (0, 1) if kind in (Kind.BINARY, Kind.RULE) else score in (1, 2, 3, 4, 5)
    if not ok:
        raise ScoringError(f"score {score} is not valid for a {kind.value} criterion")


def normalise(kind: Kind, score: int) -> Fraction:
    check_score(kind, score)
    return Fraction(score - 1, 4) if kind is Kind.SCALE else Fraction(score)


def round_half_up_1dp(value: Fraction) -> float:
    return math.floor(value * 10 + Fraction(1, 2)) / 10


def _verdict(overall: Fraction, rubric: Rubric) -> Verdict:
    t = rubric.thresholds
    if overall >= t.excellent:
        return Verdict.EXCELLENT
    if overall >= t.good:
        return Verdict.GOOD
    if overall >= t.needs_work:
        return Verdict.NEEDS_WORK
    return Verdict.FAIL


def agreement(rubric: Rubric, results: list[CriterionResult]) -> Agreement:
    """Of the criteria a person reviewed, the share where the person kept the AI's score.
    A scale score within 1 point counts as kept; other kinds must match exactly. A criterion the
    AI never scored cannot be agreed with."""
    kinds = {c.id: c.kind for c in rubric.criteria}
    reviewed = agreed = 0
    for r in results:
        if r.override is None:
            continue
        reviewed += 1
        mine, ai = r.override.score, r.score
        if mine is None or ai is None:
            same = mine is None and ai is None and r.error is None
        elif kinds[r.criterion_id] is Kind.SCALE:
            same = abs(mine - ai) <= 1
        else:
            same = mine == ai
        agreed += same
    return Agreement(
        reviewed=reviewed, agreed=agreed, share=agreed / reviewed if reviewed else None
    )


def score_evaluation(rubric: Rubric, results: list[CriterionResult]) -> Evaluation:
    by_id = {r.criterion_id: r for r in results}
    if len(by_id) != len(results):
        raise ScoringError("two results share a criterion id")
    wanted = {c.id for c in rubric.criteria}
    if set(by_id) != wanted:
        missing, extra = sorted(wanted - set(by_id)), sorted(set(by_id) - wanted)
        raise ScoringError(
            f"results do not match the rubric (missing: {missing}, unexpected: {extra})"
        )

    scored: list[tuple[Criterion, CriterionResult, int]] = []
    for c in rubric.criteria:
        r = by_id[c.id]
        check_score(c.kind, r.effective_score)
        if r.effective_score is not None:
            scored.append((c, r, r.effective_score))

    ordered = [by_id[c.id] for c in rubric.criteria]
    unscored = [r.criterion_id for r in ordered if r.error and r.override is None]
    if not scored:
        return Evaluation(
            rubric_name=rubric.name, overall=None, overall_display=None,
            verdict=Verdict.INCOMPLETE if unscored else Verdict.NOT_SCORED,
            capped=False, incomplete=bool(unscored), unscored=unscored, results=ordered,
            agreement=agreement(rubric, ordered),
        )  # fmt: skip

    total = sum(c.weight for c, _, _ in scored)
    weighted = sum((c.weight * normalise(c.kind, s) for c, _, s in scored), Fraction(0))
    raw = Fraction(100) * weighted / total
    failed = [c.id for c, _, s in scored if c.critical and normalise(c.kind, s) == 0]

    overall = min(raw, CRITICAL_CAP) if failed else raw
    capped = bool(failed) and raw > CRITICAL_CAP
    if failed:
        verdict = Verdict.FAIL
    elif unscored:
        verdict = Verdict.INCOMPLETE
    else:
        verdict = _verdict(overall, rubric)

    uncertain_weight = sum(c.weight for c, r, _ in scored if r.uncertain)
    share = Fraction(uncertain_weight, total)
    return Evaluation(
        rubric_name=rubric.name,
        overall=float(overall),
        overall_display=round_half_up_1dp(overall),
        verdict=verdict,
        capped=capped,
        cap_causes=failed,
        low_confidence=share >= LOW_CONFIDENCE_SHARE,
        uncertain_weight_share=float(share),
        incomplete=bool(unscored),
        unscored=unscored,
        agreement=agreement(rubric, ordered),
        results=ordered,
    )
