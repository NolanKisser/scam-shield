# Scam Shield

[![CI](https://github.com/NolanKisser/scam-shield/actions/workflows/ci.yml/badge.svg)](https://github.com/NolanKisser/scam-shield/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

<picture>
  <source media="(max-width: 700px)" srcset="docs/hero-mobile.svg">
  <img src="docs/hero.svg" alt="Scam Shield: a phone shows a fake E-ZPass toll text with a &quot;Possible scam, HIGH RISK 93%&quot; warning on top" width="100%">
</picture>

Open-source scam and phishing detection for email, texts and voicemail. Open an email in Gmail,
Outlook or Yahoo Mail and the browser extension tells you if it's a likely scam and why. Or forward a
suspicious text, voicemail or screenshot, or let the Android app check texts from unknown numbers
automatically. Linked "guardians" (e.g. an adult child) get alerted when a protected relative
receives a likely scam.

| Where | How |
|---|---|
| **Email** in Chrome, Edge, Brave, Opera, Firefox, Safari | [Browser extension](#browser-extension-email-extension) |
| Any message, pasted or as a screenshot | Web page at `http://localhost:8000` |
| Texts on Android | [Android app](#android-app-automatic-checks-mobile) |
| Texts and voicemails on any phone | [Forward to a Twilio number](#twilio-setup) |

Everything is self-hosted: you run the server, choose the AI model (or none), and nothing goes
anywhere else. See [PRIVACY.md](PRIVACY.md).

## How it works

<picture>
  <source media="(max-width: 700px)" srcset="docs/pipeline-mobile.svg">
  <img src="docs/pipeline.svg" alt="Pipeline: inputs, extraction, four parallel evidence collectors, Claude's judgment, then blending with evidence floors into a final verdict" width="100%">
</picture>

<picture>
  <source media="(max-width: 700px)" srcset="docs/scoring-mobile.svg">
  <img src="docs/scoring.svg" alt="Scoring: evidence signals combine to 0.93, blended 40/60 with Claude's 0.93 for 93% HIGH; if Claude is fooled, the lookalike-domain floor keeps the score at 75%" width="100%">
</picture>

- **Collectors** (`app/collectors/`) produce `Signal`s with a weight; hard evidence (blocklist hit, lookalike
  brand domain, domain < 30 days old) also sets a *floor* the final score can't drop below. Emails also
  get sender checks (`email_checks.py`): a brand display name sent from another domain or a free
  Gmail/Outlook account, replies routed to a free account, and links whose text shows one site but go
  to another (Outlook Safe Links and Google redirects are unwrapped first).
- **Claude** (`app/llm.py`) gets the message as untrusted data plus the evidence, and returns a structured
  `LLMVerdict` (score, scam type, red flags, advice). Server-side refusal fallback is enabled. Any other
  model can stand in for Claude; see [Use any model](#use-any-model).
- **Blend** (`app/pipeline.py`): 40% noisy-OR of signals + 60% Claude, then apply floors. If Claude is
  unavailable the service still answers using rules only.

## Run it

```bash
python -m venv .venv && .venv/Scripts/pip install -r requirements-dev.txt   # (bin/ on macOS/Linux)
cp .env.example .env        # add ANTHROPIC_API_KEY (or run `ant auth login`)
.venv/Scripts/uvicorn app.main:app --reload
# open http://localhost:8000
.venv/Scripts/python -m pytest       # offline tests
```

Without any model key it still works, using the rules and evidence checks only.

Or with Docker:

```bash
docker build -t scam-shield .
docker run -p 8000:8000 --env-file .env scam-shield
```

**Running it for someone else** (say, your parents' laptops): put it on a server with HTTPS (a reverse
proxy, or a tunnel like Cloudflare Tunnel or ngrok), set `API_TOKEN` in `.env`, and enter the same
token in the extension's settings. Every `/api/*` call then needs it.

## Use any model

Claude is the default, but the judge step works with any model. Set these in `.env`:

| Provider | `LLM_PROVIDER` | `LLM_BASE_URL` | `LLM_MODEL` (example) |
|---|---|---|---|
| Claude (default) | `anthropic` | | `claude-opus-5-5`, `claude-haiku-4-5`, ... |
| OpenAI | `openai` | `https://api.openai.com/v1` | `gpt-4o-mini` |
| Google Gemini | `openai` | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-2.5-flash` |
| OpenRouter | `openai` | `https://openrouter.ai/api/v1` | `meta-llama/llama-3.3-70b-instruct` |
| Groq | `openai` | `https://api.groq.com/openai/v1` | `llama-3.3-70b-versatile` |
| Ollama (local) | `openai` | `http://localhost:11434/v1` | `llama3.1` |
| LM Studio / vLLM (local) | `openai` | `http://localhost:1234/v1` | whatever is loaded |

`LLM_API_KEY` holds the key for `openai`-type providers (leave it blank for local servers). With Claude,
older models that don't support structured outputs or `effort` are retried automatically with plain JSON
prompting. Small local models give rougher verdicts, but the evidence floors still hold, and an
unreadable answer just falls back to rules-only scoring. Screenshot upload needs a vision-capable model.
The old `CLAUDE_MODEL` / `CLAUDE_EFFORT` variables still work.

## Endpoints

| Route | Used by |
|---|---|
| `POST /api/check` (form: `text`, optional `image`) | Web page, extension (pasted or selected text) |
| `POST /api/email/check` (JSON: `from_name`, `from_address`, `reply_to`, `subject`, `body`, `links: [{text, href}]`) | Browser extension |
| `POST /api/device/check` (JSON: `sender`, `body`, `owner`) | Phone app, automatic checks |
| `POST /twilio/sms` | Twilio "A message comes in" webhook |
| `POST /twilio/voice` → `/twilio/transcription` | Twilio voice webhook (record + transcribe) |

When `API_TOKEN` is set, `/api/*` routes need `Authorization: Bearer <token>`. The phone app can't
send a token yet, so leave `API_TOKEN` unset if you use it.

## Browser extension (email): `extension/`

One codebase for every major browser (Manifest V3, plain JavaScript, no dependencies). When you open
an email in **Gmail, Outlook (outlook.com and Microsoft 365) or Yahoo/AOL Mail**, a small panel offers
to check it, or checks it automatically if you turn that on, and shows the verdict, the red flags and
what to do. The toolbar icon shows `!` for a likely scam. On any other site, select text, right-click,
and pick **Check with Scam Shield**; the toolbar popup also takes pasted text.

```bash
cd extension
npm run build      # Node 18+; writes dist/chrome, dist/firefox, dist/safari
```

| Browser | Install the build |
|---|---|
| Chrome, Edge, Brave, Opera, Vivaldi | `chrome://extensions` (or `edge://extensions`), turn on Developer mode, **Load unpacked**, pick `extension/dist/chrome` |
| Firefox (128+) | `about:debugging#/runtime/this-firefox`, **Load Temporary Add-on**, pick `extension/dist/firefox/manifest.json` |
| Safari (macOS 13.3+ / iOS 16.4+) | On a Mac with Xcode: `xcrun safari-web-extension-converter extension/dist/safari --app-name "Scam Shield"`, run the app from Xcode, then enable it in Safari > Settings > Extensions (turn on Develop > Allow Unsigned Extensions for local builds) |

Then open the extension's settings, set the server address (default `http://localhost:8000`) and
token if any, and press **Test connection**.

How it fits together:

- `src/content/adapters.js` reads the open email from each webmail site's page. Their markup changes
  without notice, so this is the part most likely to need fixes; `test/adapters.html` holds fixtures.
- `src/content/panel.js` draws the result in a closed shadow root, so the page can't restyle or read it.
- `src/background.js` is the only part that talks to the server. The server accepts browser-extension
  origins through CORS, so the extension needs no permission to access arbitrary sites.
- Permissions: the mail sites above, `storage` (settings), `contextMenus`, and `activeTab` +
  `scripting` (to show a result on the page you right-clicked).

Publishing to the Chrome Web Store, Edge Add-ons, Firefox Add-ons (AMO) and the Mac App Store needs a
developer account for each; the zips from the [release workflow](.github/workflows/release.yml) are
ready to upload, with [PRIVACY.md](PRIVACY.md) as the privacy policy. A store build should point at a
server you run, or ask users to run their own.

## Twilio setup

1. Expose the app: `ngrok http 8000`, put the URL in `PUBLIC_BASE_URL`.
2. In the Twilio console, set the number's messaging webhook to `<url>/twilio/sms` and voice webhook to
   `<url>/twilio/voice`.
3. Add `GUARDIANS=+1protected:+1guardian` to try guardian alerts.

## Android app (automatic checks): `mobile/`

<picture>
  <source media="(max-width: 700px)" srcset="docs/android-mobile.svg">
  <img src="docs/android.svg" alt="Android flow: a new text's notification is checked; saved contacts are ignored without reading the message; unknown numbers are sent to the server, which can trigger a warning notification and a guardian text" width="100%">
</picture>

Expo app with a local native module (`mobile/modules/sms-guard`) that runs a
`NotificationListenerService`. When a texting app (Google Messages, Samsung Messages, ...) shows a
notification from a sender that isn't a saved contact, it POSTs the text to `/api/device/check` and,
if the risk is MEDIUM/HIGH, posts a "Possible scam from ..." warning notification. Guardian alerts fire
server-side. Works even when the app is closed.

It needs native code, so Expo Go won't work. Use a development build:

```bash
cd mobile
npx eas-cli@latest build --platform android --profile development   # cloud build, installs as APK
# or, with Android Studio installed: npx expo run:android
npx expo start          # then open the dev build on the phone
```

On the phone: set the Server URL (your ngrok https URL), tap **Turn on protection**, allow
Notification access for Scam Shield, then tap **Try a sample scam** or text the phone from a number
that isn't in its contacts.

iOS can't read texts, so iPhone users use the forward-to-number flow.

## Roadmap

Good places to start contributing are marked with *.

- \* Adapters for more mail sites: Proton Mail, iCloud Mail, Zoho, Fastmail, GMX
- \* More brands and their real domains in `app/collectors/lookalike.py`
- Read SPF/DKIM/DMARC results ("Show original" in Gmail, message headers in Outlook) as signals
- Attachment checks (HTML attachments, password-protected zips, invoices with QR codes)
- Proper public-suffix handling (`tldextract`) in `registrable_domain`
- Access token in the Android app; per-install tokens and rate limiting
- Persist reports in Postgres + pgvector; similarity search against known scams
- Phone-number intelligence (VoIP / carrier lookup)
- Evaluate on `data/demo_messages.jsonl` + a larger labeled set; report accuracy / false-positive rate
- Translations of the extension and verdicts

## Contributing

Issues and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md); report
security problems privately as described in [SECURITY.md](SECURITY.md). Please follow the
[code of conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE). The Geist font used in the diagrams is under the SIL Open Font License (`docs/fonts/OFL.txt`).

## Diagrams

The images above are built from `docs/src/*.svg`. Edit those, then run `python docs/build_svgs.py`
to embed the [Geist](https://github.com/vercel/geist-font) font (SIL OFL, `docs/fonts/`) so they render
the same on every OS. Phone-width versions (`*-mobile.svg`) are swapped in by `<picture>` on narrow screens.
