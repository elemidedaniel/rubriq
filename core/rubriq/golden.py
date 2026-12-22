"""Golden set: does the AI judge agree with a person?

A golden set is a list of cases (rubric, question, answer) where a person has already written down
the score each judged criterion should get. Run a judge over it and this module measures how close
the AI came.

What it can and cannot tell you: it measures agreement with *these* labels on *these* cases. It says
nothing about answers unlike the ones in the set, and it is only as good as the labels, so the file
carries a sign-off status and the report says plainly while the labels are still a draft."""

from __future__ import annotations

import json
import math
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from .errors import RubriqError
from .evaluate import evaluate
from .judge import Judge
from .models import CriterionResult, Evaluation, Kind, Rubric, Submission
from .scoring import check_score, normalise, score_evaluation

CASES = Path(__file__).resolve().parents[2] / "evals" / "golden" / "cases.json"
PASS_LINE = 0.5  # a normalised score at or above this counts as "pass" (scale 3 of 5; binary 1)
TOP_DISAGREEMENTS = 5

Progress = Callable[[int, int, str], None]


class GoldenError(RubriqError):
    """The golden file is malformed. The message says which case and why."""


@dataclass(frozen=True)
class GoldenCase:
    id: str
    rubric: Rubric
    submission: Submission
    human: dict[str, int | None]
    notes: str = ""


@dataclass(frozen=True)
class GoldenSet:
    cases: list[GoldenCase]
    status: str  # "draft" until a person has read and agreed every label
    reviewer: str | None = None


def _fail(case: str, message: str) -> GoldenError:
    return GoldenError(f"golden case {case!r}: {message}")


def parse(data: Any) -> GoldenSet:
    if not isinstance(data, dict) or not isinstance(data.get("cases"), list) or not data["cases"]:
        raise GoldenError("the golden file needs a non-empty list called 'cases'")
    named = data.get("rubrics", {})
    labels = data.get("labels", {})
    status = labels.get("status", "draft") if isinstance(labels, dict) else "draft"
    reviewer = labels.get("reviewer") if isinstance(labels, dict) else None
    cases: list[GoldenCase] = []
    seen: set[str] = set()
    for raw in data["cases"]:
        cid = str(raw.get("id", "")) if isinstance(raw, dict) else ""
        if not cid:
            raise GoldenError("every case needs an id")
        if cid in seen:
            raise _fail(cid, "the id is used twice")
        seen.add(cid)
        spec = raw.get("rubric")
        if isinstance(spec, str):
            if spec not in named:
                raise _fail(cid, f"unknown rubric {spec!r}")
            spec = named[spec]
        try:
            rubric = Rubric.model_validate(spec)
            submission = Submission.model_validate(raw.get("submission"))
        except ValueError as e:
            raise _fail(cid, f"invalid rubric or submission ({e.__class__.__name__})") from e
        human = raw.get("human")
        judged = {c.id: c for c in rubric.criteria if c.kind is not Kind.RULE}
        if not isinstance(human, dict) or set(human) != set(judged):
            raise _fail(cid, f"'human' must give a score for exactly {sorted(judged)}")
        for criterion_id, score in human.items():
            try:
                check_score(judged[criterion_id].kind, score)
            except RubriqError as e:
                raise _fail(cid, f"{criterion_id}: {e}") from e
        cases.append(GoldenCase(cid, rubric, submission, dict(human), str(raw.get("notes", ""))))
    return GoldenSet(cases, str(status), reviewer if isinstance(reviewer, str) else None)


def load(path: Path = CASES) -> GoldenSet:
    try:
        return parse(json.loads(path.read_text(encoding="utf-8")))
    except (OSError, json.JSONDecodeError) as e:
        raise GoldenError(f"cannot read the golden file {path}: {e}") from e


# ---------------------------------------------------------------- running


@dataclass
class Pair:
    case_id: str
    criterion_id: str
    kind: str
    human: int | None
    ai: int | None
    reason: str = ""
    supported: bool = True
    uncertain: bool = False
    error: str | None = None


@dataclass
class CaseOutcome:
    case_id: str
    human_overall: float | None
    ai_overall: float | None
    human_verdict: str
    ai_verdict: str


@dataclass
class Report:
    judge: str
    runs: int
    status: str
    pairs: list[Pair] = field(default_factory=list)
    cases: list[CaseOutcome] = field(default_factory=list)


def _human_evaluation(case: GoldenCase, ai: Evaluation) -> Evaluation:
    """Score the case as the person labelled it. Rule criteria are exact, so they keep the code's
    result."""
    results = []
    for r in ai.results:
        if r.source == "rule":
            results.append(r)
        else:
            results.append(
                CriterionResult(
                    criterion_id=r.criterion_id,
                    score=case.human[r.criterion_id],
                    source="human",
                )
            )
    return score_evaluation(case.rubric, results)


def run(
    golden: GoldenSet,
    judge: Judge,
    runs: int = 3,
    progress: Progress | None = None,
) -> Report:
    report = Report(judge=judge.name, runs=runs, status=golden.status)
    total = len(golden.cases)
    for i, case in enumerate(golden.cases, start=1):
        ai = evaluate(case.rubric, case.submission, judge, runs=runs)
        kinds = {c.id: c.kind for c in case.rubric.criteria}
        for r in ai.results:
            if r.source == "rule":
                continue
            report.pairs.append(
                Pair(
                    case_id=case.id,
                    criterion_id=r.criterion_id,
                    kind=kinds[r.criterion_id].value,
                    human=case.human[r.criterion_id],
                    ai=r.score,
                    reason=r.reason,
                    supported=r.supported,
                    uncertain=r.uncertain,
                    error=r.error,
                )
            )
        human = _human_evaluation(case, ai)
        report.cases.append(
            CaseOutcome(
                case.id, human.overall_display, ai.overall_display, human.verdict, ai.verdict
            )
        )
        if progress:
            progress(i, total, case.id)
    return report


# ---------------------------------------------------------------- measuring


@dataclass
class Metrics:
    cases: int
    pairs: int
    exact: float | None
    within_one: float | None  # scale criteria only
    mean_abs_error: float | None  # on the 0 to 1 scale, so scale and yes/no criteria mix fairly
    bias: float | None  # AI minus person; positive means the AI is more generous
    pass_agreement: float | None
    kappa: float | None
    overall_mae: float | None  # points out of 100
    verdict_agreement: float | None
    unsupported_rate: float | None
    uncertain_rate: float | None
    error_rate: float | None


def _mean(values: list[float]) -> float | None:
    return sum(values) / len(values) if values else None


def _rate(flags: list[bool]) -> float | None:
    return sum(flags) / len(flags) if flags else None


def _kappa(human_pass: list[bool], ai_pass: list[bool]) -> float | None:
    """Agreement beyond chance, for pass/fail. None when chance alone explains everything."""
    n = len(human_pass)
    if n == 0:
        return None
    observed = sum(h == a for h, a in zip(human_pass, ai_pass, strict=True)) / n
    ph, pa = sum(human_pass) / n, sum(ai_pass) / n
    chance = ph * pa + (1 - ph) * (1 - pa)
    return None if math.isclose(chance, 1.0) else (observed - chance) / (1 - chance)


def _norm(kind: str, score: int) -> float:
    return float(normalise(Kind(kind), score))


def measure(report: Report) -> Metrics:
    # both sides gave a score: only these can be compared as numbers
    both = [(p, p.human, p.ai) for p in report.pairs if p.human is not None and p.ai is not None]
    gaps = [_norm(p.kind, a) - _norm(p.kind, h) for p, h, a in both]
    h_pass = [_norm(p.kind, h) >= PASS_LINE for p, h, _ in both]
    a_pass = [_norm(p.kind, a) >= PASS_LINE for p, _, a in both]
    overall = [
        abs(c.ai_overall - c.human_overall)
        for c in report.cases
        if c.ai_overall is not None and c.human_overall is not None
    ]
    return Metrics(
        cases=len(report.cases),
        pairs=len(report.pairs),
        exact=_rate([p.human == p.ai for p in report.pairs]),
        within_one=_rate([abs(a - h) <= 1 for p, h, a in both if p.kind == Kind.SCALE.value]),
        mean_abs_error=_mean([abs(g) for g in gaps]),
        bias=_mean(gaps),
        pass_agreement=_rate([h == a for h, a in zip(h_pass, a_pass, strict=True)]),
        kappa=_kappa(h_pass, a_pass),
        overall_mae=_mean(overall),
        verdict_agreement=_rate([c.human_verdict == c.ai_verdict for c in report.cases]),
        unsupported_rate=_rate([not p.supported for p in report.pairs]),
        uncertain_rate=_rate([p.uncertain for p in report.pairs]),
        error_rate=_rate([p.error is not None for p in report.pairs]),
    )


# ---------------------------------------------------------------- the bar


@dataclass(frozen=True)
class Gate:
    min_within_one: float = 0.85
    min_pass_agreement: float = 0.85
    max_overall_mae: float = 10.0
    max_unsupported: float = 0.10
    max_errors: float = 0.05


DEFAULT_GATE = Gate()


def check(metrics: Metrics, gate: Gate = DEFAULT_GATE) -> list[str]:
    """Which bars the judge missed. An empty list means every bar was met. A measure that could
    not be computed is not counted as a pass: it is reported as missing."""
    out: list[str] = []

    def at_least(name: str, value: float | None, bar: float) -> None:
        if value is None:
            out.append(f"{name}: could not be measured")
        elif value < bar:
            out.append(f"{name} {value:.2f} is outside the bar (at least {bar:.2f})")

    def at_most(name: str, value: float | None, bar: float) -> None:
        if value is None:
            out.append(f"{name}: could not be measured")
        elif value > bar:
            out.append(f"{name} {value:.2f} is outside the bar (at most {bar:.2f})")

    at_least("within one point", metrics.within_one, gate.min_within_one)
    at_least("pass/fail agreement", metrics.pass_agreement, gate.min_pass_agreement)
    at_most("overall score error", metrics.overall_mae, gate.max_overall_mae)
    at_most("unsupported scores", metrics.unsupported_rate, gate.max_unsupported)
    at_most("judge errors", metrics.error_rate, gate.max_errors)
    return out


# ---------------------------------------------------------------- showing it


def _pct(v: float | None) -> str:
    return "n/a" if v is None else f"{v * 100:.0f}%"


def _num(v: float | None, digits: int = 2) -> str:
    return "n/a" if v is None else f"{v:.{digits}f}"


def worst(report: Report, n: int = TOP_DISAGREEMENTS) -> list[Pair]:
    def gap(p: Pair) -> float:
        if p.ai is None or p.human is None:
            return 2.0 if p.ai != p.human else 0.0  # a missing score is worse than any wrong one
        return abs(_norm(p.kind, p.ai) - _norm(p.kind, p.human))

    bad = [p for p in report.pairs if gap(p) > 0]
    return sorted(bad, key=lambda p: -gap(p))[:n]


DRAFT_NOTE = (
    "NOTE: the human labels are still a draft. Read each one and change what you disagree with "
    "before you quote these numbers."
)


def render(report: Report, metrics: Metrics, misses: list[str]) -> str:
    m = metrics
    lines = [
        f"Golden set: {m.cases} cases, {m.pairs} judged criteria",
        f"Judge: {report.judge}, {report.runs} run(s) per criterion",
    ]
    if report.status != "signed-off":
        lines.append(DRAFT_NOTE)
    lines += [
        "",
        f"  Exact match              {_pct(m.exact)}",
        f"  Within 1 point (scale)   {_pct(m.within_one)}",
        f"  Pass/fail agreement      {_pct(m.pass_agreement)}   kappa {_num(m.kappa)}",
        f"  Mean error (0 to 1)      {_num(m.mean_abs_error)}   "
        f"bias {_num(m.bias)} (+ = AI more generous)",
        f"  Overall score error      {_num(m.overall_mae, 1)} points   "
        f"verdict agreement {_pct(m.verdict_agreement)}",
        f"  Unsupported / uncertain / errors   {_pct(m.unsupported_rate)} / "
        f"{_pct(m.uncertain_rate)} / {_pct(m.error_rate)}",
    ]
    top = worst(report)
    if top:
        lines += ["", "Biggest disagreements:"]
        for p in top:
            ai = "none" if p.ai is None else str(p.ai)
            line = f"  {p.case_id} / {p.criterion_id}: person {p.human}, AI {ai}  "
            lines.append((line + (p.error or p.reason))[:200])
    lines += ["", "Bars: " + ("all met" if not misses else "NOT met")]
    lines += [f"  - {miss}" for miss in misses]
    return "\n".join(lines)


def to_json(report: Report, metrics: Metrics, misses: list[str]) -> str:
    body = {"report": asdict(report), "metrics": asdict(metrics), "bars_missed": misses}
    return json.dumps(body, indent=2)
