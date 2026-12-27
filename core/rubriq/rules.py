"""Rule criteria. Pure code: the same answer always gets the same result."""

from __future__ import annotations

import json
from dataclasses import dataclass, field

import regex

from .evidence import find_span
from .models import (
    Evidence,
    ExcludesRule,
    IncludesRule,
    JsonRule,
    PatternRule,
    RuleSpec,
    WordCountRule,
)

WORD = regex.compile(r"[\w](?:[\w'’\-]*[\w])?")
PATTERN_TIMEOUT_SECONDS = 1.0


@dataclass(frozen=True)
class RuleOutcome:
    passed: bool
    detail: str
    evidence: list[Evidence] = field(default_factory=list)


def count_words(text: str) -> int:
    return len(WORD.findall(text))


def _spans(answer: str, terms: list[str]) -> tuple[list[Evidence], list[str]]:
    found: list[Evidence] = []
    missing: list[str] = []
    for term in terms:
        span = find_span(answer, term)
        if span is None:
            missing.append(term)
        else:
            found.append(
                Evidence(quote=answer[span[0] : span[1]], start=span[0], end=span[1], verified=True)
            )
    return found, missing


def _word_count(rule: WordCountRule, answer: str) -> RuleOutcome:
    n = count_words(answer)
    if rule.max_words is None:
        limit = f"at least {rule.min_words}"
    elif rule.min_words == 0:
        limit = f"at most {rule.max_words}"
    else:
        limit = f"{rule.min_words} to {rule.max_words}"
    ok = n >= rule.min_words and (rule.max_words is None or n <= rule.max_words)
    return RuleOutcome(ok, f"{n} word{'' if n == 1 else 's'} ({limit} allowed).")


def _includes(rule: IncludesRule, answer: str) -> RuleOutcome:
    found, missing = _spans(answer, rule.terms)
    ok = not missing if rule.mode == "all" else bool(found)
    wanted = "all of" if rule.mode == "all" else "any of"
    detail = f"Needs {wanted}: {', '.join(rule.terms)}."
    if missing:
        detail += f" Missing: {', '.join(missing)}."
    return RuleOutcome(ok, detail, found)


def _excludes(rule: ExcludesRule, answer: str) -> RuleOutcome:
    found, _ = _spans(answer, rule.terms)
    if found:
        names = ", ".join(e.quote for e in found)
        return RuleOutcome(False, f"Contains terms that must not appear: {names}.", found)
    return RuleOutcome(True, "None of the forbidden terms appear.")


def _pattern(rule: PatternRule, answer: str) -> RuleOutcome:
    try:
        match = regex.search(rule.pattern, answer, timeout=PATTERN_TIMEOUT_SECONDS)
    except TimeoutError:
        return RuleOutcome(
            False, "The pattern took too long to check, so it is counted as not matching."
        )
    ev = (
        [Evidence(quote=match.group(0), start=match.start(), end=match.end(), verified=True)]
        if match and match.group(0)
        else []
    )
    if rule.must_match:
        return RuleOutcome(bool(match), "Pattern found." if match else "Pattern not found.", ev)
    return RuleOutcome(
        not match,
        "Pattern not found, as required."
        if not match
        else "Pattern found, but it must not appear.",
        ev,
    )


def _json(_rule: JsonRule, answer: str) -> RuleOutcome:
    try:
        json.loads(answer.strip())
    except json.JSONDecodeError as e:
        return RuleOutcome(False, f"Not valid JSON: {e.msg} at line {e.lineno}, column {e.colno}.")
    except RecursionError:
        return RuleOutcome(False, "Not checked: the JSON is nested too deeply to read.")
    return RuleOutcome(True, "Valid JSON.")


def run_rule(rule: RuleSpec, answer: str) -> RuleOutcome:
    if isinstance(rule, WordCountRule):
        return _word_count(rule, answer)
    if isinstance(rule, IncludesRule):
        return _includes(rule, answer)
    if isinstance(rule, ExcludesRule):
        return _excludes(rule, answer)
    if isinstance(rule, PatternRule):
        return _pattern(rule, answer)
    return _json(rule, answer)
