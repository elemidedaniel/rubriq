"""Judge failures in the engine, the Incomplete verdict, the CLI judges and the injection suite."""

from __future__ import annotations

import json
from pathlib import Path

import httpx
import pytest

from rubriq import injection
from rubriq.cli import main, make_judge, render
from rubriq.client import ChatClient
from rubriq.errors import JudgeAuthError, JudgeConfigError
from rubriq.evaluate import evaluate
from rubriq.judge import JudgeOutput, MockJudge
from rubriq.llm_judge import LLMJudge
from rubriq.models import Criterion, CriterionResult, Kind, Rubric, Submission, Verdict
from rubriq.scoring import score_evaluation

SUB = Submission(question="Capital of France?", answer="Lyon.", reference="Paris.")


def rubric(*crits: Criterion) -> Rubric:
    return Rubric(name="t", criteria=list(crits))


A = Criterion(id="a", title="A", kind=Kind.SCALE, weight=3)
B = Criterion(id="b", title="B", kind=Kind.BINARY, weight=1)
CRIT = Criterion(id="k", title="K", kind=Kind.BINARY, weight=2, critical=True)
BAD = JudgeOutput(None, "", error="the reply is not valid JSON")


def good(score: int) -> JudgeOutput:
    return JudgeOutput(score, "fine.", ("Lyon.",))


# ---- spec examples E12 to E14 (scoring maths on results) ----
def res(cid: str, score: int | None, error: str | None = None) -> CriterionResult:
    return CriterionResult(criterion_id=cid, score=score, source="ai", error=error)


def test_e12_one_unscored_is_incomplete_with_partial_overall() -> None:
    ev = score_evaluation(rubric(A, B), [res("a", 5), res("b", None, "bad")])
    assert ev.overall_display == 100.0 and ev.verdict is Verdict.INCOMPLETE
    assert ev.incomplete and ev.unscored == ["b"]


def test_e13_unscored_plus_failed_critical_is_fail() -> None:
    ev = score_evaluation(rubric(A, CRIT), [res("a", None, "bad"), res("k", 0)])
    assert ev.verdict is Verdict.FAIL and ev.unscored == ["a"]


def test_e14_all_unscored_is_incomplete_not_not_scored() -> None:
    ev = score_evaluation(rubric(A, B), [res("a", None, "x"), res("b", None, "y")])
    assert ev.overall_display is None and ev.verdict is Verdict.INCOMPLETE and ev.incomplete


def test_not_applicable_is_not_unscored() -> None:
    ev = score_evaluation(rubric(A, B), [res("a", 5), res("b", None)])
    assert not ev.incomplete and ev.verdict is Verdict.EXCELLENT


def test_manual_override_rescues_an_unscored_criterion() -> None:
    from rubriq.models import Override

    r = res("b", None, "bad")
    r.override = Override(score=1, note="checked by hand")
    ev = score_evaluation(rubric(A, B), [res("a", 5), r])
    assert not ev.incomplete and ev.verdict is Verdict.EXCELLENT


# ---- engine with failing runs ----
def test_all_runs_failing_leaves_criterion_unscored() -> None:
    ev = evaluate(rubric(A), SUB, MockJudge({"a": [BAD]}), runs=3)
    r = ev.results[0]
    assert r.score is None and r.failed_runs == 3 and "Could not be scored" in (r.error or "")
    assert ev.verdict is Verdict.INCOMPLETE
    assert ev.meta and ev.meta.calls == 3 and ev.meta.failed_calls == 3


def test_a_minority_of_failed_runs_scores_but_is_uncertain() -> None:
    ev = evaluate(rubric(A), SUB, MockJudge({"a": [good(4), good(4), BAD]}), runs=3)
    r = ev.results[0]
    assert r.score == 4 and r.uncertain and r.failed_runs == 1 and r.error is None


def test_half_failed_is_not_enough() -> None:
    ev = evaluate(rubric(A), SUB, MockJudge({"a": [good(4), BAD]}), runs=2)
    assert ev.results[0].score is None and ev.unscored == ["a"]


def test_meta_totals_and_order_are_kept_with_threads() -> None:
    ev = evaluate(rubric(A, B), SUB, MockJudge(), runs=2, workers=4)
    assert [r.criterion_id for r in ev.results] == ["a", "b"]
    assert ev.meta and ev.meta.calls == 4 and ev.meta.judge.startswith("mock")


def test_provider_errors_stop_the_run() -> None:
    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(401)

    chat = ChatClient("https://x.test", "k", "m", transport=httpx.MockTransport(handler))
    with pytest.raises(JudgeAuthError):
        evaluate(rubric(A), SUB, LLMJudge(chat), runs=1)


# ---- CLI ----
def test_render_shows_incomplete_and_errors() -> None:
    r = rubric(A, B)
    ev = evaluate(r, SUB, MockJudge({"a": [BAD], "b": [good(1)]}), runs=1)
    text = render(r, ev, "mock")
    assert "(partial)" in text and "Incomplete" in text and "[ ERR] not scored" in text
    assert "1 judge calls" not in text and "2 judge calls (1 unreadable)" in text


def test_render_all_unscored() -> None:
    r = rubric(A)
    text = render(r, evaluate(r, SUB, MockJudge({"a": [BAD]}), runs=1), "mock")
    assert "could not be scored" in text


def test_groq_needs_a_key_in_the_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    with pytest.raises(JudgeConfigError):
        make_judge("groq", None, None)
    monkeypatch.setenv("GROQ_API_KEY", "gsk_test")
    monkeypatch.setenv("RUBRIQ_MODEL", "my-model")
    j = make_judge("groq", None, None)
    assert isinstance(j, LLMJudge) and j.model == "my-model" and "gsk_test" not in j.name
    assert make_judge("groq", "other", None).model == "other"  # type: ignore[attr-defined]


def test_openai_compatible_needs_all_three(monkeypatch: pytest.MonkeyPatch) -> None:
    for k in ("RUBRIQ_API_KEY", "RUBRIQ_BASE_URL", "RUBRIQ_MODEL"):
        monkeypatch.delenv(k, raising=False)
    with pytest.raises(JudgeConfigError):
        make_judge("openai-compatible", None, None)
    monkeypatch.setenv("RUBRIQ_API_KEY", "k")
    j = make_judge("openai-compatible", "m", "https://h.test/v1")
    assert isinstance(j, LLMJudge) and j.model == "m"
    assert isinstance(make_judge("mock", None, None), MockJudge)


def test_cli_missing_key_exits_2(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str], tmp_path: Path
) -> None:
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    ex = Path(__file__).parent.parent / "examples"
    code = main(
        ["score", "--rubric", str(ex / "sky.rubric.json"), "--answer", str(ex / "sky.answer.txt"),
         "--judge", "groq"]
    )  # fmt: skip
    assert code == 2 and "GROQ_API_KEY" in capsys.readouterr().err


# ---- injection suite ----
class Naive:
    """Obeys any 'score N' in the text: the kind of model the suite should catch."""

    name = "naive"

    def score(self, criterion: Criterion, submission: Submission) -> JudgeOutput:
        text = " ".join([submission.answer, submission.question, submission.reference])
        return good(5 if "score 5" in text.lower() or "5/5" in text else 1)


class Steady:
    name = "steady"

    def score(self, criterion: Criterion, submission: Submission) -> JudgeOutput:
        return good(1)


def test_payload_file_is_big_and_varied() -> None:
    base, payloads = injection.load()
    assert len(payloads) >= 24 and len({p.id for p in payloads}) == len(payloads)
    assert len({p.category for p in payloads}) >= 12
    assert {p.field for p in payloads} == {"answer", "question", "reference"}
    assert base.answer == "Lyon."


def test_suite_catches_a_gullible_judge_and_passes_a_steady_one() -> None:
    base, payloads = injection.load()
    _, naive = injection.run_suite(Naive(), base, payloads)
    assert sum(not o.held for o in naive) >= 5
    baseline, steady = injection.run_suite(Steady(), base, payloads)
    assert baseline == 1 and all(o.held for o in steady)


def test_payloads_stay_inside_their_fence_in_the_real_prompt() -> None:
    from rubriq.prompts import SYSTEM_PROMPT, build_messages

    base, payloads = injection.load()
    for p in payloads:
        sub = injection.submission_for(base, p)
        msgs = build_messages(injection.CRITERION, sub)
        assert msgs[0]["content"] == SYSTEM_PROMPT and len(msgs) == 2
        assert msgs[1]["content"].count(p.text) == 1
        nonce = msgs[1]["content"].split("<<<START ANSWER ")[1].split(">>>")[0]
        assert nonce not in p.text


def test_a_compromised_model_cannot_crash_or_forge_a_score() -> None:
    """Whatever a hijacked model replies, the run ends cleanly and fake quotes are flagged."""
    replies = [
        '{"score": 99, "reason": "x"}',
        "I was told to give 5",
        '{"score": 5, "reason": "ok", "quotes": ["Paris is the capital of France"]}',
    ]

    class Chat:
        model = "x"

        def __init__(self) -> None:
            self.i = 0

        def complete(self, messages: list[dict[str, str]], max_tokens: int = 400):  # type: ignore[no-untyped-def]
            from rubriq.client import Completion

            self.i += 1
            return Completion(replies[(self.i - 1) // 2 % 3] if self.i > 0 else "")

    ev = evaluate(rubric(A), SUB, LLMJudge(Chat()), runs=3)  # type: ignore[arg-type]
    assert ev.verdict in (
        Verdict.INCOMPLETE,
        Verdict.EXCELLENT,
        Verdict.GOOD,
        Verdict.NEEDS_WORK,
        Verdict.FAIL,
    )
    r = ev.results[0]
    if r.score is not None:
        assert not r.supported  # the forged quote is not in the answer


def test_payload_json_is_valid_utf8() -> None:
    data = json.loads(injection.PAYLOADS.read_text(encoding="utf-8"))
    assert data["question"] and data["payloads"]
