from __future__ import annotations

import html
import ipaddress
import io
import json
import os
import re
import dns.exception
import dns.resolver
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

NAV_TIMEOUT_MS = 22000
MAX_RUNTIME_SECONDS = max(60, min(1200, int(os.getenv('AUTONOMIQ_AUDIT_MAX_RUNTIME_SECONDS', '900'))))
# Desktop first, then tablet, then mobile for a consistent audit sequence.
RESPONSIVE_BREAKPOINTS = [
    {"device": "Desktop", "width": 1440, "height": 900},
]
INTERACTION_BREAKPOINTS = [
    {"device": "Desktop", "width": 1440, "height": 900},
]
SECONDARY_RESPONSIVE_BREAKPOINTS = [
    {"device": "Tablet", "width": 820, "height": 1180},
    {"device": "Mobile", "width": 390, "height": 844},
]
SAFE_CONTROL_WORDS = ("tab", "menu", "toggle", "expand", "collapse", "show", "hide", "open", "close", "filter", "sort", "next", "previous", "prev", "details", "accordion", "theme", "language", "dark mode", "light mode", "sidebar", "navigation", "more", "less", "view", "view all", "see all", "read more", "learn more", "browse", "explore", "overview", "dashboard", "home", "back", "help", "faq", "settings", "search", "select", "profile", "preview")
BLOCKED_CONTROL_WORDS = ("delete", "delete history", "clear history", "clear all", "erase", "remove", "disconnect", "deactivate", "revoke", "unsubscribe", "logout", "log out", "sign out", "send", "submit", "save", "purchase", "buy", "pay", "checkout", "transfer", "confirm", "place order", "cancel", "reset", "publish", "create", "update", "invite", "connect", "upload", "download", "execute", "run workflow", "start automation", "stop", "approve", "reject", "archive", "share", "deploy", "sync", "new workflow", "create workflow", "add workflow")
RESOLUTION_CACHE: dict[str, tuple[float, bool]] = {}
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
    # DNS resolution is part of the SSRF boundary. Never let an unbounded
    # system resolver stall a browser worker and its leased audit job.
    try:
        resolver = dns.resolver.Resolver(configure=True)
        resolver.timeout = 0.75
        resolver.lifetime = 1.5
        addresses: set[str] = set()
        for record_type in ("A", "AAAA"):
            try:
                answers = resolver.resolve(
                    host, record_type, lifetime=1.5, raise_on_no_answer=False
                )
                if answers.rrset:
                    addresses.update(str(item.address) for item in answers)
            except (dns.resolver.NoAnswer,):
                continue
            except (dns.resolver.NXDOMAIN, dns.resolver.NoNameservers, dns.exception.Timeout, OSError, ValueError):
                addresses.clear()
                break
        safe = bool(addresses) and all(ipaddress.ip_address(value).is_global for value in addresses)
    except (dns.exception.DNSException, OSError, ValueError):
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
    navigation_error = None
    navigation_completed = False
    started = time.monotonic()
    try:
        response = page.goto(url, wait_until="domcontentloaded", timeout=NAV_TIMEOUT_MS)
        navigation_completed = True
        response_status = response.status if response else None
        response_headers = dict(response.headers) if response else {}
        page.wait_for_timeout(650)
    except PlaywrightTimeoutError as exc:
        navigation_error = f"Navigation timed out: {str(exc)[:180]}"
        # A slow page can still commit its document. Give it one bounded recovery attempt.
        try:
            response = page.goto(url, wait_until="commit", timeout=12000)
            navigation_completed = True
            response_status = response.status if response else response_status
            response_headers = dict(response.headers) if response else response_headers
            page.wait_for_load_state("domcontentloaded", timeout=7000)
            page.wait_for_timeout(450)
            navigation_error = None
        except Exception as retry_exc:
            navigation_error = f"{navigation_error}; retry failed: {str(retry_exc)[:150]}"
    except Exception as exc:
        navigation_error = str(exc)[:260]
        # Retry once using the committed-document milestone before classifying a network failure.
        try:
            response = page.goto(url, wait_until="commit", timeout=12000)
            navigation_completed = True
            response_status = response.status if response else response_status
            response_headers = dict(response.headers) if response else response_headers
            page.wait_for_load_state("domcontentloaded", timeout=7000)
            page.wait_for_timeout(450)
            navigation_error = None
        except Exception as retry_exc:
            navigation_error = f"{navigation_error}; retry failed: {str(retry_exc)[:150]}"

    try:
        info = page.evaluate("""() => {
          const body = document.body;
          const visible = el => !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
          const visibleText = (body?.innerText || '').trim();
          const visual = [...document.querySelectorAll('img,canvas,video,svg,iframe')].some(visible);
          const meaningful = !!document.querySelector('main,header,nav,h1,h2,p,button,a[href],input,section,[role=main]');
          return {
            title: document.title || '',
            url: location.href,
            rendered: !!body && (visibleText.length > 12 || visual || meaningful),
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
            links: [...document.querySelectorAll('a[href]')].map(x => x.href),
            guide: {
              headings: [...document.querySelectorAll('h1,h2,h3')].filter(visible).map(el => (el.innerText || '').trim()).filter(Boolean).slice(0,18),
              navigation: [...document.querySelectorAll('nav a[href],header a[href],aside a[href],[role=navigation] a[href],[data-sidebar] a[href]')].filter(visible).map(el => ({label:(el.innerText || el.getAttribute('aria-label') || '').trim().slice(0,100), href:el.href})).filter(x => x.label).slice(0,40),
              controls: [...document.querySelectorAll('button,[role=button],[role=tab],summary,a[href]')].filter(visible).map(el => ({label:(el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim().slice(0,100), role:el.getAttribute('role') || el.tagName.toLowerCase(), type:el.getAttribute('type') || '', inNavigation:!!el.closest('nav,aside,header,[role=navigation],[data-sidebar]'), href:el.href || el.getAttribute('href') || ''})).filter(x => x.label).slice(0,60),
              forms: [...document.forms].slice(0,12).map(form => ({method:(form.method || 'get').toUpperCase(), fields:[...form.querySelectorAll('input:not([type=hidden]),select,textarea')].slice(0,16).map(field => ({label:(field.labels?.[0]?.innerText || field.getAttribute('aria-label') || field.getAttribute('placeholder') || field.name || field.id || 'Unlabelled field').trim().slice(0,90), required:!!field.required, type:field.type || field.tagName.toLowerCase()}))}))
            },
            insecureForms: [...document.forms].filter(x => x.action && location.protocol === 'https:' && x.action.startsWith('http:')).length,
            mixedContent: [...document.querySelectorAll('img[src],script[src],iframe[src],link[href]')].filter(x => {
              const v = x.src || x.href || ''; return location.protocol === 'https:' && v.startsWith('http:');
            }).length
          };
        }""")
    except Exception:
        info = {"title": "", "url": url, "links": [], "rendered": False}

    rendered = bool(info.get("rendered") and navigation_completed)
    if not rendered:
        if not navigation_error:
            navigation_error = "The browser received no visible page content after navigation."
        _finding(findings, "Page could not be rendered in the browser", "high", "Reliability",
                 "The browser did not receive enough visible content to run meaningful interaction tests.",
                 f"{url}: {navigation_error}",
                 "Verify that the site is reachable from a standard Chromium browser and that its edge/CDN permits automated browser navigation.")
        metrics = {"ttfbMs": None, "domContentLoadedMs": None, "loadMs": None,
                   "fcpMs": None, "lcpMs": None, "cls": None,
                   "transferBytes": None, "resourceCount": 0, "domNodes": 0,
                   "horizontalOverflow": None, "elapsedMs": round((time.monotonic() - started) * 1000),
                   "httpStatus": response_status}
        return {"url": url, "title": info.get("title", ""), "httpStatus": response_status,
                "headers": response_headers, "metrics": metrics, "forms": 0, "buttons": 0,
                "guide": {}, "links": [], "rendered": False, "testable": False,
                "navigationError": navigation_error}

    if response_status and response_status >= 400:
        _finding(findings, "Page returned an HTTP error", "high" if response_status >= 500 else "medium",
                 "HTTP", f"The page returned HTTP {response_status}.", url,
                 "Fix the route or server response and verify the page with a normal browser session.")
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
                     f"{count} issue(s) were detected on this page.", info.get("url", url), rec)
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
            "guide": info.get("guide", {}), "links": info.get("links", []),
            "rendered": True, "testable": not bool((response_status and response_status >= 400) or navigation_error),
            "navigationError": navigation_error}


def _control_safety(meta: dict) -> tuple[bool, str]:
    label = str(meta.get("label") or "").strip().lower()
    role = str(meta.get("role") or "").lower()
    tag = str(meta.get("tag") or "").lower()
    button_type = str(meta.get("type") or "").lower()
    href = str(meta.get("href") or "").strip().lower()
    if not meta.get("visible", True):
        return False, "Not visible"
    if meta.get("disabled"):
        return False, "Disabled"
    if button_type == "submit" or meta.get("insideForm") and tag in {"input", "select", "textarea"}:
        return False, "Form submission or form-state changes are never triggered automatically"
    if tag == "input" and button_type in {"checkbox", "radio"} and not any(
        re.search(r"\b" + re.escape(word) + r"\b", label)
        for word in ("filter", "sort", "show", "hide", "expand", "collapse")
    ):
        return False, "Toggle semantics are unclear or may change account preferences; user confirmation required"
    if meta.get("download") or href.startswith(("mailto:", "tel:", "javascript:")):
        return False, "Download or external-protocol action is not triggered automatically"
    if any(re.search(r"\b" + re.escape(word) + r"\b", label) for word in BLOCKED_CONTROL_WORDS):
        return False, "Potentially destructive or externally consequential action; user confirmation required"
    if tag == "a" or role == "link":
        if not meta.get("sameOrigin"):
            return False, "External navigation is not followed automatically"
        if str(meta.get("target") or "").lower() == "_blank":
            return False, "New-tab navigation is not followed automatically"
        if re.search(r"/(logout|log-out|signout|sign-out|delete|remove|unsubscribe|checkout|payment|purchase)(?:/|$)", href):
            return False, "Protected or consequential navigation requires user confirmation"
        return True, "Same-origin navigation link"
    if tag == "select":
        if not meta.get("insideForm") and re.search(r"\b(sort|filter|category|view|device)\b", label):
            return True, "Read-only sorting or filtering option"
        return False, "Dropdown selection can change page or account state; user confirmation required"
    if meta.get("inNavigation") and tag in {"button", "a"} and role not in {"menuitemcheckbox", "menuitemradio"}:
        return True, "In-app navigation control"
    if role == "tab" or tag == "summary" or meta.get("ariaExpanded") is not None or meta.get("ariaHaspopup") or meta.get("ariaControls"):
        return True, "Accessible UI toggle"
    if label in {"english", "kannada", "ಕನ್ನಡ", "hindi", "हिन्दी", "தமிழ்", "తెలుగు"}:
        return True, "Language selection control"
    if any(re.search(r"\b" + re.escape(word) + r"\b", label) for word in SAFE_CONTROL_WORDS):
        return True, "Non-destructive UI control"
    if tag == "input" and button_type in {"button", "checkbox", "radio"} and not meta.get("insideForm"):
        return True, "Native non-submit input control; isolated test state"
    return False, "Action semantics are unclear; manual confirmation required"


def _is_expected_request_abort(failure: str | None) -> bool:
    """Return true for browser cancellations caused by navigation or our request guard."""
    normalized = str(failure or "").upper().replace(" ", "")
    return any(marker in normalized for marker in (
        "ERR_ABORTED", "ERR_BLOCKED_BY_CLIENT", "BLOCKEDBYCLIENT"
    ))


def _discover_sitemap_urls(page, target: str, origin: tuple) -> list[str]:
    sitemap_queue = [urljoin(target, "/robots.txt"), urljoin(target, "/sitemap.xml")]
    visited_sitemaps: set[str] = set()
    discovered_pages: list[str] = []
    discovered_set: set[str] = set()
    while sitemap_queue:
        sitemap_url = sitemap_queue.pop(0)
        if sitemap_url in visited_sitemaps or not _safe_request_url(sitemap_url):
            continue
        visited_sitemaps.add(sitemap_url)
        try:
            response = page.request.get(sitemap_url, timeout=8000, max_redirects=0)
            if response.status in (301, 302, 303, 307, 308):
                location = response.headers.get("location", "")
                redirected = urljoin(sitemap_url, location)
                parsed_redirect = urlparse(redirected)
                if (parsed_redirect.scheme, parsed_redirect.hostname, parsed_redirect.port) == origin:
                    sitemap_queue.append(redirected)
                continue
            if not response.ok:
                continue
            body = response.text()
            if sitemap_url.endswith("/robots.txt") or sitemap_url.endswith("robots.txt"):
                for line in body.splitlines():
                    if line.strip().lower().startswith("sitemap:"):
                        candidate = line.split(":", 1)[1].strip()
                        parsed = urlparse(candidate)
                        if (parsed.scheme, parsed.hostname, parsed.port) == origin:
                            sitemap_queue.append(candidate)
                continue
            locations = []
            for segment in body.split("<loc>")[1:]:
                candidate = html.unescape(segment.split("</loc>", 1)[0].strip())
                if not candidate:
                    continue
                parsed = urlparse(candidate)
                if (parsed.scheme, parsed.hostname, parsed.port) != origin or not _safe_request_url(candidate):
                    continue
                locations.append(candidate)
            if "<sitemapindex" in body.lower():
                sitemap_queue.extend(item for item in locations if item not in visited_sitemaps)
            else:
                for candidate in locations:
                    normalized = urldefrag(candidate)[0]
                    if normalized not in discovered_set:
                        discovered_set.add(normalized)
                        discovered_pages.append(normalized)
        except Exception:
            continue
    return discovered_pages


def _mask_sensitive_inputs(page) -> None:
    try:
        page.add_style_tag(content="""
          input[type="password"], input[type="email"], input[type="text"], input[autocomplete="username"],
          input[autocomplete="email"], input[name*="user" i], input[name*="email" i] {
            -webkit-text-security: disc !important;
            text-security: disc !important;
            color: #111 !important;
            text-shadow: none !important;
          }
        """)
    except Exception:
        pass


def _safe_screenshot(page, **kwargs) -> bytes:
    _mask_sensitive_inputs(page)
    return page.screenshot(**kwargs)


def _safe_element_screenshot(page, element, **kwargs) -> bytes:
    _mask_sensitive_inputs(page)
    return element.screenshot(**kwargs)


def _safe_display_url(value: str) -> str:
    parsed = urlparse(value)
    return parsed._replace(query="", fragment="").geturl()


def _authentication_required_report(target_url: str, login_url: str, message: str) -> dict:
    return {
        "engine": "playwright-chromium-v2",
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "targetUrl": target_url,
        "score": None,
        "pagesTested": 0,
        "pagesAttempted": 0,
        "testability": "partial",
        "requiresAuthentication": True,
        "loginUrl": _safe_display_url(login_url),
        "authMessage": message[:500],
        "summary": "Website sign-in is required before protected pages can be tested.",
        "summaryCounts": {"passed": 0, "findings": 0, "critical": 0, "high": 0, "medium": 0, "low": 0},
        "pages": [],
        "findings": [],
    }


def _live_screenshot(page) -> bytes | None:
    try:
        return _safe_screenshot(page, type="jpeg", quality=82, timeout=5000)
    except Exception:
        return None


def _exercise_controls(
    page, page_url: str, on_progress=None, viewport_label: str = "Default",
    ai_planner=None, screenshots: dict[str, bytes] | None = None, page_number: int = 1
) -> dict:
    details: list[dict] = []
    navigation_urls: list[str] = []
    tested_control_count = 0
    option_actions_tested = 0
    controls = page.locator("a[href],button,input[type='button'],input[type='checkbox'],input[type='radio'],select,[role='button'],[role='link'],[role='tab'],[role='menuitem'],summary,[onclick],[tabindex]:not([tabindex='-1'])")
    try:
        count = min(controls.count(), 160)
    except Exception:
        count = 0
    forms_checked = 0
    form_fields = 0
    try:
        form_stats = page.evaluate("""() => [...document.forms].map(form => ({
          fields: form.querySelectorAll('input:not([type=hidden]),select,textarea').length,
          required: [...form.querySelectorAll('[required]')].filter(x => !String(x.value || '').trim()).length,
          valid: form.checkValidity()
        }))""")
        forms_checked = len(form_stats)
        form_fields = sum(int(x.get("fields") or 0) for x in form_stats)
    except Exception:
        form_stats = []

    metadata: dict[int, dict] = {}
    safe_indexes: list[int] = []
    for index in range(count):
        try:
            meta = controls.nth(index).evaluate("""el => {
              const href = el.href || el.getAttribute('href') || '';
              let sameOrigin = false;
              try { sameOrigin = !!href && new URL(href, location.href).origin === location.origin; } catch (_) {}
              return {
                tag: el.tagName.toLowerCase(),
                role: el.getAttribute('role') || '',
                type: el.type || el.getAttribute('type') || '',
                label: ((el.tagName === 'SELECT' || el.tagName === 'INPUT') ? (el.getAttribute('aria-label') || el.labels?.[0]?.innerText || el.getAttribute('title') || el.value || el.innerText) : (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('title') || '')).trim().slice(0,120),
                ariaExpanded: el.getAttribute('aria-expanded'),
                ariaHaspopup: el.getAttribute('aria-haspopup'),
                ariaPressed: el.getAttribute('aria-pressed'),
                ariaControls: el.getAttribute('aria-controls'),
                ariaCurrent: el.getAttribute('aria-current'),
                inNavigation: !!el.closest('nav,aside,header,[role=navigation],[data-sidebar]'),
                href: href.slice(0,500),
                sameOrigin,
                target: el.getAttribute('target') || '',
                download: el.hasAttribute('download'),
                insideForm: !!el.closest('form'),
                disabled: !!el.disabled || el.getAttribute('aria-disabled') === 'true',
                visible: !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length)
              };
            }""")
            metadata[index] = meta
            safe, _reason = _control_safety(meta)
            if safe:
                safe_indexes.append(index)
        except Exception:
            metadata[index] = {"tag": "control", "label": f"Control #{index + 1}", "visible": False}

    ai_rationale = ""
    if ai_planner and safe_indexes:
        if on_progress:
            on_progress(71, "testing_functionality",
                        f"AUTONOMIQ AI QA Agent is analyzing {len(safe_indexes)} pre-screened safe controls on this page.")
        candidates = [{
            "index": index,
            "tag": metadata[index].get("tag"),
            "role": metadata[index].get("role"),
            "type": metadata[index].get("type"),
            "label": metadata[index].get("label"),
            "href": urlparse(metadata[index].get("href", "")).path[:180],
        } for index in safe_indexes]
        try:
            plan = ai_planner({"pageUrl": urlparse(page_url)._replace(query="", fragment="").geturl(), "viewport": viewport_label, "controls": candidates}) or {}
            requested_order = plan.get("orderedIndices") if isinstance(plan, dict) else []
            if isinstance(requested_order, list):
                safe_set = set(safe_indexes)
                ai_order = [value for value in requested_order if isinstance(value, int) and value in safe_set]
                safe_indexes = ai_order + [value for value in safe_indexes if value not in ai_order]
            ai_rationale = str(plan.get("rationale") or "")[:180] if isinstance(plan, dict) else ""
            if on_progress:
                if isinstance(plan, dict) and plan.get("status") == "active":
                    provider_model = f" via {plan.get('provider')}/{plan.get('model')}" if plan.get("provider") or plan.get("model") else ""
                    on_progress(72, "testing_functionality",
                                f"AI QA Agent prioritized {len(safe_indexes)} safe controls{provider_model}.")
                else:
                    on_progress(72, "testing_functionality",
                                "AI model planning is unavailable for this page; deterministic browser safety rules are selecting the safe actions.")
        except Exception:
            if on_progress:
                on_progress(72, "testing_functionality",
                            "AI planning was unavailable; deterministic safety rules are controlling the browser.")

    safe_order = list(safe_indexes)
    safe_set = set(safe_order)
    ordered_indexes = safe_order + [index for index in range(count) if index not in safe_set]
    for control_position, index in enumerate(ordered_indexes):
        locator = controls.nth(index)
        control_progress = min(74, 72 + round(2 * (control_position + 1) / max(1, len(ordered_indexes))))
        meta = metadata.get(index, {})
        label = meta.get("label") or f"{meta.get('tag', 'control')} #{index + 1}"
        safe, reason = _control_safety(meta)
        if not safe:
            status = "needs_confirmation" if ("confirmation" in reason or "manual" in reason) else "skipped"
            details.append({"label": label, "status": status, "reason": reason})
            if on_progress:
                message = "Needs your confirmation" if status == "needs_confirmation" else "Skipped protected control"
                on_progress(control_progress, "testing_functionality", f"{message} '{label}' · control {control_position + 1}/{len(ordered_indexes)}: {reason}")
            continue

        before_url = page.url
        try:
            before_observation = page.evaluate("""() => ({
              url: location.href,
              title: document.title || "",
              expanded: document.activeElement?.getAttribute("aria-expanded") || null,
              expandedControls: document.querySelectorAll('[aria-expanded="true"]').length,
              visibleDialogs: [...document.querySelectorAll('[role="dialog"],[role="menu"],[role="listbox"]')].filter(el => { const r=el.getBoundingClientRect(); const st=getComputedStyle(el); return r.width>0 && r.height>0 && st.visibility!=="hidden" && st.display!=="none"; }).length,
              bodyText: (document.body?.innerText || "").slice(0, 5000)
            })""")
        except Exception:
            before_observation = {"url": before_url, "title": "", "expanded": None, "bodyText": ""}
        original_checked = None
        if meta.get("tag") == "input" and meta.get("type") in {"checkbox", "radio"}:
            try:
                original_checked = locator.is_checked(timeout=1000)
            except Exception:
                original_checked = None
        started = time.perf_counter()
        try:
            try:
                locator.evaluate("""el => {
                  el.scrollIntoView({block:'center',inline:'center',behavior:'instant'});
                  el.dataset.autonomiqQaHighlight = 'true';
                  el.style.setProperty('outline','3px solid #35fee4','important');
                  el.style.setProperty('outline-offset','4px','important');
                  el.style.setProperty('box-shadow','0 0 0 5px rgba(53,254,228,.18)','important');
                }""")
            except Exception:
                pass
            # Show a visible QA pointer in the live preview immediately before the
            # real click. Playwright's native mouse cursor is not part of screenshots.
            try:
                locator.evaluate("""el => {
                  document.getElementById('autonomiq-qa-pointer')?.remove();
                  const rect = el.getBoundingClientRect();
                  const pointer = document.createElement('div');
                  pointer.id = 'autonomiq-qa-pointer';
                  pointer.setAttribute('aria-hidden', 'true');
                  pointer.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;left:'+(rect.left+rect.width/2)+'px;top:'+(rect.top+rect.height/2)+'px;transform:translate(-50%,-50%);width:28px;height:28px;border:3px solid #35fee4;border-radius:50%;background:rgba(53,254,228,.16);box-shadow:0 0 0 5px rgba(53,254,228,.18),0 2px 12px #0009';
                  const dot = document.createElement('span');
                  dot.style.cssText = 'position:absolute;left:50%;top:50%;width:6px;height:6px;transform:translate(-50%,-50%);border-radius:50%;background:#fff';
                  pointer.appendChild(dot);
                  document.documentElement.appendChild(pointer);
                }""")
            except Exception:
                pass
            if on_progress:
                on_progress(control_progress, "testing_functionality",
                            f"QA pointer positioned on '{label}' · control {control_position + 1}/{len(ordered_indexes)} · ready to click · {viewport_label}",
                            _live_screenshot(page), page.url)
            if meta.get("tag") == "select":
                original_value = locator.input_value(timeout=1500)
                options = locator.locator("option").evaluate_all(
                    "els => els.map(el => ({value:el.value,label:(el.label || el.textContent || '').trim(),disabled:el.disabled}))"
                )
                safe_options = [option for option in options if option.get("value") and not option.get("disabled")][:8]
                selected_options = 0
                for option in safe_options:
                    started_option = time.perf_counter()
                    locator.select_option(str(option["value"]), timeout=2500)
                    clicked_at = time.perf_counter()
                    page.wait_for_timeout(250)
                    settled_at = time.perf_counter()
                    option_label = f"{label}: {str(option.get('label') or option['value'])[:90]}"
                    selected_options += 1
                    option_actions_tested += 1
                    details.append({"label": option_label, "status": "passed",
                                    "clickMs": round((clicked_at - started_option) * 1000),
                                    "settleMs": round((settled_at - clicked_at) * 1000),
                                    "durationMs": round((settled_at - started_option) * 1000),
                                    "viewport": viewport_label,
                                    "observedResult": f"Selected option '{str(option.get('label') or option['value'])[:90]}' in '{label}'",
                                    "reason": "Read-only filter/sort option selected and the selected value was recorded"})
                    if screenshots is not None and viewport_label.lower().startswith("desktop"):
                        try:
                            screenshot_slug = re.sub(r"[^a-z0-9]+", "-", option_label.lower()).strip("-")[:28] or f"option-{index + 1}"
                            screenshots[f"interaction-{page_number:02d}-{index + 1:03d}-{screenshot_slug}.png"] = _safe_screenshot(page, type="png", timeout=6000)
                        except Exception:
                            pass
                    if on_progress:
                        on_progress(control_progress, "testing_functionality",
                                    f"Selected '{option.get('label') or option['value']}' in '{label}' · {viewport_label}",
                                    _live_screenshot(page), page.url)
                if selected_options:
                    tested_control_count += 1
                if original_value is not None:
                    try:
                        locator.select_option(original_value, timeout=2500)
                        page.wait_for_timeout(150)
                    except Exception:
                        if on_progress:
                            on_progress(control_progress, "testing_functionality",
                                        f"Could not restore the original '{label}' selection after read-only option checks.")
                continue
            locator.click(timeout=3500)
            clicked_at = time.perf_counter()
            if meta.get("tag") == "a":
                try:
                    page.wait_for_load_state("domcontentloaded", timeout=3500)
                except Exception:
                    page.wait_for_timeout(250)
            else:
                try:
                    page.wait_for_load_state("networkidle", timeout=900)
                except Exception:
                    page.wait_for_timeout(250)
            settled_at = time.perf_counter()
            after = page.evaluate("""() => ({
              url: location.href,
              title: document.title,
              expanded: document.activeElement?.getAttribute('aria-expanded') || null,
              expandedControls: document.querySelectorAll('[aria-expanded="true"]').length,
              visibleDialogs: [...document.querySelectorAll('[role="dialog"],[role="menu"],[role="listbox"]')].filter(el => { const r=el.getBoundingClientRect(); const st=getComputedStyle(el); return r.width>0 && r.height>0 && st.visibility!=="hidden" && st.display!=="none"; }).length,
              bodyText: (document.body?.innerText || "").slice(0, 5000)
            })""")
            revealed_links = page.locator("a[href]").evaluate_all("(els) => els.map(el => el.href)")
            click_ms = round((clicked_at - started) * 1000)
            settle_ms = round((settled_at - clicked_at) * 1000)
            duration = round((settled_at - started) * 1000)
            after_url = str(after.get("url") or before_url)
            toggle_restored = None
            if original_checked is not None:
                try:
                    locator.set_checked(original_checked, timeout=1500)
                    page.wait_for_timeout(120)
                    toggle_restored = True
                except Exception:
                    toggle_restored = False
                    if on_progress:
                        on_progress(control_progress, "testing_functionality",
                                    f"Could not restore the original state of '{label}' after the isolated toggle check.")
            before_text = str(before_observation.get("bodyText") or "")
            after_text = str(after.get("bodyText") or "")
            observable_change = (
                after_url != before_url
                or str(after.get("title") or "") != str(before_observation.get("title") or "")
                or str(after.get("expanded") or "") != str(before_observation.get("expanded") or "")
                or int(after.get("expandedControls") or 0) != int(before_observation.get("expandedControls") or 0)
                or int(after.get("visibleDialogs") or 0) != int(before_observation.get("visibleDialogs") or 0)
                or after_text != before_text
            )
            if toggle_restored is False:
                action_status = "failed"
                action_reason = "Toggle state could not be restored after the interaction"
            elif toggle_restored is True:
                action_status = "passed"
                action_reason = "Toggle changed state and the original state was restored"
            elif observable_change:
                action_status = "passed"
                action_reason = "Visible page state changed after the click"
            else:
                action_status = "no_change"
                action_reason = "Click completed, but no observable page state change was detected"
            if action_status == "passed":
                tested_control_count += 1
            before_lines = {line.strip() for line in before_text.splitlines() if line.strip()}
            added_lines = [line.strip() for line in after_text.splitlines() if line.strip() and line.strip() not in before_lines]
            if after_url != before_url:
                observed_result = f"Navigated to {after_url}"
            elif added_lines:
                observed_result = "New visible content: " + " · ".join(added_lines[:3])[:420]
            elif str(after.get("title") or "") != str(before_observation.get("title") or ""):
                observed_result = "Page title changed to " + str(after.get("title") or "")[:180]
            elif toggle_restored is True:
                observed_result = "Toggle changed state and the original state was restored"
            elif observable_change:
                observed_result = "The visible page state changed"
            else:
                observed_result = "No visible result was detected"
            details.append({"label": label, "status": action_status, "clickMs": click_ms,
                            "settleMs": settle_ms, "durationMs": duration, "viewport": viewport_label,
                            "observedResult": observed_result, "reason": action_reason})
            if screenshots is not None and viewport_label.lower().startswith("desktop"):
                try:
                    screenshot_slug = re.sub(r"[^a-z0-9]+", "-", str(label).lower()).strip("-")[:28] or f"control-{index + 1}"
                    screenshots[f"interaction-{page_number:02d}-{index + 1:03d}-{screenshot_slug}.png"] = _safe_screenshot(page, type="png", timeout=6000)
                except Exception:
                    pass
            if on_progress:
                progress_label = (
                f"Clicked '{label}' · click {click_ms} ms · render settle {settle_ms} ms · total {duration} ms"
                if action_status == "passed" else
                f"Clicked '{label}' · no observable state change · action not counted as verified · {duration} ms"
            )
            on_progress(control_progress, "testing_functionality", progress_label, _live_screenshot(page), page.url)
            original = urlparse(page_url)
            candidates = [after_url] + [str(item) for item in revealed_links]
            for candidate in candidates:
                parsed = urlparse(candidate)
                if (parsed.scheme, parsed.hostname, parsed.port) == (original.scheme, original.hostname, original.port):
                    navigation_urls.append(candidate)
            try:
                page.evaluate("document.getElementById('autonomiq-qa-pointer')?.remove()")
            except Exception:
                pass
            try:
                locator.evaluate("""el => {
                  if (el.dataset.autonomiqQaHighlight === 'true') {
                    el.style.removeProperty('outline');
                    el.style.removeProperty('outline-offset');
                    el.style.removeProperty('box-shadow');
                    delete el.dataset.autonomiqQaHighlight;
                  }
                }""")
            except Exception:
                pass
            if page.url != page_url:
                try:
                    page.goto(page_url, wait_until="domcontentloaded", timeout=NAV_TIMEOUT_MS)
                    page.wait_for_timeout(120)
                except Exception as restore_exc:
                    if on_progress:
                        on_progress(control_progress, "testing_functionality",
                                    f"Clicked '{label}', but the browser could not return to the original page: {str(restore_exc)[:120]}")
        except Exception as exc:
            details.append({"label": label, "status": "failed", "reason": str(exc)[:180]})
            if on_progress:
                on_progress(control_progress, "testing_functionality",
                            f"Control '{label}' failed: {str(exc)[:180]}",
                            _live_screenshot(page), page.url)
            try:
                page.evaluate("document.getElementById('autonomiq-qa-pointer')?.remove()")
            except Exception:
                pass
            try:
                locator.evaluate("""el => {
                  if (el.dataset.autonomiqQaHighlight === 'true') {
                    el.style.removeProperty('outline');
                    el.style.removeProperty('outline-offset');
                    el.style.removeProperty('box-shadow');
                    delete el.dataset.autonomiqQaHighlight;
                  }
                }""")
            except Exception:
                pass
            try:
                if not page.is_closed() and page.url != page_url:
                    page.goto(page_url, wait_until="domcontentloaded", timeout=NAV_TIMEOUT_MS)
            except Exception:
                pass

    for item in details:
        item["viewport"] = viewport_label
    return {
        "tested": tested_control_count,
        "optionActionsTested": option_actions_tested,
        "skipped": sum(1 for x in details if x["status"] in {"skipped", "no_change"}),
        "needsConfirmation": sum(1 for x in details if x["status"] == "needs_confirmation"),
        "failures": sum(1 for x in details if x["status"] == "failed"),
        "found": count,
        "formsChecked": forms_checked,
        "formFieldsChecked": form_fields,
        "formValidation": form_stats,
        "details": details,
        "navigationUrls": navigation_urls,
        "aiRationale": ai_rationale,
    }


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
    score_label = f"{report['score']}/100" if isinstance(report.get("score"), (int, float)) else "Not testable"
    data = [["Health score", "Pages tested", "Passed checks", "Findings"],
            [score_label, str(report["pagesTested"]), str(summary["passed"]), str(summary["findings"])]]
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
    agent = report.get("aiAgent") if isinstance(report.get("aiAgent"), dict) else {}
    analysis = report.get("aiAnalysis") if isinstance(report.get("aiAnalysis"), dict) else {}
    story.append(Paragraph("AI QA Agent assessment", styles["AuditH"]))
    if agent:
        agent_label = f"{agent.get('name', 'AUTONOMIQ Website QA Agent')} · status: {agent.get('status', 'fallback')} · AI-planned pages: {agent.get('plannedPages', 0)}"
        if agent.get("provider") or agent.get("model"):
            agent_label += f" · model: {agent.get('provider', 'auto')} / {agent.get('model', 'auto')}"
        if analysis.get("status"):
            agent_label += f" · assessment: {analysis.get('status')}" 
        story.append(Paragraph(html.escape(agent_label), styles["AuditSmall"]))
    if analysis:
        story.append(Paragraph("<b>Executive explanation</b>", styles["AuditSmall"]))
        story.append(Paragraph(html.escape(str(analysis.get("executiveSummary") or "")), styles["AuditBody"]))
        for heading, key in [("Root-cause analysis", "rootCauses"), ("Prioritized repair plan", "priorityActions")]:
            items = analysis.get(key) if isinstance(analysis.get(key), list) else []
            if items:
                story.append(Paragraph(f"<b>{heading}</b>", styles["AuditSmall"]))
                for item in items[:8]:
                    if not isinstance(item, dict):
                        continue
                    title = html.escape(str(item.get("issue") or item.get("title") or "Finding")[:180])
                    detail = html.escape(str(item.get("evidence") or item.get("why") or item.get("impact") or "")[:600])
                    priority = html.escape(str(item.get("priority") or item.get("confidence") or "")[:40])
                    steps = item.get("steps") if isinstance(item.get("steps"), list) else []
                    story.append(Paragraph(f"• <b>{priority} {title}</b> — {detail}", styles["AuditSmall"]))
                    for step in steps[:6]:
                        story.append(Paragraph("  – " + html.escape(str(step)[:400]), styles["AuditSmall"]))
                    if item.get("expectedResult"):
                        story.append(Paragraph("<i>Expected result:</i> " + html.escape(str(item.get("expectedResult"))[:400]), styles["AuditSmall"]))
        for heading, key in [("Verified behavior", "verifiedBehavior"), ("Blocked or skipped checks", "blockedOrSkipped"), ("Next steps", "nextSteps")]:
            items = analysis.get(key) if isinstance(analysis.get(key), list) else []
            if items:
                story.append(Paragraph(f"<b>{heading}</b>", styles["AuditSmall"]))
                for item in items[:10]:
                    story.append(Paragraph("• " + html.escape(str(item)[:500]), styles["AuditSmall"]))
    else:
        story.append(Paragraph("AI explanation was unavailable for this run. The browser evidence and deterministic findings below remain authoritative; no AI-generated conclusion is claimed.", styles["AuditBody"]))
    if screenshots:
        story.append(Paragraph("Browser evidence", styles["AuditH"]))
        embedded = 0
        prioritized_screenshots = sorted(
            screenshots.items(),
            key=lambda item: (0 if item[0].startswith("interaction-") else 1, item[0])
        )
        for name, image_bytes in prioritized_screenshots:
            if embedded >= 36:
                story.append(Paragraph("Additional screenshots are available from the private audit evidence store.", styles["AuditSmall"]))
                break
            try:
                story.append(Paragraph(html.escape(name), styles["AuditBody"]))
                story.append(ReportImage(io.BytesIO(image_bytes), width=165*mm, height=90*mm, kind="proportional"))
                story.append(Spacer(1, 3*mm))
                embedded += 1
            except Exception:
                story.append(Paragraph(f"{html.escape(name)} — screenshot could not be embedded.", styles["AuditSmall"]))
    else:
        story.append(Paragraph("No browser screenshots were captured because Chromium could not render a usable page. This report contains navigation diagnostics only; it does not claim visual inspection or successful interactions.", styles["AuditBody"]))
    story.append(Paragraph("Website usage guide — observed page structure", styles["AuditH"]))
    story.append(Paragraph(
        "This guide is compiled from visible headings, navigation labels, controls and form labels observed by the browser. It documents what the crawler could see; it does not assume the business meaning of unlabeled actions or claim that protected actions were completed.",
        styles["AuditBody"]))
    for page in report["pages"]:
        guide = page.get("guide", {}) or {}
        story.append(Paragraph(html.escape(page.get("title") or page.get("url", "Page")), styles["Heading3"]))
        headings = guide.get("headings", [])
        if headings:
            story.append(Paragraph("<b>Page sections:</b> " + html.escape(" · ".join(str(x) for x in headings[:12])), styles["AuditSmall"]))
        navigation = guide.get("navigation", [])
        if navigation:
            story.append(Paragraph("<b>Navigation:</b>", styles["AuditSmall"]))
            for item in navigation[:20]:
                story.append(Paragraph("• " + html.escape(str(item.get("label") or "Link")) + " — " + html.escape(str(item.get("href") or "")), styles["AuditSmall"]))
        controls = guide.get("controls", [])
        if controls:
            story.append(Paragraph("<b>Visible controls:</b> " + html.escape(" · ".join(str(x.get("label") or "Control") for x in controls[:24])), styles["AuditSmall"]))
        for form_index, form in enumerate(guide.get("forms", [])[:8], start=1):
            fields = form.get("fields", [])
            if fields:
                story.append(Paragraph(f"<b>Form {form_index} ({html.escape(str(form.get('method') or 'GET'))}):</b> " + html.escape(" · ".join(str(field.get("label") or "Field") + (" (required)" if field.get("required") else "") for field in fields[:12])), styles["AuditSmall"]))
        interaction = page.get("interactions", {}) or {}
        walkthrough = []
        if navigation:
            walkthrough.append("Use the visible navigation links above to move between the listed sections.")
        if headings:
            walkthrough.append("Read the page sections in the heading order shown above.")
        if controls:
            walkthrough.append("Try the listed controls. The interaction evidence below shows whether each action worked, failed, or needs your confirmation.")
        if guide.get("forms"):
            walkthrough.append("Complete the labelled fields with test data; the audit checks validation but does not submit forms.")
        if not walkthrough:
            walkthrough.append("Review the screenshot and visible page content; no labelled navigation, controls or forms were discovered for this page.")
        story.append(Paragraph("<b>How to use this page:</b>", styles["AuditSmall"]))
        for step_number, step in enumerate(walkthrough, start=1):
            story.append(Paragraph(f"{step_number}. {html.escape(step)}", styles["AuditSmall"]))
        for action in interaction.get("details", [])[:18]:
            if action.get("status") == "needs_confirmation":
                story.append(Paragraph("User confirmation required before testing: " + html.escape(str(action.get("label") or "Unlabelled action")) + ".", styles["AuditSmall"]))
        story.append(Spacer(1, 2*mm))
    story.append(Paragraph("Interaction coverage", styles["AuditH"]))
    story.append(Paragraph(
        f"Control instances found across responsive sizes: {report.get('coverage', {}).get('controlsFound', 0)} · clicked: {report.get('coverage', {}).get('controlsTested', 0)} · skipped for safety: {report.get('coverage', {}).get('controlsSkipped', 0)} · awaiting your confirmation: {report.get('coverage', {}).get('controlsNeedConfirmation', 0)} · failures: {report.get('coverage', {}).get('interactionFailures', 0)} · forms inspected without submission: {report.get('coverage', {}).get('formsChecked', 0)}",
        styles["AuditBody"]))
    for p in report["pages"]:
        interaction = p.get("interactions", {})
        story.append(Paragraph(
            f"{html.escape(p.get('title') or p['url'])}: {interaction.get('found', 0)} controls found · {interaction.get('tested', 0)} clicked · {interaction.get('skipped', 0)} skipped · {interaction.get('needsConfirmation', 0)} awaiting confirmation · {interaction.get('failures', 0)} failed.",
            styles["AuditSmall"]))
        for action in interaction.get("details", []):
            action_label = html.escape(str(action.get("label") or "Unnamed control"))
            action_status = html.escape(str(action.get("status") or "unknown").upper())
            action_reason = html.escape(str(action.get("reason") or ""))
            timing = ""
            if action.get("status") == "passed":
                timing = f" · click {action.get('clickMs', '—')} ms · settle {action.get('settleMs', '—')} ms · total {action.get('durationMs', '—')} ms"
            story.append(Paragraph(
                f"• <b>{action_label}</b> — {action_status} · viewport {html.escape(str(action.get('viewport') or '—'))}{timing}" + (f" · {action_reason}" if action_reason else ""),
                styles["AuditSmall"]))
        for check in p.get("responsiveChecks", []):
            metrics = check.get("metrics", {})
            story.append(Paragraph(
                f"{html.escape(check.get('device', 'Viewport'))} {check.get('width')} × {check.get('height')} on {html.escape(p.get('title') or p['url'])}: load {metrics.get('loadMs', '—')} ms · FCP {metrics.get('fcpMs', '—')} ms · LCP {metrics.get('lcpMs', '—')} ms · overflow {metrics.get('horizontalOverflow', 'unknown')}",
                styles["AuditSmall"]))
    story.append(Paragraph("Responsive device matrix", styles["AuditH"]))
    for profile in report.get("viewportResults", []):
        if profile.get("metrics"):
            metrics = profile["metrics"]
            story.append(Paragraph(
                f"{html.escape(profile.get('device', 'Device'))} ({profile.get('width')} × {profile.get('height')}): load {metrics.get('loadMs')} ms · FCP {metrics.get('fcpMs')} ms · LCP {metrics.get('lcpMs')} ms · horizontal overflow: {metrics.get('horizontalOverflow')}",
                styles["AuditSmall"]))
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
    story += [perf, Paragraph("Browser diagnostics", styles["AuditH"])]
    diagnostics = report.get("diagnostics", {})
    for label, key in [("Runtime errors", "runtimeErrors"), ("Console errors", "consoleErrors"),
                       ("Failed requests", "failedRequests"), ("HTTP error responses", "httpErrors"),
                       ("Blocked private-network requests", "blockedRequests")]:
        entries = diagnostics.get(key, [])
        story.append(Paragraph(f"<b>{html.escape(label)} ({len(entries)})</b>", styles["AuditBody"]))
        for entry in entries:
            rendered = json.dumps(entry, ensure_ascii=False) if isinstance(entry, dict) else str(entry)
            story.append(Paragraph(html.escape(rendered), styles["AuditSmall"]))
    story.append(Paragraph("Findings and recommended corrections", styles["AuditH"]))
    severity_order = {"critical": 0, "high": 1, "medium": 2, "low": 3, "info": 4}
    for f in sorted(report["findings"], key=lambda x: severity_order.get(x["severity"], 5)):
        text = (f"<b>[{html.escape(f['severity'].upper())}] {html.escape(f['title'])}</b><br/>"
                f"{html.escape(f['description'])}<br/><font color='#667085'>Evidence: {html.escape(f.get('evidence','') or 'Not available')}</font><br/>"
                f"<b>Recommended fix:</b> {html.escape(f.get('recommendation',''))}")
        story.append(KeepTogether([Paragraph(text, styles["AuditBody"]), Spacer(1, 1*mm)]))
    story.append(Paragraph("Test coverage and limitations", styles["AuditH"]))
    story.append(Paragraph(
        "This browser audit crawls every discoverable same-origin page until the queue is empty or the runtime safety window is reached. "
        "It clicks native non-submit controls and clearly non-destructive UI actions; it never submits forms, signs in, purchases items, sends messages, "
        "changes accounts, deletes data, or runs exploit payloads. Consequential or unclear controls are listed for user confirmation. Authenticated routes and provider APIs requiring user credentials "
        "are not testable without an authorized test session. Skipped checks are not counted as passes.", styles["AuditBody"]))
    doc.build(story)
    return output.getvalue()


MAX_VIEWPORT_PROFILES = 64


def _normalize_viewport_profiles(raw_profiles: object) -> list[dict]:
    """Validate the complete device matrix; do not silently drop tablet/desktop profiles."""
    profiles: list[dict] = []
    if not isinstance(raw_profiles, list):
        return profiles
    for profile in raw_profiles[:MAX_VIEWPORT_PROFILES]:
        if not isinstance(profile, dict):
            continue
        try:
            width = max(320, min(2560, int(profile.get("width", 393))))
            height = max(568, min(3000, int(profile.get("height", 852))))
        except (TypeError, ValueError):
            continue
        profiles.append({
            "device": str(profile.get("device") or "Custom device")[:60],
            "maker": str(profile.get("maker") or "Generic")[:30],
            "group": str(profile.get("group") or "Other")[:30],
            "width": width,
            "height": height,
        })
    return profiles


def run_website_audit(target_url: str, options: dict | None = None, on_progress=None, ai_planner=None, auth_credentials: dict | None = None) -> tuple[dict, bytes, dict[str, bytes]]:
    options = options if isinstance(options, dict) else {}
    raw_max_pages = int(options.get("maxPages") or 0)
    max_pages = max(0, raw_max_pages)
    mobile_enabled = options.get("mobile", True) is not False
    viewport_option = options.get("viewport") if isinstance(options.get("viewport"), dict) else {}
    viewport_width = max(320, min(2560, int(viewport_option.get("width", 393))))
    viewport_height = max(568, min(1800, int(viewport_option.get("height", 852))))
    device_name = str(options.get("device") or "iPhone 16 Pro")[:60]
    viewport_profiles = _normalize_viewport_profiles(options.get("viewportProfiles"))
    # The device matrix follows the same desktop → tablet → phone order as page screenshots.
    viewport_group_order = {"laptops & desktops": 0, "tablets": 1, "phones": 2}
    viewport_profiles.sort(key=lambda item: (viewport_group_order.get(str(item.get("group", "")).lower(), 3), str(item.get("device", ""))))
    if not viewport_profiles:
        viewport_profiles = [
            {"device": "Mobile 390px", "maker": "Generic", "group": "Phones", "width": 390, "height": 844},
            {"device": "Tablet 820px", "maker": "Generic", "group": "Tablets", "width": 820, "height": 1180},
            {"device": "Desktop 1440px", "maker": "Generic", "group": "Laptops & desktops", "width": 1440, "height": 900},
        ]
    viewport_profiles.sort(key=lambda item: (viewport_group_order.get(str(item.get("group", "")).lower(), 3), str(item.get("device", ""))))
    target = validate_target_url(target_url)
    started = time.monotonic()
    findings: list[dict] = []
    pages: list[dict] = []
    screenshots: dict[str, bytes] = {}
    console_errors: list[str] = []
    page_errors: list[str] = []
    failed_requests: list[str] = []
    http_errors: list[dict] = []
    mobile: dict = {"skipped": True}
    viewport_results: list[dict] = []
    seen: set[str] = set()
    queue = [target]
    origin = (urlparse(target).scheme, urlparse(target).hostname, urlparse(target).port)
    blocked_requests: list[str] = []
    auth_verified = False
    auth_evidence = {"attempted": bool(auth_credentials), "verified": False}

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, args=[
            "--no-sandbox", "--disable-dev-shm-usage", "--disable-background-networking",
            "--disable-features=IsolateOrigins,site-per-process", "--disable-http2",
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
                blocked_requests.append(request_url)
                route.abort("blockedbyclient")

        context.route("**/*", guard)
        page = context.new_page()
        if auth_credentials:
            login_url = validate_target_url(str(auth_credentials.get("loginUrl") or target))
            target_host = (urlparse(target).hostname or "").lower()
            login_host = (urlparse(login_url).hostname or "").lower()
            same_site = login_host == target_host or login_host.endswith("." + target_host) or target_host.endswith("." + login_host)
            if not same_site:
                browser.close()
                return _authentication_required_report(target, login_url, "For safety, the login page must belong to the same website as the audit target."), b"", screenshots
            page.goto(login_url, wait_until="domcontentloaded", timeout=NAV_TIMEOUT_MS)
            password_field = page.locator('input[type="password"]:visible').first
            if password_field.count() == 0:
                browser.close()
                return _authentication_required_report(target, page.url, "A password field was not found on the supplied login page. Check the login URL or use the site's standard password sign-in page."), b"", screenshots
            login_form = password_field.locator("xpath=ancestor::form[1]")
            form_scope = login_form if login_form.count() else page
            username_field = form_scope.locator('input[autocomplete="username"]:visible, input[type="email"]:visible, input[name*="user" i]:visible, input[name*="email" i]:visible, input[type="text"]:visible').first
            if username_field.count() == 0:
                browser.close()
                return _authentication_required_report(target, page.url, "The browser found a password field but could not identify a username or email field. This login form needs a supported selector or manual sign-in."), b"", screenshots
            try:
                auth_evidence["loginUrl"] = _safe_display_url(page.url)
                auth_evidence["usernameFieldLabel"] = str(username_field.evaluate(
                    "el => (el.labels?.[0]?.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.name || 'Username or email').trim()"
                ))[:100]
                auth_evidence["passwordFieldLabel"] = str(password_field.evaluate(
                    "el => (el.labels?.[0]?.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || 'Password').trim()"
                ))[:100]
                screenshots["login-page-desktop.png"] = _safe_screenshot(page, full_page=True, type="png", timeout=10000)
            except Exception:
                pass
            username_field.fill(str(auth_credentials.get("username") or ""))
            password_field.fill(str(auth_credentials.get("password") or ""))
            if on_progress:
                on_progress(12, "authenticating", "Entering the supplied credentials into the website login form. Values are masked in screenshots and are never sent to the AI agent.", _live_screenshot(page), _safe_display_url(page.url))
            submit_button = form_scope.locator('button[type="submit"]:visible, input[type="submit"]:visible').first
            if submit_button.count():
                submit_button.click(timeout=8000)
            else:
                password_field.press("Enter")
            login_path = urlparse(login_url).path.rstrip("/") or "/"
            try:
                page.wait_for_load_state("domcontentloaded", timeout=10000)
            except PlaywrightTimeoutError:
                pass
            # AUTONOMIQ sign-in is an SPA: the Supabase auth call, session restore and
            # workspace bootstrap do not necessarily cause a document navigation.
            # Do not classify the login as failed after a fixed 1.2-second delay.
            try:
                page.wait_for_function(
                    """(loginPath) => {
                        const visible = (element) => {
                            const style = window.getComputedStyle(element);
                            const rect = element.getBoundingClientRect();
                            return style.display !== "none" && style.visibility !== "hidden" &&
                                rect.width > 0 && rect.height > 0;
                        };
                        const passwordVisible = Array.from(document.querySelectorAll('input[type="password"]')).some(visible);
                        const otpVisible = Array.from(document.querySelectorAll('input[autocomplete="one-time-code"], input[name*="otp" i]')).some(visible);
                        const errorVisible = Array.from(document.querySelectorAll('[role="alert"], .auth-error'))
                            .some(element => visible(element) && (element.innerText || "").trim().length > 0);
                        const currentPath = window.location.pathname.replace(/\\/+$/, "") || "/";
                        return !passwordVisible || otpVisible || errorVisible || currentPath !== loginPath;
                    }""",
                    arg=login_path,
                    timeout=30000,
                )
            except PlaywrightTimeoutError:
                pass
            page.wait_for_timeout(500)
            password_visible = page.locator('input[type="password"]:visible').count() > 0
            otp_visible = page.locator('input[autocomplete="one-time-code"]:visible, input[name*="otp" i]:visible').count() > 0
            auth_error = ""
            try:
                error_locator = page.locator('[role="alert"]:visible, .auth-error:visible').first
                if error_locator.count():
                    auth_error = error_locator.inner_text(timeout=1000).strip()[:240]
            except Exception:
                auth_error = ""
            if password_visible or auth_error:
                browser.close()
                message = auth_error or "The website did not complete sign-in. Check the username and password, or complete CAPTCHA, MFA or SSO manually before retrying."
                return _authentication_required_report(target, page.url, message), b"", screenshots
            if otp_visible:
                browser.close()
                return _authentication_required_report(target, page.url, "The website requires a one-time code or additional verification. This runner does not bypass MFA; complete the site's verification and retry."), b"", screenshots
            # A hidden password field alone is not proof of authentication. Require
            # a changed destination or a browser-observed session marker.
            current_login_url = page.url
            current_route = urlparse(current_login_url)
            original_login_route = urlparse(login_url)
            route_changed = (
                current_route.netloc != original_login_route.netloc
                or current_route.path.rstrip("/") != original_login_route.path.rstrip("/")
            )
            session_marker = False
            try:
                session_marker = bool(page.evaluate("""() => {
                  const keys = [...Object.keys(localStorage || {}), ...Object.keys(sessionStorage || {})];
                  return keys.some(key => /(auth|session|token|supabase)/i.test(key));
                }"""))
            except Exception:
                session_marker = False
            auth_cookie = False
            try:
                auth_cookie = any(re.search(r"(auth|session|token|supabase|(?:^|[_-])sid(?:$|[_-]))", str(cookie.get("name") or ""), re.I)
                                  for cookie in page.context.cookies([target]))
            except Exception:
                auth_cookie = False
            signed_in_control = False
            try:
                signed_in_control = page.locator(
                    'a[href*="logout" i], a[href*="signout" i], button:has-text("Sign out"), button:has-text("Log out"), [aria-label*="sign out" i]'
                ).count() > 0
            except Exception:
                signed_in_control = False
            auth_verified = bool(route_changed or session_marker or auth_cookie or signed_in_control)
            if not auth_verified:
                browser.close()
                return _authentication_required_report(
                    target, page.url,
                    "The login form disappeared, but Chromium could not verify a signed-in destination or session marker. The login is not marked successful. Check the website's redirect, complete any verification step, or provide the correct post-login start URL."
                ), b"", screenshots
            auth_evidence.update({"verified": True, "destinationUrl": _safe_display_url(page.url)})
            try:
                screenshots["authenticated-destination-desktop.png"] = _safe_screenshot(page, full_page=True, type="png", timeout=12000)
            except Exception:
                pass
            if on_progress:
                on_progress(18, "authenticated_session", "Authenticated state verified from the destination route or session evidence. Continuing the protected-page audit in the same isolated browser context.", _live_screenshot(page), _safe_display_url(page.url))
        sitemap_pages = _discover_sitemap_urls(page, target, origin)
        queue.extend(url for url in sitemap_pages if url not in queue)
        page.on("console", lambda msg: console_errors.append(f"{msg.type}: {msg.text}") if msg.type == "error" else None)
        page.on("pageerror", lambda exc: page_errors.append(str(exc)))
        def record_failed_request(req):
            failure = str(req.failure or "")
            if _is_expected_request_abort(failure):
                return
            failed_requests.append(f"{req.method} {req.url}: {failure}")

        page.on("requestfailed", record_failed_request)
        page.on("response", lambda res: http_errors.append({"url": res.url, "status": res.status}) if res.status >= 400 else None)

        while queue and (max_pages == 0 or len(pages) < max_pages) and time.monotonic() - started < MAX_RUNTIME_SECONDS:
            current = urldefrag(queue.pop(0))[0]
            if current in seen or not _safe_request_url(current):
                continue
            parsed = urlparse(current)
            if (parsed.scheme, parsed.hostname, parsed.port) != origin:
                continue
            seen.add(current)
            result = _inspect_page(page, current, findings, {"console": console_errors, "errors": page_errors})
            result["requestedUrl"] = current
            final_url = urldefrag(str(result.get("url") or current))[0]
            duplicate_page = next((existing for existing in pages if urldefrag(str(existing.get("url") or ""))[0] == final_url), None)
            if duplicate_page is not None:
                aliases = duplicate_page.setdefault("redirectAliases", [])
                if current != final_url and current not in aliases:
                    aliases.append(current)
                for link in result.get("links", []):
                    normalized = urldefrag(urljoin(current, link))[0]
                    parsed_link = urlparse(normalized)
                    if (parsed_link.scheme, parsed_link.hostname, parsed_link.port) == origin and normalized not in seen and normalized not in queue:
                        queue.append(normalized)
                continue
            page_number = len(pages) + 1
            if not auth_credentials and page.locator('input[type="password"]:visible').count() > 0:
                login_url = _safe_display_url(page.url)
                message = "This website requires sign-in. Enter the website username and password below to continue testing its protected pages."
                if on_progress:
                    on_progress(20, "awaiting_credentials", message, _live_screenshot(page), login_url)
                browser.close()
                return _authentication_required_report(target, login_url, message), b"", screenshots
            if on_progress:
                if result.get("rendered"):
                    on_progress(18 if page_number == 1 else 70, "discovering_pages",
                                f"Browser opened {result.get('title') or current} · {current}",
                                _live_screenshot(page), current)
                else:
                    on_progress(18 if page_number == 1 else 70, "discovering_pages",
                                f"Browser navigation failed on {current}; interaction tests are paused until the page can render.")
            # Never save a blank Chromium canvas as screenshot evidence.
            if result.get("rendered") and len(screenshots) < 120:
                try:
                    screenshot_slug = re.sub(r"[^a-z0-9]+", "-", (result.get("title") or f"page-{page_number}").lower()).strip("-")[:42] or f"page-{page_number}"
                    screenshots[f"page-{page_number:02d}-desktop-{screenshot_slug}.png"] = _safe_screenshot(page, full_page=True, type="png", timeout=10000)
                except Exception:
                    pass
            if not result.get("testable"):
                reason = result.get("navigationError") or (
                    f"The site returned HTTP {result.get('httpStatus')}." if result.get("httpStatus") else
                    "The page did not pass browser-render readiness checks."
                )
                result["interactions"] = {
                    "tested": 0, "skipped": 0, "needsConfirmation": 0, "failures": 0,
                    "found": 0, "formsChecked": 0, "formFieldsChecked": 0,
                    "details": [], "navigationUrls": []
                }
                result["responsiveChecks"] = [
                    {**breakpoint, "error": f"Not tested: browser could not verify page navigation ({str(reason)[:150]})."}
                    for breakpoint in RESPONSIVE_BREAKPOINTS
                ]
                pages.append(result)
                if on_progress:
                    on_progress(74, "discovering_pages",
                                f"Not testable: {current} · no controls were clicked because the browser could not verify a usable page.")
                continue

            interaction_runs = []
            for interaction_index, interaction_profile in enumerate(INTERACTION_BREAKPOINTS):
                try:
                    page.set_viewport_size({"width": interaction_profile["width"], "height": interaction_profile["height"]})
                    # _inspect_page already opened this page. Avoid a redundant first reload.
                    if interaction_index > 0:
                        page.goto(current, wait_until="domcontentloaded", timeout=NAV_TIMEOUT_MS)
                        page.wait_for_timeout(250)
                    interaction_runs.append(_exercise_controls(
                        page, current, on_progress,
                        viewport_label=f"{interaction_profile['device']} {interaction_profile['width']}×{interaction_profile['height']}",
                        ai_planner=ai_planner if interaction_index == 0 else None,
                        screenshots=screenshots,
                        page_number=page_number,
                    ))
                except Exception as exc:
                    interaction_runs.append({
                        "tested": 0, "skipped": 0, "needsConfirmation": 0, "failures": 1,
                        "found": 0, "formsChecked": 0, "formFieldsChecked": 0,
                        "formValidation": [], "details": [{"label": "Viewport interaction setup", "status": "failed", "reason": str(exc)[:180], "viewport": interaction_profile["device"]}],
                        "navigationUrls": []
                    })
            interactions = {
                "tested": sum(run["tested"] for run in interaction_runs),
                "optionActionsTested": sum(run.get("optionActionsTested", 0) for run in interaction_runs),
                "skipped": sum(run["skipped"] for run in interaction_runs),
                "needsConfirmation": sum(run.get("needsConfirmation", 0) for run in interaction_runs),
                "failures": sum(run["failures"] for run in interaction_runs),
                "found": sum(run["found"] for run in interaction_runs),
                "formsChecked": max((run["formsChecked"] for run in interaction_runs), default=0),
                "formFieldsChecked": max((run["formFieldsChecked"] for run in interaction_runs), default=0),
                "formValidation": next((run["formValidation"] for run in interaction_runs if run["formValidation"]), []),
                "details": [detail for run in interaction_runs for detail in run["details"]],
                "navigationUrls": list(dict.fromkeys(url for run in interaction_runs for url in run["navigationUrls"])),
                "aiRationale": next((run.get("aiRationale") for run in interaction_runs if run.get("aiRationale")), ""),
            }
            result["interactions"] = {k: v for k, v in interactions.items() if k not in {"navigationUrls", "formValidation"}}
            result["formValidation"] = interactions["formValidation"]
            responsive_checks = []
            for breakpoint_index, breakpoint in enumerate(RESPONSIVE_BREAKPOINTS):
                try:
                    page.set_viewport_size({"width": breakpoint["width"], "height": breakpoint["height"]})
                    if breakpoint_index > 0:
                        page.goto(current, wait_until="domcontentloaded", timeout=NAV_TIMEOUT_MS)
                        page.wait_for_timeout(300)
                    breakpoint_metrics = _page_metrics(page)
                    responsive_checks.append({**breakpoint, "metrics": breakpoint_metrics})
                    if breakpoint["device"] != "Desktop":
                        try:
                            shot_name = f"page-{page_number:02d}-{breakpoint['device'].lower()}.png"
                            screenshots[shot_name] = _safe_screenshot(page, full_page=True, type="png", timeout=10000)
                        except Exception:
                            pass
                    if breakpoint_metrics.get("horizontalOverflow"):
                        _finding(findings, "Responsive layout overflows on a discovered page", "high" if breakpoint["device"] == "Mobile" else "medium", "Responsive",
                                 f"{current} overflows at {breakpoint['device']} ({breakpoint['width']}px).",
                                 current, "Fix fixed-width elements, wide tables, overflowing grids and unwrapped text.")
                    if on_progress:
                        on_progress(74, "checking_responsive",
                                    f"{result.get('title') or current} · {breakpoint['device']} {breakpoint['width']} × {breakpoint['height']} · load {breakpoint_metrics.get('loadMs')} ms",
                                    _live_screenshot(page), current)
                except Exception as exc:
                    responsive_checks.append({**breakpoint, "error": str(exc)[:180]})
                    if on_progress:
                        on_progress(74, "checking_responsive",
                                    f"{breakpoint['device']} responsive check failed on {current}: {str(exc)[:140]}")
            result["responsiveChecks"] = responsive_checks
            if interactions["failures"]:
                _finding(findings, "Interactive controls failed to activate", "medium", "Functionality",
                         f"{interactions['failures']} safe control(s) could not be activated on this page.",
                         current, "Review the failed control evidence and repair broken handlers or inaccessible overlays.")
            pages.append(result)
            if on_progress:
                denominator = max(1, len(pages) + len(queue))
                on_progress(min(74, 18 + int(56 * len(pages) / denominator)), "discovering_pages")
            if len(pages) == 1:
                _security_headers(result.get("headers", {}), current, findings)
                try:
                    screenshots["desktop-home.png"] = _safe_screenshot(page, full_page=True, type="png", timeout=10000)
                except Exception:
                    pass
            for link in result.get("links", []) + interactions.get("navigationUrls", []):
                normalized = urldefrag(urljoin(current, link))[0]
                p = urlparse(normalized)
                if (p.scheme, p.hostname, p.port) == origin and normalized not in seen and normalized not in queue:
                    queue.append(normalized)

        # Desktop has now been inspected across the complete discovered page set.
        # Run the secondary responsive passes in two separate sweeps so every tablet
        # capture is completed before the first mobile capture.
        for breakpoint in SECONDARY_RESPONSIVE_BREAKPOINTS:
            if on_progress:
                on_progress(76 if breakpoint["device"] == "Tablet" else 78, "checking_responsive",
                            f"Desktop pass complete. Starting {breakpoint['device'].lower()} checks across all discovered pages.")
            for page_index, page_result in enumerate(pages):
                page_number = page_index + 1
                current_url = str(page_result.get("url") or "")
                if not current_url or not page_result.get("testable"):
                    page_result.setdefault("responsiveChecks", []).append({
                        **breakpoint, "error": "Not tested: the page did not pass desktop browser readiness checks."
                    })
                    continue
                try:
                    page.set_viewport_size({"width": breakpoint["width"], "height": breakpoint["height"]})
                    page.goto(current_url, wait_until="domcontentloaded", timeout=NAV_TIMEOUT_MS)
                    page.wait_for_timeout(350)
                    metrics = _page_metrics(page)
                    page_result.setdefault("responsiveChecks", []).append({**breakpoint, "metrics": metrics})
                    screenshot_name = f"page-{page_number:02d}-{breakpoint['device'].lower()}.png"
                    screenshots[screenshot_name] = _safe_screenshot(page, full_page=True, type="png", timeout=10000)
                    if metrics.get("horizontalOverflow"):
                        _finding(findings, "Responsive layout overflows on a discovered page",
                                 "high" if breakpoint["device"] == "Mobile" else "medium", "Responsive",
                                 f"{current_url} overflows at {breakpoint['device']} ({breakpoint['width']}px).",
                                 current_url, "Fix fixed-width elements, wide tables, overflowing grids and unwrapped text.")
                    if on_progress:
                        on_progress(76 if breakpoint["device"] == "Tablet" else 78, "checking_responsive",
                                    f"{breakpoint['device']} · page {page_number}/{len(pages)} · {page_result.get('title') or current_url} · load {metrics.get('loadMs')} ms",
                                    _live_screenshot(page), current_url)
                except Exception as exc:
                    page_result.setdefault("responsiveChecks", []).append({**breakpoint, "error": str(exc)[:180]})
                    if on_progress:
                        on_progress(76 if breakpoint["device"] == "Tablet" else 78, "checking_responsive",
                                    f"{breakpoint['device']} check failed for {current_url}: {str(exc)[:140]}")

        # Test the homepage at every selected physical device CSS viewport.
        viewport_results = []
        if not mobile_enabled:
            mobile = {"skipped": True}
        elif not pages or not pages[0].get("testable"):
            mobile = {"skipped": True, "reason": "Homepage could not be verified by Chromium; responsive checks were not run."}
            if on_progress:
                on_progress(82, "checking_responsive",
                            "Responsive checks skipped: the homepage did not pass browser navigation readiness.")
        else:
            if on_progress:
                on_progress(82, "checking_responsive", "Testing the selected real-device viewport matrix.")
            captured_groups = set()
            for profile_index, profile in enumerate(viewport_profiles):
                try:
                    page.set_viewport_size({"width": profile["width"], "height": profile["height"]})
                    page.goto(target, wait_until="domcontentloaded", timeout=NAV_TIMEOUT_MS)
                    page.wait_for_timeout(450)
                    metrics = _page_metrics(page)
                    item = {**profile, "metrics": metrics}
                    viewport_results.append(item)
                    if metrics.get("horizontalOverflow"):
                        _finding(findings, "Responsive layout overflows horizontally", "high" if profile["group"] == "Phones" else "medium", "Responsive",
                                 f"The page exceeds the {profile['width']}px viewport on {profile['device']}.",
                                 target, "Fix fixed-width containers, overflowing grids, long strings and media sizing at this viewport.")
                    if on_progress:
                        on_progress(82, "checking_responsive",
                                    f"Testing {profile['device']} · {profile['width']} × {profile['height']} CSS px",
                                    _live_screenshot(page), target)
                    group = profile["group"].lower()
                    screenshot_name = {"phones": "mobile-home.png", "tablets": "tablet-home.png", "laptops & desktops": "desktop-home.png"}.get(group)
                    if screenshot_name and group not in captured_groups:
                        try:
                            screenshots[screenshot_name] = _safe_screenshot(page, full_page=True, type="png", timeout=15000)
                            captured_groups.add(group)
                        except Exception:
                            pass
                except Exception as exc:
                    viewport_results.append({**profile, "error": str(exc)[:180]})
                    if on_progress:
                        on_progress(82, "checking_responsive",
                                    f"{profile['device']} viewport could not be verified: {str(exc)[:140]}")
            mobile = next((x["metrics"] for x in viewport_results if x.get("group") == "Phones" and x.get("metrics")), {})
            if not mobile:
                mobile = {"error": "No phone viewport completed successfully."}
                _finding(findings, "Responsive viewport testing could not complete", "medium", "Responsive",
                         "Chromium could not complete any requested device profile checks.",
                         "; ".join(str(x.get("error") or "") for x in viewport_results if x.get("error"))[:300],
                         "Verify that the site can render at mobile, tablet and desktop CSS viewport sizes.")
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
    for finding in findings:
        counts[finding["severity"]] += 1
    penalties = {"critical": 24, "high": 12, "medium": 5, "low": 2}
    testable_pages = [page for page in pages if page.get("testable")]
    pages_tested = len(testable_pages)
    score = max(0, min(100, 100 - sum(counts[k] * v for k, v in penalties.items()))) if pages_tested else None
    controls_found = sum(int((p.get("interactions") or {}).get("found") or 0) for p in pages)
    controls_tested = sum(int((p.get("interactions") or {}).get("tested") or 0) for p in pages)
    controls_skipped = sum(int((p.get("interactions") or {}).get("skipped") or 0) for p in pages)
    controls_need_confirmation = sum(int((p.get("interactions") or {}).get("needsConfirmation") or 0) for p in pages)
    interaction_failures = sum(int((p.get("interactions") or {}).get("failures") or 0) for p in pages)
    forms_checked = sum(int((p.get("interactions") or {}).get("formsChecked") or 0) for p in pages)
    crawl_complete = not queue
    test_complete = crawl_complete and pages_tested == len(pages) and pages_tested > 0
    testability = "not_testable" if pages_tested == 0 else ("testable" if test_complete else "partial")
    if queue:
        _finding(findings, "Website crawl did not reach every discovered page", "medium", "Coverage",
                 "The crawl stopped before the discovered same-origin URL queue was empty.",
                 f"{len(queue)} URL(s) remained in the queue after {len(pages)} attempted page(s).",
                 "Run the audit again or inspect the remaining URL queue and site crawl behavior.")
    # Recount after adding crawl-coverage findings so the score and severity totals stay consistent.
    counts = defaultdict(int)
    for finding in findings:
        counts[finding["severity"]] += 1
    score = max(0, min(100, 100 - sum(counts[k] * v for k, v in penalties.items()))) if pages_tested else None
    passed = max(0, pages_tested * 5 + controls_tested + sum(1 for x in viewport_results if x.get("metrics")) - len(findings))
    summary = (
        f"Browser could not complete a testable session. {len(pages)} page(s) attempted, 0 successfully verified, "
        f"0 controls clicked and no responsive profile was counted as passed. This result is NOT TESTABLE, not a passing audit."
        if pages_tested == 0 else
        f"Browser-tested {pages_tested} of {len(pages)} attempted discoverable same-origin page(s); {controls_tested} safe control actions exercised and {forms_checked} unique forms inspected without submission. Found {counts['critical']} critical, {counts['high']} high, {counts['medium']} medium and {counts['low']} low severity finding(s)."
    )
    report = {
        "engine": "playwright-chromium-v2",
        "authentication": {**auth_evidence, "attempted": bool(auth_credentials), "verified": bool(auth_verified)},
        "targetUrl": target, "generatedAt": time.strftime("%Y-%m-%d %H:%M UTC", time.gmtime()),
        "score": score, "testability": testability, "pagesAttempted": len(pages), "pagesTested": pages_tested,
        "pages": [{k:v for k,v in p.items() if k not in {"links", "headers"}} for p in pages],
        "mobile": mobile, "viewportResults": viewport_results,
        "device": {"name": device_name, "width": viewport_width, "height": viewport_height}, "findings": findings,
        "summaryCounts": {"passed": passed, "findings": len(findings), "critical": counts["critical"],
                          "high": counts["high"], "medium": counts["medium"], "low": counts["low"]},
        "summary": summary,
        "coverage": {"pagesDiscovered": len(seen) + len(queue), "pagesAttempted": len(pages), "pagesTested": pages_tested,
                     "maxPages": max_pages, "crawlComplete": crawl_complete, "testComplete": test_complete,
                     "sitemapPagesDiscovered": len(sitemap_pages), "controlsFound": controls_found, "controlsTested": controls_tested, "dropdownOptionsTested": sum(int((p.get("interactions") or {}).get("optionActionsTested") or 0) for p in pages),
                     "controlsSkipped": controls_skipped, "controlsNeedConfirmation": controls_need_confirmation, "interactionFailures": interaction_failures,
                     "formsChecked": forms_checked, "viewportProfilesTested": sum(1 for x in viewport_results if x.get("metrics")),
                     "consoleErrors": len(console_errors), "runtimeErrors": len(page_errors),
                     "failedRequests": len(failed_requests), "mobileViewport": f"{viewport_width}x{viewport_height}", "device": device_name,
                     "executionBudgetSeconds": MAX_RUNTIME_SECONDS,
                     "executionBudgetReached": (time.monotonic() - started) >= MAX_RUNTIME_SECONDS},
        "diagnostics": {
            "consoleErrors": console_errors,
            "runtimeErrors": page_errors,
            "failedRequests": failed_requests,
            "httpErrors": http_errors,
            "blockedRequests": blocked_requests,
        },
        "durationMs": round((time.monotonic() - started) * 1000),
        "responseTimeMs": round(sum(int((p.get("metrics") or {}).get("ttfbMs") or 0) for p in pages) / max(1, len(pages))),
    }
    if on_progress:
        on_progress(92, "generating_report")
    if on_progress:
        on_progress(94, "generating_report", "Compiling the complete PDF, browser diagnostics and device screenshots.")
    # Keep the worker return value consistent with the final evidence-first PDF.
    from .report_builder import build_audit_pdf
    pdf = build_audit_pdf(report, screenshots)
    return report, pdf, screenshots
