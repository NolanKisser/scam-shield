"""Email-only checks: who the email claims to be from vs. where it really comes from and links to."""
from __future__ import annotations

import re

from ..extract import address_domain, host_of, registrable_domain, unwrap_redirect
from ..models import EmailMessage, Signal
from .lookalike import BRANDS, official_domains

FREEMAIL = {
    "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com",
    "ymail.com", "aol.com", "icloud.com", "me.com", "mac.com", "proton.me", "protonmail.com",
    "gmx.com", "gmx.net", "mail.com", "zoho.com", "yandex.com", "yandex.ru", "qq.com", "163.com",
}

# Display-name words that claim an organization even without a known brand.
_ORG_WORDS = re.compile(
    r"\b(bank|support|security|billing|account(s)? team|customer service|help ?desk|it department|"
    r"administrator|admin|payroll|refund|delivery|shipping|geek squad|norton|mcafee)\b",
    re.I,
)
_LINK_TEXT_DOMAIN = re.compile(r"^\s*(?:https?://)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:[/:?#]\S*)?\s*$", re.I)


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def claimed_brand(display_name: str) -> str | None:
    """The brand a sender's display name claims to be, if any ("PayPal Service" -> "paypal")."""
    low = (display_name or "").lower()
    spaced = _norm(low)  # "Amazon.com" -> "amazon com"
    joined = re.sub(r"[^a-z0-9 ]+", "", low)  # "E-ZPass" -> "ezpass"
    squashed = spaced.replace(" ", "")  # "Bank of America" -> "bankofamerica"
    for brand in BRANDS:
        # Whole words only, so "Purchase Receipt" doesn't count as Chase.
        if re.search(rf"\b{brand}\b", spaced) or re.search(rf"\b{brand}\b", joined):
            return brand
        if len(brand) >= 8 and brand in squashed:
            return brand
    return None


def check(msg: EmailMessage) -> list[Signal]:
    out: list[Signal] = []
    sender = address_domain(msg.from_address)
    brand = claimed_brand(msg.from_name)

    # 1. Display name claims a brand the sending domain doesn't belong to.
    if brand and sender and sender not in official_domains(brand):
        if sender in FREEMAIL:
            out.append(Signal(
                source="email", flag="brand_from_freemail",
                evidence=f'Says it\'s from "{msg.from_name}" but was sent from a free {sender} account',
                weight=0.7, floor=0.7))
        else:
            out.append(Signal(
                source="email", flag="display_name_spoof",
                evidence=f'Says it\'s from "{msg.from_name}" but was sent from {sender}, '
                         f"not {' / '.join(sorted(official_domains(brand)))}",
                weight=0.5))
    elif not brand and sender in FREEMAIL and _ORG_WORDS.search(msg.from_name or ""):
        out.append(Signal(
            source="email", flag="org_from_freemail",
            evidence=f'Claims to be "{msg.from_name}" but uses a free {sender} account',
            weight=0.4))

    # 2. Replies go somewhere other than the sender (common in invoice and gift-card scams).
    reply = address_domain(msg.reply_to)
    if reply and sender and reply != sender and reply in FREEMAIL:
        out.append(Signal(
            source="email", flag="reply_to_freemail",
            evidence=f"Replies would go to a free {reply} account, not {sender}", weight=0.4))

    # 3. Link text shows one website but the link goes to another.
    seen: set[tuple[str, str]] = set()
    for link in msg.links[:200]:
        m = _LINK_TEXT_DOMAIN.match(link.text or "")
        if not m:
            continue
        shown = registrable_domain(m.group(1))
        target_host = host_of(unwrap_redirect(link.href))
        if not target_host:
            continue
        actual = registrable_domain(target_host)
        if shown == actual or (shown, actual) in seen:
            continue
        seen.add((shown, actual))
        brand_site = any(shown in real for real in BRANDS.values())
        out.append(Signal(
            source="email", flag="link_text_mismatch",
            evidence=f"A link that shows {shown} actually goes to {actual}",
            weight=0.6 if brand_site else 0.3))
        if len(seen) >= 3:
            break
    return out
