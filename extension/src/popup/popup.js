const api = globalThis.browser ?? globalThis.chrome;
const { esc, headline, details } = globalThis.ScamShieldVerdict;
const out = document.getElementById('out');

function render({ verdict, error }) {
  out.innerHTML = error
    ? `<p class="error">${esc(error)}</p>`
    : `<div class="result"><div class="level ${esc(verdict.risk_level)}">${esc(headline(verdict))}</div>${details(verdict)}</div>`;
}

async function run(button, work) {
  button.disabled = true;
  out.innerHTML = '<p class="muted">Checking…</p>';
  try {
    const res = await work();
    if (!res?.ok) throw new Error(res?.error || 'No response');
    render({ verdict: res.result });
  } catch (e) {
    render({ error: e.message });
  } finally {
    button.disabled = false;
  }
}

document.getElementById('open-email').addEventListener('click', (e) => run(e.currentTarget, async () => {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  try {
    return await api.tabs.sendMessage(tab.id, { type: 'check-open-email' });
  } catch {
    return { ok: false, error: 'No supported email is open in this tab. Select the text, right-click, and pick "Check with Scam Shield", or paste it below.' };
  }
}));

document.getElementById('paste').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = document.getElementById('text').value.trim();
  if (!text) return;
  run(document.getElementById('go'), () => api.runtime.sendMessage({ type: 'check-text', text }));
});

document.getElementById('settings').addEventListener('click', (e) => {
  e.preventDefault();
  api.runtime.openOptionsPage();
});

api.runtime.sendMessage({ type: 'get-settings' }).then((res) => {
  if (res?.ok) document.getElementById('server').textContent = res.result.serverUrl.replace(/^https?:\/\//, '');
});
