from __future__ import annotations

import logging
import os
import time
from datetime import datetime, timezone

from supabase import create_client

from .worker import claim_website_audit, process_website_audit, required

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)s %(message)s",
)
log = logging.getLogger("autonomiq.website-audit-github-runner")

RUNNER_ID = "github-actions"
RUNNER_VERSION = "website-audit-playwright-github-actions-v1"
RUN_WINDOW_SECONDS = 270  # Poll within the five-minute GitHub Actions schedule cadence.
HEARTBEAT_SECONDS = 25


def heartbeat(client) -> None:
    client.table("website_audit_runner_status").upsert(
        {
            "id": RUNNER_ID,
            "last_seen_at": datetime.now(timezone.utc).isoformat(),
            "runner_version": RUNNER_VERSION,
        },
        on_conflict="id",
    ).execute()


def main() -> None:
    client = create_client(required("SUPABASE_URL"), required("SUPABASE_SERVICE_ROLE_KEY"))
    deadline = time.monotonic() + RUN_WINDOW_SECONDS
    next_heartbeat = 0.0
    processed = 0

    log.info("GitHub Actions browser runner online; polling the Project2 audit queue.")
    while time.monotonic() < deadline:
        now = time.monotonic()
        if now >= next_heartbeat:
            heartbeat(client)
            next_heartbeat = now + HEARTBEAT_SECONDS

        job = claim_website_audit(client)
        if job:
            processed += 1
            log.info("Claimed website audit job %s", job.get("id"))
            try:
                result = process_website_audit(client, job)
                log.info("Website audit job %s finished with status %s", job.get("id"), result.get("status"))
            except Exception:
                # process_website_audit persists retry/dead-letter state and redacts
                # credential values; do not log request bodies or Vault payloads.
                log.exception("Website audit job %s failed or was rescheduled", job.get("id"))
            continue

        time.sleep(8)

    heartbeat(client)
    log.info("Browser runner window ended; processed %s audit job(s).", processed)


if __name__ == "__main__":
    main()
