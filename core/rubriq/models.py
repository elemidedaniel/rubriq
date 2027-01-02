"""Data models. These are the contract between the engine, the API and the web app."""

from __future__ import annotations

from enum import StrEnum
from typing import Annotated, Literal

import regex
from pydantic import BaseModel, ConfigDict, Field, model_validator


class Kind(StrEnum):
    BINARY = "binary"
    SCALE = "scale"
    RULE = "rule"


class Verdict(StrEnum):
    EXCELLENT = "Excellent"
    GOOD = "Good"
    NEEDS_WORK = "Needs work"
    FAIL = "Fail"
    NOT_SCORED = "Not scored"
    INCOMPLETE = "Incomplete"


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


# ---- rule specs (scored by code, never by an AI) ----


class WordCountRule(_Model):
    type: Literal["word_count"]
    min_words: int = Field(0, ge=0)
    max_words: int | None = Field(None, ge=1)

    @model_validator(mode="after")
    def _order(self) -> WordCountRule:
        if self.max_words is not None and self.max_words < self.min_words:
            raise ValueError("max_words must be at least min_words")
        return self


class _TermsRule(_Model):
    terms: list[Annotated[str, Field(min_length=1, max_length=100)]] = Field(
        min_length=1, max_length=50
    )


class IncludesRule(_TermsRule):
    type: Literal["includes"]
    mode: Literal["all", "any"] = "all"


class ExcludesRule(_TermsRule):
    type: Literal["excludes"]


class PatternRule(_Model):
    type: Literal["pattern"]
    pattern: str = Field(min_length=1, max_length=200)
    must_match: bool = True

    @model_validator(mode="after")
    def _compiles(self) -> PatternRule:
        try:
            regex.compile(self.pattern)
        except regex.error as e:
            raise ValueError(f"pattern is not valid: {e}") from e
        return self


class JsonRule(_Model):
    type: Literal["json"]


RuleSpec = Annotated[
    WordCountRule | IncludesRule | ExcludesRule | PatternRule | JsonRule,
    Field(discriminator="type"),
]


# ---- rubric ----


class Criterion(_Model):
    id: str = Field(min_length=1, max_length=64, pattern=r"^\S+$")
    title: str = Field(min_length=1, max_length=120)
    description: str = Field("", max_length=1000)
    kind: Kind
    weight: int = Field(1, ge=1, le=10)
    critical: bool = False
    anchors: dict[int, str] | None = None
    rule: RuleSpec | None = None

    @model_validator(mode="after")
    def _consistent(self) -> Criterion:
        if self.kind is Kind.RULE and self.rule is None:
            raise ValueError("a rule criterion needs a rule")
        if self.kind is not Kind.RULE and self.rule is not None:
            raise ValueError("only a rule criterion can have a rule")
        if self.anchors is not None:
            if self.kind is not Kind.SCALE:
                raise ValueError("anchors only apply to a 1 to 5 scale criterion")
            if not set(self.anchors) <= {1, 2, 3, 4, 5}:
                raise ValueError("anchors must be for scores 1 to 5")
        return self


class Thresholds(_Model):
    excellent: int = 85
    good: int = 70
    needs_work: int = 50

    @model_validator(mode="after")
    def _ordered(self) -> Thresholds:
        if not 0 < self.needs_work < self.good < self.excellent <= 100:
            raise ValueError("thresholds must satisfy 0 < needs_work < good < excellent <= 100")
        return self


class Rubric(_Model):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field("", max_length=2000)
    criteria: list[Criterion] = Field(min_length=1, max_length=30)
    thresholds: Thresholds = Field(default_factory=Thresholds)

    @model_validator(mode="after")
    def _unique_ids(self) -> Rubric:
        ids = [c.id for c in self.criteria]
        if len(ids) != len(set(ids)):
            raise ValueError("criterion ids must be unique")
        return self


class Submission(_Model):
    question: str = Field("", max_length=20_000)
    answer: str = Field(min_length=1, max_length=50_000)
    reference: str = Field("", max_length=50_000)


# ---- results ----


class Evidence(_Model):
    quote: str
    start: int | None = None
    end: int | None = None
    verified: bool
    note: str = ""


class Override(_Model):
    """A human replaces the score. `score` None means the person marked it not applicable."""

    score: int | None
    note: str = ""


class CriterionResult(_Model):
    criterion_id: str
    score: int | None
    reason: str = ""
    evidence: list[Evidence] = Field(default_factory=list)
    source: Literal["rule", "ai", "human"] = "ai"
    runs: list[int | None] = Field(default_factory=list)
    uncertain: bool = False
    failed_runs: int = 0
    error: str | None = None
    override: Override | None = None

    @property
    def effective_score(self) -> int | None:
        return self.override.score if self.override is not None else self.score

    @property
    def supported(self) -> bool:
        """Rule results are exact. An AI result needs at least one quote verified in the answer,
        except a 0 (the thing is missing, so there is nothing to quote) or not applicable."""
        if self.source == "rule" or self.score in (None, 0):
            return True
        return any(e.verified for e in self.evidence)


class Meta(_Model):
    judge: str
    model: str = ""
    runs: int = 0
    requested_runs: int = 0
    calls: int = 0
    failed_calls: int = 0
    prompt_tokens: int = 0
    completion_tokens: int = 0
    elapsed_ms: int = 0


class Agreement(_Model):
    """How often a person kept the AI's score, over the criteria the person reviewed."""

    reviewed: int = 0
    agreed: int = 0
    share: float | None = None  # None until something has been reviewed


class Evaluation(_Model):
    rubric_name: str
    overall: float | None
    overall_display: float | None
    verdict: Verdict
    capped: bool
    cap_causes: list[str] = Field(default_factory=list)
    low_confidence: bool = False
    uncertain_weight_share: float = 0.0
    incomplete: bool = False
    unscored: list[str] = Field(default_factory=list)
    meta: Meta | None = None
    agreement: Agreement = Field(default_factory=Agreement)
    results: list[CriterionResult]
