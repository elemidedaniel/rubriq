import json

import pytest
from pydantic import TypeAdapter

from rubriq import rules
from rubriq.models import RuleSpec
from rubriq.rules import count_words, run_rule

ADAPTER: TypeAdapter[RuleSpec] = TypeAdapter(RuleSpec)


def rule(**kw: object) -> RuleSpec:
    return ADAPTER.validate_python(kw)


@pytest.mark.parametrize(
    ("text", "n"),
    [
        ("", 0),
        ("one", 1),
        ("don't stop", 2),
        ("a 10-year-old child", 3),
        ("well — okay", 2),
        ("end.", 1),
        ("it’s fine", 2),
    ],
)
def test_count_words(text: str, n: int) -> None:
    assert count_words(text) == n


def test_word_count_limits() -> None:
    r = rule(type="word_count", min_words=3, max_words=5)
    assert not run_rule(r, "two words").passed
    assert run_rule(r, "now three words").passed
    assert run_rule(r, "one two three four five").passed
    out = run_rule(r, "one two three four five six")
    assert not out.passed and "6 words" in out.detail and "3 to 5" in out.detail


def test_word_count_detail_wording() -> None:
    assert (
        "1 word (at most 10 allowed)"
        in run_rule(rule(type="word_count", max_words=10), "hi").detail
    )
    assert "at least 2" in run_rule(rule(type="word_count", min_words=2), "hi").detail


def test_includes_all_and_any() -> None:
    answer = "Rayleigh scattering makes the sky blue."
    all_ = rule(type="includes", terms=["rayleigh", "sky"])
    assert run_rule(all_, answer).passed
    out = run_rule(rule(type="includes", terms=["rayleigh", "ocean"]), answer)
    assert not out.passed and "Missing: ocean" in out.detail
    assert [e.quote for e in out.evidence] == ["Rayleigh"]
    any_ = rule(type="includes", terms=["ocean", "sky"], mode="any")
    assert run_rule(any_, answer).passed
    assert not run_rule(rule(type="includes", terms=["ocean"], mode="any"), answer).passed


def test_excludes() -> None:
    r = rule(type="excludes", terms=["obviously", "simply"])
    assert run_rule(r, "A careful answer.").passed
    out = run_rule(r, "It is Obviously true.")
    assert not out.passed and out.evidence[0].quote == "Obviously"


def test_pattern_must_match_and_must_not_match() -> None:
    answer = "Call 0803 123 4567 today"
    assert run_rule(rule(type="pattern", pattern=r"0\d{3} \d{3} \d{4}"), answer).passed
    out = run_rule(rule(type="pattern", pattern=r"\bemail\b"), answer)
    assert not out.passed and out.evidence == []
    no = rule(type="pattern", pattern=r"\d{4}", must_match=False)
    assert not run_rule(no, answer).passed
    assert run_rule(no, "no digits here").passed


def test_pattern_with_empty_match_gives_no_evidence() -> None:
    out = run_rule(rule(type="pattern", pattern=r"x*"), "abc")
    assert out.passed and out.evidence == []


def test_catastrophic_pattern_times_out_instead_of_hanging(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(rules, "PATTERN_TIMEOUT_SECONDS", 0.05)
    out = run_rule(rule(type="pattern", pattern=r"(a|aa)+$"), "a" * 40 + "b")
    assert not out.passed and "too long" in out.detail


def test_json_rule() -> None:
    r = rule(type="json")
    assert run_rule(r, ' {"a": [1, 2]} \n').passed
    out = run_rule(r, '{"a": }')
    assert not out.passed and "Not valid JSON" in out.detail and "line 1" in out.detail
    assert not run_rule(r, "Sure! Here is the JSON: {}").passed
    json.loads("{}")  # the standard library agrees with our definition of valid
