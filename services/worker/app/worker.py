import json
import logging
import os
import signal
import time
import uuid
from urllib.parse import urlsplit, urlunsplit
from datetime import datetime, timezone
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



def process_website_audit(client: Client, row: dict[str, Any]) -> dict[str, Any]:
    from .website_audit import run_website_audit
    from .report_builder import build_audit_pdf, build_performance_pdf, build_usage_guide_pdf
    from .website_audit_agent import analyze_website_audit, build_control_planner
    workspace_id = str(uuid.UUID(str(row["workspace_id"])))
    job_id = str(uuid.UUID(str(row["id"])))
    auth_session_id = row.get("auth_session_id")
    auth_credentials = None
    try:
        user_id = str(uuid.UUID(str(row["user_id"])))
        auth_expiry = row.get("auth_session_expires_at")
        if auth_session_id and auth_expiry:
            expiry = datetime.fromisoformat(str(auth_expiry).replace("Z", "+00:00"))
            if expiry.tzinfo is None:
                expiry = expiry.replace(tzinfo=timezone.utc)
            if expiry <= datetime.now(timezone.utc):
                client.rpc("delete_website_audit_auth_session", {"p_job_id": job_id}).execute()
                finished = datetime.now(timezone.utc).isoformat()
                client.table("website_audit_jobs").update({
                    "status": "awaiting_credentials", "stage": "awaiting_credentials",
                    "progress": 20, "attempt_count": 0, "lease_expires_at": None,
                    "error": {"code": "AUTH_SESSION_EXPIRED", "message": "The secure login handoff expired. Please enter your website credentials again."},
                    "updated_at": finished
                }).eq("id", job_id).eq("workspace_id", workspace_id).execute()
                return {"status": "awaiting_credentials", "jobId": job_id}
        if auth_session_id:
            secret_value = client.rpc("read_vault_secret", {"p_secret_id": auth_session_id}).execute().data
            if not isinstance(secret_value, str) or not secret_value:
                raise RuntimeError("The encrypted website login session could not be read.")
            auth_credentials = json.loads(secret_value)
            if not isinstance(auth_credentials, dict):
                raise RuntimeError("The encrypted website login session is invalid.")
        base = f"{workspace_id}/audits/{user_id}/{job_id}"
        storage = client.storage.from_("autonomiq-artifacts")
        live_screenshot_path = row.get("live_screenshot_path")
        last_progress = max(0, min(99, int(row.get("progress") or 0)))

        def progress(value: int, stage: str, detail: str | None = None,
                     screenshot: bytes | None = None, page_url: str | None = None) -> None:
            nonlocal live_screenshot_path, last_progress
            value = max(last_progress, max(0, min(99, int(value))))
            last_progress = value
            stamp = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
            event_detail = (detail or f'Browser test progress: {value}%')[:500]
            safe_page_url = None
            if page_url:
                try:
                    parsed_url = urlsplit(str(page_url))
                    safe_page_url = urlunsplit((parsed_url.scheme, parsed_url.netloc, parsed_url.path, "", ""))
                    event_detail = event_detail.replace(str(page_url), safe_page_url)
                except Exception:
                    safe_page_url = None
            event_status = (
                'warning' if 'no observable state change' in event_detail.lower() else
                'done' if event_detail.startswith(("Clicked '", "Selected '", "Loaded page ", "Browser opened ")) else
                'running'
            )
            event = {'at': stamp, 'label': stage.replace('_', ' ').title(),
                     'detail': event_detail, 'status': event_status}
            old_events = row.get('events') if isinstance(row.get('events'), list) else []
            events = (old_events + [event])[-300:]
            previous_screenshot_to_remove = None
            update_data = {
                'progress': value, 'stage': stage, 'events': events,
                'lease_expires_at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(time.time() + 1500)),
                'updated_at': stamp
            }
            if screenshot:
                new_path = f"{base}/live/{time.time_ns()}.jpg"
                try:
                    storage.upload(new_path, screenshot, {
                        "content-type": "image/jpeg", "cache-control": "0", "upsert": "true"
                    })
                    previous_screenshot_to_remove = live_screenshot_path
                    live_screenshot_path = new_path
                    update_data.update({
                        "live_screenshot_path": new_path,
                        "live_page_url": str(safe_page_url or "")[:1000],
                        "live_action": (detail or "Live browser preview")[:500],
                        "live_updated_at": datetime.now(timezone.utc).isoformat(),
                    })
                except Exception:
                    log.exception("Could not upload live browser screenshot for audit %s", job_id)
            client.table('website_audit_jobs').update(update_data).eq('id', job_id).eq('workspace_id', workspace_id).execute()
            # Publish the new signed-image path before removing the previous one so
            # the mobile UI never races a deleted screenshot while refreshing.
            if previous_screenshot_to_remove and previous_screenshot_to_remove != live_screenshot_path:
                try:
                    storage.remove([previous_screenshot_to_remove])
                except Exception:
                    log.warning("Could not remove previous live screenshot for audit %s", job_id)
            row['events'] = events
            if live_screenshot_path:
                row['live_screenshot_path'] = live_screenshot_path

        progress(8, 'launching_browser', 'Starting Chromium and preparing the real website browser session.')
        ai_planner, ai_agent_state = build_control_planner(workspace_id, user_id)
        report, pdf, screenshots = run_website_audit(
            row['target_url'], row.get('options') or {}, on_progress=progress,
            ai_planner=ai_planner, auth_credentials=auth_credentials,
        )
        if isinstance(auth_credentials, dict):
            auth_credentials.clear()
        if report.get("requiresAuthentication"):
            if auth_session_id:
                client.rpc("delete_website_audit_auth_session", {"p_job_id": job_id}).execute()
            finished = datetime.now(timezone.utc).isoformat()
            auth_message = str(report.get("authMessage") or "This website requires sign-in before its protected pages can be tested.")
            event = {"at": finished, "label": "Website sign-in required", "detail": auth_message[:300], "status": "waiting"}
            client.table("website_audit_jobs").update({
                "status": "awaiting_credentials", "stage": "awaiting_credentials",
                "progress": 20, "attempt_count": 0, "lease_expires_at": None,
                "finished_at": None, "error": {"code": "AUTH_REQUIRED", "message": auth_message[:500]},
                "events": (row.get("events") or []) + [event],
                "updated_at": finished
            }).eq("id", job_id).eq("workspace_id", workspace_id).execute()
            return {"status": "awaiting_credentials", "jobId": job_id}
        progress(90, 'analyzing_results', 'AUTONOMIQ AI QA Agent is reviewing verified browser evidence and preparing a prioritized explanation.')
        ai_analysis = analyze_website_audit(workspace_id, user_id, report)
        if ai_analysis:
            report['aiAnalysis'] = ai_analysis
            ai_agent_state['status'] = 'hybrid' if ai_agent_state.get('fallbackPages', 0) else 'active'
            ai_agent_state['provider'] = ai_analysis.get('provider') or ai_agent_state.get('provider')
            ai_agent_state['model'] = ai_analysis.get('model') or ai_agent_state.get('model')
        elif ai_agent_state.get('status') == 'waiting':
            ai_agent_state['status'] = 'unavailable'
        report['aiAgent'] = {
            'name': 'AUTONOMIQ Website QA Agent',
            'status': ai_agent_state.get('status') or 'fallback',
            'plannedPages': ai_agent_state.get('plannedPages', 0),
            'fallbackPages': ai_agent_state.get('fallbackPages', 0),
            'provider': ai_agent_state.get('provider'),
            'model': ai_agent_state.get('model'),
            'errorCode': ai_agent_state.get('errorCode'),
        }
        # Never let a high AI score hide incomplete crawl coverage or an unverified login.
        coverage = report.get("coverage") or {}
        auth_result = report.get("authentication") or {}
        score = report.get("score")
        pages = report.get("pages") or []
        login_form_detected = any(
            str(field.get("type") or "").lower() == "password"
            for page in pages
            for form in ((page.get("guide") or {}).get("forms") or [])
            for field in (form.get("fields") or [])
        )
        if isinstance(score, (int, float)):
            if not coverage.get("crawlComplete", False):
                score = min(int(score), 60)
            if login_form_detected and not auth_result.get("attempted"):
                score = min(int(score), 70)
            if auth_result.get("attempted") and not auth_result.get("verified"):
                score = min(int(score), 40)
            if int(report.get("pagesTested") or 0) == 0:
                score = 0
            report["score"] = int(score)
        limitations = list(report.get("assessmentLimitations") or [])
        if not coverage.get("crawlComplete", False):
            limitations.append("Crawl coverage is incomplete; undiscovered or unvisited destinations are not verified.")
        if login_form_detected and not auth_result.get("attempted"):
            limitations.append("A sign-in form was detected but no test credentials were supplied; protected account pages were not verified.")
        if auth_result.get("attempted") and not auth_result.get("verified"):
            limitations.append("The sign-in state was not verified; protected application functionality is not included in the passing score.")
        report["assessmentLimitations"] = list(dict.fromkeys(limitations))
        # Rebuild after the AI explanation and evidence-quality safeguards are attached.
        pdf = build_audit_pdf(report, screenshots)
        report_path = f"{base}/website-audit-report.pdf"
        storage.upload(report_path, pdf, {"content-type": "application/pdf", "upsert": "true"})
        performance_path = f"{base}/website-performance-report.pdf"
        performance_pdf = build_performance_pdf(report)
        storage.upload(performance_path, performance_pdf, {"content-type": "application/pdf", "upsert": "true"})
        guide_path = f"{base}/website-user-guide.pdf"
        guide_pdf = build_usage_guide_pdf(report, screenshots)
        storage.upload(guide_path, guide_pdf, {"content-type": "application/pdf", "upsert": "true"})
        screenshot_paths = {}
        for name, content in screenshots.items():
            path = f"{base}/screenshots/{name}"
            storage.upload(path, content, {"content-type": "image/png", "upsert": "true"})
            screenshot_paths[name] = path
        report["screenshots"] = screenshot_paths
        report["reports"] = {"audit": report_path, "performance": performance_path, "guide": guide_path}
        finished = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        client.table("website_audit_jobs").update({
            "status": "completed", "stage": "completed", "progress": 100,
            "events": (row.get("events") or []) + [{"at": finished, "label": "PDF report generated", "detail": "Screenshots and findings have been saved to private storage.", "status": "done"}],
            "result": report, "report_path": report_path,
            "report_file_name": "autonomiq-website-audit.pdf",
            "finished_at": finished, "updated_at": finished,
            "lease_expires_at": None, "error": None
        }).eq("id", job_id).eq("workspace_id", workspace_id).execute()
        if auth_session_id:
            client.rpc("delete_website_audit_auth_session", {"p_job_id": job_id}).execute()
        return {"status": "completed", "jobId": job_id, "score": report["score"], "pagesTested": report["pagesTested"]}
    except Exception as exc:
        if isinstance(auth_credentials, dict):
            auth_credentials.clear()
        finished = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        attempts = int(row.get("attempt_count") or 1)
        terminal = isinstance(exc, ValueError) or attempts >= int(row.get("max_attempts") or 2)
        if terminal and row.get("auth_session_id"):
            try:
                client.rpc("delete_website_audit_auth_session", {"p_job_id": job_id}).execute()
            except Exception:
                log.exception("Could not delete expired website audit login secret for %s", job_id)
        client.table("website_audit_jobs").update({
            "status": "failed" if terminal else "queued",
            "stage": "failed" if terminal else "retry_wait",
            "progress": 100 if terminal else 0,
            "error": {"code": "WEBSITE_AUDIT_FAILED", "message": str(exc)[:700]},
            "events": (row.get("events") or []) + [{"at": finished, "label": "Browser test error", "detail": str(exc)[:240], "status": "failed"}],
            "finished_at": finished if terminal else None,
            "next_attempt_at": None if terminal else time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + 30 * attempts)),
            "lease_expires_at": None, "updated_at": finished
        }).eq("id", job_id).eq("workspace_id", workspace_id).execute()
        raise


def claim_website_audit(client: Client) -> dict[str, Any] | None:
    response = client.rpc("claim_website_audit_job", {"p_runner_id": "github-actions"}).execute()
    rows = response.data or []
    return rows[0] if rows else None


def main() -> None:
    supabase = create_client(required("SUPABASE_URL"), required("SUPABASE_SERVICE_ROLE_KEY"))
    redis_url = os.getenv("REDIS_URL", "").strip()
    broker = None
    if redis_url:
        broker = redis.Redis.from_url(
            redis_url, decode_responses=False, socket_connect_timeout=10,
            socket_timeout=35, health_check_interval=30
        )
        broker.ping()
        log.info("Redis document queue enabled: %s", QUEUE)
    else:
        log.warning("REDIS_URL is not configured; document generation queue is disabled.")
    try:
        while not STOP:
            if broker is None:
                time.sleep(2)
                continue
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
                    if not isinstance(job, dict):
                        raise ValueError("Queue message must be a JSON object")
                    if job.get("kind") != "document.generate":
                        raise ValueError("Unsupported queue job type")
                    result = process(supabase, job)
                    run_id = str(job.get("run_id", ""))
                    if run_id:
                        broker.setex(
                            f"autonomiq:results:{run_id}", 86400,
                            json.dumps({"status": "succeeded", "result": result})
                        )
                    log.info("completed document job_id=%s artifact_id=%s", job.get("job_id"), result["id"])
                except Exception as exc:
                    log.exception("document worker job failed")
                    if job.get("kind") == "document.generate":
                        job_id = str(job.get("job_id", ""))
                        workspace_id = str(job.get("workspace_id", ""))
                        if job_id and workspace_id:
                            try:
                                supabase.table("workflow_jobs").update({
                                    "status": "failed",
                                    "error": {"code": "DOCUMENT_WORKER_FAILED", "message": str(exc)[:500]},
                                    "finished_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                                    "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                                }).eq("id", job_id).eq("workspace_id", workspace_id).execute()
                            except Exception:
                                log.exception("could not persist document failure state")
            except redis.RedisError:
                log.exception("document queue unavailable")
                time.sleep(3)
    finally:
        if broker is not None:
            broker.close()


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    main()
