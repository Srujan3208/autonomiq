from __future__ import annotations

import html
import ipaddress
import io
import json
import socket
import time
from collections import defaultdict
from urllib.parse import urljoin, urlparse, urldefrag

from playwright.sync_api import sync_playwright, TimeoutError as PlaywrightTimeoutError
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak,
    KeepTogether, Image as ReportImage
)

MAX_PAGES = 12
MAX_LINKS_PER_PAGE = 80
NAV_TIMEOUT_MS = 22000
MAX_RUNTIME_SECONDS = 420
RESOLUTION_CACHE: dict[str, tuple[float, bool]] = {}


def _public_host(host: str) -> bool:
    host = host.strip().lower().rstrip(".")
    if not host or host in {"localhost", "metadata.google.internal"}:
        return False
    if host.endswith((".localhost", ".local", ".internal", ".test", ".invalid")):
        return False
    try:
        ip = ipaddress.ip_address(host.strip("[]"))
        return ip.is_global
    except ValueError:
        pass
    cached = RESOLUTION_CACHE.get(host)
    if cached and cached[0] > time.time():
        return cached[1]
    try:
        addresses = {item[4][0] for item in socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)}
        safe = bool(addresses) and all(ipaddress.ip_address(value).is_global for value in addresses)
    except (OSError, ValueError):
        safe = False
    RESOLUTION_CACHE[host] = (time.time() + 45, safe)
    return safe


def validate_target_url(value: str) -> str:
    if not isinstance(value, str) or len(value) > 2048:
        raise ValueError("Enter a valid public website URL.")
    parsed = urlparse(value.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise ValueError("Use a full website URL beginning with https:// or http://.")
    if parsed.username or parsed.password:
        raise ValueError("Website URLs must not contain usernames or passwords.")
    if parsed.port not in (None, 80, 443):
        raise ValueError("For safety, website tests support standard HTTP and HTTPS ports only.")
    if not _public_host(parsed.hostname):
        raise ValueError("This website resolves to a private, local or otherwise restricted network address.")
    return parsed.geturl()


def _safe_request_url(value: str) -> bool:
    try:
        parsed = urlparse(value)
        if parsed.scheme in {"data", "blob", "about"}:
            return True
        if parsed.scheme not in {"http", "https"} or not parsed.hostname:
            return False
        if parsed.username or parsed.password or parsed.port not in (None, 80, 443):
            return False
        return _public_host(parsed.hostname)
    except (ValueError, TypeError):
        return False


def _finding(items: list[dict], title: str, severity: str, category: str, description: str, evidence: str = "", recommendation: str = "") -> None:
    key = (title, category, evidence[:180])
    if any((x["title"], x["category"], x.get("evidence", "")[:180]) == key for x in items):
        return
    items.append({
        "title": title, "severity": severity, "category": category,
        "description": description[:700], "evidence": evidence[:500],
        "recommendation": recommendation[:700],
    })


def _page_metrics(page) -> dict:
    return page.evaluate("""() => {
      const n = performance.getEntriesByType('navigation')[0];
      const paints = performance.getEntriesByType('paint');
      const paint = name => paints.find(x => x.name === name)?.startTime ?? null;
      return {
        dnsMs: n ? Math.round(n.domainLookupEnd - n.domainLookupStart) : null,
        connectMs: n ? Math.round(n.connectEnd - n.connectStart) : null,
        ttfbMs: n ? Math.round(n.responseStart - n.requestStart) : null,
        domContentLoadedMs: n ? Math.round(n.domContentLoadedEventEnd) : null,
        loadMs: n ? Math.round(n.loadEventEnd) : null,
        fcpMs: paint('first-contentful-paint'),
        lcpMs: window.__autonomiqVitals?.lcp ?? null,
        cls: window.__autonomiqVitals?.cls ?? null,
        transferBytes: n ? n.transferSize : null,
        resourceCount: performance.getEntriesByType('resource').length,
        domNodes: document.getElementsByTagName('*').length,
        horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1
      };
    }""")


def _inspect_page(page, url: str, findings: list[dict], events: dict) -> dict:
    response_status = None
    response_headers = {}
    started = time.monotonic()
    try:
        response = page.goto(url, wait_until="domcontentloaded", timeout=NAV_TIMEOUT_MS)
        response_status = response.status if response else None
        response_headers = dict(response.headers) if response else {}
        page.wait_for_timeout(900)
    except PlaywrightTimeoutError:
        _finding(findings, "Page navigation timed out", "high", "Reliability",
                 "The page did not reach DOM content loaded within the configured timeout.", url,
                 "Reduce blocking scripts and server response time; inspect slow third-party resources.")
    except Exception as exc:
        _finding(findings, "Page could not be loaded", "high", "Reliability",
                 "The browser could not complete navigation to this page.", f"{url}: {str(exc)[:220]}",
                 "Check DNS, TLS, redirects, server availability and browser console errors.")
    if response_status and response_status >= 400:
        _finding(findings, "Page returned an HTTP error", "high" if response_status >= 500 else "medium",
                 "HTTP", f"The page returned HTTP {response_status}.", url,
                 "Fix the route or server response and verify the page with a normal browser session.")
    try:
        info = page.evaluate("""() => ({
          title: document.title || '',
          url: location.href,
          lang: document.documentElement.getAttribute('lang') || '',
          imagesWithoutAlt: [...document.images].filter(x => !x.hasAttribute('alt')).length,
          buttonsWithoutName: [...document.querySelectorAll('button,[role=button]')].filter(x => !(x.innerText || x.getAttribute('aria-label') || x.getAttribute('title') || '').trim()).length,
          inputsWithoutLabel: [...document.querySelectorAll('input,select,textarea')].filter(x => {
            if (x.type === 'hidden' || x.type === 'submit' || x.type === 'button') return false;
            return !(x.labels?.length || x.getAttribute('aria-label') || x.getAttribute('aria-labelledby'));
          }).length,
          linksWithoutName: [...document.querySelectorAll('a[href]')].filter(x => !(x.innerText || x.getAttribute('aria-label') || '').trim()).length,
          forms: document.forms.length,
          buttons: document.querySelectorAll('button,[role=button]').length,
          links: [...document.querySelectorAll('a[href]')].slice(0, 80).map(x => x.href),
          insecureForms: [...document.forms].filter(x => x.action && location.protocol === 'https:' && x.action.startsWith('http:')).length,
          mixedContent: [...document.querySelectorAll('img[src],script[src],iframe[src],link[href]')].filter(x => {
            const v = x.src || x.href || ''; return location.protocol === 'https:' && v.startsWith('http:');
          }).length
        })""")
    except Exception:
        info = {"title": "", "url": url, "links": []}
    metrics = _page_metrics(page)
    metrics["elapsedMs"] = round((time.monotonic() - started) * 1000)
    metrics["httpStatus"] = response_status
    for key, title, desc, rec in [
        ("imagesWithoutAlt", "Images missing alternative text", "Images are missing an alt attribute, which can make their content unavailable to screen-reader users.", "Add concise alt text to informative images and empty alt text to decorative images."),
        ("buttonsWithoutName", "Buttons without accessible names", "Some buttons do not expose an accessible name.", "Add visible text or an aria-label that describes each button's action."),
        ("inputsWithoutLabel", "Form controls without labels", "Some form controls have no associated label or accessible name.", "Associate every input with a label or an appropriate aria-label."),
        ("linksWithoutName", "Links without accessible names", "Some links have no text or accessible name.", "Give each link descriptive text or an accessible label."),
        ("insecureForms", "Form submits to an insecure URL", "A form on an HTTPS page submits to an HTTP endpoint.", "Use HTTPS for all form actions and verify the destination."),
        ("mixedContent", "Mixed-content resources", "An HTTPS page references one or more HTTP resources.", "Serve all page resources over HTTPS."),
    ]:
        count = int(info.get(key) or 0)
        if count:
            _finding(findings, title, "medium" if key not in {"insecureForms", "mixedContent"} else "high",
                     "Accessibility" if "label" in key.lower() or "name" in key.lower() or "alt" in key.lower() else "Security",
                     f"{count} issue(s) were detected on this page.", info.get("url", url),
                     rec)
    if not info.get("lang"):
        _finding(findings, "Document language is not declared", "low", "Accessibility",
                 "The root HTML element does not declare a language.", info.get("url", url),
                 "Set an accurate lang attribute on the html element.")
    if metrics.get("horizontalOverflow"):
        _finding(findings, "Horizontal overflow detected", "medium", "Responsive",
                 "The document is wider than the viewport and may require horizontal scrolling.", info.get("url", url),
                 "Inspect fixed-width elements, long strings, grids and media sizing at narrow viewports.")
    return {"url": info.get("url", url), "title": info.get("title", ""),
            "httpStatus": response_status, "headers": response_headers, "metrics": metrics,
            "forms": info.get("forms", 0), "buttons": info.get("buttons", 0),
            "links": info.get("links", [])}


def _security_headers(headers: dict, url: str, findings: list[dict]) -> None:
    if urlparse(url).scheme != "https":
        _finding(findings, "Website does not use HTTPS", "critical", "Security",
                 "The target website was reached over unencrypted HTTP.", url,
                 "Enable HTTPS and redirect all HTTP traffic to the secure origin.")
    checks = [
        ("strict-transport-security", "HSTS header missing", "medium", "Enable Strict-Transport-Security after confirming HTTPS is configured."),
        ("content-security-policy", "Content Security Policy missing", "medium", "Define a restrictive Content-Security-Policy and test it before enforcement."),
        ("x-content-type-options", "X-Content-Type-Options header missing", "low", "Set X-Content-Type-Options: nosniff."),
        ("referrer-policy", "Referrer-Policy header missing", "low", "Set an explicit Referrer-Policy appropriate to your application."),
        ("x-frame-options", "Clickjacking protection header missing", "medium", "Use frame-ancestors in CSP or an appropriate X-Frame-Options policy."),
    ]
    lowered = {str(k).lower(): str(v) for k, v in headers.items()}
    for key, title, severity, recommendation in checks:
        if key not in lowered:
            _finding(findings, title, severity, "Security",
                     f"The main document response does not include {key}.", url, recommendation)


def _make_pdf(report: dict, screenshots: dict[str, bytes] | None = None) -> bytes:
    output = io.BytesIO()
    doc = SimpleDocTemplate(output, pagesize=A4, rightMargin=17*mm, leftMargin=17*mm,
                            topMargin=16*mm, bottomMargin=16*mm, title="AUTONOMIQ Website Audit")
    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle(name="AuditTitle", parent=styles["Title"], fontSize=22, leading=27,
                              textColor=colors.HexColor("#34205c"), alignment=TA_CENTER, spaceAfter=5*mm))
    styles.add(ParagraphStyle(name="AuditSub", parent=styles["Normal"], fontSize=8, textColor=colors.HexColor("#667085"), alignment=TA_CENTER))
    styles.add(ParagraphStyle(name="AuditH", parent=styles["Heading2"], fontSize=13, leading=16,
                              textColor=colors.HexColor("#34205c"), spaceBefore=5*mm, spaceAfter=2*mm))
    styles.add(ParagraphStyle(name="AuditBody", parent=styles["BodyText"], fontSize=8.5, leading=12, spaceAfter=2*mm))
    styles.add(ParagraphStyle(name="AuditSmall", parent=styles["BodyText"], fontSize=7, leading=9))
    story = [
        Paragraph("AUTONOMIQ Website Audit", styles["AuditTitle"]),
        Paragraph(html.escape(report["targetUrl"]), styles["AuditSub"]),
        Paragraph(f"Generated {html.escape(report['generatedAt'])} · Scope: public pages only", styles["AuditSub"]),
        Spacer(1, 7*mm),
        Paragraph("Executive summary", styles["AuditH"]),
        Paragraph(html.escape(report["summary"]), styles["AuditBody"]),
    ]
    summary = report["summaryCounts"]
    data = [["Health score", "Pages tested", "Passed checks", "Findings"],
            [f"{report['score']}/100", str(report["pagesTested"]), str(summary["passed"]), str(summary["findings"])]]
    table = Table(data, colWidths=[42*mm]*4)
    table.setStyle(TableStyle([
        ("BACKGROUND", (0,0), (-1,0), colors.HexColor("#34205c")),
        ("TEXTCOLOR", (0,0), (-1,0), colors.white),
        ("FONTNAME", (0,0), (-1,-1), "Helvetica"),
        ("FONTSIZE", (0,0), (-1,-1), 8),
        ("BACKGROUND", (0,1), (-1,1), colors.HexColor("#f2eef9")),
        ("ALIGN", (0,0), (-1,-1), "CENTER"),
        ("GRID", (0,0), (-1,-1), .35, colors.HexColor("#ddd5ea")),
        ("TOPPADDING", (0,0), (-1,-1), 7), ("BOTTOMPADDING", (0,0), (-1,-1), 7),
    ]))
    story += [table]
    if screenshots:
        story.append(Paragraph("Browser evidence", styles["AuditH"]))
        for name, image_bytes in screenshots.items():
            story.append(Paragraph(html.escape(name), styles["AuditBody"]))
            try:
                story.append(ReportImage(io.BytesIO(image_bytes), width=165*mm, height=90*mm, kind="proportional"))
                story.append(Spacer(1, 3*mm))
            except Exception:
                story.append(Paragraph("Screenshot could not be embedded in the PDF.", styles["AuditSmall"]))
    story.append(Paragraph("Performance", styles["AuditH"]))
    perf_rows = [["Page", "TTFB", "FCP", "LCP", "Load"]]
    for p in report["pages"]:
        m = p["metrics"]
        perf_rows.append([html.escape(p["url"][:48]), *(f"{m.get(k)} ms" if m.get(k) is not None else "N/A"
                          for k in ("ttfbMs", "fcpMs", "lcpMs", "loadMs"))])
    perf = Table(perf_rows, colWidths=[66*mm, 25*mm, 25*mm, 25*mm, 25*mm], repeatRows=1)
    perf.setStyle(TableStyle([
        ("BACKGROUND", (0,0), (-1,0), colors.HexColor("#e9e3f2")),
        ("GRID", (0,0), (-1,-1), .3, colors.HexColor("#d8d1e2")),
        ("FONTSIZE", (0,0), (-1,-1), 7), ("VALIGN", (0,0), (-1,-1), "TOP"),
    ]))
    story += [perf, Paragraph("Findings and recommended corrections", styles["AuditH"])]
    severity_order = {"critical": 0, "high": 1, "medium": 2, "low": 3, "info": 4}
    for f in sorted(report["findings"], key=lambda x: severity_order.get(x["severity"], 5)):
        text = (f"<b>[{html.escape(f['severity'].upper())}] {html.escape(f['title'])}</b><br/>"
                f"{html.escape(f['description'])}<br/><font color='#667085'>Evidence: {html.escape(f.get('evidence','') or 'Not available')}</font><br/>"
                f"<b>Recommended fix:</b> {html.escape(f.get('recommendation',''))}")
        story.append(KeepTogether([Paragraph(text, styles["AuditBody"]), Spacer(1, 1*mm)]))
    story.append(Paragraph("Test coverage and limitations", styles["AuditH"]))
    story.append(Paragraph(
        "This is a bounded, non-destructive browser audit. It does not submit forms, sign in, purchase items, "
        "modify accounts, run exploit payloads, or prove the absence of vulnerabilities. Dynamic content, "
        "authenticated routes, provider APIs and workflows requiring user credentials may not be testable. "
        "A skipped check is not counted as a pass.", styles["AuditBody"]))
    doc.build(story)
    return output.getvalue()


def run_website_audit(target_url: str, options: dict | None = None, on_progress=None) -> tuple[dict, bytes, dict[str, bytes]]:
    options = options if isinstance(options, dict) else {}
    max_pages = max(1, min(MAX_PAGES, int(options.get("maxPages", 8))))
    mobile_enabled = options.get("mobile", True) is not False
    viewport_option = options.get("viewport") if isinstance(options.get("viewport"), dict) else {}
    viewport_width = max(320, min(1920, int(viewport_option.get("width", 393))))
    viewport_height = max(568, min(1200, int(viewport_option.get("height", 852))))
    device_name = str(options.get("device") or "iPhone 15")[:40]
    target = validate_target_url(target_url)
    started = time.monotonic()
    findings: list[dict] = []
    pages: list[dict] = []
    screenshots: dict[str, bytes] = {}
    console_errors: list[str] = []
    page_errors: list[str] = []
    failed_requests: list[str] = []
    http_errors: list[dict] = []
    seen: set[str] = set()
    queue = [target]
    origin = (urlparse(target).scheme, urlparse(target).hostname, urlparse(target).port)
    blocked_requests: list[str] = []

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, args=[
            "--no-sandbox", "--disable-dev-shm-usage", "--disable-background-networking",
            "--disable-features=IsolateOrigins,site-per-process",
        ])
        context = browser.new_context(viewport={"width": 1440, "height": 900},
                                      ignore_https_errors=False, service_workers="block")
        context.add_init_script("""(() => {
          window.__autonomiqVitals = { lcp: null, cls: 0 };
          try {
            new PerformanceObserver(list => { const e = list.getEntries().at(-1); if (e) window.__autonomiqVitals.lcp = Math.round(e.startTime); }).observe({type:'largest-contentful-paint', buffered:true});
            new PerformanceObserver(list => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__autonomiqVitals.cls += e.value; }).observe({type:'layout-shift', buffered:true});
          } catch (_) {}
        })();""")

        def guard(route):
            request_url = route.request.url
            if _safe_request_url(request_url):
                route.continue_()
            else:
                blocked_requests.append(request_url[:300])
                route.abort("blockedbyclient")

        context.route("**/*", guard)
        page = context.new_page()
        page.on("console", lambda msg: console_errors.append(f"{msg.type}: {msg.text[:220]}") if msg.type == "error" and len(console_errors) < 60 else None)
        page.on("pageerror", lambda exc: page_errors.append(str(exc)[:300]) if len(page_errors) < 60 else None)
        page.on("requestfailed", lambda req: failed_requests.append(f"{req.method} {req.url[:220]}: {req.failure}") if len(failed_requests) < 60 else None)
        page.on("response", lambda res: http_errors.append({"url": res.url[:240], "status": res.status}) if res.status >= 400 and len(http_errors) < 100 else None)

        while queue and len(pages) < max_pages and time.monotonic() - started < MAX_RUNTIME_SECONDS:
            current = urldefrag(queue.pop(0))[0]
            if current in seen or not _safe_request_url(current):
                continue
            parsed = urlparse(current)
            if (parsed.scheme, parsed.hostname, parsed.port) != origin:
                continue
            seen.add(current)
            result = _inspect_page(page, current, findings, {"console": console_errors, "errors": page_errors})
            pages.append(result)
            if on_progress:
                on_progress(min(74, 18 + int((len(pages) / max_pages) * 52)), "discovering_pages")
            if len(pages) == 1:
                _security_headers(result.get("headers", {}), current, findings)
                try:
                    screenshots["desktop-home.png"] = page.screenshot(full_page=True, type="png", timeout=10000)
                except Exception:
                    pass
            for link in result.get("links", [])[:MAX_LINKS_PER_PAGE]:
                normalized = urldefrag(urljoin(current, link))[0]
                p = urlparse(normalized)
                if (p.scheme, p.hostname, p.port) == origin and normalized not in seen and len(queue) < 100:
                    queue.append(normalized)

        # Mobile viewport check on the home page. This is read-only; no buttons or forms are activated.
        try:
            if not mobile_enabled:
                mobile = {"skipped": True}
            else:
                if on_progress:
                    on_progress(82, "checking_responsive")
                page.set_viewport_size({"width": viewport_width, "height": viewport_height})
                page.goto(target, wait_until="domcontentloaded", timeout=NAV_TIMEOUT_MS)
                page.wait_for_timeout(700)
                mobile = _page_metrics(page)
                if mobile.get("horizontalOverflow"):
                    _finding(findings, "Mobile layout overflows horizontally", "high", "Responsive",
                             "The page exceeds the 390px mobile viewport width.", target,
                             "Fix fixed-width containers, wide tables, overflowing text and non-responsive media.")
                try:
                    screenshots["mobile-home.png"] = page.screenshot(full_page=True, type="png", timeout=10000)
                except Exception:
                    pass
        except Exception as exc:
            mobile = {"error": str(exc)[:200]}
            _finding(findings, "Mobile viewport test could not complete", "medium", "Responsive",
                     "The browser could not complete the mobile viewport check.", str(exc)[:220],
                     "Verify the page can render at a 390px viewport.")
        browser.close()

    for item in http_errors:
        if item["status"] >= 500:
            _finding(findings, "Server error from page resource", "high", "HTTP",
                     f"A page resource returned HTTP {item['status']}.", item["url"],
                     "Inspect the failing route or API and return a valid response.")
        elif item["status"] >= 400:
            _finding(findings, "Broken page resource", "medium", "HTTP",
                     f"A page resource returned HTTP {item['status']}.", item["url"],
                     "Fix the resource URL or remove the stale reference.")
    if page_errors:
        _finding(findings, "JavaScript runtime errors", "high", "Functionality",
                 f"{len(page_errors)} uncaught browser error(s) were observed.", " | ".join(page_errors[:4]),
                 "Fix the reported exceptions and retest the affected page flows.")
    if console_errors:
        _finding(findings, "Browser console errors", "medium", "Functionality",
                 f"{len(console_errors)} console error(s) were observed.", " | ".join(console_errors[:4]),
                 "Inspect console errors and remove failing scripts, requests or invalid application state.")
    if failed_requests:
        _finding(findings, "Network requests failed", "medium", "Reliability",
                 f"{len(failed_requests)} browser request(s) failed.", " | ".join(failed_requests[:4]),
                 "Inspect failed requests, CORS, DNS, TLS and unavailable third-party resources.")
    if blocked_requests:
        _finding(findings, "Restricted network requests were blocked", "info", "Security",
                 f"{len(blocked_requests)} request(s) were blocked because they did not resolve to a permitted public HTTP(S) destination.",
                 " | ".join(blocked_requests[:3]), "Check whether the site references private-network resources; these are intentionally not fetched.")

    counts = defaultdict(int)
    for f in findings:
        counts[f["severity"]] += 1
    penalties = {"critical": 24, "high": 12, "medium": 5, "low": 2}
    score = max(0, min(100, 100 - sum(counts[k] * v for k, v in penalties.items())))
    passed = max(0, len(pages) * 5 + (4 if mobile.get("error") is None and not mobile.get("skipped") else 0) - len(findings))
    report = {
        "targetUrl": target, "generatedAt": time.strftime("%Y-%m-%d %H:%M UTC", time.gmtime()),
        "score": score, "pagesTested": len(pages), "pages": [{k:v for k,v in p.items() if k not in {"links", "headers"}} for p in pages],
        "mobile": mobile, "device": {"name": device_name, "width": viewport_width, "height": viewport_height}, "findings": findings,
        "summaryCounts": {"passed": passed, "findings": len(findings), "critical": counts["critical"],
                          "high": counts["high"], "medium": counts["medium"], "low": counts["low"]},
        "summary": f"Tested {len(pages)} public page(s). Found {counts['critical']} critical, {counts['high']} high, {counts['medium']} medium and {counts['low']} low severity finding(s). The score is a heuristic prioritization aid, not a security certification.",
        "coverage": {"pagesDiscovered": len(seen), "pagesTested": len(pages), "maxPages": max_pages,
                     "consoleErrors": len(console_errors), "runtimeErrors": len(page_errors),
                     "failedRequests": len(failed_requests), "mobileViewport": f"{viewport_width}x{viewport_height}", "device": device_name},
        "durationMs": round((time.monotonic() - started) * 1000),
        "responseTimeMs": round(sum(int((p.get("metrics") or {}).get("ttfbMs") or 0) for p in pages) / max(1, len(pages))),
    }
    if on_progress:
        on_progress(92, "generating_report")
    pdf = _make_pdf(report, screenshots)
    return report, pdf, screenshots
