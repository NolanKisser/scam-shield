/* Scam Shield background script (Chrome/Edge service worker, Firefox event page, Safari).
 * The only part of the extension that talks to the Scam Shield server: webmail pages never
 * get network access to it, and the server only accepts browser-extension origins (CORS). */
const api = globalThis.browser ?? globalThis.chrome;

const DEFAULTS = { serverUrl: 'http://localhost:8000', apiToken: '', autoCheck: false };
const MENU_ID = 'scam-shield-check-selection';
const BADGE = { HIGH: ['!', '#c62828'], MEDIUM: ['?', '#b26a00'], LOW: ['ok', '#2e7d32'] };

async function settings() {
  return { ...DEFAULTS, ...(await api.storage.local.get(Object.keys(DEFAULTS))) };
}

async function callServer(path, { json, form } = {}) {
  const { serverUrl, apiToken } = await settings();
  const headers = apiToken ? { Authorization: `Bearer ${apiToken}` } : {};
  let body;
  if (json) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  if (form) { body = new FormData(); for (const [k, v] of Object.entries(form)) body.append(k, v); }

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 45_000);
  let r;
  try {
    r = await fetch(serverUrl.replace(/\/+$/, '') + path,
      { method: body ? 'POST' : 'GET', headers, body, signal: ctl.signal });
  } catch (e) {
    throw new Error(`Can't reach the Scam Shield server at ${serverUrl}. Is it running? (${e.message})`);
  } finally {
    clearTimeout(timer);
  }
  const data = await r.json().catch(() => ({}));
  if (r.status === 401) throw new Error('The server needs an access token. Add it in Scam Shield settings.');
  if (!r.ok) throw new Error(data.detail ? String(data.detail) : `Server error ${r.status}`);
  return data;
}

async function setBadge(tabId, level) {
  if (tabId == null) return;
  const [text, color] = BADGE[level] ?? ['', '#000'];
  try {
    await api.action.setBadgeText({ tabId, text });
    if (text) await api.action.setBadgeBackgroundColor({ tabId, color });
  } catch { /* tab closed */ }
}

async function handle(msg, sender) {
  const tabId = sender.tab?.id;
  switch (msg?.type) {
    case 'check-email': {
      const v = await callServer('/api/email/check', { json: msg.email });
      await setBadge(tabId, v.risk_level);
      return v;
    }
    case 'check-text':
      return callServer('/api/check', { form: { text: msg.text } });
    case 'clear-badge':
      await setBadge(tabId, null);
      return true;
    case 'get-settings':
      return settings();
    case 'ping-server':
      return callServer('/health');
    default:
      throw new Error('Unknown request');
  }
}

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Only our own pages and content scripts can message us; still, never act for other extensions.
  if (sender.id !== api.runtime.id) return false;
  handle(msg, sender).then(
    (result) => sendResponse({ ok: true, result }),
    (err) => sendResponse({ ok: false, error: err.message || String(err) }),
  );
  return true; // async response (works in every browser)
});

// Right-click any selected text, on any site, to check it.
async function createMenu() {
  await api.contextMenus.removeAll();
  api.contextMenus.create({ id: MENU_ID, title: 'Check with Scam Shield', contexts: ['selection'] });
}
api.runtime.onInstalled.addListener(createMenu);
api.runtime.onStartup?.addListener(createMenu);

api.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_ID || !tab?.id || !info.selectionText) return;
  // activeTab (granted by the click) lets us show the result panel on this page.
  try {
    await api.scripting.executeScript({ target: { tabId: tab.id }, files: ['shared/verdict.js', 'content/panel.js'] });
  } catch {
    return; // pages we can't script (browser settings, extension stores)
  }
  const show = (state) => api.tabs.sendMessage(tab.id, { type: 'show-result', ...state }).catch(() => {});
  await show({ loading: true });
  try {
    const verdict = await callServer('/api/check', { form: { text: info.selectionText } });
    await setBadge(tab.id, verdict.risk_level);
    await show({ verdict });
  } catch (e) {
    await show({ error: e.message });
  }
});
