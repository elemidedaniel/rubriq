from fastapi.testclient import TestClient

from rubriq import __version__
from rubriq_api.main import app


def test_health_reports_version() -> None:
    r = TestClient(app).get("/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "version": __version__}
