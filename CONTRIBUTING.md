# Contributing to Scam Shield

Thanks for helping protect people from scams. All kinds of help are welcome: detection rules,
webmail fixes, translations, docs, and reports of scams we missed.

## Ways to help

- **Report a missed scam or false alarm** with the "Missed scam or false alarm" issue form. Redact
  personal details first. These become test cases.
- **Fix a webmail adapter.** Gmail, Outlook and Yahoo change their page markup without notice;
  `extension/src/content/adapters.js` is where the extension finds the open email. If it stops
  finding emails, that's the file to fix.
- **Add support for another mail site** (Proton Mail, Zoho, iCloud Mail, Fastmail, ...): add an
  adapter, its host to `MAIL_SITES` in `extension/build.mjs`, and a fixture to
  `extension/test/adapters.html`.
- **Improve detection**: rules in `app/collectors/rules.py`, brands in `app/collectors/lookalike.py`,
  email checks in `app/collectors/email_checks.py`. Add a test for every new rule, including one
  showing a legitimate message that must *not* trigger it.

## Development setup

```bash
# Server
python -m venv .venv
.venv/Scripts/pip install -r requirements-dev.txt    # bin/ instead of Scripts/ on macOS/Linux
cp .env.example .env                                 # an LLM key is optional; without one, rules only
.venv/Scripts/uvicorn app.main:app --reload
.venv/Scripts/python -m pytest

# Extension (Node 18+, no npm install needed)
cd extension
npm run check     # syntax check
npm run build     # writes dist/chrome, dist/firefox, dist/safari
```

Load `extension/dist/chrome` as an unpacked extension (`chrome://extensions` or `edge://extensions`,
turn on Developer mode, then "Load unpacked"), or `extension/dist/firefox/manifest.json` in Firefox
via `about:debugging` > This Firefox > "Load Temporary Add-on". Rebuild and press reload after changes.

Open `extension/test/adapters.html` in a browser to run the adapter tests.

## Guidelines

- **Never put real people's messages, email addresses or phone numbers** in tests, fixtures, issues
  or screenshots. Use `example.com`-style domains and made-up names.
- **Keep the extension's permissions small.** New permissions need a reason in the PR description;
  stores review them, and users read them.
- **Prefer explainable signals.** Every signal carries human-readable evidence that's shown to the
  user. Only use a `floor` for hard evidence; a floor on a noisy signal causes false alarms that
  teach people to ignore warnings.
- **No dependencies in the extension** unless there's a strong reason. It's plain JavaScript so
  anyone can read what it does with their email.
- Keep PRs focused. Run the tests before opening one.

## Code of conduct

This project follows the [Code of Conduct](CODE_OF_CONDUCT.md).
