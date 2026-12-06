from app.website_audit import _control_safety, _is_expected_request_abort, validate_target_url


def test_tabs_are_safe_to_click():
    safe, reason = _control_safety({
        "tag": "button", "role": "tab", "label": "Overview",
        "type": "button", "visible": True, "disabled": False,
    })
    assert safe
    assert reason == "Accessible UI toggle"


def test_aria_expanded_controls_are_safe():
    safe, _ = _control_safety({
        "tag": "button", "role": "", "label": "Navigation",
        "type": "button", "ariaExpanded": "false",
        "visible": True, "disabled": False,
    })
    assert safe


def test_destructive_actions_are_never_clicked():
    for label in ("Delete account", "Send email", "Purchase now", "Save changes", "Run workflow"):
        safe, reason = _control_safety({
            "tag": "button", "role": "", "label": label,
            "type": "button", "visible": True, "disabled": False,
        })
        assert not safe
        assert "destructive" in reason.lower()


def test_submit_buttons_are_never_clicked():
    safe, reason = _control_safety({
        "tag": "button", "role": "", "label": "Continue",
        "type": "submit", "visible": True, "disabled": False,
    })
    assert not safe
    assert "submission" in reason.lower()


def test_unknown_controls_require_manual_confirmation():
    safe, reason = _control_safety({
        "tag": "button", "role": "", "label": "Proceed",
        "type": "button", "visible": True, "disabled": False,
    })
    assert not safe
    assert "manual confirmation" in reason.lower()

def test_word_matching_does_not_mistake_database_for_a_tab():
    safe, reason = _control_safety({
        "tag": "button", "role": "", "label": "Database connection",
        "type": "button", "visible": True, "disabled": False,
    })
    assert not safe
    assert "manual confirmation" in reason.lower()



def test_language_switches_are_safe_to_click():
    for label in ("English", "ಕನ್ನಡ"):
        safe, reason = _control_safety({
            "tag": "button", "role": "", "label": label,
            "type": "button", "visible": True, "disabled": False,
        })
        assert safe
        assert reason == "Language selection control"


def test_expected_navigation_cancellations_are_not_network_failures():
    for failure in ("net::ERR_ABORTED", "net::ERR_BLOCKED_BY_CLIENT", "blockedbyclient"):
        assert _is_expected_request_abort(failure)


def test_real_network_failures_remain_reportable():
    for failure in ("net::ERR_CONNECTION_RESET", "net::ERR_NAME_NOT_RESOLVED", "net::ERR_TIMED_OUT"):
        assert not _is_expected_request_abort(failure)

def test_private_network_targets_are_rejected():
    for url in ("http://127.0.0.1", "http://10.0.0.1", "http://169.254.169.254"):
        try:
            validate_target_url(url)
        except ValueError:
            pass
        else:
            raise AssertionError(f"Private target should be rejected: {url}")


def test_credentials_in_urls_are_rejected():
    try:
        validate_target_url("https://user:password@example.com")
    except ValueError:
        pass
    else:
        raise AssertionError("URLs containing credentials must be rejected")


def test_navigation_buttons_are_safe_to_exercise():
    safe, reason = _control_safety({
        "tag": "button", "role": "", "label": "AI Builder",
        "type": "button", "visible": True, "disabled": False,
        "inNavigation": True,
    })
    assert safe
    assert reason == "In-app navigation control"


def test_workflow_creation_navigation_is_not_executed():
    for label in ("New workflow", "Create workflow"):
        safe, reason = _control_safety({
            "tag": "button", "role": "", "label": label,
            "type": "button", "visible": True, "disabled": False,
            "inNavigation": True,
        })
        assert not safe
        assert "destructive" in reason.lower()
