import json
import logging
import os
import signal
import time
import uuid
from typing import Any

import redis
from supabase import Client, create_client

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO").upper(), format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("autonomiq.document-worker")
QUEUE = os.getenv("WORKER_QUEUE", "autonomiq:document-jobs")
STOP = False


def stop(_sig: int, _frame: Any) -> None:
    global STOP
    STOP = True
    log.info("shutdown requested")


def required(name: str) -> str:
    value = os.getenv(name, "").strip()
    if not value:
        raise RuntimeError(f"Missing environment variable: {name}")
    return value


def process(client: Client, job: dict[str, Any]) -> dict[str, Any]:
    from .document_engine import generate_document
    workspace_id = str(job.get("workspace_id", ""))
    job_id = str(job.get("job_id", ""))
    if not workspace_id or not job_id or not isinstance(job.get("payload"), dict):
        raise ValueError("Queue message requires workspace_id, job_id and payload")
    uuid.UUID(workspace_id)
    raw, mime, extension = generate_document(job["payload"])
    if len(raw) > 40 * 1024 * 1024:
        raise ValueError("Generated file exceeds 40 MiB")
    artifact_id = str(uuid.uuid4())
    name = str(job["payload"].get("fileName") or job["payload"].get("title") or "document")[:80]
    safe = "".join(c if c.isalnum() or c in "-_ " else "_" for c in name).strip().replace(" ", "-") or "document"
    path = f"{workspace_id}/artifacts/{artifact_id}/{safe}{extension}"
    upload = client.storage.from_("autonomiq-artifacts").upload(path, raw, {"content-type": mime, "upsert": "false"})
    if not upload:
        raise RuntimeError("Artifact upload failed")
    artifact = {"id": artifact_id, "bucket": "autonomiq-artifacts", "path": path, "fileName": safe + extension, "mimeType": mime, "size": len(raw), "createdAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
    client.table("workflow_jobs").update({"status":"completed","result":{"artifact":artifact},"finished_at":time.strftime("%Y-%m-%dT%H:%M:%SZ",time.gmtime()),"updated_at":time.strftime("%Y-%m-%dT%H:%M:%SZ",time.gmtime())}).eq("id",job_id).eq("workspace_id",workspace_id).execute()
    return artifact


def main() -> None:
    supabase = create_client(required("SUPABASE_URL"), required("SUPABASE_SERVICE_ROLE_KEY"))
    broker = redis.Redis.from_url(required("RENDER_REDIS_URL"), decode_responses=False, socket_connect_timeout=10, socket_timeout=35, health_check_interval=30)
    broker.ping()
    log.info("ready queue=%s", QUEUE)
    while not STOP:
        try:
            message = broker.blpop(QUEUE, timeout=5)
            if not message:
                continue
            _, raw = message
            job: dict[str, Any] = {}
            try:
                if len(raw) > 128 * 1024:
                    raise ValueError("Job payload exceeds maximum size")
                job = json.loads(raw.decode("utf-8"))
                if not isinstance(job, dict) or job.get("kind") != "document.generate":
                    raise ValueError("Unsupported queue job type")
                result = process(supabase, job)
                run_id = str(job.get("run_id", ""))
                if run_id:
                    broker.setex(f"autonomiq:results:{run_id}", 86400, json.dumps({"status":"succeeded","result":result}))
                log.info("completed job_id=%s artifact_id=%s", job.get("job_id"), result["id"])
            except Exception as exc:
                log.exception("document job failed")
                job_id, workspace_id = str(job.get("job_id", "")), str(job.get("workspace_id", ""))
                if job_id and workspace_id:
                    try:
                        supabase.table("workflow_jobs").update({"status":"failed","error":{"code":"DOCUMENT_WORKER_FAILED","message":str(exc)[:500]},"finished_at":time.strftime("%Y-%m-%dT%H:%M:%SZ",time.gmtime()),"updated_at":time.strftime("%Y-%m-%dT%H:%M:%SZ",time.gmtime())}).eq("id",job_id).eq("workspace_id",workspace_id).execute()
                    except Exception:
                        log.exception("could not persist failure state")
        except redis.RedisError:
            log.exception("queue unavailable")
            time.sleep(3)
    broker.close()
    log.info("stopped")


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    main()
