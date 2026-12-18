"""Phase 0 guard: the worked examples in docs/scoring.md must be arithmetically right.

This uses a deliberately tiny reference calculation, independent of the Phase 1 engine.
Phase 1 must produce the same numbers from the real implementation.
"""

import json
from pathlib import Path
from typing import Any

import pytest

FIXTURE = Path(__file__).parent / "fixtures" / "scoring_examples.json"
DATA: dict[str, Any] = json.loads(FIXTURE.read_text())


def normalise(kind: str, result: int) -> float:
    return (result - 1) / 4 if kind == "scale" else float(result)


def reference(criteria: list[dict[str, Any]]) -> tuple[float | None, str, bool]:
    live = [c for c in criteria if c["result"] is not None]
    if not live:
        return None, "Not scored", False
    total = sum(c["weight"] for c in live)
    raw = 100 * sum(c["weight"] * normalise(c["kind"], c["result"]) for c in live) / total
    failed_critical = any(c["critical"] and normalise(c["kind"], c["result"]) == 0 for c in live)
    capped = failed_critical and raw > DATA["critical_cap"]
    score = min(raw, DATA["critical_cap"]) if failed_critical else raw
    t = DATA["thresholds"]
    if failed_critical:
        verdict = "Fail"
    elif score >= t["excellent"]:
        verdict = "Excellent"
    elif score >= t["good"]:
        verdict = "Good"
    elif score >= t["needs_work"]:
        verdict = "Needs work"
    else:
        verdict = "Fail"
    return score, verdict, capped


def test_at_least_five_worked_examples() -> None:
    assert len(DATA["examples"]) >= 5


@pytest.mark.parametrize("ex", DATA["examples"], ids=lambda e: e["id"])
def test_example_matches_reference(ex: dict[str, Any]) -> None:
    score, verdict, capped = reference(ex["criteria"])
    want = ex["expect"]
    if want["overall"] is None:
        assert score is None
    else:
        assert score == pytest.approx(want["overall"], abs=0.05)
    assert verdict == want["verdict"]
    assert capped == want["capped"]


def low_confidence(weights_uncertain: float, weights_scored: float) -> bool:
    return weights_uncertain / weights_scored >= 0.30


def test_low_confidence_threshold_examples() -> None:
    assert low_confidence(1, 4) is False  # E11: 25 percent
    assert low_confidence(3, 4) is True  # E11 variant: 75 percent
    assert low_confidence(3, 10) is True  # boundary: exactly 30 percent
