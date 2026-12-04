"""Pull URLs, domains, phone numbers and money amounts out of message text."""
from __future__ import annotations

import re
from urllib.parse import parse_qs, urlparse

from .models import EmailMessage, Extracted

# Matches http(s) links and bare domains like "usps-redelivery.com/abc"
_URL_RE = re.compile(
    r"\b((?:https?://)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:/[^\s<>\"']*)?)",
    re.IGNORECASE,
)
_PHONE_RE = re.compile(r"(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b")
_MONEY_RE = re.compile(r"\$\s?\d[\d,]*(?:\.\d{2})?")

# Things the URL regex catches that aren't links
_NOT_DOMAINS = {"e.g", "i.e", "a.m", "p.m"}


def registrable_domain(host: str) -> str:
    """Naive eTLD+1 (good enough for a hackathon; swap in tldextract later)."""
    host = host.lower().strip(".")
    if host.startswith("www."):
        host = host[4:]
    parts = host.split(".")
    if len(parts) >= 3 and len(parts[-1]) == 2 and parts[-2] in {"co", "com", "org", "gov", "ac"}:
        return ".".join(parts[-3:])
    return ".".join(parts[-2:])


def host_of(url: str) -> str:
    url = url.strip()
    if not url.lower().startswith(("http://", "https://")):
        url = "http://" + url
    try:
        return (urlparse(url).hostname or "").lower()
    except ValueError:
        return ""


# Redirect wrappers added by mail providers; the real target is in a query parameter.
_WRAPPERS = {
    "safelinks.protection.outlook.com": "url",
    "google.com": "q",
    "www.google.com": "q",
    "l.facebook.com": "u",
}


def unwrap_redirect(url: str) -> str:
    """Return the real destination of an Outlook Safe Links / Google redirect URL."""
    for _ in range(3):  # wrappers can be nested
        try:
            u = urlparse(url)
        except ValueError:
            return url
        host = (u.hostname or "").lower()
        key = next((k for h, k in _WRAPPERS.items() if host == h or host.endswith("." + h)), None)
        if key is None or (host.endswith("google.com") and u.path != "/url"):
            return url
        target = parse_qs(u.query).get(key, [""])[0]
        if not target.lower().startswith(("http://", "https://")):
            return url
        url = target
    return url


def extract(text: str) -> Extracted:
    urls: list[str] = []
    domains: list[str] = []
    for m in _URL_RE.finditer(text):
        raw = m.group(1).rstrip(".,;:!?)")
        if raw.lower() in _NOT_DOMAINS or "@" in text[max(0, m.start() - 1) : m.start()]:
            continue  # skip emails' domain part
        url = raw if raw.lower().startswith("http") else f"http://{raw}"
        host = urlparse(url).hostname or ""
        if not host or "." not in host:
            continue
        urls.append(url)
        d = registrable_domain(host)
        if d not in domains:
            domains.append(d)

    phones = list(dict.fromkeys(m.group(0).strip() for m in _PHONE_RE.finditer(text)))
    money = list(dict.fromkeys(m.group(0) for m in _MONEY_RE.finditer(text)))
    return Extracted(text=text, urls=urls, domains=domains, phone_numbers=phones, money_amounts=money)


MAX_EMAIL_BODY = 12_000  # characters; long newsletters are trimmed before analysis
_ADDR_RE = re.compile(r"[\w.+'-]+@([a-z0-9-]+(?:\.[a-z0-9-]+)+)", re.IGNORECASE)


def address_domain(addr: str) -> str:
    m = _ADDR_RE.search(addr or "")
    return registrable_domain(m.group(1)) if m else ""


def render_email(msg: EmailMessage) -> str:
    """The email as plain text, for the rules and the model."""
    sender = f'"{msg.from_name}" <{msg.from_address}>' if msg.from_name else msg.from_address
    head = [f"From: {sender}"] if sender else []
    if msg.reply_to:
        head.append(f"Reply-To: {msg.reply_to}")
    if msg.subject:
        head.append(f"Subject: {msg.subject}")
    body = msg.body[:MAX_EMAIL_BODY]
    links = [f"- [{(l.text or '').strip()[:80]}] -> {unwrap_redirect(l.href)[:300]}"
             for l in msg.links[:40] if l.href.lower().startswith(("http://", "https://"))]
    out = "[Email]\n" + "\n".join(head) + "\n\n" + body
    if links:
        out += "\n\n[Links in the email: visible text -> real destination]\n" + "\n".join(links)
    return out


def extract_email(msg: EmailMessage) -> Extracted:
    """Like extract(), but the sender's domain and real link targets come first."""
    ex = extract(msg.body[:MAX_EMAIL_BODY])
    urls = [unwrap_redirect(l.href) for l in msg.links
            if l.href.lower().startswith(("http://", "https://"))]
    domains: list[str] = []
    sender = address_domain(msg.from_address)
    if sender:
        domains.append(sender)
    for u in urls:
        host = host_of(u)
        d = registrable_domain(host) if host else ""
        if d and d not in domains:
            domains.append(d)
    for d in ex.domains:
        if d not in domains:
            domains.append(d)
    all_urls = list(dict.fromkeys(urls + ex.urls))[:50]
    return ex.model_copy(update={"text": render_email(msg), "urls": all_urls, "domains": domains})
