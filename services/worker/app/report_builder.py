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
            Paragraph(_s(page.get("title") or page.get("url"), 160), styles["small"]),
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
    out, doc = _document("AUTONOMIQ Performance and Responsive Report")
    pages = report.get("pages") or []
    story = [
        Spacer(1, 12*mm),
        Paragraph("Performance & responsive report", styles["cover"]),
        Paragraph(_s(report.get("targetUrl"), 500), styles["subtitle"]),
        Paragraph("Measurements are from the recorded Chromium session; values marked N/A were not available.", styles["small"]),
        Paragraph("Performance summary", styles["h1"]),
        Paragraph(f"Pages tested: <b>{report.get('pagesTested', 0)}</b> · Browser duration: <b>{report.get('durationMs', '—')} ms</b> · Average response time (TTFB): <b>{report.get('responseTimeMs', '—')} ms</b>", styles["body"]),
    ]
    rows = [[Paragraph("<b>Page</b>", styles["small"]), Paragraph("<b>HTTP</b>", styles["small"]), Paragraph("<b>TTFB</b>", styles["small"]), Paragraph("<b>FCP</b>", styles["small"]), Paragraph("<b>LCP</b>", styles["small"]), Paragraph("<b>Load</b>", styles["small"]), Paragraph("<b>Overflow</b>", styles["small"])]]
    for page in pages:
        m = page.get("metrics") or {}
        rows.append([
            Paragraph(_s(page.get("title") or page.get("url"), 100), styles["small"]),
            str(page.get("httpStatus") or "—"),
            str(m.get("ttfbMs") if m.get("ttfbMs") is not None else "N/A"),
            str(m.get("fcpMs") if m.get("fcpMs") is not None else "N/A"),
            str(m.get("lcpMs") if m.get("lcpMs") is not None else "N/A"),
            str(m.get("loadMs") if m.get("loadMs") is not None else "N/A"),
            str(m.get("horizontalOverflow") if m.get("horizontalOverflow") is not None else "N/A"),
        ])
    story += [Paragraph("Per-page browser metrics", styles["h1"]), _table(rows, [61*mm, 15*mm, 19*mm, 18*mm, 18*mm, 19*mm, 21*mm])]
    story.append(Paragraph("Responsive device matrix", styles["h1"]))
    matrix = report.get("viewportResults") or []
    rows = [[Paragraph("<b>Device</b>", styles["small"]), Paragraph("<b>Category</b>", styles["small"]), Paragraph("<b>Viewport</b>", styles["small"]), Paragraph("<b>Load</b>", styles["small"]), Paragraph("<b>FCP</b>", styles["small"]), Paragraph("<b>LCP</b>", styles["small"]), Paragraph("<b>Overflow</b>", styles["small"])]]
    for item in matrix:
        m = item.get("metrics") or {}
        rows.append([
            Paragraph(_s(item.get("device"), 80), styles["small"]),
            _s(item.get("group") or item.get("maker") or "—", 40),
            f"{item.get('width')} × {item.get('height')}",
            str(m.get("loadMs") if m.get("loadMs") is not None else "N/A"),
            str(m.get("fcpMs") if m.get("fcpMs") is not None else "N/A"),
            str(m.get("lcpMs") if m.get("lcpMs") is not None else "N/A"),
            str(m.get("horizontalOverflow") if m.get("horizontalOverflow") is not None else "N/A"),
        ])
    if len(rows) > 1:
        story.append(_table(rows, [42*mm, 28*mm, 27*mm, 17*mm, 17*mm, 17*mm, 23*mm]))
    else:
        story.append(Paragraph("No device viewport results were recorded.", styles["callout"]))
    story.append(Paragraph("Per-page responsive checks", styles["h1"]))
    for page in pages:
        checks = page.get("responsiveChecks") or []
        if not checks:
            continue
        story.append(Paragraph(_s(page.get("title") or page.get("url"), 140), styles["h2"]))
        for check in checks:
            m = check.get("metrics") or {}
            result = f"{check.get('device')} {check.get('width')} × {check.get('height')}: "
            result += f"load {m.get('loadMs', 'N/A')} ms, FCP {m.get('fcpMs', 'N/A')} ms, LCP {m.get('lcpMs', 'N/A')} ms, overflow {m.get('horizontalOverflow', 'N/A')}"
            if check.get("error"):
                result += " — " + str(check["error"])
            story.append(Paragraph("• " + _s(result, 500), styles["small"]))
    story.append(Paragraph("Interpretation", styles["h1"]))
    story.append(Paragraph("LCP (Largest Contentful Paint) reflects when the main visible content is rendered; FCP reflects the first visible content; TTFB reflects server response start. Compare the same page and same viewport when checking regressions. These browser measurements are observations from this run, not a synthetic guarantee of real-user performance.", styles["body"]))
    doc.build(story, onFirstPage=_header_footer, onLaterPages=_header_footer)
    return out.getvalue()


def build_usage_guide_pdf(report: dict, screenshots: dict[str, bytes] | None = None) -> bytes:
    styles = _styles()
    out, doc = _document("Website User Guide")
    pages = report.get("pages") or []
    shot_items = _screenshot_groups(screenshots or {})
    story = [
        Spacer(1, 12*mm),
        Paragraph("Website user guide", styles["cover"]),
        Paragraph(_s(report.get("targetUrl"), 500), styles["subtitle"]),
        Paragraph("A practical guide generated from the pages, labels, forms, controls and browser evidence observed during this audit.", styles["body"]),
        Paragraph("How to use this guide", styles["h1"]),
        Paragraph("Each chapter describes one page of the submitted website. Screenshots show the actual page captured by Chromium. Control outcomes are labelled as verified, no visible change, failed, skipped, or awaiting confirmation. A description is not a claim that an action completed unless the browser observed the result.", styles["body"]),
    ]
    has_login = any(
        any(str(field.get("type", "")).lower() == "password" for form in ((p.get("guide") or {}).get("forms") or []) for field in (form.get("fields") or []))
        for p in pages
    )
    auth = report.get("authentication") if isinstance(report.get("authentication"), dict) else {}
    login_shots = [item for item in shot_items if item["name"] == "login-page-desktop.png"]
    if has_login or auth.get("attempted"):
        story += [
            Paragraph("Signing in to this website", styles["h1"]),
            Paragraph("1. Open the website's own Sign in / Log in page. Confirm that the address bar shows the correct website domain.", styles["body"]),
            Paragraph("2. In the Email address / Username field, enter the email address or username you registered with this website. This is the account for the submitted website, not your AUTONOMIQ account.", styles["body"]),
            Paragraph("3. In the Password field, enter the password you created for this website. Use the eye icon only if you need to check what you typed. Never share your password in a report or screenshot.", styles["body"]),
            Paragraph("4. Select the website's Sign in / Log in button once. Wait for the destination page to load. A successful login should take you to the signed-in workspace or dashboard and the login form should disappear.", styles["body"]),
            Paragraph("5. If the website shows an error, remain on the login page, asks for a one-time code, or displays CAPTCHA / SSO, follow the website's own recovery or verification flow. This audit records authentication as unverified unless the browser confirms the post-login state.", styles["callout"]),
            Paragraph("6. If you do not have an account, use Create account / Sign up. If you cannot remember your password, use Forgot password and follow the email sent by the website. Do not invent credentials or use another person's account.", styles["body"]),
        ]
        if auth.get("attempted"):
            auth_status = "Verified" if auth.get("verified") else "Not verified"
            story.append(Paragraph(f"Authentication result: <b>{_s(auth_status)}</b>. " + _s(auth.get("destinationUrl") or auth.get("loginUrl") or "No destination URL recorded", 400), styles["callout"]))
        for item in login_shots:
            story.extend(_image_flow("Actual website login page (credentials not entered in this screenshot)", item["bytes"], styles, width=170*mm, max_height=180*mm))
    for index, page in enumerate(pages, start=1):
        guide = page.get("guide") or {}
        url = str(page.get("url") or "")
        title = str(page.get("title") or url or f"Page {index}")
        story += [PageBreak(), Paragraph(f"{index}. {_s(title, 180)}", styles["h1"]), Paragraph(_s(url, 500), styles["subtitle"])]
        if not page.get("testable"):
            story.append(Paragraph("This page was discovered but not fully verified in Chromium. The instructions below are limited to the visible metadata and screenshots, if any.", styles["callout"]))
        headings = guide.get("headings") or []
        if headings:
            story.append(Paragraph("What this page contains", styles["h2"]))
            for heading in headings[:24]:
                story.append(Paragraph("• " + _s(heading, 160), styles["bullet"]))
        nav = guide.get("navigation") or []
        if nav:
            story.append(Paragraph("Navigation options", styles["h2"]))
            for item in nav[:30]:
                story.append(Paragraph("• <b>" + _s(item.get("label") or "Link", 100) + "</b> — opens " + _s(item.get("href") or "destination not recorded", 320), styles["bullet"]))
        forms = guide.get("forms") or []
        if forms:
            story.append(Paragraph("Forms and fields", styles["h2"]))
            for form_no, form in enumerate(forms[:12], start=1):
                story.append(Paragraph(f"Form {form_no} · method {_s(form.get('method') or 'unknown', 20)}", styles["caption"]))
                for field in (form.get("fields") or [])[:24]:
                    label = str(field.get("label") or "Unlabelled field")
                    field_type = str(field.get("type") or "text")
                    required = "Required" if field.get("required") else "Optional"
                    instruction = "Enter the value requested by the label."
                    if field_type == "password":
                        instruction = "Enter the password you created for this website. Keep it private."
                    elif field_type in {"email"}:
                        instruction = "Enter the email address registered with this website."
                    elif field_type in {"checkbox", "radio"}:
                        instruction = "Select this option only if it matches your intended preference."
                    story.append(Paragraph(f"• <b>{_s(label, 100)}</b> ({_s(field_type, 30)}, {_s(required, 20)}): {_s(instruction, 220)}", styles["bullet"]))
        controls = guide.get("controls") or []
        interactions = (page.get("interactions") or {}).get("details") or []
        by_label = {str(x.get("label") or "").strip().lower(): x for x in interactions}
        if controls:
            story.append(Paragraph("Buttons, menus and options", styles["h2"]))
            for control in controls[:60]:
                label = str(control.get("label") or "Unnamed control")
                observed = by_label.get(label.strip().lower())
                if observed:
                    status = str(observed.get("status") or "unknown").replace("_", " ").upper()
                    reason = str(observed.get("reason") or "")
                    observed = str(observed.get("observedResult") or "")
                    result_text = f"Observed result: {status}. {observed}. {reason}".strip()
                else:
                    result_text = "Observed result: Not individually exercised in this run."
                story.append(Paragraph(f"• <b>{_s(label, 120)}</b> ({_s(control.get('role') or 'control', 30)}): {_s(result_text, 300)}", styles["bullet"]))
        if interactions:
            story.append(Paragraph("Step-by-step interaction walkthrough", styles["h2"]))
            story.append(Paragraph(
                "The following steps are ordered from the actual desktop browser session. Each entry records the control AUTONOMIQ located, the action attempted, the visible result observed after the page settled, and whether the result was verified. A skipped or unchanged control is not presented as a working feature.",
                styles["body"]
            ))
            for step_no, action in enumerate(interactions[:160], start=1):
                label = str(action.get("label") or "Unnamed option")
                status = str(action.get("status") or "unknown").replace("_", " ").upper()
                observed = str(action.get("observedResult") or "No visible result was recorded.")
                reason = str(action.get("reason") or "")
                viewport = str(action.get("viewport") or "viewport not recorded")
                click_ms = action.get("clickMs")
                settle_ms = action.get("settleMs")
                timing = []
                if isinstance(click_ms, (int, float)):
                    timing.append(f"click {int(click_ms)} ms")
                if isinstance(settle_ms, (int, float)):
                    timing.append(f"page settle {int(settle_ms)} ms")
                timing_text = " · ".join(timing)
                story.append(Paragraph(
                    f"<b>Step {step_no}. {_s(label, 140)}</b> — {_s(status, 40)}",
                    styles["caption"]
                ))
                story.append(Paragraph(
                    f"<b>What happened:</b> {_s(observed, 420)}",
                    styles["body"]
                ))
                story.append(Paragraph(
                    f"<b>Verification:</b> {_s(reason, 300)} · <b>Viewport:</b> {_s(viewport, 80)}"
                    + (f" · <b>Timing:</b> {_s(timing_text, 80)}" if timing_text else ""),
                    styles["small"]
                ))
        if not headings and not nav and not forms and not controls:
            story.append(Paragraph("No labelled page sections, navigation items, forms or controls were extracted from this page. Use the screenshot as the primary visual reference; do not infer functionality from an unlabeled icon.", styles["callout"]))
        page_num = index
        candidates = [x for x in shot_items if x["name"].startswith(f"section-{page_num:02d}-") or x["name"].startswith(f"page-{page_num:02d}-")]
        if page_num == 1:
            candidates += [x for x in shot_items if x["name"] in {"desktop-home.png", "tablet-home.png", "mobile-home.png"}]
        if candidates:
            story.append(Paragraph("Page screenshots", styles["h2"]))
            for item in candidates:
                story.extend(_image_flow(item["name"], item["bytes"], styles, width=170*mm, max_height=190*mm))
                story.append(Spacer(1, 3*mm))
        page_interactions = [x for x in shot_items if x["kind"] == "interaction" and re.match(rf"interaction-{page_num:02d}-", x["name"])]
        if page_interactions:
            story.append(Paragraph("Screenshots of tested options", styles["h2"]))
            for item in page_interactions:
                story.extend(_image_flow(item["name"], item["bytes"], styles, width=170*mm, max_height=175*mm))
                story.append(Spacer(1, 3*mm))
    story += [
        PageBreak(),
        Paragraph("What the audit did not do", styles["h1"]),
        Paragraph("The audit avoids submitting forms, sending messages, placing orders, making payments, generating images or other AI outputs that may consume credits, uploading private files, deleting data, publishing content, changing account security settings, or performing other consequential actions without explicit authorization. These actions are marked as skipped or awaiting confirmation. A screenshot records what the browser displayed at that moment; it is not a recording of every interaction.", styles["body"]),
        Paragraph("If this website contains an image or content-generation tool, this guide documents the visible prompt fields and Generate controls. The browser does not spend credits or create sample content automatically. The task-specific execution and approval flow for generating sample content is not enabled in this version; the guide documents the visible controls but does not claim that a generated output was created.", styles["callout"]),
        Paragraph("If a page is missing", styles["h1"]),
        Paragraph("Check the audit coverage table. A page that was discovered but not inspected is not included as a verified instruction. Sign-in-only routes may require a valid test account. CAPTCHA, MFA, SSO, bot protection, inaccessible routes, rate limits and time limits can prevent the browser from completing a flow.", styles["body"]),
    ]
    doc.build(story, onFirstPage=_header_footer, onLaterPages=_header_footer)
    return out.getvalue()
