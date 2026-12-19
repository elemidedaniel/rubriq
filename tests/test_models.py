from pathlib import Path

import pytest
from pydantic import ValidationError

from rubriq.models import Criterion, Rubric, Submission, Thresholds

ROOT = Path(__file__).parent.parent
RULE = {"type": "word_count", "max_words": 50}


def crit(**kw: object) -> dict[str, object]:
    base: dict[str, object] = {"id": "a", "title": "A", "kind": "binary"}
    return {**base, **kw}


def rubric(*criteria: dict[str, object]) -> dict[str, object]:
    return {"name": "R", "criteria": list(criteria)}


def test_example_rubric_file_is_valid_and_round_trips() -> None:
    text = (ROOT / "examples" / "sky.rubric.json").read_text()
    r = Rubric.model_validate_json(text)
    assert Rubric.model_validate_json(r.model_dump_json()) == r
    assert [c.kind.value for c in r.criteria] == ["scale", "scale", "rule", "rule", "binary"]


def test_defaults() -> None:
    c = Criterion.model_validate(crit())
    assert (c.weight, c.critical, c.description) == (1, False, "")
    t = Rubric.model_validate(rubric(crit())).thresholds
    assert (t.excellent, t.good, t.needs_work) == (85, 70, 50)


@pytest.mark.parametrize(
    "bad",
    [
        crit(kind="rule"),  # a rule criterion needs a rule
        crit(rule=RULE),  # a non-rule criterion cannot have one
        crit(kind="rule", rule=RULE, anchors={1: "x"}),  # anchors only for scales
        crit(kind="binary", anchors={1: "x"}),
        crit(kind="scale", anchors={9: "x"}),
        crit(weight=0),
        crit(weight=11),
        crit(id=""),
        crit(id="has space"),
        crit(title=""),
        crit(surprise=1),  # unknown fields are rejected
        crit(kind="rule", rule={"type": "word_count", "min_words": 9, "max_words": 3}),
        crit(kind="rule", rule={"type": "pattern", "pattern": "("}),
        crit(kind="rule", rule={"type": "includes", "terms": []}),
        crit(kind="rule", rule={"type": "nonsense"}),
    ],
)
def test_invalid_criteria_are_rejected(bad: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        Criterion.model_validate(bad)


def test_scale_anchors_are_accepted() -> None:
    c = Criterion.model_validate(crit(kind="scale", anchors={1: "poor", 5: "great"}))
    assert c.anchors == {1: "poor", 5: "great"}


def test_rubric_needs_unique_ids_and_at_least_one_criterion() -> None:
    with pytest.raises(ValidationError):
        Rubric.model_validate(rubric(crit(), crit()))
    with pytest.raises(ValidationError):
        Rubric.model_validate(rubric())


@pytest.mark.parametrize("t", [(90, 70, 90), (70, 85, 50), (101, 70, 50), (85, 70, 0)])
def test_thresholds_must_be_ordered(t: tuple[int, int, int]) -> None:
    with pytest.raises(ValidationError):
        Thresholds(excellent=t[0], good=t[1], needs_work=t[2])


def test_submission_needs_an_answer() -> None:
    with pytest.raises(ValidationError):
        Submission(answer="")
    assert Submission(answer="x").question == ""
