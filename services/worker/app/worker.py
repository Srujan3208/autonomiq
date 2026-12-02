from __future__ import annotations

import json
import os
import signal
import time
import uuid
import logging
from typing import Any

import redis
from supabase import Client, create_client

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO").upper(), format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("autonomiq.worker")

QUEUE_NAME = os.getenv("WORKER_QUEUE", "autonomiq:document-jobs")
STOP = False


def _stop(_sig: int, _frame: Any) -> None:
    global STOP
    STOP = True
    log.info("Shutdown requested; draining current job")


def _required(name: str) -> str:
    value = os.getenv(name, "").strip()
    if not value:
        raise RuntimeError(f"Missing required environment variable: {name}")
    return value


def _run_document(client: Client, job: dict[str, Any]) -> dict[str, Any]:
    from .document_engine import generate_document

    workspace_id = str(job.get("workspace_id", ""))
    job_id = str(job.get("job_id", ""))
    payload = job.get("payload")
    if not workspace_id or not job_id or not isinstance(payload, dict):
        raise ValueError("Job requires workspace_id, job_id and payload")
    uuid.UUID(workspace_id)
    artifact_bytes, mime_type, extension = generate_document(payload)
    if not artifact_bytes or len(artifact_bytes) > 40 * 1024 * 1024:
        raise ValueError("Generated artifact is empty or too large")

    artifact_id = str(uuid.uuid4())
    title = str(payload.get("fileName") or payload.get("title") or "document")[:80]
    safe_name = "".join(c if c.isalnum() or c in "-_ " else "_" for c in title).strip().replace(" ", "-") or "document"
    path = f"{workspace_id}/artifacts/{artifact_id}/{safe_name}{extension}"
    upload = client.storage.from_("autonomiq-artifacts").upload(path, artifact_bytes, {"content-type": mime_type, "upsert": "false"})
    if not upload:
        raise RuntimeError("Artifact storage upload failed")

    artifact = {
        "id": artifact_id, "bucket": "autonomiq-artifacts", "path": path,
        "fileName": safe_name + extension, "mimeType": mime_type,
        "size": len(artifact_bytes), "createdAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    update = client.table("workflow_jobs").update({
        "status": "completed", "result": {"artifact": artifact},
        "finished_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }).eq("id", job_id).eq("workspace_id", workspace_id).execute()
    if not update:
        raise RuntimeError("Could not persist successful workflow job result")
    return artifact


def _mark_failed(client: Client, job: dict[str, Any], exc: Exception) -> None:
    job_id, workspace_id = str(job.get("job_id", "")), str(job.get("workspace_id", ""))
    if not job_id or not workspace_id:
        return
    client.table("workflow_jobs").update({
        "status": "failed",
        "error": {"code": "DOCUMENT_WORKER_FAILED", "message": str(exc)[:500]},
        "finished_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }).eq("id", job_id).eq("workspace_id", workspace_id).execute()


def _claim_atomic(broker: redis.Redis, raw: bytes) -> dict[str, Any]:
    if len(raw) > 128 * 1024:
        raise ValueError("Queue message too large")
    job = json.loads(raw.decode("utf-8"))
    if not isinstance(job, dict) or job.get("kind") != "document.generate":
        raise ValueError("Unsupported queue job type")
    # The producer must never publish credentials or tenant secrets in a queue payload.
    return job


def _process(client: Client, broker: redis.Redis, job: dict[str, Any]) -> dict[str, Any]:
    kind = job.get("kind")
    if kind != "document.generate":
        raise ValueError("Unsupported job kind")
    result = _run_document(client, job)
    run_id = str(job.get("run_id", ""))
    if run_id:
        broker.setex(f"autonomiq:results:{run_id}", 86400, json.dumps({"status": "succeeded", "result": result}))
    return result

def main() -> None:
    client = create_client(_required("SUPABASE_URL"), _required("SUPABASE_SERVICE_ROLE_KEY"))
    broker = redis.Redis.from_url(_required("RENDER_REDIS_URL"), decode_responses=False, socket_connect_timeout=10, socket_timeout=35, health_check_interval=30)
    broker.ping()
    log.info("worker_ready queue=%s", QUEUE_NAME)
    while not STOP:
        try:
            item = broker.blpop(QUEUE_NAME, timeout=5)
            if item is None:
                continue
            _, raw = item
            job: dict[str, Any] = {}
            try:
                if len(raw) > 128 * 1024:
                    raise ValueError("Queue message too large")
                job = json.loads(raw.decode("utf-8"))
                if not isinstance(job, dict) or job.get("kind") != "document.generate":
                    raise ValueError("Unsupported queue job type")
                result = _process(client, broker, job)
                log.info("document_job_completed job_id=%s artifact_id=%s", job.get("job_id"), result["id"])
            except Exception as exc:
                log.exception("document_job_failed")
                try:
                    if not job and len(raw) <= 128 * 1024:
                        job = json.loads(raw.decode("utf-8"))
                    _mark_failed(client, job, exc)
                except Exception:
                    log.exception("failed_to_persist_job_failure")
        except redis.RedisError:
            log.exception("queue_unavailable")
            time.sleep(3)
    broker.close()
    log.info("worker_stopped")


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, _stop)
    signal.signal(signal.SIGINT, _stop)
    main()
