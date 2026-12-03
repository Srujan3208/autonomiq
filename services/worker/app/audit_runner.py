from __future__ import annotations

import logging
import os
import time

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


if __name__ == "__main__":
    main()
