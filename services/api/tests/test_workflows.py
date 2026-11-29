from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_health_endpoint():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_workflow_validation_accepts_valid_graph():
    payload = {
        "name": "Lead intake",
        "nodes": [{"id": "start", "type": "trigger", "name": "Webhook"}, {"id": "finish", "type": "action", "name": "Create contact"}],
        "edges": [{"id": "edge-1", "source": "start", "target": "finish"}],
    }
    response = client.post("/api/v1/workflows/validate", json=payload)
    assert response.status_code == 200
    assert response.json()["valid"] is True


def test_workflow_validation_rejects_unknown_edge_target():
    payload = {
        "name": "Broken graph",
        "nodes": [{"id": "start", "type": "trigger", "name": "Webhook"}],
        "edges": [{"id": "edge-1", "source": "start", "target": "missing"}],
    }
    response = client.post("/api/v1/workflows/validate", json=payload)
    assert response.status_code == 200
    assert response.json()["valid"] is False
