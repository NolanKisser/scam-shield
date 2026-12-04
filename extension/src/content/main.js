/* Watches a webmail tab: when an email is opened, offers (or, with auto-check on, runs) a check. */
(() => {
  if (globalThis.__scamShieldMain) return;
  globalThis.__scamShieldMain = true;

  const api = globalThis.browser ?? globalThis.chrome;
  const adapter = globalThis.ScamShieldAdapters.forHost(location.hostname);
  const panel = globalThis.ScamShieldPanel;
  if (!adapter) return;

  let autoCheck = false;
  let current = null; // { key, email } of the open email
  const verdicts = new Map(); // key -> verdict, so reopening an email doesn't re-check it

  async function ask(msg) {
    let res;
    try {
      res = await api.runtime.sendMessage(msg);
    } catch {
      throw new Error('Scam Shield was updated. Reload this page to keep using it.');
    }
    if (!res?.ok) throw new Error(res?.error || 'No response from Scam Shield');
    return res.result;
  }

  async function check(found) {
    panel.show({ loading: true });
    try {
      const verdict = await ask({ type: 'check-email', email: found.email });
      verdicts.set(found.key, verdict);
      if (current?.key === found.key) panel.show({ verdict });
      return verdict;
    } catch (e) {
      if (current?.key === found.key) panel.show({ error: e.message });
      throw e;
    }
  }

  function scan() {
    let found = null;
    try { found = adapter.read(); } catch (e) { console.debug('[Scam Shield] read failed', e); }
    if (!found) {
      if (current) {
        current = null;
        panel.hide();
        ask({ type: 'clear-badge' }).catch(() => {});
      }
      return;
    }
    if (found.key === current?.key) return;
    current = found;
    const known = verdicts.get(found.key);
    if (known) panel.show({ verdict: known, compact: true });
    else if (autoCheck) check(found).catch(() => {});
    else panel.show({ prompt: { onCheck: () => check(found).catch(() => {}) } });
  }

  let timer;
  const schedule = () => { clearTimeout(timer); timer = setTimeout(scan, 600); };
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  addEventListener('hashchange', schedule);
  addEventListener('popstate', schedule);

  // From the toolbar popup: "Check the open email".
  api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (sender.id !== api.runtime.id || msg?.type !== 'check-open-email') return false;
    scan();
    if (!current) { sendResponse({ ok: false, error: 'Open an email first.' }); return false; }
    check(current).then((result) => sendResponse({ ok: true, result }),
      (e) => sendResponse({ ok: false, error: e.message }));
    return true;
  });

  ask({ type: 'get-settings' }).then((s) => { autoCheck = !!s.autoCheck; schedule(); }).catch(schedule);
  api.storage.onChanged.addListener((changes) => {
    if ('autoCheck' in changes) autoCheck = !!changes.autoCheck.newValue;
  });
})();
