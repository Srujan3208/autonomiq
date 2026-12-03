from app import website_audit, website_audit_agent


def test_parse_json_accepts_fenced_model_output():
    parsed = website_audit_agent._parse_json('''```json
{"orderedIndices":[2,1],"rationale":"menu first"}
```''')
    assert parsed == {"orderedIndices": [2, 1], "rationale": "menu first"}


def test_control_planner_filters_untrusted_model_indices(monkeypatch):
    monkeypatch.setattr(
        website_audit_agent,
        "request_website_qa_json",
        lambda *_args, **_kwargs: {
            "data": {"orderedIndices": [2, 999, 1, 2, "1"], "rationale": "Prioritize menu."},
            "provider": "groq",
            "model": "test-model",
            "requestId": "test-request",
        },
    )
    planner, state = website_audit_agent.build_control_planner("workspace", "user")
    plan = planner({
        "pageUrl": "https://example.com/?token=must-not-be-shared",
        "viewport": "Mobile 390x844",
        "controls": [
            {"index": 1, "tag": "button", "label": "Open menu"},
            {"index": 2, "tag": "a", "label": "About"},
        ],
    })
    assert plan["orderedIndices"] == [2, 1]
    assert state["plannedPages"] == 1
    assert state["status"] == "active"
    assert plan["provider"] == "groq"


def test_ai_analysis_cannot_claim_pass_when_browser_never_rendered(monkeypatch):
    monkeypatch.setattr(
        website_audit_agent,
        "request_website_qa_json",
        lambda *_args, **_kwargs: {
            "data": {
                "overallStatus": "passed",
                "executiveSummary": "Everything works.",
                "verifiedBehavior": ["All controls work."],
                "blockedOrSkipped": [],
                "nextSteps": [],
            },
            "provider": "groq",
            "model": "test-model",
            "requestId": "test-request",
        },
    )
    result = website_audit_agent.analyze_website_audit(
        "workspace",
        "user",
        {
            "targetUrl": "https://example.com",
            "pagesAttempted": 1,
            "pagesTested": 0,
            "testability": "not_testable",
            "summary": "Chromium could not load the page.",
            "coverage": {"controlsTested": 0, "viewportProfilesTested": 0},
            "pages": [],
            "findings": [],
        },
    )
    assert result is not None
    assert result["status"] == "not_testable"
    assert "not testable" in result["executiveSummary"].lower()
    assert result["verifiedBehavior"] == []
    assert any("no controls were clicked" in item for item in result["blockedOrSkipped"])


def test_ai_analysis_is_embedded_in_a_valid_pdf():
    report = {
        "targetUrl": "https://example.com",
        "generatedAt": "2026-12-03 13:00 UTC",
        "score": 74,
        "testability": "testable",
        "pagesAttempted": 1,
        "pagesTested": 1,
        "pages": [],
        "mobile": {},
        "viewportResults": [],
        "device": {"name": "Test device", "width": 390, "height": 844},
        "findings": [],
        "summaryCounts": {"passed": 5, "findings": 0, "critical": 0, "high": 0, "medium": 0, "low": 0},
        "summary": "Browser-tested one page.",
        "coverage": {"pagesTested": 1, "controlsTested": 2},
        "aiAgent": {"name": "AUTONOMIQ Website QA Agent", "status": "active", "plannedPages": 1, "fallbackPages": 0, "provider": "groq", "model": "test-model"},
        "aiAnalysis": {
            "status": "passed",
            "executiveSummary": "The homepage rendered and two safe controls were exercised.",
            "rootCauses": [{"issue": "Navigation menu is inaccessible", "evidence": "The menu button has no accessible name.", "impact": "Keyboard and screen-reader users may not discover the menu.", "confidence": "high"}],
            "priorityActions": [{"priority": "P1", "title": "Add an accessible menu label", "why": "The menu button is currently unnamed.", "steps": ["Add an aria-label.", "Verify keyboard focus.", "Repeat the browser audit."], "expectedResult": "The menu is discoverable to assistive technology."}],
            "verifiedBehavior": ["The navigation link opened successfully."],
            "blockedOrSkipped": ["The contact form was not submitted."],
            "nextSteps": ["Review the remaining protected form actions."],
        },
    }
    pdf = website_audit._make_pdf(report, {})
    assert pdf.startswith(b"%PDF")
