"""Compare several answers to the same question under one rubric."""

from __future__ import annotations

from pydantic import BaseModel

from .models import Criterion, Evaluation, Verdict
from .scoring import normalise

TIE_EPSILON = 1e-9


class RankEntry(BaseModel):
    label: str
    rank: int | None  # None when the result is incomplete and so not ranked
    overall_display: float | None
    verdict: Verdict


class CriterionRow(BaseModel):
    criterion_id: str
    title: str
    scores: dict[str, int | None]
    best: list[str]  # labels with the highest normalised score; empty if all equal or none scored


class Comparison(BaseModel):
    ranking: list[RankEntry]
    winner: str | None
    tie: bool
    margin: float | None  # points between first and second, from unrounded overalls
    note: str
    criteria: list[CriterionRow]


def _best(criterion: Criterion, scores: dict[str, int | None]) -> list[str]:
    scored = {k: normalise(criterion.kind, v) for k, v in scores.items() if v is not None}
    if len(scored) < 2 or len(set(scored.values())) == 1:
        return []
    top = max(scored.values())
    return [k for k, v in scored.items() if v == top]


def compare(criteria: list[Criterion], labelled: list[tuple[str, Evaluation]]) -> Comparison:
    rankable = [
        (label, ev) for label, ev in labelled if ev.overall is not None and not ev.incomplete
    ]
    rankable.sort(key=lambda t: -(t[1].overall or 0.0))
    ranks: dict[str, int] = {}
    for i, (label, ev) in enumerate(rankable):
        prev = rankable[i - 1][1].overall or 0.0 if i else None
        same = prev is not None and abs(prev - (ev.overall or 0.0)) < TIE_EPSILON
        ranks[label] = ranks[rankable[i - 1][0]] if same else i + 1
    entries = [
        RankEntry(
            label=label,
            rank=ranks.get(label),
            overall_display=ev.overall_display,
            verdict=ev.verdict,
        )
        for label, ev in labelled
    ]
    entries.sort(key=lambda e: (e.rank is None, e.rank or 0))

    winner: str | None = None
    tie = False
    margin: float | None = None
    if len(rankable) < 2:
        note = "Not enough complete results to rank. Run the incomplete ones again."
    else:
        top = [label for label, _ in rankable if ranks[label] == 1]
        margin = round((rankable[0][1].overall or 0.0) - (rankable[1][1].overall or 0.0), 1)
        if len(top) > 1:
            tie, note = True, "The top answers scored the same."
        else:
            winner, note = top[0], f"{top[0]} scored highest."
        if len(rankable) < len(labelled):
            note += " Incomplete results were left out of the ranking."

    rows = []
    for i, c in enumerate(criteria):
        scores = {label: ev.results[i].effective_score for label, ev in labelled}
        rows.append(
            CriterionRow(criterion_id=c.id, title=c.title, scores=scores, best=_best(c, scores))
        )
    return Comparison(
        ranking=entries, winner=winner, tie=tie, margin=margin, note=note, criteria=rows
    )
