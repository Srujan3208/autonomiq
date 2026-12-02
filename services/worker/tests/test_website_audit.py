from unittest.mock import patch

import pytest

from app.website_audit import _make_pdf, _safe_request_url, validate_target_url


def test_accepts_public_https_url():
    with patch("app.website_audit._public_host", return_value=True):
        assert validate_target_url("https://example.com") == "https://example.com"


@pytest.mark.parametrize("value", [
    "file:///etc/passwd",
    "javascript:alert(1)",
    "https://user:password@example.com",
    "https://example.com:8443",
    "not-a-url",
])
def test_rejects_unsafe_url_shapes(value):
    with patch("app.website_audit._public_host", return_value=True):
        with pytest.raises(ValueError):
            validate_target_url(value)


@pytest.mark.parametrize("value", [
    "http://127.0.0.1",
    "http://localhost",
    "http://169.254.169.254/latest/meta-data",
    "http://service.internal",
])
def test_rejects_local_and_metadata_targets(value):
    with pytest.raises(ValueError):
        validate_target_url(value)


def test_request_guard_rejects_non_http_and_private_hosts():
    assert not _safe_request_url("file:///etc/passwd")
    assert not _safe_request_url("http://127.0.0.1/admin")
    assert _safe_request_url("data:image/png;base64,AAAA")


def test_report_is_a_pdf():
    report = {
        "targetUrl": "https://example.com",
        "generatedAt": "2026-12-02 12:00 UTC",
        "summary": "Test summary",
        "summaryCounts": {"passed": 4, "findings": 1},
        "score": 90,
        "pagesTested": 1,
        "pages": [{"url": "https://example.com", "metrics": {
            "ttfbMs": 80, "fcpMs": 300, "lcpMs": 500, "loadMs": 900
        }}],
        "findings": [{
            "title": "Missing CSP", "severity": "medium", "description": "Header missing",
            "evidence": "https://example.com", "recommendation": "Set CSP"
        }],
    }
    assert _make_pdf(report).startswith(b"%PDF")
