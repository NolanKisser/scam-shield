/* Webmail adapters: find the email the user has open and read it.
 *
 * Webmail markup isn't a public API and changes without notice, so every adapter tries several
 * selectors and falls back to generic heuristics. If a site breaks, right-click > "Check with
 * Scam Shield" on selected text still works. Fixes here are very welcome (see CONTRIBUTING.md).
 *
 * read() returns null when no email is open, or { key, email } where email matches the
 * server's EmailMessage model: { from_name, from_address, reply_to, subject, body, links, source }. */
(() => {
  if (globalThis.ScamShieldAdapters) return;

  const MAX_BODY = 20000;
  const MAX_LINKS = 200;
  const EMAIL_RE = /[\w.+'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/i;
  const NAME_ADDR_RE = /^\s*"?([^"<]*?)"?\s*<\s*([^<>\s]+@[^<>\s]+)\s*>\s*$/;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const first = (sels, root) => { for (const s of sels) { const el = $(s, root); if (el) return el; } return null; };
  const text = (el) => (el?.innerText ?? el?.textContent ?? '').trim();
  const visible = (el) => !!el && el.getClientRects().length > 0;

  function hash(s) {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }

  function links(body) {
    const seen = new Set();
    const out = [];
    for (const a of $$('a[href]', body)) {
      const href = a.href; // absolute URL
      if (!/^https?:/i.test(href)) continue;
      const t = text(a).replace(/\s+/g, ' ').slice(0, 200);
      const k = t + '\n' + href;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ text: t, href });
      if (out.length >= MAX_LINKS) break;
    }
    return out;
  }

  /** Find "Name <address>" in a header area, trying the patterns webmail sites commonly use. */
  function findSender(scope) {
    if (!scope) return null;
    // Gmail-style attributes
    for (const el of $$('[email]', scope)) {
      const addr = el.getAttribute('email');
      if (EMAIL_RE.test(addr)) return { name: el.getAttribute('name') || text(el), address: addr };
    }
    // "Name <address>" as text or tooltip
    for (const el of $$('span, div, button, a', scope)) {
      for (const s of [el.getAttribute('title') || '', el.getAttribute('aria-label') || '',
                       el.childElementCount <= 3 ? text(el) : '']) {
        const m = s.match(NAME_ADDR_RE);
        if (m) return { name: m[1].trim(), address: m[2] };
      }
    }
    // Any bare address
    for (const el of $$('[title], [data-hovercard-id]', scope)) {
      const s = el.getAttribute('data-hovercard-id') || el.getAttribute('title');
      const m = s?.match(EMAIL_RE);
      if (m) return { name: text(el) !== m[0] ? text(el) : '', address: m[0] };
    }
    return null;
  }

  function build(source, { body, sender, subject, replyTo = '' }) {
    const bodyText = text(body).slice(0, MAX_BODY);
    if (!bodyText && !subject) return null;
    const email = {
      source,
      from_name: (sender?.name || '').slice(0, 200),
      from_address: (sender?.address || '').slice(0, 320),
      reply_to: replyTo,
      subject: (subject || '').slice(0, 500),
      body: bodyText,
      links: links(body),
    };
    return { key: hash([email.from_address, email.subject, bodyText.slice(0, 2000)].join('\n')), email };
  }

  const gmail = {
    name: 'gmail',
    match: (h) => h === 'mail.google.com',
    read() {
      // Expanded messages in the open thread; the last one is the newest.
      const msg = $$('div.adn').filter(visible).pop();
      const body = msg && first(['div.a3s.aiL', 'div.a3s', '.ii.gt'], msg);
      if (!body) return null;
      return build('gmail', {
        body,
        sender: findSender(first(['.gE', '.gD'], msg)?.closest('table') || msg),
        subject: text(first(['h2.hP', '[data-thread-perm-id]'])),
      });
    },
  };

  const outlook = {
    name: 'outlook',
    match: (h) => /^outlook\.(live|office|office365)\.com$/.test(h) || h === 'outlook.cloud.microsoft',
    read() {
      const bodies = $$('div[id^="UniqueMessageBody"], [aria-label="Message body"], .allowTextSelection')
        .filter(visible);
      const body = bodies.pop();
      if (!body) return null;
      const pane = body.closest('#ReadingPaneContainerId, [data-app-section="ConversationContainer"], [role="main"]')
        || body.parentElement?.parentElement?.parentElement;
      const headerScope = pane ? cloneWithout(pane, body) : null;
      const heading = pane && $$('[role="heading"]', pane).map(text).find((t) => t && !EMAIL_RE.test(t));
      return build('outlook', { body, sender: findSender(headerScope), subject: heading || '' });
    },
  };

  const yahoo = {
    name: 'yahoo',
    match: (h) => h === 'mail.yahoo.com' || h === 'mail.aol.com',
    read() {
      const body = $$('[data-test-id="message-view-body-content"], [data-test-id="message-view-body"]')
        .filter(visible).pop();
      if (!body) return null;
      const msg = body.closest('[data-test-id="message-view"], [data-test-id="message-group-view"]') || document;
      return build('yahoo', {
        body,
        sender: findSender(first(['[data-test-id="message-from"]', '[data-test-id="message-view-header"]'], msg)),
        subject: text(first(['[data-test-id="message-group-subject-text"]', '[data-test-id="message-subject"]'])),
      });
    },
  };

  /** Copy of the reading pane minus the body, so sender search can't match addresses in the text. */
  function cloneWithout(pane, body) {
    const marker = 'data-scam-shield-body';
    body.setAttribute(marker, '');
    const copy = pane.cloneNode(true);
    body.removeAttribute(marker);
    copy.querySelector(`[${marker}]`)?.remove();
    // innerText needs layout; detached clones only have textContent, which findSender falls back to.
    return copy;
  }

  const ADAPTERS = [gmail, outlook, yahoo];
  globalThis.ScamShieldAdapters = {
    forHost: (host) => ADAPTERS.find((a) => a.match(host)) || null,
    findSender, links, hash, // exported for tests
  };
})();
