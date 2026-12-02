from __future__ import annotations

import json
from io import BytesIO
from typing import Any


def _safe(value: Any, limit: int = 12000) -> str:
    return str(value or "").strip()[:limit]


def _blocks(payload: dict[str, Any]) -> list[dict[str, Any]]:
    blocks = payload.get("blocks", [])
    if not isinstance(blocks, list):
        raise ValueError("Document blocks must be an array")
    if len(blocks) > 500:
        raise ValueError("Too many document blocks")
    return [item for item in blocks if isinstance(item, dict)]


def _xlsx(payload: dict[str, Any]) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment
    from openpyxl.utils import get_column_letter

    columns, rows = payload.get("columns"), payload.get("rows")
    if not isinstance(columns, list) or not columns or not isinstance(rows, list):
        raise ValueError("XLSX requires non-empty columns and rows arrays")
    if len(columns) > 200 or len(rows) > 50000:
        raise ValueError("XLSX exceeds 200 columns or 50,000 rows")
    headers = [_safe(value, 200) for value in columns]
    book = Workbook()
    sheet = book.active
    sheet.title = _safe(payload.get("sheetName"), 31) or "Report"
    sheet.append(headers)
    for cell in sheet[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="283BFF")
        cell.alignment = Alignment(vertical="center")
    for row in rows:
        if not isinstance(row, list):
            raise ValueError("Every XLSX row must be an array")
        values = []
        for value in row[:len(headers)]:
            if isinstance(value, str) and value.startswith(("=", "+", "-", "@")):
                values.append("'" + value)
            elif isinstance(value, (str, int, float, bool)) or value is None:
                values.append(value)
            else:
                values.append(json.dumps(value, ensure_ascii=False)[:32000])
        sheet.append(values)
    sheet.freeze_panes = "A2"
    sheet.auto_filter.ref = sheet.dimensions
    for index, header in enumerate(headers, 1):
        width = min(48, max(12, len(header) + 2))
        for cell in sheet[get_column_letter(index)]:
            width = min(48, max(width, len(str(cell.value or "")) + 2))
        sheet.column_dimensions[get_column_letter(index)].width = width
    output = BytesIO()
    book.save(output)
    return output.getvalue()


def _pptx(payload: dict[str, Any]) -> bytes:
    from pptx import Presentation
    from pptx.util import Pt

    slides = payload.get("slides")
    if not isinstance(slides, list) or not slides or len(slides) > 100:
        raise ValueError("PPTX requires 1–100 slide objects")
    presentation = Presentation()
    for item in slides:
        if not isinstance(item, dict):
            raise ValueError("Every slide definition must be an object")
        slide = presentation.slides.add_slide(presentation.slide_layouts[1])
        slide.shapes.title.text = _safe(item.get("title"), 200) or "AUTONOMIQ"
        frame = slide.placeholders[1].text_frame
        frame.clear()
        body = item.get("body", [])
        if isinstance(body, str):
            body = [body]
        if not isinstance(body, list):
            raise ValueError("Slide body must be text or an array")
        for index, text in enumerate(body[:20]):
            paragraph = frame.paragraphs[0] if index == 0 else frame.add_paragraph()
            paragraph.text = _safe(text, 1200)
            paragraph.level = 0
            paragraph.font.size = Pt(18)
    output = BytesIO()
    presentation.save(output)
    return output.getvalue()


def _docx(payload: dict[str, Any]) -> bytes:
    from docx import Document

    document = Document()
    document.add_heading(_safe(payload.get("title"), 240) or "AUTONOMIQ Document", 0)
    for block in _blocks(payload):
        text = _safe(block.get("text"))
        kind = block.get("type", "paragraph")
        if kind == "heading":
            document.add_heading(text, level=max(1, min(3, int(block.get("level", 1)))))
        elif kind == "bullet":
            document.add_paragraph(text, style="List Bullet")
        elif kind == "number":
            document.add_paragraph(text, style="List Number")
        else:
            document.add_paragraph(text)
    output = BytesIO()
    document.save(output)
    return output.getvalue()


def _pdf(payload: dict[str, Any]) -> bytes:
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.units import mm
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer

    output = BytesIO()
    document = SimpleDocTemplate(output, pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=18*mm, bottomMargin=18*mm)
    styles = getSampleStyleSheet()
    story = [Paragraph(_safe(payload.get("title"), 240) or "AUTONOMIQ Report", styles["Title"]), Spacer(1, 8)]
    for block in _blocks(payload):
        text = _safe(block.get("text")).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\n", "<br/>")
        style = styles["Heading2"] if block.get("type") == "heading" else styles["BodyText"]
        story.extend([Paragraph(text, style), Spacer(1, 5)])
    document.build(story)
    return output.getvalue()


def generate_document(payload: dict[str, Any]) -> tuple[bytes, str, str]:
    format_name = _safe(payload.get("format"), 8).lower()
    data = payload.get("data") if isinstance(payload.get("data"), dict) else payload
    engines = {
        "pdf": (_pdf, "application/pdf", ".pdf"),
        "docx": (_docx, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx"),
        "xlsx": (_xlsx, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx"),
        "pptx": (_pptx, "application/vnd.openxmlformats-officedocument.presentationml.presentation", ".pptx"),
    }
    if format_name not in engines:
        raise ValueError("Format must be one of pdf, docx, xlsx or pptx")
    engine, mime, extension = engines[format_name]
    raw = engine(data)
    if not raw:
        raise RuntimeError("Document engine returned an empty file")
    # Minimal container signature checks before upload.
    if format_name == "pdf" and not raw.startswith(b"%PDF-"):
        raise RuntimeError("Generated PDF failed its file signature check")
    if format_name in ("docx", "xlsx", "pptx") and not raw.startswith(b"PK"):
        raise RuntimeError("Generated Office document failed its ZIP signature check")
    return raw, mime, extension
