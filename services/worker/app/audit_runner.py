from __future__ import annotations

import logging
import os
import time
from threading import Event, Thread

from supabase import create_client

from .worker import claim_website_audit, process_website_audit

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)s %(message)s",
)
log = logging.getLogger("autonomiq.website-audit-runner")


def required(name: str) -> str:
    value = os.getenv(name, "").strip()
    if not value:
        raise RuntimeError(f"Missing environment variable: {name}")
    return value


def main() -> None:
    client = create_client(required("SUPABASE_URL"), required("SUPABASE_SERVICE_ROLE_KEY"))
    deadline = time.monotonic() + 5 * 60 * 60
    completed = 0
    poll_seconds = max(5, min(60, int(os.getenv("AUDIT_IDLE_POLL_SECONDS", "15"))))
    runner_id = os.getenv("WEBSITE_AUDIT_RUNNER_ID", "github-actions").strip() or "github-actions"
    idle_polls = 0
    stop_heartbeat = Event()

    def write_heartbeat() -> None:
        try:
            client.table("website_audit_runner_status").upsert({
                "id": runner_id,
                "last_seen_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "runner_version": "website-audit-playwright-v4",
            }, on_conflict="id").execute()
        except Exception:
            log.exception("Could not update browser runner heartbeat.")

    def heartbeat() -> None:
        while not stop_heartbeat.wait(60):
            write_heartbeat()

    # Keep the hosted browser worker alive while idle so newly queued customer
    # audits are claimed within seconds rather than waiting for another cron run.
    write_heartbeat()
    thread = Thread(target=heartbeat, name="website-audit-heartbeat", daemon=True)
    thread.start()
    try:
        while time.monotonic() < deadline:
            row = claim_website_audit(client)
            if not row:
                idle_polls += 1
                if idle_polls == 1 or idle_polls % 20 == 0:
                    log.info("Browser runner is healthy and waiting for queued audits; completed %s job(s).", completed)
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    break
                if stop_heartbeat.wait(min(poll_seconds, remaining)):
                    break
                continue
            idle_polls = 0
            log.info("Claimed website audit id=%s target=%s attempt=%s",
                     row.get("id"), row.get("target_url"), row.get("attempt_count"))
            try:
                result = process_website_audit(client, row)
                completed += 1
                log.info("Website audit finished: %s", result)
            except Exception:
                # process_website_audit persists failure/retry state before raising.
                log.exception("Website audit job %s failed or was rescheduled.", row.get("id"))
        log.warning("Runner safety window reached after %s completed job(s).", completed)
    finally:
        stop_heartbeat.set()
        thread.join(timeout=3)


if __name__ == "__main__":
    main()
