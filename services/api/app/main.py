from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from typing import Any, Literal
from uuid import uuid4

app = FastAPI(title="AUTONOMIQ API", version="0.1.0", description="API foundation for the AUTONOMIQ workflow automation platform.")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:3000"], allow_credentials=True, allow_methods=["GET", "POST", "OPTIONS"], allow_headers=["*"])

class Node(BaseModel):
    id: str
    type: str
    name: str
    config: dict[str, Any] = Field(default_factory=dict)

class Edge(BaseModel):
    id: str
    source: str
    target: str

class WorkflowDefinition(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    nodes: list[Node] = Field(min_length=1, max_length=250)
    edges: list[Edge] = Field(default_factory=list, max_length=1000)

class RunRequest(BaseModel):
    workflow: WorkflowDefinition
    input: dict[str, Any] = Field(default_factory=dict)

@app.get("/health", tags=["system"])
def health() -> dict[str, str]:
    return {"status": "ok", "service": "autonomiq-api", "version": "0.1.0"}

@app.get("/api/v1", tags=["system"])
def api_info() -> dict[str, str]:
    return {"name": "AUTONOMIQ API", "version": "0.1.0", "status": "foundation"}

@app.post("/api/v1/workflows/validate", tags=["workflows"])
def validate_workflow(workflow: WorkflowDefinition) -> dict[str, Any]:
    node_ids = [node.id for node in workflow.nodes]
    known = set(node_ids)
    errors: list[str] = []
    if len(known) != len(node_ids):
        errors.append("Node IDs must be unique.")
    for edge in workflow.edges:
        if edge.source not in known:
            errors.append(f"Edge {edge.id} references unknown source node {edge.source}.")
        if edge.target not in known:
            errors.append(f"Edge {edge.id} references unknown target node {edge.target}.")
        if edge.source == edge.target:
            errors.append(f"Edge {edge.id} cannot connect a node to itself.")
    return {"valid": not errors, "errors": errors, "node_count": len(workflow.nodes), "edge_count": len(workflow.edges)}

@app.post("/api/v1/runs", tags=["executions"])
def create_run(request: RunRequest) -> dict[str, Any]:
    """Create a clearly marked placeholder run; execution workers are not wired yet."""
    node_ids = {node.id for node in request.workflow.nodes}
    errors = [f"Edge {edge.id} references an unknown node." for edge in request.workflow.edges if edge.source not in node_ids or edge.target not in node_ids]
    if errors:
        return {"accepted": False, "errors": errors}
    return {"accepted": False, "run_id": str(uuid4()), "status": "not_implemented", "message": "Workflow validation passed. Execution workers are not connected in this release."}
