from fastapi.testclient import TestClient
from app.api import app

client = TestClient(app)


def test_health_endpoint():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_enqueue_requires_internal_bearer():
    response = client.post("/internal/v1/document-jobs", json={
        "workspace_id": "00000000-0000-0000-0000-000000000001",
        "job_id": "00000000-0000-0000-0000-000000000002",
        "payload": {"format": "pdf", "title": "test"}
    })
    assert response.status_code == 401


def test_enqueue_rejects_invalid_uuid(monkeypatch):
    monkeypatch.setenv("WORKER_BRIDGE_TOKEN", "test-secret")
    response = client.post("/internal/v1/document-jobs", headers={"Authorization": "Bearer test-secret"}, json={
        "workspace_id": "not-a-uuid",
        "job_id": "00000000-0000-0000-0000-000000000002",
        "payload": {"format": "pdf", "title": "test"}
    })
    assert response.status_code == 422
