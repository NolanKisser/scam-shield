"""FastAPI entry point: web API, browser-extension email API, Twilio SMS/voice webhooks."""
from __future__ import annotations

import hmac
import logging
from pathlib import Path

from fastapi import BackgroundTasks, Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel
from twilio.request_validator import RequestValidator
from twilio.twiml.messaging_response import MessagingResponse
from twilio.twiml.voice_response import VoiceResponse

from . import llm, notify, pipeline
from .config import settings
from .models import EmailMessage, Verdict

logging.basicConfig(level=logging.INFO)
app = FastAPI(title="Scam Shield")
STATIC = Path(__file__).resolve().parent.parent / "static"
MAX_IMAGE_BYTES = 5 * 1024 * 1024

# The browser extension calls the API from its own origin; webmail pages never call it directly.
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"^(chrome-extension|moz-extension|safari-web-extension)://[\w.-]+$",
    allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)


def require_token(request: Request) -> None:
    """If API_TOKEN is set, every /api/* call must send it as a Bearer token."""
    if not settings.api_token:
        return
    sent = request.headers.get("Authorization", "").removeprefix("Bearer ").strip()
    if not hmac.compare_digest(sent.encode(), settings.api_token.encode()):
        raise HTTPException(401, "Missing or wrong API token")


@app.get("/")
def index() -> FileResponse:
    return FileResponse(STATIC / "index.html")


@app.get("/health")
def health() -> dict:
    return {"ok": True, "auth_required": bool(settings.api_token)}


# ---------- Web API ----------

@app.post("/api/check", response_model=Verdict, dependencies=[Depends(require_token)])
async def check(text: str = Form(""), image: UploadFile | None = File(None)) -> Verdict:
    if image is not None and image.filename:
        if image.content_type not in {"image/png", "image/jpeg", "image/webp", "image/gif"}:
            raise HTTPException(415, "Upload a PNG, JPEG, WebP or GIF screenshot")
        data = await image.read()
        if len(data) > MAX_IMAGE_BYTES:
            raise HTTPException(413, "Screenshot too large (max 5 MB)")
        text = (text + "\n" + await llm.transcribe_image(data, image.content_type)).strip()
    if not text.strip():
        raise HTTPException(400, "Paste a message or upload a screenshot")
    return await pipeline.analyze(text)


class DeviceMessage(BaseModel):
    """Sent by the phone app when a text arrives from a number not in contacts."""

    sender: str  # who texted the user
    body: str
    owner: str = ""  # the user's own number, used to look up their guardian


class DeviceVerdict(BaseModel):
    verdict: Verdict
    notify: bool  # should the phone show a warning notification?
    notification_text: str
    guardian_alerted: bool


@app.post("/api/device/check", response_model=DeviceVerdict, dependencies=[Depends(require_token)])
async def device_check(msg: DeviceMessage) -> DeviceVerdict:
    # TODO: per-install tokens and rate limiting (API_TOKEN is one shared secret).
    v = await pipeline.analyze(f"[From {msg.sender}]\n{msg.body}")
    alerted = notify.maybe_alert_guardian(msg.owner, v) if msg.owner else False
    return DeviceVerdict(
        verdict=v,
        notify=v.risk_level != "LOW",
        notification_text=notify.format_reply(v, simple=notify.is_protected(msg.owner)),
        guardian_alerted=alerted,
    )


@app.post("/api/email/check", response_model=Verdict, dependencies=[Depends(require_token)])
async def email_check(msg: EmailMessage) -> Verdict:
    """Used by the browser extension for the email open in Gmail, Outlook, Yahoo, ..."""
    if not (msg.body.strip() or msg.subject.strip() or msg.links):
        raise HTTPException(400, "The email is empty")
    return await pipeline.analyze_email(msg)


# ---------- Twilio ----------

async def _verified_form(request: Request) -> dict[str, str]:
    form = {k: str(v) for k, v in (await request.form()).items()}
    if settings.validate_twilio_signature:
        url = (settings.public_base_url.rstrip("/") + request.url.path) if settings.public_base_url else str(request.url)
        ok = RequestValidator(settings.twilio_auth_token).validate(
            url, form, request.headers.get("X-Twilio-Signature", ""))
        if not ok:
            raise HTTPException(403, "Bad Twilio signature")
    return form


def _twiml(resp) -> Response:
    return Response(str(resp), media_type="application/xml")


@app.post("/twilio/sms")
async def twilio_sms(request: Request, bg: BackgroundTasks) -> Response:
    form = await _verified_form(request)
    sender, body = form.get("From", ""), form.get("Body", "")
    v = await pipeline.analyze(body)
    bg.add_task(notify.maybe_alert_guardian, sender, v)
    out = MessagingResponse()
    out.message(notify.format_reply(v, simple=notify.is_protected(sender)))
    return _twiml(out)


@app.post("/twilio/voice")
async def twilio_voice(request: Request) -> Response:
    """Caller plays (or describes) the suspicious voicemail; Twilio records + transcribes it."""
    await _verified_form(request)
    out = VoiceResponse()
    out.say("Scam Shield. After the beep, play the suspicious voicemail or describe the call. "
            "Press pound when done. We'll text you the result.")
    out.record(max_length=120, finish_on_key="#", transcribe=True,
               transcribe_callback="/twilio/transcription", play_beep=True)
    return _twiml(out)


@app.post("/twilio/transcription")
async def twilio_transcription(request: Request, bg: BackgroundTasks) -> Response:
    form = await _verified_form(request)
    caller, text = form.get("From", ""), form.get("TranscriptionText", "")
    if form.get("TranscriptionStatus") == "completed" and text:
        v = await pipeline.analyze(f"[Voicemail transcript]\n{text}")
        bg.add_task(notify.send_sms, caller, notify.format_reply(v, simple=notify.is_protected(caller)))
        bg.add_task(notify.maybe_alert_guardian, caller, v)
    return Response(status_code=204)
