# Privacy

Scam Shield is open source and self-hosted: there is no central Scam Shield service, account, or
tracking. This page describes what the software does with your data so you can decide whether to
use it, and serves as the privacy policy for the browser extension.

## Browser extension

- **What it reads:** on Gmail, Outlook and Yahoo/AOL Mail, the email you have open: sender name and
  address, subject, body text, and links. On other sites, only text you select and choose to check.
- **When it sends anything:** only to the Scam Shield server address set in its settings, and only
  when you press "Check it", choose "Check with Scam Shield", or turn on automatic checking
  (off by default; when on, every email you open is checked).
- **What it stores:** its settings (server address, access token, auto-check on/off) in your
  browser's extension storage. Verdicts are kept in memory for the open tab only.
- **No analytics, ads, or third-party scripts.** The extension makes no other network requests.

## Server

- Checks each message with local rules and, for links it finds, public services: RDAP (domain age)
  and, if you configure keys, Google Safe Browsing and abuse.ch URLhaus. Those services see the
  domains or links, not the message.
- Sends the message and the evidence to the AI model provider configured by whoever runs the server
  (Anthropic by default; any OpenAI-compatible API, or a local model). Their data policy applies.
- Doesn't save messages or verdicts. Guardian alerts (SMS) and Twilio features only run if
  configured.

If someone else runs the server you use, they can see what you send it. Use a server you or someone
you trust controls.
