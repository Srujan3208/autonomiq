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
AUDIT_QUEUE = os.getenv("AUDIT_QUEUE", "autonomiq:website-audit-jobs")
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



def process_website_audit(client: Client, job: dict[str, Any]) -> dict[str, Any]:
    from .website_audit import run_website_audit
    workspace_id = str(uuid.UUID(str(job.get("workspace_id", ""))))
    job_id = str(uuid.UUID(str(job.get("job_id", ""))))
    rows = client.table("website_audit_jobs").select("*").eq("id", job_id).eq("workspace_id", workspace_id).limit(1).execute().data or []
    if not rows:
        raise ValueError("Website audit job was not found in its workspace")
    row = rows[0]
    if row.get("status") in {"completed", "cancelled"}:
        return {"status": row.get("status"), "jobId": job_id}
    now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    client.table("website_audit_jobs").update({
        "status": "running", "stage": "launching_browser", "progress": 5,
        "started_at": row.get("started_at") or now, "updated_at": now
    }).eq("id", job_id).eq("workspace_id", workspace_id).execute()
    try:
        report, pdf, screenshots = run_website_audit(row["target_url"], row.get("options") or {})
        user_id = str(uuid.UUID(str(row["user_id"])))
        base = f"{workspace_id}/audits/{user_id}/{job_id}"
        storage = client.storage.from_("autonomiq-artifacts")
        report_path = f"{base}/website-audit-report.pdf"
        storage.upload(report_path, pdf, {"content-type": "application/pdf", "upsert": "false"})
        screenshot_paths = {}
        for name, content in screenshots.items():
            path = f"{base}/screenshots/{name}"
            storage.upload(path, content, {"content-type": "image/png", "upsert": "false"})
            screenshot_paths[name] = path
        report["screenshots"] = screenshot_paths
        finished = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        client.table("website_audit_jobs").update({
            "status": "completed", "stage": "completed", "progress": 100,
            "result": report, "report_path": report_path,
            "report_file_name": "autonomiq-website-audit.pdf",
            "finished_at": finished, "updated_at": finished, "error": None
        }).eq("id", job_id).eq("workspace_id", workspace_id).execute()
        return {"status": "completed", "jobId": job_id, "score": report["score"], "pagesTested": report["pagesTested"]}
    except Exception as exc:
        finished = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        client.table("website_audit_jobs").update({
            "status": "failed", "stage": "failed", "progress": 100,
            "error": {"code": "WEBSITE_AUDIT_FAILED", "message": str(exc)[:700]},
            "finished_at": finished, "updated_at": finished
        }).eq("id", job_id).eq("workspace_id", workspace_id).execute()
        raise


def main() -> None:
    supabase = create_client(required("SUPABASE_URL"), required("SUPABASE_SERVICE_ROLE_KEY"))
    broker = redis.Redis.from_url(required("RENDER_REDIS_URL"), decode_responses=False, socket_connect_timeout=10, socket_timeout=35, health_check_interval=30)
    broker.ping()
    log.info("ready queues=%s,%s", QUEUE, AUDIT_QUEUE)
    while not STOP:
        try:
            message = broker.blpop([QUEUE, AUDIT_QUEUE], timeout=5)
            if not message:
                continue
            _, raw = message
            job: dict[str, Any] = {}
            try:
                if len(raw) > 128 * 1024:
                    raise ValueError("Job payload exceeds maximum size")
                job = json.loads(raw.decode("utf-8"))
                if not isinstance(job, dict):
                    raise ValueError("Queue message must be a JSON object")
                kind = job.get("kind")
                if kind == "document.generate":
                    result = process(supabase, job)
                    run_id = str(job.get("run_id", ""))
                    if run_id:
                        broker.setex(f"autonomiq:results:{run_id}", 86400, json.dumps({"status":"succeeded","result":result}))
                    log.info("completed document job_id=%s artifact_id=%s", job.get("job_id"), result["id"])
                elif kind == "website.audit":
                    result = process_website_audit(supabase, job)
                    log.info("completed website audit job_id=%s result=%s", job.get("job_id"), result)
                else:
                    raise ValueError("Unsupported queue job type")
            except Exception as exc:
                log.exception("worker job failed")
                if job.get("kind") == "document.generate":
                    job_id, workspace_id = str(job.get("job_id", "")), str(job.get("workspace_id", ""))
                    if job_id and workspace_id:
                        try:
                            supabase.table("workflow_jobs").update({"status":"failed","error":{"code":"DOCUMENT_WORKER_FAILED","message":str(exc)[:500]},"finished_at":time.strftime("%Y-%m-%dT%H:%M:%SZ",time.gmtime()),"updated_at":time.strftime("%Y-%m-%dT%H:%M:%SZ",time.gmtime())}).eq("id",job_id).eq("workspace_id",workspace_id).execute()
                        except Exception:
                            log.exception("could not persist document failure state")
        except redis.RedisError:
            log.exception("queue unavailable")
            time.sleep(3)
    broker.close()
    log.info("stopped")


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    main()
