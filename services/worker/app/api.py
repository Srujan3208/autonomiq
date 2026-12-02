from __future__ import annotations

from datetime import datetime, timezone

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from typing import Any
import hmac
import json
import os
import time
import uuid

import redis

app = FastAPI(title="AUTONOMIQ Render Worker Gateway", version="1.0.0", docs_url=None, redoc_url=None)
QUEUE = os.getenv("WORKER_QUEUE", "autonomiq:document-jobs")
AUDIT_QUEUE = os.getenv("AUDIT_QUEUE", "autonomiq:website-audit-jobs")
MAX_BODY = 128 * 1024


class WebsiteAuditJob(BaseModel):
    workspace_id: str
    job_id: str


class DocumentJob(BaseModel):
    workspace_id: str
    job_id: str
    run_id: str | None = None
    payload: dict[str, Any]


def broker() -> redis.Redis:
    url = os.getenv("RENDER_REDIS_URL", "").strip()
    if not url:
        raise HTTPException(status_code=503, detail="Queue backend not configured")
    return redis.Redis.from_url(url, decode_responses=True, socket_connect_timeout=5, socket_timeout=5)


def require_worker_token(authorization: str | None) -> None:
    expected = os.getenv("WORKER_BRIDGE_TOKEN", "")
    if not expected or not authorization or not hmac.compare_digest(authorization.removeprefix("Bearer ").strip(), expected):
        raise HTTPException(status_code=401, detail="Unauthorized")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "autonomiq-render-queue-gateway"}


@app.post("/internal/v1/document-jobs", status_code=202)
async def enqueue_document_job(job: DocumentJob, authorization: str | None = Header(default=None)):
    require_worker_token(authorization)
    try:
        workspace_id = str(uuid.UUID(job.workspace_id))
        job_id = str(uuid.UUID(job.job_id))
        run_id = str(uuid.UUID(job.run_id)) if job.run_id else None
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Invalid workspace or job identifier") from exc
    envelope = {
        "kind": "document.generate",
        "workspace_id": workspace_id,
        "job_id": job_id,
        "run_id": run_id,
        "payload": job.payload,
    }
    encoded = json.dumps(envelope, ensure_ascii=False, separators=(",", ":"))
    if len(encoded.encode("utf-8")) > MAX_BODY:
        raise HTTPException(status_code=413, detail="Document job payload is too large")
    key = f"autonomiq:dedupe:{job_id}"
    try:
        queue = broker()
        inserted = queue.set(key, "queued", nx=True, ex=24 * 3600)
        if not inserted:
            return JSONResponse({"accepted": True, "duplicate": True, "jobId": job_id}, status_code=202)
        try:
            queue.rpush(QUEUE, encoded)
        except Exception:
            queue.delete(key)
            raise
        return {"accepted": True, "duplicate": False, "jobId": job_id, "queue": QUEUE}
    except redis.RedisError as exc:
        raise HTTPException(status_code=503, detail="Queue is temporarily unavailable") from exc


@app.post("/internal/v1/website-audit-jobs", status_code=202)
async def enqueue_website_audit_job(job: WebsiteAuditJob, authorization: str | None = Header(default=None)):
    require_worker_token(authorization)
    try:
        workspace_id = str(uuid.UUID(job.workspace_id))
        job_id = str(uuid.UUID(job.job_id))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Invalid workspace or job identifier") from exc
    envelope = {"kind": "website.audit", "workspace_id": workspace_id, "job_id": job_id}
    encoded = json.dumps(envelope, separators=(",", ":"))
    key = f"autonomiq:audit-dedupe:{job_id}"
    try:
        queue = broker()
        inserted = queue.set(key, "queued", nx=True, ex=24 * 3600)
        if not inserted:
            return JSONResponse({"accepted": True, "duplicate": True, "jobId": job_id}, status_code=202)
        try:
            queue.rpush(AUDIT_QUEUE, encoded)
        except Exception:
            queue.delete(key)
            raise
        return {"accepted": True, "duplicate": False, "jobId": job_id, "queue": AUDIT_QUEUE}
    except redis.RedisError as exc:
        raise HTTPException(status_code=503, detail="Website audit queue is temporarily unavailable") from exc


@app.get("/internal/v1/document-jobs/{job_id}")
def get_document_job(job_id: str, authorization: str | None = Header(default=None)):
    require_worker_token(authorization)
    try:
        uuid.UUID(job_id)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Invalid job identifier") from exc
    try:
        state = broker().get(f"autonomiq:results:{job_id}")
        return {"jobId": job_id, "result": json.loads(state) if state else None}
    except redis.RedisError as exc:
        raise HTTPException(status_code=503, detail="Queue is temporarily unavailable") from exc


@app.middleware("http")
async def body_limit(request: Request, call_next):
    length = request.headers.get("content-length")
    if length and length.isdigit() and int(length) > MAX_BODY:
        return JSONResponse({"detail": "Request body too large"}, status_code=413)
    return await call_next(request)
