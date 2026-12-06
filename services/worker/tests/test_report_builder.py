from app.report_builder import build_audit_pdf, build_performance_pdf, build_usage_guide_pdf


def _sample_report():
    page = {
        "title": "Workspace overview",
        "url": "https://example.com/workspace",
        "requestedUrl": "https://example.com/workspace",
        "httpStatus": 200,
        "testable": True,
        "guide": {
            "headings": ["Workspace overview", "Recent activity"],
            "navigation": [{"label": "AI Builder", "href": "https://example.com/ai-builder"}],
            "controls": [{"label": "AI Builder", "role": "button", "inNavigation": True}],
            "forms": [],
        },
        "interactions": {
            "found": 1,
            "tested": 1,
            "skipped": 0,
            "details": [{
                "label": "AI Builder",
                "status": "passed",
                "observedResult": "Navigated to the AI Builder page.",
                "viewport": "Desktop 1440x900",
            }],
        },
        "metrics": {
            "ttfbMs": 180,
            "fcpMs": 620,
            "lcpMs": 1100,
            "loadMs": 1400,
            "cls": 0.02,
            "horizontalOverflow": False,
            "domNodes": 420,
            "resourceCount": 32,
            "transferBytes": 125000,
            "elapsedMs": 1450,
        },
        "responsiveChecks": [{
            "device": "Mobile 390x844",
            "width": 390,
            "height": 844,
            "metrics": {
                "loadMs": 1600,
                "fcpMs": 700,
                "lcpMs": 1300,
                "cls": 0.03,
                "horizontalOverflow": False,
            },
        }],
    }
    return {
        "targetUrl": "https://example.com",
        "generatedAt": "2026-12-06T10:00:00Z",
        "summary": "Synthetic fixture used to verify all Website Lab PDF builders.",
        "score": 90,
        "testability": "testable",
        "pagesAttempted": 1,
        "pagesTested": 1,
        "durationMs": 1500,
        "responseTimeMs": 180,
        "summaryCounts": {"findings": 1},
        "coverage": {
            "pagesDiscovered": 1,
            "pagesAttempted": 1,
            "pagesTested": 1,
            "controlsFound": 1,
            "controlsTested": 1,
            "controlsSkipped": 0,
            "controlsNeedConfirmation": 0,
            "interactionFailures": 0,
            "formsChecked": 0,
            "viewportProfilesTested": 1,
            "crawlComplete": True,
            "testComplete": True,
            "executionBudgetSeconds": 900,
            "executionBudgetReached": False,
        },
        "authentication": {"attempted": False, "verified": False},
        "assessmentLimitations": [],
        "findings": [{
            "severity": "low",
            "title": "Synthetic test finding",
            "description": "A fixture finding for PDF generation tests.",
            "evidence": "Synthetic browser evidence.",
            "recommendation": "Remove this fixture from production data.",
        }],
        "diagnostics": {
            "runtimeErrors": [],
            "consoleErrors": [],
            "failedRequests": [],
            "httpErrors": [],
            "blockedRequests": [],
        },
        "pages": [page],
        "viewportResults": [{
            "device": "Mobile 390x844",
            "width": 390,
            "height": 844,
            "metrics": page["responsiveChecks"][0]["metrics"],
        }],
    }


def test_all_website_lab_pdf_builders_generate_valid_pdf_bytes():
    report = _sample_report()
    audit_pdf = build_audit_pdf(report, screenshots={})
    performance_pdf = build_performance_pdf(report)
    guide_pdf = build_usage_guide_pdf(report, screenshots={})

    for artifact in (audit_pdf, performance_pdf, guide_pdf):
        assert artifact.startswith(b"%PDF-")
        assert len(artifact) > 1000
