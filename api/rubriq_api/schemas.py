"""Request and response shapes."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from rubriq.compare import Comparison
from rubriq.models import CriterionResult, Evaluation, Kind, Meta, Rubric, Submission

MAX_CALLS = 300  # judge calls one request may cause (criteria judged x runs x answers)


def _check_calls(rubric: Rubric, runs: int, answers: int) -> None:
    judged = sum(1 for c in rubric.criteria if c.kind is not Kind.RULE)
    calls = judged * runs * answers
    if calls > MAX_CALLS:
        raise ValueError(
            f"this would make {calls} judge calls; the limit is {MAX_CALLS}."
            " Use fewer runs, criteria or answers."
        )


class _Req(BaseModel):
    model_config = ConfigDict(extra="forbid")


class JudgeSpec(_Req):
    provider: Literal["groq", "openai-compatible", "mock"]
    model: str | None = Field(None, max_length=100)
    base_url: str | None = Field(None, max_length=300)


class ScoreRequest(_Req):
    rubric: Rubric
    submission: Submission
    runs: int = Field(3, ge=1, le=5)
    judge: JudgeSpec

    @model_validator(mode="after")
    def _within_call_limit(self) -> ScoreRequest:
        _check_calls(self.rubric, self.runs, 1)
        return self


class AnswerIn(_Req):
    label: str = Field(min_length=1, max_length=40)
    answer: str = Field(min_length=1, max_length=50_000)


class CompareRequest(_Req):
    rubric: Rubric
    question: str = Field("", max_length=20_000)
    reference: str = Field("", max_length=50_000)
    answers: list[AnswerIn] = Field(min_length=2, max_length=4)
    runs: int = Field(3, ge=1, le=5)
    judge: JudgeSpec

    @model_validator(mode="after")
    def _labels_unique(self) -> CompareRequest:
        labels = [a.label for a in self.answers]
        if len(labels) != len(set(labels)):
            raise ValueError("answer labels must be unique")
        _check_calls(self.rubric, self.runs, len(self.answers))
        return self


class RescoreRequest(_Req):
    """Recalculate a finished result, for example after a person changed some scores."""

    rubric: Rubric
    results: list[CriterionResult] = Field(max_length=30)
    meta: Meta | None = None


class LabelledEvaluation(BaseModel):
    label: str
    evaluation: Evaluation


class CompareResponse(BaseModel):
    comparison: Comparison
    evaluations: list[LabelledEvaluation]


class ProviderInfo(BaseModel):
    id: str
    label: str
    needs_key: bool
    default_model: str | None
    available: bool
    note: str = ""


class Limits(BaseModel):
    max_runs: int
    max_criteria: int
    max_answer_chars: int
    compare_answers: tuple[int, int]
    max_body_kb: int
    max_calls: int


class ProvidersResponse(BaseModel):
    providers: list[ProviderInfo]
    limits: Limits
