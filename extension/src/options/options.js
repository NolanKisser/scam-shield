const api = globalThis.browser ?? globalThis.chrome;
const DEFAULTS = { serverUrl: 'http://localhost:8000', apiToken: '', autoCheck: false };
const $ = (id) => document.getElementById(id);
const status = (msg, ok = true) => { $('status').textContent = msg; $('status').className = ok ? 'ok' : 'error'; };

async function load() {
  const s = { ...DEFAULTS, ...(await api.storage.local.get(Object.keys(DEFAULTS))) };
  $('serverUrl').value = s.serverUrl;
  $('apiToken').value = s.apiToken;
  $('autoCheck').checked = s.autoCheck;
}

async function save() {
  const serverUrl = $('serverUrl').value.trim().replace(/\/+$/, '');
  const insecure = /^http:/i.test(serverUrl) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|$)/i.test(serverUrl);
  await api.storage.local.set({ serverUrl, apiToken: $('apiToken').value.trim(), autoCheck: $('autoCheck').checked });
  return insecure;
}

$('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  const insecure = await save();
  status(insecure ? 'Saved. Warning: emails will be sent without encryption; use an https:// address.' : 'Saved.', !insecure);
});

$('test').addEventListener('click', async () => {
  await save();
  status('Testing…');
  const res = await api.runtime.sendMessage({ type: 'ping-server' });
  if (!res?.ok) return status(res?.error || 'No response', false);
  const needsToken = res.result.auth_required && !$('apiToken').value.trim();
  status(needsToken ? 'Connected, but this server needs an access token.' : 'Connected.', !needsToken);
});

load();
