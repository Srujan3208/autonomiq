from __future__ import annotations

import hashlib
import html
import io
import re
from collections import defaultdict
from typing import Any

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from PIL import Image as PILImage
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak,
    KeepTogether, Image as ReportImage, HRFlowable
)

INK = colors.HexColor("#172033")
MUTED = colors.HexColor("#667085")
NAVY = colors.HexColor("#101A33")
BLUE = colors.HexColor("#3157C8")
TEAL = colors.HexColor("#0F9D8A")
PALE = colors.HexColor("#F3F6FC")
BORDER = colors.HexColor("#DCE3EF")
RED = colors.HexColor("#B42318")
AMBER = colors.HexColor("#B54708")
GREEN = colors.HexColor("#067647")


def _s(value: Any, limit: int = 1800) -> str:
    return html.escape(str(value if value is not None else "")[:limit])


def _styles():
    base = getSampleStyleSheet()
    return {
        "cover": ParagraphStyle("CoverX", parent=base["Title"], fontName="Helvetica-Bold", fontSize=25, leading=31, textColor=NAVY, alignment=TA_LEFT, spaceAfter=5*mm),
        "subtitle": ParagraphStyle("SubtitleX", parent=base["Normal"], fontSize=9, leading=13, textColor=MUTED, spaceAfter=2*mm),
        "h1": ParagraphStyle("H1X", parent=base["Heading1"], fontName="Helvetica-Bold", fontSize=17, leading=21, textColor=NAVY, spaceBefore=6*mm, spaceAfter=3*mm, keepWithNext=True),
        "h2": ParagraphStyle("H2X", parent=base["Heading2"], fontName="Helvetica-Bold", fontSize=12, leading=15, textColor=BLUE, spaceBefore=4*mm, spaceAfter=2*mm, keepWithNext=True),
        "h3": ParagraphStyle("H3X", parent=base["Heading3"], fontName="Helvetica-Bold", fontSize=10, leading=13, textColor=INK, spaceBefore=3*mm, spaceAfter=1.5*mm, keepWithNext=True),
        "body": ParagraphStyle("BodyX", parent=base["BodyText"], fontName="Helvetica", fontSize=9.5, leading=14, textColor=INK, spaceAfter=2.4*mm, splitLongWords=1),
        "small": ParagraphStyle("SmallX", parent=base["BodyText"], fontName="Helvetica", fontSize=8.3, leading=11.5, textColor=MUTED, spaceAfter=1.5*mm, splitLongWords=1),
        "caption": ParagraphStyle("CaptionX", parent=base["BodyText"], fontName="Helvetica-Bold", fontSize=9.2, leading=12, textColor=INK, spaceAfter=1.7*mm),
        "callout": ParagraphStyle("CalloutX", parent=base["BodyText"], fontName="Helvetica", fontSize=9, leading=13, textColor=INK, backColor=PALE, borderColor=BORDER, borderWidth=.6, borderPadding=8, spaceBefore=2*mm, spaceAfter=3*mm),
        "bullet": ParagraphStyle("BulletX", parent=base["BodyText"], fontSize=8.5, leading=12, leftIndent=10, firstLineIndent=-7, textColor=INK, spaceAfter=1.5*mm),
    }


def _header_footer(canvas, doc):
    canvas.saveState()
    w, h = A4
    canvas.setStrokeColor(BORDER)
    canvas.setLineWidth(.5)
    canvas.line(17*mm, h-12*mm, w-17*mm, h-12*mm)
    canvas.setFont("Helvetica-Bold", 7)
    canvas.setFillColor(NAVY)
    canvas.drawString(17*mm, h-9*mm, "AUTONOMIQ  /  WEBSITE QUALITY INTELLIGENCE")
    canvas.setStrokeColor(BORDER)
    canvas.line(17*mm, 12*mm, w-17*mm, 12*mm)
    canvas.setFont("Helvetica", 7)
    canvas.setFillColor(MUTED)
    canvas.drawString(17*mm, 8*mm, "Confidential · Generated from recorded browser evidence")
    canvas.drawRightString(w-17*mm, 8*mm, f"Page {doc.page}")
    canvas.restoreState()


def _document(title: str):
    out = io.BytesIO()
    doc = SimpleDocTemplate(
        out, pagesize=A4, rightMargin=17*mm, leftMargin=17*mm,
        topMargin=18*mm, bottomMargin=17*mm, title=title,
        author="AUTONOMIQ Website Lab", allowSplitting=1
    )
    return out, doc


def _table(rows, widths, header=True):
    t = Table(rows, colWidths=widths, repeatRows=1 if header else 0, hAlign="LEFT")
    commands = [
        ("GRID", (0,0), (-1,-1), .45, BORDER),
        ("VALIGN", (0,0), (-1,-1), "TOP"),
        ("LEFTPADDING", (0,0), (-1,-1), 6),
        ("RIGHTPADDING", (0,0), (-1,-1), 6),
        ("TOPPADDING", (0,0), (-1,-1), 6),
        ("BOTTOMPADDING", (0,0), (-1,-1), 6),
        ("FONTSIZE", (0,0), (-1,-1), 8),
    ]
    if header:
        commands += [("BACKGROUND", (0,0), (-1,0), NAVY), ("TEXTCOLOR", (0,0), (-1,0), colors.white)]
        for row in rows[1:]:
            pass
        commands += [("ROWBACKGROUNDS", (0,1), (-1,-1), [colors.white, PALE])]
    t.setStyle(TableStyle(commands))
    return t


def _image_flow(name: str, data: bytes, styles, width=176*mm, max_height=238*mm):
    try:
        reader = ImageReader(io.BytesIO(data))
        iw, ih = reader.getSize()
        if not iw or not ih:
            return [Paragraph(_s(name) + " — image dimensions unavailable.", styles["small"])]

        # Long full-page captures must be split into readable consecutive panels.
        # Shrinking a 390x6000 mobile page to one A4 page makes its text illegible.
        aspect = float(ih) / float(iw)
        max_aspect = 2.25 if iw <= 600 else 1.7 if iw <= 1000 else 1.35
        segments = []
        if aspect > max_aspect:
            panel_height = max(1, int(iw * max_aspect))
            source = PILImage.open(io.BytesIO(data)).convert("RGB")
            total = (ih + panel_height - 1) // panel_height
            for index, top in enumerate(range(0, ih, panel_height), start=1):
                panel = source.crop((0, top, iw, min(ih, top + panel_height)))
                panel_bytes = io.BytesIO()
                panel.save(panel_bytes, format="PNG", optimize=True)
                segments.append((panel_bytes.getvalue(), f" · screen {index} of {total}"))
        else:
            segments.append((data, ""))

        output = [Paragraph(_s(name, 240), styles["caption"])]
        for index, (segment_bytes, suffix) in enumerate(segments):
            segment_reader = ImageReader(io.BytesIO(segment_bytes))
            sw, sh = segment_reader.getSize()
            scale = min(width / float(sw), max_height / float(sh))
            image = ReportImage(io.BytesIO(segment_bytes), width=sw*scale, height=sh*scale)
            image.hAlign = "CENTER"
            if suffix:
                output.append(Paragraph(_s(name + suffix, 240), styles["small"]))
            output.append(image)
            if index < len(segments) - 1:
                output.append(PageBreak())
        return output
    except Exception as exc:
        return [Paragraph(_s(name) + " — screenshot could not be embedded: " + _s(exc, 160), styles["small"])]


def _screenshot_groups(screenshots: dict[str, bytes]):
    # Include every captured screenshot, including identical captures from distinct routes.
    # Identical images are annotated instead of silently omitted from the evidence trail.
    rank = {"desktop": 0, "tablet": 1, "mobile": 2, "interaction": 3, "other": 4}
    groups = defaultdict(list)
    seen = {}
    for name, payload in (screenshots or {}).items():
        if not isinstance(payload, (bytes, bytearray)) or not payload:
            continue
        lower = name.lower()
        if "desktop" in lower or lower.startswith("section-"):
            kind = "desktop"
        elif "tablet" in lower:
            kind = "tablet"
        elif "mobile" in lower or "phone" in lower:
            kind = "mobile"
        elif lower.startswith("interaction-"):
            kind = "interaction"
        else:
            kind = "other"
        digest = hashlib.sha256(payload).hexdigest()
        item = {"name": name, "bytes": bytes(payload), "duplicate_of": seen.get(digest)}
        seen.setdefault(digest, name)
        groups[kind].append(item)
    ordered = []
    for kind in sorted(groups, key=lambda x: rank.get(x, 9)):
        for item in sorted(groups[kind], key=lambda x: x["name"].lower()):
            item["kind"] = kind
            ordered.append(item)
    return ordered


def _add_screenshot_section(story, screenshots, styles, title="Browser screenshots and visual evidence"):
    items = _screenshot_groups(screenshots or {})
    story.append(Paragraph(title, styles["h1"]))
    if not items:
        story.append(Paragraph("No screenshots were captured. Visual inspection is therefore unverified; this is not evidence of a visually passing website.", styles["callout"]))
        return
    story.append(Paragraph(
        f"{len(items)} distinct screenshot(s) are included. Images are grouped in desktop → tablet → mobile → interaction order. "
        "Each image is kept at its original aspect ratio; no screenshot is stretched to fit the page.",
        styles["small"]))
    current_kind = None
    for item in items:
        kind = item["kind"]
        if kind != current_kind:
            current_kind = kind
            story.append(Paragraph(kind.title() + " evidence", styles["h2"]))
        story.extend(_image_flow(item["name"], item["bytes"], styles))
        if item.get("duplicate_of"):
            story.append(Paragraph("Pixel-identical capture also appears at: " + _s(item["duplicate_of"], 240) + ". This route's screenshot is still included in full.", styles["small"]))
        story.append(Spacer(1, 4*mm))
        story.append(PageBreak())


def build_audit_pdf(report: dict, screenshots: dict[str, bytes] | None = None) -> bytes:
    styles = _styles()
    out, doc = _document("AUTONOMIQ Website Audit")
    coverage = report.get("coverage") or {}
    counts = report.get("summaryCounts") or {}
    score = report.get("score")
    score_label = f"{score}/100" if isinstance(score, (int, float)) else "NOT TESTABLE"
    pages = report.get("pages") or []
    story = [
        Spacer(1, 18*mm),
        Paragraph("Website audit report", styles["cover"]),
        Paragraph(_s(report.get("targetUrl"), 500), styles["subtitle"]),
        Paragraph("AUTONOMIQ Website Lab · " + _s(report.get("generatedAt"), 100), styles["subtitle"]),
        Spacer(1, 8*mm),
        Paragraph("Executive summary", styles["h1"]),
        Paragraph(_s(report.get("summary"), 2000), styles["body"]),
        Paragraph(
            "Assessment score: <b>" + _s(score_label) + "</b> · Testability: <b>" +
            _s(report.get("testability") or "unknown") + "</b>",
            styles["callout"]
        ),
    ]
    metrics = [
        [Paragraph("<b>Pages discovered</b>", styles["small"]), Paragraph("<b>Pages tested</b>", styles["small"]), Paragraph("<b>Controls tested</b>", styles["small"]), Paragraph("<b>Findings</b>", styles["small"])],
        [str(coverage.get("pagesDiscovered", len(pages))), str(report.get("pagesTested", 0)), str(coverage.get("controlsTested", 0)), str(counts.get("findings", len(report.get("findings") or [])))],
    ]
    story += [_table(metrics, [43*mm]*4), Spacer(1, 4*mm)]
    coverage_rows = [
        [Paragraph("<b>Coverage measure</b>", styles["small"]), Paragraph("<b>Recorded result</b>", styles["small"])],
        [Paragraph("Pages discovered / attempted / tested", styles["small"]), Paragraph(
            f"{coverage.get('pagesDiscovered', len(pages))} / {coverage.get('pagesAttempted', report.get('pagesAttempted', len(pages)))} / {report.get('pagesTested', 0)}", styles["small"])],
        [Paragraph("Crawl / test completion", styles["small"]), Paragraph(
            f"{'Complete' if coverage.get('crawlComplete') else 'Incomplete or not confirmed'} / {'Complete' if coverage.get('testComplete') else 'Incomplete or not confirmed'}", styles["small"])],
        [Paragraph("Controls found / tested / skipped", styles["small"]), Paragraph(
            f"{coverage.get('controlsFound', 0)} / {coverage.get('controlsTested', 0)} / {coverage.get('controlsSkipped', 0)}", styles["small"])],
        [Paragraph("Controls requiring confirmation / interaction failures", styles["small"]), Paragraph(
            f"{coverage.get('controlsNeedConfirmation', 0)} / {coverage.get('interactionFailures', 0)}", styles["small"])],
        [Paragraph("Forms checked / viewport profiles tested", styles["small"]), Paragraph(
            f"{coverage.get('formsChecked', 0)} / {coverage.get('viewportProfilesTested', 0)}", styles["small"])],
        [Paragraph("Browser work budget", styles["small"]), Paragraph(
            f"{coverage.get('executionBudgetSeconds', 'Not recorded')} seconds · reached: {coverage.get('executionBudgetReached', 'Not recorded')}", styles["small"])],
    ]
    story += [Paragraph("Test execution coverage", styles["h1"]), _table(coverage_rows, [78*mm, 98*mm])]
    status_counts = defaultdict(int)
    for page in pages:
        for action in ((page.get("interactions") or {}).get("details") or []):
            status_counts[str(action.get("status") or "unknown").lower()] += 1
    if status_counts:
        status_rows = [[Paragraph("<b>Interaction status</b>", styles["small"]), Paragraph("<b>Count</b>", styles["small"])]]
        for status in ("passed", "no_change", "failed", "skipped", "needs_confirmation", "unknown"):
            if status_counts.get(status):
                status_rows.append([Paragraph(_s(status.replace("_", " ").upper(), 40), styles["small"]), str(status_counts[status])])
        story += [Paragraph("Interaction outcome breakdown", styles["h2"]), _table(status_rows, [78*mm, 98*mm])]
    auth = report.get("authentication") if isinstance(report.get("authentication"), dict) else {}
    if auth.get("attempted"):
        auth_label = "VERIFIED" if auth.get("verified") else "NOT VERIFIED"
        auth_detail = auth.get("destinationUrl") or auth.get("loginUrl") or "No authentication destination was recorded."
        story.append(Paragraph(f"Authentication: <b>{_s(auth_label)}</b> · {_s(auth_detail, 360)}", styles["callout"]))
    limitations = report.get("assessmentLimitations") or []
    for limitation in limitations:
        story.append(Paragraph("Assessment limitation: " + _s(limitation, 600), styles["callout"]))
    story.append(Paragraph("Coverage and execution", styles["h1"]))
    story.append(Paragraph(
        f"Discovered: {coverage.get('pagesDiscovered', '—')} · Attempted: {coverage.get('pagesAttempted', report.get('pagesAttempted', '—'))} · "
        f"Successfully tested: {coverage.get('pagesTested', report.get('pagesTested', '—'))} · "
        f"Crawl complete: {coverage.get('crawlComplete', 'unknown')} · "
        f"Viewport profiles passed: {coverage.get('viewportProfilesTested', 0)}.",
        styles["body"]))
    if not coverage.get("crawlComplete", False):
        story.append(Paragraph(
            "Coverage is incomplete. The pages listed as discovered but not inspected are unverified. The report must not describe the website as fully tested.",
            styles["callout"]))
    rows = [[Paragraph("<b>Page / route</b>", styles["small"]), Paragraph("<b>HTTP</b>", styles["small"]), Paragraph("<b>Controls</b>", styles["small"]), Paragraph("<b>Tested</b>", styles["small"]), Paragraph("<b>Result</b>", styles["small"])]]
    for page in pages:
        inter = page.get("interactions") or {}
        rows.append([
            Paragraph(_s((page.get("title") or page.get("url") or "Page") + ((" · Requested: " + str(page.get("requestedUrl"))) if page.get("requestedUrl") and page.get("requestedUrl") != page.get("url") else "") + ((" · Redirect aliases: " + ", ".join(page.get("redirectAliases") or [])) if page.get("redirectAliases") else ""), 260), styles["small"]),
            str(page.get("httpStatus") or "—"),
            str(inter.get("found", 0)), str(inter.get("tested", 0)),
            "Tested" if page.get("testable") else "Not verified",
        ])
    if len(rows) > 1:
        story += [Paragraph("Pages inspected", styles["h2"]), _table(rows, [78*mm, 17*mm, 22*mm, 22*mm, 32*mm])]
    story.append(Paragraph("Detailed interaction outcomes", styles["h1"]))
    interaction_rows = [[Paragraph("<b>Page / control</b>", styles["small"]), Paragraph("<b>Status</b>", styles["small"]), Paragraph("<b>Viewport</b>", styles["small"]), Paragraph("<b>Observed result</b>", styles["small"])]]
    for page in pages:
        for action in ((page.get("interactions") or {}).get("details") or [])[:120]:
            interaction_rows.append([
                Paragraph(_s((page.get("title") or page.get("url") or "") + " · " + str(action.get("label") or "Control"), 180), styles["small"]),
                _s(str(action.get("status") or "unknown").replace("_", " ").upper(), 40),
                _s(action.get("viewport") or "Not recorded", 60),
                Paragraph(_s(action.get("observedResult") or action.get("reason") or "No result recorded", 420), styles["small"]),
            ])
    if len(interaction_rows) > 1:
        story.append(_table(interaction_rows, [62*mm, 23*mm, 29*mm, 57*mm]))
    else:
        story.append(Paragraph("No controls were individually exercised in this run. Detected controls are not assumed to work.", styles["callout"]))
    story.append(Paragraph("Findings and recommended fixes", styles["h1"]))
    findings = report.get("findings") or []
    if not findings:
        story.append(Paragraph("No findings were recorded by the checks that actually ran. This is not a guarantee that untested pages or actions are defect-free.", styles["callout"]))
    sev_order = {"critical": 0, "high": 1, "medium": 2, "low": 3, "info": 4}
    for finding in sorted(findings, key=lambda x: sev_order.get(str(x.get("severity", "info")).lower(), 5)):
        sev = str(finding.get("severity") or "info").upper()
        color = RED if sev in {"CRITICAL", "HIGH"} else AMBER if sev == "MEDIUM" else BLUE
        story.append(KeepTogether([
            Paragraph(f"<font color='{color.hexval()}'><b>{_s(sev)}</b></font>  <b>{_s(finding.get('title'), 220)}</b>", styles["h2"]),
            Paragraph(_s(finding.get("description"), 1200), styles["body"]),
            Paragraph("<b>Evidence:</b> " + _s(finding.get("evidence") or "No specific evidence recorded.", 900), styles["small"]),
            Paragraph("<b>Recommended correction:</b> " + _s(finding.get("recommendation") or "Investigate and retest.", 900), styles["body"]),
            HRFlowable(width="100%", color=BORDER, thickness=.5),
        ]))
    story.append(Paragraph("Browser diagnostics", styles["h1"]))
    diagnostics = report.get("diagnostics") or {}
    for label, key in [("Runtime errors", "runtimeErrors"), ("Console errors", "consoleErrors"), ("Failed requests", "failedRequests"), ("HTTP errors", "httpErrors"), ("Blocked requests", "blockedRequests")]:
        entries = diagnostics.get(key) or []
        story.append(Paragraph(f"<b>{_s(label)} ({len(entries)})</b>", styles["h2"]))
        if not entries:
            story.append(Paragraph("None recorded.", styles["small"]))
        for entry in entries[:100]:
            story.append(Paragraph("• " + _s(entry if isinstance(entry, str) else str(entry), 800), styles["small"]))
    _add_screenshot_section(story, screenshots or {}, styles)
    story.append(Paragraph("Methodology and limitations", styles["h1"]))
    story.append(Paragraph(
        "AUTONOMIQ uses an isolated Chromium browser to inspect public same-origin routes, measure browser timing, check responsive CSS viewports, "
        "inspect accessible labels, and exercise only actions classified as reversible and safe. Forms are not submitted. Purchases, payments, messages, "
        "account changes, deletion, publishing, and other consequential operations require explicit authorization. A click is counted as successful only "
        "when the browser records an observable outcome; skipped or unverified actions are never counted as passes.",
        styles["body"]))
    doc.build(story, onFirstPage=_header_footer, onLaterPages=_header_footer)
    return out.getvalue()


def build_performance_pdf(report: dict) -> bytes:
    styles = _styles()
    out, doc = _document("AUTONOMIQ Performance and Responsive Assessment")
    pages = report.get("pages") or []
    matrix = report.get("viewportResults") or []
    coverage = report.get("coverage") if isinstance(report.get("coverage"), dict) else {}

    def fmt(value, suffix=""):
        return "N/A" if value is None else _s(f"{value}{suffix}", 40)

    story = [
        Spacer(1, 14 * mm),
        Paragraph("Performance & Responsive Assessment", styles["cover"]),
        Paragraph(_s(report.get("targetUrl") or "Target website not recorded", 500), styles["subtitle"]),
        Paragraph("AUTONOMIQ Website Lab · Chromium browser measurements", styles["subtitle"]),
        Paragraph("Run date: " + _s(report.get("generatedAt") or "Not recorded", 120), styles["small"]),
        Paragraph("Executive summary", styles["h1"]),
        Paragraph(
            f"Pages tested: <b>{report.get('pagesTested', 0)}</b> · "
            f"Browser duration: <b>{fmt(report.get('durationMs'), ' ms')}</b> · "
            f"Average TTFB: <b>{fmt(report.get('responseTimeMs'), ' ms')}</b> · "
            f"Viewport profiles tested: <b>{coverage.get('viewportProfilesTested', len(matrix))}</b>.",
            styles["body"]),
        Paragraph(
            "This document reports measurements captured by the audit browser. It separates values that were measured from values that were unavailable. "
            "A missing metric is shown as N/A and is not treated as a pass.",
            styles["callout"]),
    ]

    # Per-page summary with comparable timing and layout signals.
    rows = [[
        Paragraph("<b>Page</b>", styles["small"]),
        Paragraph("<b>HTTP</b>", styles["small"]),
        Paragraph("<b>TTFB</b>", styles["small"]),
        Paragraph("<b>FCP</b>", styles["small"]),
        Paragraph("<b>LCP</b>", styles["small"]),
        Paragraph("<b>Load</b>", styles["small"]),
        Paragraph("<b>CLS</b>", styles["small"]),
        Paragraph("<b>Overflow</b>", styles["small"]),
    ]]
    for page in pages:
        metrics = page.get("metrics") or {}
        rows.append([
            Paragraph(_s(page.get("title") or page.get("url") or "Page", 100), styles["small"]),
            fmt(page.get("httpStatus")),
            fmt(metrics.get("ttfbMs"), " ms"),
            fmt(metrics.get("fcpMs"), " ms"),
            fmt(metrics.get("lcpMs"), " ms"),
            fmt(metrics.get("loadMs"), " ms"),
            fmt(metrics.get("cls")),
            fmt(metrics.get("horizontalOverflow")),
        ])
    story += [Paragraph("Per-page performance measurements", styles["h1"])]
    if len(rows) > 1:
        story.append(_table(rows, [45 * mm, 15 * mm, 20 * mm, 20 * mm, 20 * mm, 20 * mm, 16 * mm, 20 * mm]))
    else:
        story.append(Paragraph("No per-page performance measurements were recorded.", styles["callout"]))

    story.append(Paragraph("Additional browser diagnostics by page", styles["h1"]))
    detail_rows = [[
        Paragraph("<b>Page</b>", styles["small"]),
        Paragraph("<b>DOM nodes</b>", styles["small"]),
        Paragraph("<b>Resources</b>", styles["small"]),
        Paragraph("<b>Transfer bytes</b>", styles["small"]),
        Paragraph("<b>Elapsed</b>", styles["small"]),
        Paragraph("<b>HTTP</b>", styles["small"]),
    ]]
    for page in pages:
        metrics = page.get("metrics") or {}
        detail_rows.append([
            Paragraph(_s(page.get("title") or page.get("url") or "Page", 100), styles["small"]),
            fmt(metrics.get("domNodes")),
            fmt(metrics.get("resourceCount")),
            fmt(metrics.get("transferBytes")),
            fmt(metrics.get("elapsedMs"), " ms"),
            fmt(metrics.get("httpStatus") or page.get("httpStatus")),
        ])
    if len(detail_rows) > 1:
        story.append(_table(detail_rows, [56 * mm, 24 * mm, 22 * mm, 30 * mm, 24 * mm, 20 * mm]))

    story.append(Paragraph("Responsive device matrix", styles["h1"]))
    if matrix:
        device_rows = [[
            Paragraph("<b>Device profile</b>", styles["small"]),
            Paragraph("<b>Viewport</b>", styles["small"]),
            Paragraph("<b>Load</b>", styles["small"]),
            Paragraph("<b>FCP</b>", styles["small"]),
            Paragraph("<b>LCP</b>", styles["small"]),
            Paragraph("<b>CLS</b>", styles["small"]),
            Paragraph("<b>Overflow</b>", styles["small"]),
            Paragraph("<b>Result</b>", styles["small"]),
        ]]
        for item in matrix:
            metrics = item.get("metrics") or {}
            width, height = item.get("width"), item.get("height")
            device_rows.append([
                Paragraph(_s(item.get("device") or item.get("name") or "Device profile", 100), styles["small"]),
                Paragraph(_s(f"{width or 'N/A'} × {height or 'N/A'}", 40), styles["small"]),
                fmt(metrics.get("loadMs"), " ms"),
                fmt(metrics.get("fcpMs"), " ms"),
                fmt(metrics.get("lcpMs"), " ms"),
                fmt(metrics.get("cls")),
                fmt(metrics.get("horizontalOverflow")),
                Paragraph("Measured" if metrics else "Not measured", styles["small"]),
            ])
        story.append(_table(device_rows, [39 * mm, 23 * mm, 20 * mm, 18 * mm, 18 * mm, 15 * mm, 21 * mm, 22 * mm]))
    else:
        story.append(Paragraph("No device viewport results were recorded. Responsive coverage is therefore unverified.", styles["callout"]))

    story.append(Paragraph("Per-page responsive checks", styles["h1"]))
    responsive_count = 0
    for page in pages:
        checks = page.get("responsiveChecks") or []
        if not checks:
            continue
        story.append(Paragraph(_s(page.get("title") or page.get("url") or "Page", 140), styles["h2"]))
        check_rows = [[
            Paragraph("<b>Device / viewport</b>", styles["small"]),
            Paragraph("<b>Load</b>", styles["small"]),
            Paragraph("<b>FCP</b>", styles["small"]),
            Paragraph("<b>LCP</b>", styles["small"]),
            Paragraph("<b>CLS</b>", styles["small"]),
            Paragraph("<b>Overflow / error</b>", styles["small"]),
        ]]
        for check in checks:
            responsive_count += 1
            metrics = check.get("metrics") or {}
            label = f"{check.get('device') or 'Device'} · {check.get('width') or 'N/A'} × {check.get('height') or 'N/A'}"
            outcome = check.get("error") or ("Horizontal overflow detected" if metrics.get("horizontalOverflow") is True else "No horizontal overflow recorded" if metrics.get("horizontalOverflow") is False else "Not measured")
            check_rows.append([
                Paragraph(_s(label, 90), styles["small"]),
                fmt(metrics.get("loadMs"), " ms"),
                fmt(metrics.get("fcpMs"), " ms"),
                fmt(metrics.get("lcpMs"), " ms"),
                fmt(metrics.get("cls")),
                Paragraph(_s(outcome, 220), styles["small"]),
            ])
        story.append(_table(check_rows, [43 * mm, 22 * mm, 22 * mm, 22 * mm, 18 * mm, 49 * mm]))
    if responsive_count == 0:
        story.append(Paragraph("No per-page responsive checks were recorded.", styles["small"]))

    # Rank the slowest measured pages and explicitly list layout overflow.
    measured_lcp = [(float((p.get("metrics") or {}).get("lcpMs")), p) for p in pages
                    if isinstance((p.get("metrics") or {}).get("lcpMs"), (int, float))]
    measured_ttfb = [(float((p.get("metrics") or {}).get("ttfbMs")), p) for p in pages
                     if isinstance((p.get("metrics") or {}).get("ttfbMs"), (int, float))]
    overflow_pages = [p for p in pages if (p.get("metrics") or {}).get("horizontalOverflow") is True]
    story.append(Paragraph("Performance observations and engineering priorities", styles["h1"]))
    if measured_lcp:
        value, page = max(measured_lcp, key=lambda item: item[0])
        story.append(Paragraph(
            f"Highest measured LCP: <b>{value:.0f} ms</b> on <b>{_s(page.get('title') or page.get('url'), 160)}</b>. "
            "Inspect the largest above-the-fold image or element, image dimensions and formats, font loading, render-blocking CSS and client-side JavaScript on this route.",
            styles["body"]))
    else:
        story.append(Paragraph("LCP was not available for the recorded pages. No LCP-based ranking can be made.", styles["small"]))
    if measured_ttfb:
        value, page = max(measured_ttfb, key=lambda item: item[0])
        story.append(Paragraph(
            f"Highest measured TTFB: <b>{value:.0f} ms</b> on <b>{_s(page.get('title') or page.get('url'), 160)}</b>. "
            "Review server-side processing, database calls, cache headers, CDN routing and upstream API latency for this route.",
            styles["body"]))
    else:
        story.append(Paragraph("TTFB was not available for the recorded pages. No server-response ranking can be made.", styles["small"]))
    if overflow_pages:
        story.append(Paragraph(
            "Horizontal overflow was recorded on: " + " · ".join(_s(p.get("title") or p.get("url") or "Page", 100) for p in overflow_pages[:30]) +
            ". Inspect fixed-width containers, tables, navigation bars, media elements and grid minimum widths at the affected viewport.",
            styles["callout"]))
    else:
        story.append(Paragraph("No page-level horizontal overflow was recorded in the available measurements. This does not guarantee that every device or browser is free of layout issues.", styles["small"]))

    story += [
        Paragraph("Metric definitions", styles["h1"]),
        Paragraph("<b>TTFB:</b> time to first byte, a measure of the wait for the first response bytes. <b>FCP:</b> first contentful paint, when the browser first renders visible content. <b>LCP:</b> largest contentful paint, when the largest visible content element is rendered. <b>CLS:</b> cumulative layout shift, a measure of unexpected visual movement. <b>Load:</b> the browser's recorded load-event timing. <b>Horizontal overflow:</b> whether the document was wider than the tested viewport.", styles["body"]),
        Paragraph("Interpretation and limitations", styles["h1"]),
        Paragraph("These are browser-lab observations from the recorded run, not field measurements from real users. Results can vary with network conditions, server load, cache state, geographic region, browser version, authentication state and third-party services. Device profiles are viewport emulations; they are not physical-device certification. Compare the same route, viewport and test conditions when checking regressions.", styles["body"]),
        Paragraph(
            f"Execution budget: {coverage.get('executionBudgetSeconds', 'Not recorded')} seconds · "
            f"Budget reached: {coverage.get('executionBudgetReached', 'Not recorded')} · "
            f"Responsive checks recorded: {responsive_count} · Device profiles recorded: {len(matrix)}.",
            styles["small"]),
    ]

    doc.build(story, onFirstPage=_header_footer, onLaterPages=_header_footer)
    return out.getvalue()


def build_usage_guide_pdf(report: dict, screenshots: dict[str, bytes] | None = None) -> bytes:
    styles = _styles()
    out, doc = _document("AUTONOMIQ Professional Website User Manual")
    raw_pages = report.get("pages") or []
    shots = _screenshot_groups(screenshots or {})
    used: set[str] = set()

    # Deduplicate final destinations but retain all source screenshot indexes and redirect aliases.
    pages, by_route = [], {}
    for source_index, original in enumerate(raw_pages, start=1):
        page = dict(original or {})
        route = str(page.get("url") or page.get("requestedUrl") or "")
        key = route.split("#", 1)[0].rstrip("/") or "/"
        if key in by_route:
            existing = by_route[key]
            existing.setdefault("_sourceIndices", []).append(source_index)
            aliases = existing.setdefault("redirectAliases", [])
            requested = str(page.get("requestedUrl") or "")
            if requested and requested != route and requested not in aliases:
                aliases.append(requested)
            for alias in page.get("redirectAliases") or []:
                if alias not in aliases:
                    aliases.append(alias)
            for field in ("headings", "navigation", "controls", "forms"):
                target = existing.setdefault("guide", {}).setdefault(field, [])
                seen_items = {str(item) for item in target}
                for item in ((page.get("guide") or {}).get(field) or []):
                    if str(item) not in seen_items:
                        target.append(item)
                        seen_items.add(str(item))
            existing.setdefault("responsiveChecks", []).extend(page.get("responsiveChecks") or [])
            existing.setdefault("interactions", {}).setdefault("details", []).extend(
                ((page.get("interactions") or {}).get("details") or []))
            continue
        page["_sourceIndices"] = [source_index]
        by_route[key] = page
        pages.append(page)

    auth = report.get("authentication") if isinstance(report.get("authentication"), dict) else {}
    coverage = report.get("coverage") if isinstance(report.get("coverage"), dict) else {}
    target_url = str(report.get("targetUrl") or "Target website not recorded")
    story = [
        Spacer(1, 14 * mm),
        Paragraph("Website User Manual", styles["cover"]),
        Paragraph(_s(target_url, 500), styles["subtitle"]),
        Paragraph("AUTONOMIQ Website Lab · Professional operating reference", styles["subtitle"]),
        Paragraph("Browser evidence date: " + _s(report.get("generatedAt") or "Not recorded", 120), styles["small"]),
        Paragraph("Purpose and audience", styles["h1"]),
        Paragraph("This manual is written for first-time users, everyday operators and website administrators. It explains the pages, navigation, forms and controls that were visible during the recorded browser assessment. Instructions are based on captured evidence; an action is described as successful only when the browser observed an outcome.", styles["body"]),
        Paragraph("How to use this manual", styles["h1"]),
        Paragraph("Start with Before you begin, then use the Website map to locate the relevant page. Each page chapter explains its visible sections, navigation, fields, controls and recorded outcomes. Screenshots are placed with the page they document. Use the evidence labels to distinguish verified behaviour from untested actions.", styles["body"]),
        Paragraph("Before you begin", styles["h1"]),
        Paragraph("Open the website using the address on this cover in a current browser. If the website requires an account, use an account issued or registered for that website. Keep passwords and one-time codes private. Complete the site's normal MFA, SSO or CAPTCHA checks yourself when required.", styles["body"]),
        Paragraph("Understanding the evidence labels", styles["h1"]),
    ]
    status_rows = [
        [Paragraph("<b>Status</b>", styles["small"]), Paragraph("<b>Meaning</b>", styles["small"])],
        [Paragraph("PASSED", styles["small"]), Paragraph("The browser observed the expected visible result or navigation.", styles["small"])],
        [Paragraph("NO CHANGE", styles["small"]), Paragraph("The action was attempted, but no visible page-state change was detected.", styles["small"])],
        [Paragraph("FAILED", styles["small"]), Paragraph("The browser could not complete the action or recorded an error.", styles["small"])],
        [Paragraph("SKIPPED", styles["small"]), Paragraph("The action was deliberately not triggered, commonly because it submits data or changes account state.", styles["small"])],
        [Paragraph("NEEDS CONFIRMATION", styles["small"]), Paragraph("The action may have an external, destructive or consequential effect and requires an authorized person.", styles["small"])],
        [Paragraph("NOT TESTED", styles["small"]), Paragraph("The control was visible, but no individual interaction result was recorded.", styles["small"])],
    ]
    story.append(_table(status_rows, [42 * mm, 134 * mm]))

    has_login = any(
        any(str(field.get("type", "")).lower() == "password"
            for form in ((page.get("guide") or {}).get("forms") or [])
            for field in (form.get("fields") or []))
        for page in pages)
    if has_login or auth.get("attempted"):
        story += [
            Paragraph("Signing in and account access", styles["h1"]),
            Paragraph("Open the website's own Sign in or Log in page. Enter the username or email address registered with this website, then enter its password. Do not use your AUTONOMIQ account unless it is also the account for the target website. Never include passwords, recovery codes or one-time codes in screenshots or reports.", styles["body"]),
        ]
        if auth.get("verified"):
            story.append(Paragraph("Authentication was verified during this audit. The browser observed the signed-in destination: " + _s(auth.get("destinationUrl") or "Destination URL not recorded", 400), styles["callout"]))
        else:
            story.append(Paragraph("Authentication was not verified during this audit. A visible login form is not proof of successful sign-in. Protected pages and account-only actions remain unverified until an authorized test account completes the website's login flow.", styles["callout"]))
        for item in shots:
            if item["name"] in {"login-page-desktop.png", "authenticated-destination-desktop.png"}:
                used.add(item["name"])
                caption = "Sign-in page before credentials were entered" if item["name"] == "login-page-desktop.png" else "Signed-in destination after authentication verification"
                story.extend(_image_flow(caption, item["bytes"], styles, width=170 * mm, max_height=190 * mm))

    story.append(Paragraph("Website map and coverage", styles["h1"]))
    route_rows = [[Paragraph("<b>Page</b>", styles["small"]), Paragraph("<b>Address</b>", styles["small"]), Paragraph("<b>Status</b>", styles["small"]), Paragraph("<b>Interactions</b>", styles["small"])]]
    for i, page in enumerate(pages, start=1):
        inter = page.get("interactions") or {}
        route_rows.append([
            Paragraph(_s(page.get("title") or f"Page {i}", 100), styles["small"]),
            Paragraph(_s(page.get("url") or page.get("requestedUrl") or "Not recorded", 250), styles["small"]),
            Paragraph("Rendered" if page.get("testable") else "Not fully verified", styles["small"]),
            Paragraph(f"{inter.get('tested', 0)} tested · {inter.get('skipped', 0)} skipped", styles["small"]),
        ])
    if len(route_rows) > 1:
        story.append(_table(route_rows, [42 * mm, 72 * mm, 30 * mm, 32 * mm]))
    else:
        story.append(Paragraph("No website pages were recorded in this audit.", styles["callout"]))
    story.append(Paragraph(
        f"Unique destinations documented: {len(pages)} · Pages discovered: {coverage.get('pagesDiscovered', len(raw_pages))} · "
        f"Pages tested: {report.get('pagesTested', 0)} · Viewport profiles tested: {coverage.get('viewportProfilesTested', 0)}.",
        styles["small"]))

    for index, page in enumerate(pages, start=1):
        guide = page.get("guide") or {}
        url = str(page.get("url") or page.get("requestedUrl") or "")
        title = str(page.get("title") or url or f"Page {index}")
        interactions = (page.get("interactions") or {}).get("details") or []
        source_indices = page.get("_sourceIndices") or [index]
        story += [PageBreak(), Paragraph(f"{index}. {_s(title, 180)}", styles["h1"]), Paragraph(_s(url, 500), styles["subtitle"])]
        if not page.get("testable"):
            story.append(Paragraph("This destination was discovered but was not fully verified in Chromium. The instructions below are limited to the visible page evidence.", styles["callout"]))
        if page.get("requestedUrl") and page.get("requestedUrl") != url:
            story.append(Paragraph("Requested address: " + _s(page.get("requestedUrl"), 500), styles["small"]))
        if page.get("redirectAliases"):
            story.append(Paragraph("Other requested paths that reached this destination: " + " · ".join(_s(x, 200) for x in page.get("redirectAliases", [])[:20]), styles["small"]))

        story.append(Paragraph("Purpose and visible sections", styles["h2"]))
        headings = guide.get("headings") or []
        if headings:
            story.append(Paragraph("The browser identified these visible page headings. They describe the page structure, not proof that every feature in each section works.", styles["body"]))
            for heading in headings[:30]:
                story.append(Paragraph("• " + _s(heading, 180), styles["bullet"]))
        else:
            story.append(Paragraph("No labelled headings were extracted. Use the screenshots as the visual reference and do not infer the purpose of unlabeled icons.", styles["callout"]))

        navigation = guide.get("navigation") or []
        story.append(Paragraph("Navigation and destinations", styles["h2"]))
        if navigation:
            nav_rows = [[Paragraph("<b>Option</b>", styles["small"]), Paragraph("<b>Recorded destination</b>", styles["small"])]]
            for item in navigation[:60]:
                nav_rows.append([Paragraph(_s(item.get("label") or "Unnamed item", 100), styles["small"]),
                                 Paragraph(_s(item.get("href") or "No direct URL recorded; this may be an in-page control.", 350), styles["small"])])
            story.append(_table(nav_rows, [54 * mm, 122 * mm]))
        else:
            story.append(Paragraph("No labelled navigation links were extracted from this page.", styles["small"]))

        forms = guide.get("forms") or []
        story.append(Paragraph("Forms and input fields", styles["h2"]))
        if forms:
            for form_no, form in enumerate(forms[:12], start=1):
                story.append(Paragraph(f"Form {form_no} · method {_s(str(form.get('method') or 'unknown').upper(), 20)}", styles["caption"]))
                field_rows = [[Paragraph("<b>Field</b>", styles["small"]), Paragraph("<b>Type</b>", styles["small"]), Paragraph("<b>Requirement</b>", styles["small"]), Paragraph("<b>How to use it</b>", styles["small"])]]
                for field in (form.get("fields") or [])[:40]:
                    label, kind = str(field.get("label") or "Unlabelled field"), str(field.get("type") or "text").lower()
                    instruction = "Enter the value requested by the field label."
                    if kind == "password": instruction = "Enter the password for this target website. Keep it private."
                    elif kind == "email": instruction = "Enter an email address registered with this target website."
                    elif kind in {"checkbox", "radio"}: instruction = "Select only the option that matches your intended choice."
                    elif kind == "file": instruction = "Choose the requested file and confirm the destination and sharing permissions before uploading."
                    field_rows.append([
                        Paragraph(_s(label, 100), styles["small"]), Paragraph(_s(kind, 24), styles["small"]),
                        Paragraph("Required" if field.get("required") else "Optional", styles["small"]),
                        Paragraph(_s(instruction, 240), styles["small"]),
                    ])
                if len(field_rows) > 1:
                    story.append(_table(field_rows, [42 * mm, 22 * mm, 25 * mm, 87 * mm]))
            story.append(Paragraph("The browser inspected field labels and validation metadata. Forms were not submitted unless the audit explicitly records an authorized, verified submission.", styles["callout"]))
        else:
            story.append(Paragraph("No form fields were detected on this page.", styles["small"]))

        controls = guide.get("controls") or []
        story.append(Paragraph("Buttons, menus and page controls", styles["h2"]))
        if controls:
            by_label = defaultdict(list)
            for action in interactions:
                by_label[str(action.get("label") or "").strip().lower()].append(action)
            control_rows = [[Paragraph("<b>Control</b>", styles["small"]), Paragraph("<b>Type</b>", styles["small"]), Paragraph("<b>Observed outcome</b>", styles["small"])]]
            for control in controls[:100]:
                label = str(control.get("label") or "Unnamed control")
                match = (by_label.get(label.strip().lower()) or [])
                observed = match.pop(0) if match else None
                if observed:
                    status = str(observed.get("status") or "unknown").replace("_", " ").upper()
                    outcome = status + ": " + str(observed.get("observedResult") or observed.get("reason") or "No visible result recorded.")
                else:
                    outcome = "NOT TESTED: visible control, but no individual interaction result was recorded."
                control_rows.append([
                    Paragraph(_s(label, 120), styles["small"]),
                    Paragraph(_s(control.get("role") or "control", 35), styles["small"]),
                    Paragraph(_s(outcome, 360), styles["small"]),
                ])
            story.append(_table(control_rows, [48 * mm, 28 * mm, 100 * mm]))
        else:
            story.append(Paragraph("No labelled controls were extracted from this page.", styles["small"]))

        if interactions:
            story.append(Paragraph("Observed interaction walkthrough", styles["h2"]))
            action_rows = [[Paragraph("<b>Action</b>", styles["small"]), Paragraph("<b>Status</b>", styles["small"]), Paragraph("<b>What the browser observed</b>", styles["small"])]]
            for step, action in enumerate(interactions[:100], start=1):
                action_rows.append([
                    Paragraph(_s(f"{step}. {action.get('label') or 'Unnamed action'}", 150), styles["small"]),
                    Paragraph(_s(str(action.get("status") or "unknown").replace("_", " ").upper(), 35), styles["small"]),
                    Paragraph(_s(action.get("observedResult") or action.get("reason") or "No visible result was recorded.", 400), styles["small"]),
                ])
            story.append(_table(action_rows, [55 * mm, 27 * mm, 94 * mm]))
        else:
            story.append(Paragraph("No individual interaction outcomes were recorded. Use the page map and screenshots as reference only; do not assume that visible controls are functional.", styles["callout"]))

        # Every route-specific screenshot is attached to its page, including legacy duplicate-route indexes.
        page_shots = []
        for source_index in source_indices:
            prefixes = (f"page-{source_index:02d}-", f"section-{source_index:02d}-", f"interaction-{source_index:02d}-")
            for item in shots:
                if item["name"].startswith(prefixes) and item["name"] not in used:
                    page_shots.append(item)
        if index == 1:
            for item in shots:
                if item["name"] in {"desktop-home.png", "tablet-home.png", "mobile-home.png"} and item["name"] not in used:
                    page_shots.append(item)
        if page_shots:
            story.append(Paragraph("Screenshots and visual reference", styles["h2"]))
            for item in page_shots:
                used.add(item["name"])
                story.extend(_image_flow(item["name"], item["bytes"], styles, width=170 * mm, max_height=190 * mm))
                story.append(Spacer(1, 2 * mm))

    story += [
        PageBreak(),
        Paragraph("Common issues and recovery guidance", styles["h1"]),
        Paragraph("Page does not open", styles["h2"]),
        Paragraph("Check the address and network connection, and confirm whether the website requires sign-in. Complete MFA, SSO or CAPTCHA through the website's own flow. A route marked not verified must not be treated as accessible.", styles["body"]),
        Paragraph("A button appears not to work", styles["h2"]),
        Paragraph("NO CHANGE means the browser saw no visible state change; FAILED means the action could not be completed; NOT TESTED means no action was attempted. Confirm the intended behaviour with the website owner before repeating a consequential action.", styles["body"]),
        Paragraph("A form cannot be submitted", styles["h2"]),
        Paragraph("Review required fields, formats and inline validation messages. The audit intentionally avoids submitting forms that could create records, send messages, upload files or change account data without authorization.", styles["body"]),
        Paragraph("A page is difficult to use on a phone", styles["h2"]),
        Paragraph("Use the Performance and Responsive Report to locate the affected viewport and any recorded horizontal overflow. Compare the same route at the listed desktop, tablet and mobile dimensions.", styles["body"]),
        Paragraph("Audit findings and recommended corrections", styles["h1"]),
    ]
    findings = report.get("findings") or []
    if findings:
        order = {"critical": 0, "high": 1, "medium": 2, "low": 3, "info": 4}
        for finding in sorted(findings, key=lambda item: order.get(str(item.get("severity", "info")).lower(), 5)):
            severity = str(finding.get("severity") or "info").upper()
            story.append(KeepTogether([
                Paragraph(f"<b>{_s(severity, 20)} · {_s(finding.get('title') or 'Finding', 180)}</b>", styles["h3"]),
                Paragraph(_s(finding.get("description") or "", 900), styles["body"]),
                Paragraph("<b>Evidence:</b> " + _s(finding.get("evidence") or "No specific evidence recorded.", 700), styles["small"]),
                Paragraph("<b>Recommended correction:</b> " + _s(finding.get("recommendation") or "Investigate and retest.", 900), styles["body"]),
                HRFlowable(width="100%", color=BORDER, thickness=.5),
            ]))
    else:
        story.append(Paragraph("No findings were recorded by the checks that ran. This does not prove that untested pages or actions are defect-free.", styles["callout"]))

    story += [
        Paragraph("What the audit does not do", styles["h1"]),
        Paragraph("The browser does not submit forms, send messages, place orders, make payments, publish content, delete records, change account security settings or perform other consequential actions without explicit authorization. These actions are marked as skipped or awaiting confirmation. A screenshot records the displayed state at capture time; it is not a recording of every interaction.", styles["body"]),
        Paragraph("Coverage and limitations", styles["h1"]),
        Paragraph(
            f"Unique destinations documented: {len(pages)} · Pages discovered: {coverage.get('pagesDiscovered', len(raw_pages))} · "
            f"Pages attempted: {report.get('pagesAttempted', 'not recorded')} · Pages tested: {report.get('pagesTested', 0)} · "
            f"Forms checked: {coverage.get('formsChecked', 'not recorded')} · Controls tested: {coverage.get('controlsTested', 0)} · "
            f"Viewport profiles tested: {coverage.get('viewportProfilesTested', 0)}.",
            styles["body"]),
        Paragraph("A crawl can be limited by authentication, site permissions, inaccessible routes, rate limits, bot protection, browser time limits or pages that load only after user-specific actions. These limitations are recorded rather than presented as successful tests.", styles["callout"]),
    ]

    # Preserve every screenshot that was not associated with a route chapter.
    remaining = [item for item in shots if item["name"] not in used]
    if remaining:
        story += [PageBreak(), Paragraph("Appendix · Additional browser evidence", styles["h1"])]
        story.append(Paragraph(f"{len(remaining)} additional screenshot(s) were captured. They are included here so that no available browser evidence is silently omitted.", styles["body"]))
        for item in remaining:
            used.add(item["name"])
            story.extend(_image_flow(item["name"], item["bytes"], styles, width=170 * mm, max_height=190 * mm))

    doc.build(story, onFirstPage=_header_footer, onLaterPages=_header_footer)
    return out.getvalue()

