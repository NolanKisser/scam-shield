# Security policy

Scam Shield handles people's private messages, so security reports are taken seriously.

## Reporting a vulnerability

Please **don't open a public issue**. Report it privately through
[GitHub security advisories](https://github.com/NolanKisser/scam-shield/security/advisories/new).
Include what's affected, how to reproduce it, and the impact you expect. You should hear back within
a week.

Examples of what to report:

- A way for a web page or email to read Scam Shield's verdicts or settings, or to make the extension
  send data somewhere other than the configured server
- Script injection through verdict text, email content or the result panel
- Bypassing the server's `API_TOKEN`
- An email crafted so that it's reliably scored as safe despite hard evidence (blocklisted or
  lookalike links). Ordinary misses are better reported as public "missed scam" issues.

## Running a server safely

- Set `API_TOKEN` on any server that isn't only reachable from your own machine, and put it behind
  HTTPS (a reverse proxy, or a tunnel such as ngrok or Cloudflare Tunnel).
- Emails sent for checking go to the LLM provider you configure. Pick one whose data policy you
  accept, or run a local model (see "Use any model" in the README).
- The server doesn't store messages, but it logs errors; don't ship logs anywhere you wouldn't
  ship the emails themselves.
