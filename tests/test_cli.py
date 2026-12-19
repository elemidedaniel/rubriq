import io
import json
from pathlib import Path

import pytest

from rubriq.cli import main

EX = Path(__file__).parent.parent / "examples"
RUBRIC = str(EX / "sky.rubric.json")
ANSWER = str(EX / "sky.answer.txt")


def test_score_prints_a_readable_report(capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["score", "--rubric", RUBRIC, "--answer", ANSWER]) == 0
    text = capsys.readouterr().out
    assert "Overall:" in text and "mock (demo only)" in text
    assert "Scientifically accurate" in text and "(critical)" in text
    assert "Checked" not in text and "63 words" in text


def test_json_output_is_valid_json(capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["score", "--rubric", RUBRIC, "--answer", ANSWER, "--json", "--runs", "1"]) == 0
    data = json.loads(capsys.readouterr().out)
    assert data["rubric_name"] and len(data["results"]) == 5


def test_answer_can_come_from_standard_input(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr("sys.stdin", io.StringIO("Short answer about scattering."))
    assert main(["score", "--rubric", RUBRIC, "--answer", "-"]) == 0
    assert "Overall:" in capsys.readouterr().out


def test_question_file_is_accepted(tmp_path: Path) -> None:
    q = tmp_path / "q.txt"
    q.write_text("Why is the sky blue?")
    assert main(["score", "--rubric", RUBRIC, "--answer", ANSWER, "--question", str(q)]) == 0


def test_report_shows_failures_flags_and_unfound_quotes(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    rubric = tmp_path / "r.json"
    rubric.write_text(json.dumps({"name": "Strict", "criteria": [
        {"id": "a", "title": "Critical rule", "kind": "rule", "critical": True, "rule": {"type": "json"}},
        {"id": "b", "title": "Scale", "kind": "scale"},
    ]}))  # fmt: skip
    assert main(["score", "--rubric", str(rubric), "--answer", ANSWER]) == 0
    text = capsys.readouterr().out
    assert "[FAIL]" in text and "critical criterion failed" in text
    assert "capped" not in text  # the raw score was already below 40, so nothing was lowered


def test_report_says_when_the_cap_lowered_the_score(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    rubric = tmp_path / "r.json"
    rubric.write_text(json.dumps({"name": "Cap", "criteria": [
        {"id": "a", "title": "Must be JSON", "kind": "rule", "critical": True, "rule": {"type": "json"}},
        {"id": "b", "title": "Big scale", "kind": "scale", "weight": 10},
    ]}))  # fmt: skip
    assert main(["score", "--rubric", str(rubric), "--answer", ANSWER, "--runs", "1"]) == 0
    text = capsys.readouterr().out
    assert "Overall: 40.0 / 100   Fail" in text and "capped at 40" in text


def test_report_for_everything_not_applicable(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    rubric = tmp_path / "r.json"
    rubric.write_text(
        json.dumps({"name": "NA", "criteria": [{"id": "a", "title": "Skipped", "kind": "scale"}]})
    )
    from rubriq import cli, judge

    class NotApplicable:
        name = "scripted"

        def score(self, criterion: object, submission: object) -> judge.JudgeOutput:
            return judge.JudgeOutput(None, "Does not apply.")

    assert (
        cli.main(
            ["score", "--rubric", str(rubric), "--answer", ANSWER, "--runs", "1"], NotApplicable()
        )
        == 0
    )
    text = capsys.readouterr().out
    assert "not scored" in text and "[ N/A]" in text


def test_report_shows_low_confidence_and_unsupported(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    from rubriq import cli, judge

    scores = iter([1, 5, 1, 5, 1, 5])

    class Flaky:
        name = "flaky"

        def score(self, criterion: object, submission: object) -> judge.JudgeOutput:
            return judge.JudgeOutput(next(scores), "Varies.", ("invented quote text",))

    rubric = tmp_path / "r.json"
    rubric.write_text(
        json.dumps({"name": "Flaky", "criteria": [{"id": "a", "title": "Shaky", "kind": "scale"}]})
    )
    assert cli.main(["score", "--rubric", str(rubric), "--answer", ANSWER], Flaky()) == 0
    text = capsys.readouterr().out
    assert (
        "Low confidence" in text
        and "uncertain" in text
        and "unsupported" in text
        and "NOT FOUND" in text
    )


def test_module_entry_point_runs() -> None:
    import runpy
    import sys

    sys.argv = ["rubriq", "score", "--rubric", RUBRIC, "--answer", ANSWER]
    with pytest.raises(SystemExit) as e:
        runpy.run_module("rubriq", run_name="__main__")
    assert e.value.code == 0


def test_missing_file_and_bad_rubric_give_clear_errors(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert main(["score", "--rubric", "nope.json", "--answer", ANSWER]) == 2
    assert "rubriq:" in capsys.readouterr().err
    bad = tmp_path / "bad.json"
    bad.write_text('{"name": "x", "criteria": []}')
    assert main(["score", "--rubric", str(bad), "--answer", ANSWER]) == 2
    assert main(["score", "--rubric", RUBRIC, "--answer", ANSWER, "--runs", "9"]) == 2
