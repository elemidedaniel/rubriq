"""The golden-set harness: loading, running, measuring and the bars."""

import copy
import json
import math
from pathlib import Path

import pytest

from rubriq import golden
from rubriq.golden import Gate, GoldenError, Metrics, Pair, Report
from rubriq.judge import JudgeOutput, MockJudge
from rubriq.models import Criterion, Submission

SET = golden.load()


class Oracle:
    """A judge that returns exactly what the person labelled: the best a judge can do."""

    name = "oracle"

    def __init__(self, shift: int = 0, forged: bool = False, fail: bool = False) -> None:
        self.shift, self.forged, self.fail = shift, forged, fail
        self.table = {c.submission.answer: c.human for c in SET.cases}

    def score(self, criterion: Criterion, submission: Submission) -> JudgeOutput:
        if self.fail:
            return JudgeOutput(None, "", (), error="unreadable")
        want = self.table[submission.answer][criterion.id]
        assert want is not None
        top = 5 if criterion.kind.value == "scale" else 1
        got = max(1 if criterion.kind.value == "scale" else 0, min(top, want + self.shift))
        quote = "this quote is not in the answer" if self.forged else submission.answer[:25]
        return JudgeOutput(got, "as labelled", (quote,))


def measured(judge: object, runs: int = 1) -> tuple[Report, Metrics]:
    report = golden.run(SET, judge, runs=runs)  # type: ignore[arg-type]
    return report, golden.measure(report)


def test_the_shipped_set_is_valid_and_labelled_as_draft() -> None:
    assert len(SET.cases) >= 12 and SET.status == "draft"
    kinds = {c.kind.value for case in SET.cases for c in case.rubric.criteria}
    assert {"scale", "binary", "rule"} <= kinds
    # a spread of labels, so the set can tell a good judge from one that always says "fine"
    scale = [v for case in SET.cases for k, v in case.human.items() if v is not None]
    assert {0, 1, 2, 3, 4, 5} <= set(scale)


def test_a_judge_that_copies_the_labels_meets_every_bar() -> None:
    report, m = measured(Oracle())
    assert m.exact == m.within_one == m.pass_agreement == m.verdict_agreement == 1.0
    assert m.mean_abs_error == m.bias == m.overall_mae == 0.0
    assert m.kappa == 1.0 and m.error_rate == 0.0
    assert golden.check(m) == []
    assert golden.worst(report) == []
    assert "Bars: all met" in golden.render(report, m, [])


def test_a_generous_judge_shows_positive_bias_and_misses_the_bars() -> None:
    _, m = measured(Oracle(shift=2))
    assert m.bias is not None and m.bias > 0.2
    assert m.exact is not None and m.exact < 0.6
    assert golden.check(m)


def test_a_harsh_judge_shows_negative_bias() -> None:
    _, m = measured(Oracle(shift=-2))
    assert m.bias is not None and m.bias < -0.2


def test_one_point_off_still_counts_as_within_one_but_not_exact() -> None:
    _, m = measured(Oracle(shift=1))
    assert m.within_one is not None and m.within_one >= 0.8
    assert m.exact is not None and m.exact < 1.0


def test_forged_quotes_are_counted_as_unsupported() -> None:
    _, m = measured(Oracle(forged=True))
    assert m.unsupported_rate is not None and m.unsupported_rate > 0.3
    assert any("unsupported" in miss for miss in golden.check(m))


def test_a_judge_that_cannot_answer_is_reported_not_hidden() -> None:
    report, m = measured(Oracle(fail=True))
    assert m.error_rate == 1.0 and m.within_one is None and m.kappa is None
    misses = golden.check(m)
    assert any("could not be measured" in miss for miss in misses)
    assert any("judge errors" in miss for miss in misses)
    assert golden.worst(report)[0].ai is None  # a missing score ranks as the worst miss


def test_the_demo_judge_fails_the_bars_so_the_harness_cannot_be_fooled() -> None:
    _, m = measured(MockJudge())
    assert golden.check(m)


def test_human_overall_uses_the_critical_cap() -> None:
    report, _ = measured(Oracle())
    by = {c.case_id: c for c in report.cases}
    assert by["seasons-wrong"].human_verdict == "Fail"  # correct = 1 on a critical criterion
    assert by["bike-invented"].human_verdict == "Fail"
    assert by["seasons-good"].human_verdict == "Excellent"


def test_kappa_edge_cases() -> None:
    assert golden._kappa([], []) is None
    assert golden._kappa([True, True], [True, True]) is None  # chance explains everything
    assert golden._kappa([True, False], [False, True]) == pytest.approx(-1.0)
    assert math.isclose(
        golden._kappa([True, False, True, False], [True, False, True, True]) or 0, 0.5
    )


def test_none_scores_match_only_each_other() -> None:
    pairs = [
        Pair("c", "a", "scale", None, None),
        Pair("c", "b", "scale", None, 3),
        Pair("c", "d", "scale", 3, 3),
    ]
    m = golden.measure(Report("j", 1, "draft", pairs=pairs))
    assert m.exact == pytest.approx(2 / 3)
    assert m.within_one == 1.0  # only the pair where both sides scored is compared
    assert [p.criterion_id for p in golden.worst(Report("j", 1, "draft", pairs=pairs))] == ["b"]


def test_empty_report_measures_as_unknown_not_zero() -> None:
    m = golden.measure(Report("j", 1, "draft"))
    assert m.exact is None and m.overall_mae is None and m.kappa is None
    assert len(golden.check(m)) == 5


def test_custom_bars_and_signed_off_wording() -> None:
    _, m = measured(Oracle(shift=1))
    assert (
        golden.check(m, Gate(min_within_one=0.0, min_pass_agreement=0.0, max_overall_mae=100)) == []
    )
    report = Report("j", 1, "signed-off")
    assert "draft" not in golden.render(report, golden.measure(report), [])
    assert "draft" in golden.render(Report("j", 1, "draft"), golden.measure(report), [])


def test_json_output_round_trips() -> None:
    report, m = measured(Oracle())
    data = json.loads(golden.to_json(report, m, []))
    assert data["metrics"]["pairs"] == len(report.pairs) and data["bars_missed"] == []


def test_progress_is_reported_per_case() -> None:
    seen: list[str] = []
    golden.run(SET, Oracle(), 1, lambda i, n, cid: seen.append(f"{i}/{n} {cid}"))
    assert seen[0].startswith(f"1/{len(SET.cases)} ") and len(seen) == len(SET.cases)


# ---- the file format

RAW = json.loads(Path(golden.CASES).read_text(encoding="utf-8"))


def broken(edit) -> object:  # type: ignore[no-untyped-def]
    data = copy.deepcopy(RAW)
    edit(data)
    return data


@pytest.mark.parametrize(
    "edit, message",
    [
        (lambda d: d.update(cases=[]), "non-empty list"),
        (lambda d: d["cases"][0].pop("id"), "needs an id"),
        (lambda d: d["cases"][1].update(id=d["cases"][0]["id"]), "used twice"),
        (lambda d: d["cases"][0].update(rubric="nope"), "unknown rubric"),
        (lambda d: d["cases"][0].update(rubric={"name": ""}), "invalid rubric"),
        (lambda d: d["cases"][0].update(submission={"answer": ""}), "invalid rubric or submission"),
        (lambda d: d["cases"][0].update(human={"correct": 5}), "exactly"),
        (lambda d: d["cases"][0]["human"].update(correct=9), "not valid"),
        (lambda d: d["cases"][0]["human"].update(extra=1), "exactly"),
    ],
)
def test_malformed_files_are_refused_with_the_case_named(edit, message: str) -> None:  # type: ignore[no-untyped-def]
    with pytest.raises(GoldenError, match=message):
        golden.parse(broken(edit))


def test_not_a_dict_and_bad_labels_block_are_handled() -> None:
    with pytest.raises(GoldenError):
        golden.parse([])
    data = copy.deepcopy(RAW)
    data["labels"] = "signed"
    assert golden.parse(data).status == "draft"
    data["labels"] = {"status": "signed-off", "reviewer": "Daniel"}
    ok = golden.parse(data)
    assert ok.status == "signed-off" and ok.reviewer == "Daniel"
    data["labels"] = {"status": "signed-off", "reviewer": 7}
    assert golden.parse(data).reviewer is None


def test_rubric_can_be_given_inline() -> None:
    data = copy.deepcopy(RAW)
    data["cases"][0]["rubric"] = data["rubrics"]["factual"]
    assert golden.parse(data).cases[0].rubric.name == "Factual answer"


def test_load_reports_unreadable_and_invalid_json(tmp_path: Path) -> None:
    with pytest.raises(GoldenError, match="cannot read"):
        golden.load(tmp_path / "missing.json")
    bad = tmp_path / "bad.json"
    bad.write_text("{not json")
    with pytest.raises(GoldenError, match="cannot read"):
        golden.load(bad)


# ---- the command line script


def test_the_live_script_runs_end_to_end_with_the_demo_judge(
    tmp_path: Path, capsys, monkeypatch
) -> None:  # type: ignore[no-untyped-def]
    import importlib.util

    spec = importlib.util.spec_from_file_location(
        "golden_run", Path(golden.CASES).parent / "run.py"
    )
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    out = tmp_path / "out.json"
    assert (
        mod.main(["--judge", "mock", "--runs", "1", "--json", str(out)]) == 1
    )  # the demo judge misses the bars
    assert "Golden set: 12 cases" in capsys.readouterr().out
    assert json.loads(out.read_text())["bars_missed"]
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.setattr(mod, "load_dotenv", lambda: None)
    assert mod.main(["--runs", "1"]) == 2
    assert "GROQ_API_KEY" in capsys.readouterr().err
    assert mod.main(["--judge", "mock", "--cases", str(tmp_path / "none.json")]) == 2
    monkeypatch.setenv("GROQ_API_KEY", "gsk_test")
    monkeypatch.setattr(mod, "groq_client", lambda key, model, **kw: object())
    monkeypatch.setattr(mod, "LLMJudge", lambda client, name: Oracle())
    assert mod.main(["--runs", "1"]) == 0  # a judge that matches the labels meets every bar
