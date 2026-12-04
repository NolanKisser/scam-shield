"""Offline tests for email checks and the /api/email/check endpoint."""
import pytest
from fastapi.testclient import TestClient

from app import collectors, llm, main, pipeline
from app.collectors import email_checks, lookalike
from app.config import settings
from app.extract import extract_email, unwrap_redirect
from app.models import EmailLink, EmailMessage

PHISH = EmailMessage(
    from_name="PayPal Service",
    from_address="paypal.alerts.team@gmail.com",
    reply_to="refunds.desk@outlook.com",
    subject="Your account has been limited",
    body="We noticed unusual activity. Verify your account within 24 hours or it will be suspended.",
    links=[EmailLink(text="www.paypal.com/signin", href="https://paypal-account-review.top/login")],
)
NEWSLETTER = EmailMessage(
    from_name="Amazon.com",
    from_address="shipment-tracking@amazon.com",
    subject="Your package was delivered",
    body="Your package was delivered. Track it in Your Orders.",
    links=[EmailLink(text="Your Orders", href="https://www.amazon.com/gp/your-account/order-history")],
)


def flags(msg):
    return {s.flag for s in email_checks.check(msg)}


def test_brand_from_freemail_reply_to_and_link_mismatch():
    assert {"brand_from_freemail", "reply_to_freemail", "link_text_mismatch"} <= flags(PHISH)


def test_genuine_brand_email_has_no_email_flags():
    assert flags(NEWSLETTER) == set()


def test_display_name_spoof_from_company_domain():
    msg = EmailMessage(from_name="Chase Bank", from_address="alerts@secure-mail-center.com", body="hi")
    assert "display_name_spoof" in flags(msg)


def test_brand_names_need_whole_words():
    assert email_checks.claimed_brand("Purchase Receipts") is None
    assert email_checks.claimed_brand("Bank of America Alerts") == "bankofamerica"
    assert email_checks.claimed_brand("E-ZPass Toll Services") == "ezpass"


def test_org_name_from_freemail():
    msg = EmailMessage(from_name="IT Department", from_address="it.helpdesk.2291@gmail.com", body="x")
    assert "org_from_freemail" in flags(msg)


def test_unwrap_outlook_safelinks_and_google_redirect():
    safe = ("https://nam12.safelinks.protection.outlook.com/?url=https%3A%2F%2Fevil.example%2Fx"
            "&data=05%7C01&reserved=0")
    assert unwrap_redirect(safe) == "https://evil.example/x"
    assert unwrap_redirect("https://www.google.com/url?q=https://evil.example/&sa=D") == "https://evil.example/"
    assert unwrap_redirect("https://www.google.com/search?q=https://x.example") .startswith("https://www.google.com")


def test_extract_email_puts_sender_domain_first_and_renders_links():
    ex = extract_email(PHISH)
    assert ex.domains[:2] == ["gmail.com", "paypal-account-review.top"]
    assert "From: \"PayPal Service\" <paypal.alerts.team@gmail.com>" in ex.text
    assert "www.paypal.com/signin] -> https://paypal-account-review.top/login" in ex.text


def test_real_brand_sending_domains_are_not_lookalikes():
    assert not lookalike.check(extract_email(EmailMessage(from_address="x@googlemail.com", body="hi")))


@pytest.fixture
def offline(monkeypatch):
    async def no_network(ex, client):
        return []
    monkeypatch.setattr(collectors.domain_age, "check", no_network)
    monkeypatch.setattr(collectors.reputation, "safe_browsing", no_network)
    monkeypatch.setattr(collectors.reputation, "urlhaus", no_network)


async def test_email_scores(offline):
    assert (await pipeline.analyze_email(PHISH, use_llm=False)).risk_level == "HIGH"
    assert (await pipeline.analyze_email(NEWSLETTER, use_llm=False)).risk_level == "LOW"


@pytest.fixture
def client(offline, monkeypatch):
    async def no_llm(text, signals):
        return None
    monkeypatch.setattr(llm, "judge", no_llm)
    return TestClient(main.app)


def test_email_endpoint_and_extension_cors(client):
    r = client.post("/api/email/check", json=PHISH.model_dump(),
                    headers={"Origin": "chrome-extension://abcdefghijklmnopabcdefghijklmnop"})
    assert r.status_code == 200 and r.json()["risk_level"] == "HIGH"
    assert r.headers["access-control-allow-origin"] == "chrome-extension://abcdefghijklmnopabcdefghijklmnop"


def test_web_pages_cannot_call_api_cross_origin(client):
    r = client.post("/api/email/check", json=PHISH.model_dump(), headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in r.headers


def test_api_token(client, monkeypatch):
    monkeypatch.setattr(settings, "api_token", "s3cret")
    body = NEWSLETTER.model_dump()
    assert client.post("/api/email/check", json=body).status_code == 401
    assert client.post("/api/email/check", json=body, headers={"Authorization": "Bearer nope"}).status_code == 401
    assert client.post("/api/email/check", json=body, headers={"Authorization": "Bearer s3cret"}).status_code == 200
    assert client.get("/health").json()["auth_required"] is True


def test_empty_email_rejected(client):
    assert client.post("/api/email/check", json={"from_address": "a@b.com"}).status_code == 400
