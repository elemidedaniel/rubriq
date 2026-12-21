"""Phase 5: agreement between a person and the AI, and the stateless rescore call."""

import pytest
from fastapi.testclient import TestClient

from rubriq.models import Criterion, CriterionResult, Kind, Override, Rubric, Verdict
from rubriq.scoring import score_evaluation
from rubriq_api.main import create_app
from rubriq_api.settings import Settings


def rubric() -> Rubric:
    return Rubric(
        name="r",
        criteria=[
            Criterion(id="a", title="A", kind=Kind.SCALE, weight=2),
            Criterion(id="b", title="B", kind=Kind.BINARY, weight=1),
            Criterion(id="c", title="C", kind=Kind.SCALE, weight=1),
        ],
    )


def res(cid: str, score: int | None, **kw: object) -> CriterionResult:
    return CriterionResult(criterion_id=cid, score=score, **kw)  # type: ignore[arg-type]


def test_no_review_means_no_agreement_figure() -> None:
    ev = score_evaluation(rubric(), [res("a", 4), res("b", 1), res("c", 3)])
    assert ev.agreement.reviewed == 0
    assert ev.agreement.agreed == 0
    assert ev.agreement.share is None


def test_scale_within_one_point_counts_as_agreement() -> None:
    results = [
        res("a", 4, override=Override(score=5)),  # within 1: agrees
        res("b", 1, override=Override(score=1)),  # same: agrees
        res("c", 2, override=Override(score=5)),  # 3 apart: disagrees
    ]
    ev = score_evaluation(rubric(), results)
    assert (ev.agreement.reviewed, ev.agreement.agreed) == (3, 2)
    assert ev.agreement.share == pytest.approx(2 / 3)


def test_binary_needs_an_exact_match() -> None:
    ev = score_evaluation(
        rubric(),
        [res("a", 3), res("b", 1, override=Override(score=0)), res("c", 3)],
    )
    assert (ev.agreement.reviewed, ev.agreement.agreed) == (1, 0)
    assert ev.agreement.share == 0.0


def test_not_applicable_kept_agrees_and_unscored_override_cannot() -> None:
    results = [
        res("a", None, override=Override(score=None)),  # AI said n/a, person kept it
        res("b", None, error="bad reply", override=Override(score=1)),  # AI never scored
        res("c", 3),
    ]
    ev = score_evaluation(rubric(), results)
    assert (ev.agreement.reviewed, ev.agreement.agreed) == (2, 1)
    assert ev.unscored == []  # the override rescued the unscored criterion


def test_override_changes_the_overall_and_undo_restores_it() -> None:
    base = [res("a", 5), res("b", 1), res("c", 5)]
    before = score_evaluation(rubric(), base)
    changed = score_evaluation(rubric(), [res("a", 5, override=Override(score=1)), *base[1:]])
    assert changed.overall is not None and before.overall is not None
    assert changed.overall < before.overall
    assert changed.results[0].score == 5  # the AI score is kept
    undone = score_evaluation(rubric(), base)
    assert undone.overall == before.overall


@pytest.fixture
def client() -> TestClient:
    return TestClient(create_app(Settings(rate_limit_per_min=0)))


def body(results: list[dict[str, object]]) -> dict[str, object]:
    return {"rubric": rubric().model_dump(mode="json"), "results": results}


def test_rescore_applies_an_override(client: TestClient) -> None:
    results = [
        {"criterion_id": "a", "score": 5},
        {"criterion_id": "b", "score": 1},
        {"criterion_id": "c", "score": 5, "override": {"score": 1, "note": "wrong"}},
    ]
    r = client.post("/v1/rescore", json=body(results))
    assert r.status_code == 200
    data = r.json()
    assert data["overall"] == pytest.approx(75.0)
    assert data["verdict"] == Verdict.GOOD
    assert data["agreement"] == {"reviewed": 1, "agreed": 0, "share": 0.0}
    assert data["meta"] is None


def test_rescore_passes_meta_through(client: TestClient) -> None:
    payload = body([{"criterion_id": c, "score": 1 if c == "b" else 3} for c in "abc"])
    payload["meta"] = {"judge": "groq", "model": "m", "runs": 3, "calls": 9}
    assert client.post("/v1/rescore", json=payload).json()["meta"]["judge"] == "groq"


def test_rescore_rejects_results_that_do_not_match(client: TestClient) -> None:
    r = client.post("/v1/rescore", json=body([{"criterion_id": "a", "score": 3}]))
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "invalid_request"


def test_rescore_rejects_a_score_that_is_not_valid_for_the_kind(client: TestClient) -> None:
    results = [{"criterion_id": c, "score": 5} for c in "abc"]  # 5 is not a yes/no score
    r = client.post("/v1/rescore", json=body(results))
    assert r.status_code == 422
