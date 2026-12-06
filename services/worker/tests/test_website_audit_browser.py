from __future__ import annotations

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from types import SimpleNamespace

import pytest

from app import website_audit


@pytest.fixture
def local_site():
    state = {"posts": 0}

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            routes = {
                "/": """<!doctype html><html><head><title>Audit fixture home</title></head><body>
                  <h1>Home</h1>
                  <nav><a href='/about'>About</a></nav>
                  <button type='button' aria-expanded='false' aria-controls='menu' onclick="this.setAttribute('aria-expanded', this.getAttribute('aria-expanded') === 'true' ? 'false' : 'true')">Open menu</button>
                  <div id='menu' hidden>Menu content</div>
                  <button type='button' role='tab' aria-selected='false' onclick="this.setAttribute('aria-selected','true')">Overview</button>
                  <input type='button' value='Open settings'>
                  <button type='button'>Explore features</button>
                  <button type='button'>Read more</button>
                  <button type='button' onclick="document.getElementById('details-panel').hidden=false">Show details panel</button>
                  <div id='details-panel' hidden>New details panel is now visible</div>
                  <button type='button'>Delete account</button>
                  <label for='sort'>Sort by</label><select id='sort' aria-label='Sort by'><option value='relevance'>Relevance</option><option value='price'>Price</option><option value='rating'>Rating</option></select>
                  <label><input type='checkbox' aria-label='Show available'> Show available</label>
                  <form method='post' action='/submit'><input required name='email' type='email'><button type='submit'>Submit</button></form>
                </body></html>""",
                "/about": """<!doctype html><html><head><title>About page</title></head><body>
                  <h1>About</h1><a href='/'>Home</a><a href='/pricing'>Pricing</a>
                </body></html>""",
                "/pricing": """<!doctype html><html><head><title>Pricing page</title></head><body>
                  <h1>Pricing</h1><button type='button' aria-expanded='false'>View details</button>
                </body></html>""",
                "/robots.txt": f"Sitemap: http://127.0.0.1:{self.server.server_port}/sitemap.xml\n",
                "/sitemap.xml": f"""<?xml version='1.0'?><urlset xmlns='http://www.sitemaps.org/schemas/sitemap/0.9'>
                  <url><loc>http://127.0.0.1:{self.server.server_port}/</loc></url>
                  <url><loc>http://127.0.0.1:{self.server.server_port}/about</loc></url>
                  <url><loc>http://127.0.0.1:{self.server.server_port}/pricing</loc></url>
                </urlset>""",
            }
            body = routes.get(self.path)
            if body is None:
                self.send_response(404)
                self.end_headers()
                return
            encoded = body.encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/xml; charset=utf-8" if self.path.endswith(".xml") else "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(encoded)))
            self.end_headers()
            self.wfile.write(encoded)

        def do_POST(self):
            state["posts"] += 1
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"submitted")

        def log_message(self, *_args):
            return

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}/", state
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


def test_full_browser_audit_crawls_sitemap_and_exercises_safe_controls(monkeypatch, local_site):
    target, state = local_site
    # Permit loopback only inside this isolated test fixture. Production guards remain unchanged.
    monkeypatch.setattr(website_audit, "validate_target_url", lambda value: value)
    monkeypatch.setattr(website_audit, "_safe_request_url", lambda _value: True)

    live_events = []
    ai_plans = []

    def ai_planner(context):
        ai_plans.append(context)
        return {
            "orderedIndices": [item["index"] for item in reversed(context["controls"])],
            "rationale": "Prioritized navigation and reversible interface controls.",
            "status": "active",
            "provider": "test-provider",
            "model": "test-model",
        }

    def on_progress(value, stage, detail=None, screenshot=None, page_url=None):
        live_events.append({
            "value": value, "stage": stage, "detail": detail,
            "screenshot": screenshot, "page_url": page_url
        })

    report, pdf, screenshots = website_audit.run_website_audit(
        target,
        {
            "maxPages": 0,
            "mobile": True,
            "viewportProfiles": [
                {"device": "Test phone", "maker": "Generic", "group": "Phones", "width": 390, "height": 844},
                {"device": "Test tablet", "maker": "Generic", "group": "Tablets", "width": 820, "height": 1180},
                {"device": "Test desktop", "maker": "Generic", "group": "Laptops & desktops", "width": 1440, "height": 900},
                {"device": "Test foldable", "maker": "TECNO", "group": "Phones", "width": 768, "height": 1912},
            ],
        },
        on_progress=on_progress,
        ai_planner=ai_planner,
    )

    assert report["pagesTested"] == 3
    assert report["coverage"]["crawlComplete"] is True
    assert report["coverage"]["sitemapPagesDiscovered"] == 3
    assert report["coverage"]["controlsTested"] >= 3
    assert report["coverage"]["controlsSkipped"] >= 1
    assert report["coverage"]["controlsNeedConfirmation"] >= 1
    assert report["coverage"]["controlsFound"] >= report["coverage"]["controlsTested"]
    home_actions = report["pages"][0]["interactions"]["details"]
    assert any(item["label"] == "Explore features" and item["status"] == "no_change" for item in home_actions), "An inert button must not be falsely reported as working."
    assert any(item["label"] == "Read more" and item["status"] == "no_change" for item in home_actions), "A click without a visible result must remain unverified."
    assert any(item["label"] == "Open menu" and item["status"] == "passed" for item in home_actions), "A menu toggle must be verified from its expanded state."
    details_action = next(item for item in home_actions if item["label"] == "Show details panel")
    assert details_action["status"] == "passed"
    assert "New visible content" in details_action["observedResult"]
    assert any(item.get("detail", "").startswith("QA pointer positioned") and item.get("screenshot") for item in live_events)
    assert any(item["label"].startswith("Sort by:") and item["status"] == "passed" for item in home_actions), "Safe sort dropdown options should be exercised and reported."
    assert any(item["label"] == "Show available" and item["status"] == "passed" and "restored" in item["reason"] for item in home_actions), "Reversible display toggles should be clicked and restored."
    # Interactions run on desktop first; responsive layouts are then swept in
    # separate tablet and mobile passes across the full discovered page set.
    assert {item.get("viewport") for item in home_actions if item["status"] == "passed"} == {"Desktop 1440×900"}
    responsive_devices = {item.get("device") for item in report["pages"][0]["responsiveChecks"]}
    assert responsive_devices >= {"Desktop", "Tablet", "Mobile"}
    assert "page-01-tablet.png" in screenshots
    assert "page-01-mobile.png" in screenshots
    assert any(item["label"] == "Delete account" and item["status"] == "needs_confirmation" for item in home_actions)
    assert any(name.startswith("page-01-") for name in screenshots)
    assert any(name.startswith("interaction-") for name in screenshots), "The PDF should include screenshots proving the observed click results."
    assert report["coverage"]["formsChecked"] == 1
    assert report["coverage"]["viewportProfilesTested"] == 4
    assert all(len(page.get("responsiveChecks", [])) == 3 for page in report["pages"])
    assert any(item["device"] == "Test foldable" and item["height"] == 1912 for item in report["viewportResults"])
    assert all(page["metrics"].get("ttfbMs") is not None for page in report["pages"])
    assert pdf.startswith(b"%PDF")
    assert {"mobile-home.png", "tablet-home.png", "desktop-home.png"}.issubset(screenshots)
    assert any(event.get("screenshot") for event in live_events), "The UI must receive live Chromium screenshots."
    assert any("Clicked" in (event.get("detail") or "") for event in live_events), "Live activity must show actual control clicks."
    assert any(event.get("page_url") for event in live_events if event.get("screenshot")), "Live screenshots must identify the current page."
    assert ai_plans, "The AI QA Agent should receive the pre-screened safe control list."
    assert all(item.get("index") is not None for plan in ai_plans for item in plan["controls"])
    assert any("AI QA Agent prioritized" in (event.get("detail") or "") for event in live_events)
    assert any(name.startswith("interaction-") for name in screenshots), "The PDF should include click-level proof screenshots."
    assert state["posts"] == 0, "The browser audit must never submit forms."



def test_blank_or_blocked_page_is_not_reported_as_a_passing_browser_audit(monkeypatch):
    class BlankHandler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path == "/robots.txt":
                self.send_response(404)
                self.end_headers()
                return
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            self.wfile.write(b"<!doctype html><html><head><title>Empty fixture</title></head><body></body></html>")

        def log_message(self, *_args):
            return

    server = ThreadingHTTPServer(("127.0.0.1", 0), BlankHandler)
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        target = f"http://127.0.0.1:{server.server_port}/"
        monkeypatch.setattr(website_audit, "validate_target_url", lambda value: value)
        monkeypatch.setattr(website_audit, "_safe_request_url", lambda _value: True)
        report, pdf, screenshots = website_audit.run_website_audit(
            target, {"maxPages": 1, "mobile": True}
        )
        assert report["testability"] == "not_testable"
        assert report["score"] is None
        assert report["pagesAttempted"] == 1
        assert report["pagesTested"] == 0
        assert report["coverage"]["controlsTested"] == 0
        assert report["coverage"]["viewportProfilesTested"] == 0
        assert screenshots == {}
        assert pdf.startswith(b"%PDF")
        assert "NOT TESTABLE" in report["summary"]
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


def test_public_host_uses_bounded_dns_and_rejects_private_addresses(monkeypatch):
    class Answer(list):
        @property
        def rrset(self):
            return self if self else None

    class Resolver:
        def __init__(self, configure=True):
            self.timeout = None
            self.lifetime = None

        def resolve(self, host, record_type, lifetime, raise_on_no_answer):
            assert lifetime <= 1.5
            if host == "public.example" and record_type == "A":
                return Answer([SimpleNamespace(address="8.8.8.8")])
            if host == "private.example" and record_type == "A":
                return Answer([SimpleNamespace(address="10.0.0.8")])
            return Answer()

    monkeypatch.setattr(website_audit.dns.resolver, "Resolver", Resolver)
    website_audit.RESOLUTION_CACHE.clear()
    assert website_audit._public_host("public.example")
    assert not website_audit._public_host("private.example")


def test_public_host_fails_closed_when_dns_times_out(monkeypatch):
    class Resolver:
        def __init__(self, configure=True):
            self.timeout = None
            self.lifetime = None

        def resolve(self, *_args, **_kwargs):
            raise OSError("DNS resolver timeout")

    monkeypatch.setattr(website_audit.dns.resolver, "Resolver", Resolver)
    website_audit.RESOLUTION_CACHE.clear()
    assert not website_audit._public_host("slow.example")


def test_device_profile_normalizer_keeps_all_56_profiles_and_caps_oversized_input():
    profiles = [
        {
            "device": f"Device {index}",
            "maker": "Test",
            "group": "Phones" if index < 40 else ("Tablets" if index < 48 else "Laptops & desktops"),
            "width": 390 + (index % 8),
            "height": 844 + (index % 8),
        }
        for index in range(56)
    ]
    normalized = website_audit._normalize_viewport_profiles(profiles)
    assert len(normalized) == 56
    assert normalized[-1]["device"] == "Device 55"
    assert normalized[-1]["group"] == "Laptops & desktops"

    oversized = website_audit._normalize_viewport_profiles(profiles + profiles[:20])
    assert len(oversized) == website_audit.MAX_VIEWPORT_PROFILES == 64
