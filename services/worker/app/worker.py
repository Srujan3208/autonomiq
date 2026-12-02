from __future__ import annotations

import base64
import json
import logging
import os
import signal
import sys
import time
import uuid
from dataclasses import dataclass
from typing import Any

import redis
from supabase import Client, create_client

LOG_LEVEL = os.getenv("LOG_LEVEL", "INFO").upper()
logging.basicConfig(level=LOG_LEVEL, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("autonomiq.document-worker")

QUEUE_NAME = os.getenv("WORKER_QUEUE", "autonomiq:document-jobs")
RESULT_TTL_SECONDS = int(os.getenv("RESULT_TTL_SECONDS", "86400"))
BLOCK_SECONDS = max(1, min(30, int(os.getenv("QUEUE_BLOCK_SECONDS", "5"))))
CONCURRENCY = max(1, min(4, int(os.getenv("WORKER_CONCURRENCY", "2"))))
MAX_JOB_BYTES = 128 * 1024
STOP = False


@dataclass(frozen=True)
class Settings:
    supabase_url: str
    service_role_key: str
    redis_url: str

    @classmethod
    def load(cls) -> "Settings":
        values = {
            "SUPABASE_URL": os.getenv("SUPABASE_URL", "").strip(),
            "SUPABASE_SERVICE_ROLE_KEY": os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip(),
            "RENDER_REDIS_URL": os.getenv("RENDER_REDIS_URL", "").strip(),
        }
        missing = [key for key, value in values.items() if not value]
        if missing:
            raise RuntimeError("Missing required worker configuration: " + ", ".join(missing))
        return cls(values["SUPABASE_URL"], values["SUPABASE_SERVICE_ROLE_KEY"], values["RENDER_REDIS_URL"])


def _signal_handler(signum: int, _frame: Any) -> None:
    global STOP
    STOP = True
    log.info("Received signal %s; stopping after the current unit of work", signum)


def _safe_text(value: Any, limit: int = 12000) -> str:
    text = str(value or "").strip()
    return text[:limit]


def _decode_job(raw: bytes) -> dict[str, Any]:
    if len(raw) > MAX_JOB_BYTES:
        raise ValueError("Queue message exceeds the configured size limit")
    parsed = json.loads(raw.decode("utf-8"))
    if not isinstance(parsed, dict):
        raise ValueError("Queue message must be a JSON object")
    return parsed


def _load_artifact(supabase: Client, bucket: str, path: str, workspace_id: str) -> bytes:
    if bucket != "autonomiq-artifacts" or not path.startswith(f"{workspace_id}/artifacts/"):
        raise ValueError("Artifact reference is outside the owning workspace")
    result = supabase.storage.from_(bucket).download(path)
    if not result:
        raise RuntimeError("Could not download source artifact")
    return result


def _generate_xlsx(payload: dict[str, Any]) -> bytes:
    try:
        from openpyxl import Workbook
        from openpyxl.styles import Font, PatternFill, Alignment
        from openpyxl.utils import get_column_letter
    except ImportError as exc:
        raise RuntimeError("XLSX engine dependency is unavailable") from exc

    rows = payload.get("rows", [])
    columns = payload.get("columns", [])
    if not isinstance(rows, list) or not isinstance(columns, list) or not columns:
        raise ValueError("XLSX requires a columns array and a rows array")
    if len(columns) > 200 or len(rows) > 50000:
        raise ValueError("XLSX exceeds the current row or column limit")
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = _safe_text(payload.get("sheetName"), 31) or "Report"
    headers = [_safe_text(col, 200) for col in columns]
    sheet.append(headers)
    for cell in sheet[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="283BFF")
        cell.alignment = Alignment(vertical="center")
    for row in rows:
        if not isinstance(row, (list, tuple)):
            raise ValueError("Each XLSX row must be an array")
        sheet.append([_excel_value(value) for value in row[:len(headers)]])
    sheet.freeze_panes = "A2"
    sheet.auto_filter.ref = sheet.dimensions
    for index, header in enumerate(headers, 1):
        width = min(48, max(12, len(header) + 2))
        for cell in sheet[get_column_letter(index)]:
            width = min(48, max(width, len(str(cell.value or "")) + 2))
        sheet.column_dimensions[get_column_letter(index)].width = width
    from io import BytesIO
    stream = BytesIO()
    workbook.save(stream)
    return stream.getvalue()


def _excel_value(value: Any) -> Any:
    if isinstance(value, (str, int, float, bool)) or value is None:
        # Prevent CSV/Excel formula injection from untrusted strings.
        if isinstance(value, str) and value.startswith(("=", "+", "-", "@")):
            return "'" + value
        return value
    return json.dumps(value, ensure_ascii=False)[:32000]


def _generate_pptx(payload: dict[str, Any]) -> bytes:
    try:
        from pptx import Presentation
        from pptx.util import Inches, Pt
    except ImportError as exc:
        raise RuntimeError("PPTX engine dependency is unavailable") from exc
    slides_data = payload.get("slides", [])
    if not isinstance(slides_data, list) or not slides_data or len(slides_data) > 100:
        raise ValueError("PPTX requires 1–100 slide definitions")
    presentation = Presentation()
    for item in slides_data:
        if not isinstance(item, dict):
            raise ValueError("Each slide must be an object")
        slide = presentation.slides.add_slide(presentation.slide_layouts[1])
        slide.shapes.title.text = _safe_text(item.get("title"), 200) or "AUTONOMIQ"
        frame = slide.placeholders[1].text_frame
        frame.clear()
        body = item.get("body", [])
        if isinstance(body, str):
            body = [body]
        if not isinstance(body, list):
            raise ValueError("Slide body must be text or a list of bullet strings")
        for index, entry in enumerate(body[:20]):
            paragraph = frame.paragraphs[0] if index == 0 else frame.add_paragraph()
            paragraph.text = _safe_text(entry, 1200)
            paragraph.level = 0
            paragraph.font.size = Pt(18)
    from io import BytesIO
    stream = BytesIO()
    presentation.save(stream)
    return stream.getvalue()


def _generate_docx(payload: dict[str, Any]) -> bytes:
    try:
        from docx import Document
        from docx.shared import Inches
    except ImportError as exc:
        raise RuntimeError("DOCX engine dependency is unavailable") from exc
    document = Document()
    title = _safe_text(payload.get("title"), 240) or "AUTONOMIQ Document"
    document.add_heading(title, 0)
    for block in payload.get("blocks", [])[:500]:
        if not isinstance(block, dict):
            continue
        kind = block.get("type", "paragraph")
        text = _safe_text(block.get("text"), 12000)
        if kind == "heading":
            document.add_heading(text, level=max(1, min(3, int(block.get("level", 1)))))
        elif kind == "bullet":
            document.add_paragraph(text, style="List Bullet")
        elif kind == "number":
            document.add_paragraph(text, style="List Number")
        else:
            document.add_paragraph(text)
    from io import BytesIO
    stream = BytesIO()
    document.save(stream)
    return stream.getvalue()


def _generate_pdf(payload: dict[str, Any]) -> bytes:
    try:
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import getSampleStyleSheet
        from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer
        from reportlab.lib.units import mm
        from reportlab.lib import colors
    except ImportError as exc:
        raise RuntimeError("PDF engine dependency is unavailable") from exc
    from io import BytesIO
    stream = BytesIO()
    doc = SimpleDocTemplate(stream, pagesize=A4, rightMargin=18*mm, leftMargin=18*mm, topMargin=18*mm, bottomMargin=18*mm)
    styles = getSampleStyleSheet()
    story = [Paragraph(_safe_text(payload.get("title"), 240) or "AUTONOMIQ Report", styles["Title"]), Spacer(1, 8)]
    for block in payload.get("blocks", [])[:500]:
        if not isinstance(block, dict):
            continue
        value = _safe_text(block.get("text"), 12000)
        safe = (value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\\n", "<br/>"))
        kind = block.get("type", "paragraph")
        style = styles["Heading2"] if kind == "heading" else styles["BodyText"]
        story.extend([Paragraph(safe, style), Spacer(1, 5)])
    doc.build(story)
    return stream.getvalue()


def generate_document(payload: dict[str, Any]) -> tuple[bytes, str, str]:
    fmt = _safe_text(payload.get("format"), 8).lower()
    data = payload.get("data") if isinstance(payload.get("data"), dict) else payload
    if fmt == "xlsx":
        return _generate_xlsx(data), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx"
    if fmt == "pptx":
        return _generate_pptx(data), "application/vnd.openxmlformats-officedocument.presentationml.presentation", ".pptx"
    if fmt == "docx":
        return _generate_docx(data), "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx"
    if fmt == "pdf":
        return _generate_pdf(data), "application/pdf", ".pdf"
    raise ValueError("Unsupported document format; use pdf, docx, xlsx or pptx")


def _validate_job(job: dict[str, Any]) -> tuple[str, str, dict[str, Any]]:
    workspace_id = _safe_text(job.get("workspace_id"), 80)
    job_id = _safe_text(job.get("job_id"), 80)
    payload = job.get("payload")
    if not workspace_id or not job_id or not isinstance(payload, dict):
        raise ValueError("Job must contain workspace_id, job_id and payload")
    uuid.UUID(workspace_id)
    if len(json.dumps(payload, ensure_ascii=False)) > MAX_JOB_BYTES:
        raise ValueError("Document payload exceeds the configured size limit")
    return workspace_id, job_id, payload


def _store_and_complete(supabase: Client, workspace_id: str, job_id: str, payload: dict[str, Any], raw: bytes, mime: str, extension: str) -> dict[str, Any]:
    artifact_id = str(uuid.uuid4())
    safe_name = _safe_text(payload.get("fileName") or payload.get("title") or "document", 80)
    safe_name = "".join(ch if ch.isalnum() or ch in "-_ " else "_" for ch in safe_name).strip().replace(" ", "-") or "document"
    path = f"{workspace_id}/artifacts/{artifact_id}/{safe_name}{extension}"
    upload = supabase.storage.from_("autonomiq-artifacts").upload(
        path, raw, {"content-type": mime, "upsert": "false"}
    )
    if not upload:
        raise RuntimeError("Artifact storage upload returned no result")
    result = {
        "id": artifact_id,
        "bucket": "autonomiq-artifacts",
        "path": path,
        "fileName": safe_name + extension,
        "mimeType": mime,
        "size": len(raw),
        "createdAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    supabase.table("workflow_jobs").update({
        "status": "completed",
        "result": {"artifact": result},
        "finished_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }).eq("id", job_id).eq("workspace_id", workspace_id).execute()
    return result


def process_job(supabase: Client, job: dict[str, Any]) -> dict[str, Any]:
    workspace_id, job_id, payload = _validate_job(job)
    raw, mime, extension = generate_document(payload)
    if not raw or len(raw) > 40 * 1024 * 1024:
        raise RuntimeError("Generated document is empty or exceeds 40 MB")
    result = _store_and_complete(supabase, workspace_id, job_id, payload, raw, mime, extension)
    log.info("document_job_completed job_id=%s workspace=%s artifact=%s bytes=%s", job_id, workspace_id, result["id"], len(raw))
    return result


def main() -> None:
    settings = Settings.load()
    client: Client = create_client(settings.supabase_url, settings.service_role_key)
    broker = redis.Redis.from_url(settings.redis_url, decode_responses=False, socket_connect_timeout=10, socket_timeout=35, health_check_interval=30)
    broker.ping()
    log.info("worker_ready queue=%s concurrency=%s", QUEUE_NAME, CONCURRENCY)
    while not STOP:
        try:
            item = broker.blpop(QUEUE_NAME, timeout=BLOCK_SECONDS)
            if item is None:
                continue
            _queue_name, raw = item
            try:
                job = _decode_job(raw)
                if job.get("kind") != "document.generate":
                    raise ValueError("Unsupported job kind")
                result = process_job(client, job)
                run_id = _safe_text(job.get("run_id"), 80)
                if run_id:
                    broker.setex(f"autonomiq:results:{run_id}", RESULT_TTL_SECONDS, json.dumps({"status":"succeeded","result":result}, ensure_ascii=False))
            except Exception as exc:
                log.exception("document_job_failed: %s", type(exc).__name__)
                try:
                    job = json.loads(raw.decode("utf-8"))
                    job_id = _safe_text(job.get("job_id"),80)
                    workspace_id = _safe_text(job.get("workspace_id"),80)
                    if job_id and workspace_id:
                        client.table("workflow_jobs").update({
                            "status":"failed",
                            "error":{"code":"DOCUMENT_WORKER_FAILED","message":_safe_text(exc,500)},
                            "finished_at":time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                            "updated_at":time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                        }).eq("id",job_id).eq("workspace_id",workspace_id).execute()
                except Exception:
                    log.exception("Could not persist failed job state")
        except redis.RedisError:
            log.exception("queue_connection_error")
            time.sleep(3)
    try:
        broker.close()
    finally:
        log.info("worker_stopped")


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, _signal_handler)
    signal.signal(signal.SIGINT, _signal_handler)
    main()
