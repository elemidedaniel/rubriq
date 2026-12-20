from pathlib import Path

import pytest

from rubriq.errors import ScoringError
from rubriq.evaluate import aggregate, evaluate, limit_reason
from rubriq.judge import JudgeOutput, MockJudge
from rubriq.models import Criterion, Kind, Rubric, Submission, Verdict

ANSWER = "The sky looks blue because sunlight is made of many colours. Small molecules scatter blue light."
SUB = Submission(answer=ANSWER)


def rubric(*criteria: dict[str, object]) -> Rubric:
    return Rubric.model_validate({"name": "t", "criteria": list(criteria)})


def scale(id_: str = "q", weight: int = 1, **kw: object) -> dict[str, object]:
    return {"id": id_, "title": id_, "kind": "scale", "weight": weight, **kw}


def binary(id_: str = "q", **kw: object) -> dict[str, object]:
    return {"id": id_, "title": id_, "kind": "binary", **kw}


def out(score: int | None, *quotes: str, reason: str = "Because.") -> JudgeOutput:
    return JudgeOutput(score, reason, quotes)


def test_aggregate_uses_the_median_and_flags_disagreement() -> None:
    assert aggregate(Kind.SCALE, [4, 4, 4]) == (4, False)
    assert aggregate(Kind.SCALE, [2, 4, 5]) == (4, True)  # spread of 3
    assert aggregate(Kind.SCALE, [3, 4, 4]) == (4, False)  # spread of 1 is fine
    assert aggregate(Kind.SCALE, [2, 3, 4]) == (3, True)  # spread of exactly 2
    assert aggregate(Kind.BINARY, [1, 1, 0]) == (1, True)
    assert aggregate(Kind.BINARY, [0, 0, 0]) == (0, False)


def test_even_number_of_runs_takes_the_lower_middle() -> None:
    assert aggregate(Kind.SCALE, [2, 3, 4, 5])[0] == 3


def test_not_applicable_needs_more_than_half_the_runs() -> None:
    assert aggregate(Kind.SCALE, [None, None, None]) == (None, False)
    assert aggregate(Kind.SCALE, [None, None, 4]) == (None, True)
    assert aggregate(Kind.SCALE, [None, 4, 4]) == (4, True)  # a missing run is itself disagreement
    assert aggregate(Kind.BINARY, [None, 1, 1]) == (1, True)


def test_scripted_judge_flows_through_to_the_score() -> None:
    r = rubric(scale("a", 2), binary("b"))
    judge = MockJudge({"a": [out(2), out(4), out(5)], "b": [out(1)]})
    ev = evaluate(r, SUB, judge)
    a, b = ev.results
    assert a.score == 4 and a.uncertain and a.runs == [2, 4, 5]
    assert b.score == 1 and not b.uncertain
    assert ev.overall_display == 83.3  # (2 x 0.75 + 1 x 1) / 3


def test_evidence_is_checked_against_the_answer() -> None:
    r = rubric(scale())
    judge = MockJudge(
        {"q": [out(5, "sunlight is made of many colours", "what a wonderful question")]}
    )
    res = evaluate(r, SUB, judge, runs=1).results[0]
    assert [e.verified for e in res.evidence] == [True, False]
    assert res.supported


def test_a_result_with_no_verified_quote_is_unsupported() -> None:
    r = rubric(scale())
    res = evaluate(r, SUB, MockJudge({"q": [out(5, "invented quote here")]}), runs=1).results[0]
    assert not res.supported and res.score == 5  # still scored, but flagged
    res = evaluate(r, SUB, MockJudge({"q": [out(5)]}), runs=1).results[0]
    assert not res.supported


def test_evidence_is_deduplicated_verified_first_and_capped() -> None:
    quotes = [
        "not in answer one",
        "sunlight is made",
        "scatter blue light",
        "Small molecules",
        "many colours",
    ]
    r = rubric(scale())
    res = evaluate(r, SUB, MockJudge({"q": [out(4, *quotes)]}), runs=3).results[0]
    assert len(res.evidence) == 3
    assert all(e.verified for e in res.evidence)


def test_rule_criteria_never_call_the_judge() -> None:
    class Boom:
        name = "boom"

        def score(self, criterion: Criterion, submission: Submission) -> JudgeOutput:
            raise AssertionError("the judge must not be called for rules")

    r = rubric(
        {
            "id": "len",
            "title": "len",
            "kind": "rule",
            "rule": {"type": "word_count", "max_words": 5},
        }
    )
    ev = evaluate(r, SUB, Boom())
    res = ev.results[0]
    assert res.source == "rule" and res.score == 0 and ev.verdict is Verdict.FAIL
    assert res.supported and "words" in res.reason


def test_rule_evidence_is_exact() -> None:
    r = rubric(
        {
            "id": "k",
            "title": "k",
            "kind": "rule",
            "rule": {"type": "includes", "terms": ["sunlight"]},
        }
    )
    res = evaluate(r, SUB, MockJudge()).results[0]
    assert res.score == 1 and res.evidence[0].quote == "sunlight"


def test_judge_scores_are_validated() -> None:
    r = rubric(binary())
    with pytest.raises(ScoringError):
        evaluate(r, SUB, MockJudge({"q": [out(3)]}))


@pytest.mark.parametrize("runs", [0, 6, -1])
def test_runs_are_bounded(runs: int) -> None:
    with pytest.raises(ScoringError):
        evaluate(rubric(binary()), SUB, MockJudge(), runs=runs)


def test_reason_is_limited_to_two_sentences() -> None:
    assert limit_reason("One. Two! Three? Four.") == "One. Two!"
    assert limit_reason("  Only one sentence.  ") == "Only one sentence."
    long = limit_reason("x" * 600)
    assert len(long) == 400 and long.endswith("…")


def test_the_reason_comes_from_a_run_that_matches_the_final_score() -> None:
    r = rubric(scale())
    judge = MockJudge(
        {"q": [out(2, reason="Low."), out(4, reason="Right."), out(4, reason="Also right.")]}
    )
    assert evaluate(r, SUB, judge).results[0].reason == "Right."


def test_mock_judge_is_deterministic_and_honest_about_itself() -> None:
    r = rubric(scale("a"), binary("b"))
    skip_timing = {"meta": {"elapsed_ms"}}
    one = evaluate(r, SUB, MockJudge()).model_dump(exclude=skip_timing)
    two = evaluate(r, SUB, MockJudge()).model_dump(exclude=skip_timing)
    assert one == two
    assert "not a real judgement" in one["results"][0]["reason"]
    assert all(e["verified"] for res in one["results"] for e in res["evidence"])


def test_mock_judge_script_cycles() -> None:
    judge = MockJudge({"q": [out(1), out(2)]})
    c = Criterion.model_validate(scale())
    assert [judge.score(c, SUB).score for _ in range(5)] == [1, 2, 1, 2, 1]


def test_example_rubric_end_to_end() -> None:
    root = Path(__file__).parent.parent / "examples"
    r = Rubric.model_validate_json((root / "sky.rubric.json").read_text())
    ev = evaluate(r, Submission(answer=(root / "sky.answer.txt").read_text()), MockJudge())
    assert ev.verdict is not Verdict.NOT_SCORED and ev.overall_display is not None
    assert [x.source for x in ev.results] == ["ai", "ai", "rule", "rule", "ai"]


def test_a_zero_or_not_applicable_needs_no_quote() -> None:
    from rubriq.models import CriterionResult

    base = {"criterion_id": "x", "source": "ai"}
    assert CriterionResult(score=0, **base).supported  # type: ignore[arg-type]
    assert CriterionResult(score=None, **base).supported  # type: ignore[arg-type]
    assert not CriterionResult(score=1, **base).supported  # type: ignore[arg-type]
    assert not CriterionResult(score=4, **base).supported  # type: ignore[arg-type]
