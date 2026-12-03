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
    stop_heartbeat = Event()

    def write_heartbeat() -> None:
        try:
            client.table("website_audit_runner_status").upsert({
                "id": "primary",
                "last_seen_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "runner_version": "website-audit-playwright-v2",
            }, on_conflict="id").execute()
        except Exception:
            log.exception("Could not update browser runner heartbeat.")

    def heartbeat() -> None:
        while not stop_heartbeat.wait(60):
            write_heartbeat()

    # Write synchronously before claiming work. Otherwise a short empty-queue
    # run can exit before the heartbeat thread gets scheduled, leaving the UI
    # to display a healthy runner as offline.
    write_heartbeat()
    thread = Thread(target=heartbeat, name="website-audit-heartbeat", daemon=True)
    thread.start()
    try:
        while time.monotonic() < deadline:
            row = claim_website_audit(client)
            if not row:
                log.info("No queued website audits; completed %s job(s) in this runner session.", completed)
                return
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
