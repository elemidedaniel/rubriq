"""The scoring engine must reproduce every worked example in docs/scoring.md exactly."""

import json
from fractions import Fraction
from pathlib import Path
from typing import Any

import pytest

from rubriq.errors import ScoringError
from rubriq.models import Criterion, CriterionResult, Kind, Override, Rubric, Verdict
from rubriq.scoring import normalise, round_half_up_1dp, score_evaluation

DATA: dict[str, Any] = json.loads(
    (Path(__file__).parent / "fixtures" / "scoring_examples.json").read_text()
)
RULE = {"type": "word_count", "max_words": 100}


def build(criteria: list[dict[str, Any]]) -> tuple[Rubric, list[CriterionResult]]:
    cs = [
        Criterion.model_validate(
            {
                "id": c["id"],
                "title": c["id"],
                "kind": c["kind"],
                "weight": c["weight"],
                "critical": c["critical"],
                "rule": RULE if c["kind"] == "rule" else None,
            }
        )  # fmt: skip
        for c in criteria
    ]
    results = [
        CriterionResult(
            criterion_id=c["id"], score=c["result"], source="rule" if c["kind"] == "rule" else "ai"
        )
        for c in criteria
    ]
    return Rubric(name="t", criteria=cs), results


@pytest.mark.parametrize("ex", DATA["examples"], ids=lambda e: e["id"])
def test_worked_example(ex: dict[str, Any]) -> None:
    rubric, results = build(ex["criteria"])
    ev = score_evaluation(rubric, results)
    want = ex["expect"]
    assert ev.verdict.value == want["verdict"]
    assert ev.capped == want["capped"]
    if want["overall"] is None:
        assert ev.overall is None and ev.overall_display is None
    else:
        assert ev.overall_display == pytest.approx(want["overall"], abs=0.05)


def test_exact_boundary_is_decided_without_rounding_error() -> None:
    rubric, results = build(DATA["examples"][6]["criteria"])  # E7: exactly 85
    ev = score_evaluation(rubric, results)
    assert ev.overall == 85.0 and ev.verdict is Verdict.EXCELLENT


def test_cap_is_reported_with_its_cause() -> None:
    rubric, results = build(DATA["examples"][3]["criteria"])  # E4
    ev = score_evaluation(rubric, results)
    assert ev.cap_causes == ["a"] and ev.overall == 40.0


def test_critical_not_applicable_is_ignored() -> None:
    rubric, results = build(DATA["examples"][9]["criteria"])  # E10
    ev = score_evaluation(rubric, results)
    assert ev.cap_causes == [] and not ev.capped and ev.overall_display == 75.0


def test_not_applicable_leaves_results_in_rubric_order() -> None:
    rubric, results = build(DATA["examples"][5]["criteria"])  # E6
    ev = score_evaluation(rubric, list(reversed(results)))
    assert [r.criterion_id for r in ev.results] == ["a", "b"]


def test_normalise() -> None:
    assert normalise(Kind.SCALE, 1) == 0 and normalise(Kind.SCALE, 5) == 1
    assert normalise(Kind.SCALE, 4) == Fraction(3, 4)
    assert normalise(Kind.BINARY, 1) == 1 and normalise(Kind.RULE, 0) == 0


@pytest.mark.parametrize(
    ("kind", "bad"), [(Kind.BINARY, 2), (Kind.RULE, 5), (Kind.SCALE, 0), (Kind.SCALE, 6)]
)
def test_impossible_scores_are_rejected(kind: Kind, bad: int) -> None:
    with pytest.raises(ScoringError):
        normalise(kind, bad)


def test_rounding_is_half_up() -> None:
    assert round_half_up_1dp(Fraction(1225, 100)) == 12.3
    assert round_half_up_1dp(Fraction(1224, 100)) == 12.2
    assert round_half_up_1dp(Fraction(250, 3)) == 83.3
    assert round_half_up_1dp(Fraction(0)) == 0.0


def test_results_must_match_the_rubric() -> None:
    rubric, results = build(DATA["examples"][0]["criteria"])
    with pytest.raises(ScoringError, match="missing"):
        score_evaluation(rubric, results[:-1])
    with pytest.raises(ScoringError, match="unexpected"):
        score_evaluation(rubric, [*results, CriterionResult(criterion_id="zzz", score=1)])
    with pytest.raises(ScoringError, match="share"):
        score_evaluation(rubric, [*results, results[0]])


def test_human_override_replaces_the_ai_score() -> None:
    rubric, results = build(DATA["examples"][0]["criteria"])  # E1: 75.0
    results[3] = results[3].model_copy(update={"override": Override(score=1, note="I disagree")})
    ev = score_evaluation(rubric, results)
    assert ev.overall_display == 100.0
    assert ev.results[3].score == 0 and ev.results[3].effective_score == 1  # the AI score is kept


def test_override_can_mark_a_criterion_not_applicable() -> None:
    rubric, results = build(DATA["examples"][0]["criteria"])
    results[3] = results[3].model_copy(update={"override": Override(score=None)})
    ev = score_evaluation(rubric, results)
    assert ev.overall_display == 100.0  # the failed criterion no longer counts


def test_low_confidence_label() -> None:
    rubric, results = build(
        [
            {"id": "a", "kind": "scale", "weight": 2, "critical": False, "result": 4},
            {"id": "b", "kind": "scale", "weight": 1, "critical": False, "result": 4},
            {"id": "c", "kind": "scale", "weight": 1, "critical": False, "result": 4},
        ]
    )
    results[2] = results[2].model_copy(update={"uncertain": True})
    ev = score_evaluation(rubric, results)
    assert not ev.low_confidence and ev.uncertain_weight_share == 0.25  # E11: 25 percent
    results[0] = results[0].model_copy(update={"uncertain": True})
    ev = score_evaluation(rubric, results)
    assert ev.low_confidence and ev.uncertain_weight_share == 0.75
    assert ev.overall_display == 75.0  # the number never changes


def test_low_confidence_boundary_is_exactly_thirty_percent() -> None:
    rubric, results = build(
        [
            {"id": "a", "kind": "binary", "weight": 3, "critical": False, "result": 1},
            {"id": "b", "kind": "binary", "weight": 7, "critical": False, "result": 1},
        ]
    )
    results[0] = results[0].model_copy(update={"uncertain": True})
    assert score_evaluation(rubric, results).low_confidence


def test_custom_thresholds_change_the_verdict() -> None:
    rubric, results = build(DATA["examples"][0]["criteria"])  # 75.0
    strict = rubric.model_copy(
        update={"thresholds": rubric.thresholds.model_copy(update={"good": 80, "excellent": 95})}
    )
    assert score_evaluation(strict, results).verdict is Verdict.NEEDS_WORK


def test_supported_property() -> None:
    assert CriterionResult(criterion_id="a", score=1, source="rule").supported
    assert not CriterionResult(criterion_id="a", score=1, source="ai").supported
