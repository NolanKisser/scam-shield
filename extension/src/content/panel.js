/* Floating result panel, drawn in a closed shadow root so the page's CSS can't touch it
 * and the page's scripts can't read the verdict. */
(() => {
  if (globalThis.ScamShieldPanel) return;
  const api = globalThis.browser ?? globalThis.chrome;
  const { esc, headline, details, STYLES } = globalThis.ScamShieldVerdict;

  let host, root, box;

  function mount() {
    if (host?.isConnected) return;
    host = document.createElement('scam-shield-panel');
    host.style.cssText = 'all: initial; position: fixed; right: 20px; bottom: 20px; z-index: 2147483647;';
    root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>${STYLES}
      .card { background: var(--bg); border: 1px solid var(--line); border-radius: 12px; width: 340px;
        max-height: 70vh; overflow: auto; box-shadow: 0 8px 28px rgba(0,0,0,.22); }
      .head { display: flex; align-items: center; gap: 8px; padding: 10px 8px 10px 14px; }
      .head .title { flex: 1; }
      .body { padding: 0 14px 12px; border-top: 1px solid var(--line); }
      .brand { font-size: 11px; letter-spacing: .04em; text-transform: uppercase; color: var(--muted); }
    </style><div class="ss card" role="status" aria-live="polite"></div>`;
    box = root.querySelector('.card');
    box.addEventListener('click', onClick);
    document.documentElement.appendChild(host);
  }

  let handlers = {};
  function onClick(e) {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action === 'close') hide();
    else if (action === 'toggle') box.querySelector('.body')?.toggleAttribute('hidden');
    else if (action && handlers[action]) handlers[action]();
  }

  function frame(dot, title, body, { open = true, buttons = '' } = {}) {
    mount();
    box.innerHTML = `
      <div class="head">
        <span class="dot ${dot}"></span>
        <div class="title"><div class="brand">Scam Shield</div>${title}</div>
        ${buttons}
        <button class="link" data-action="close" title="Hide" aria-label="Hide Scam Shield">✕</button>
      </div>
      ${body ? `<div class="body" ${open ? '' : 'hidden'}>${body}</div>` : ''}`;
  }

  /**
   * state: { prompt: {onCheck} } | { loading } | { error } | { verdict, compact }
   */
  function show(state) {
    handlers = {};
    if (state.prompt) {
      handlers.check = state.prompt.onCheck;
      frame('', '<div>Is this email a scam?</div>', '',
        { buttons: '<button data-action="check">Check it</button>' });
    } else if (state.loading) {
      frame('', '<div class="muted">Checking…</div>', '');
    } else if (state.error) {
      frame('HIGH', '<div class="error">Couldn\'t check</div>', `<p>${esc(state.error)}</p>`);
    } else if (state.verdict) {
      const v = state.verdict;
      const open = v.risk_level !== 'LOW' && !state.compact;
      frame(esc(v.risk_level), `<div class="level ${esc(v.risk_level)}">${esc(headline(v))}</div>`,
        details(v), { open, buttons: '<button class="link" data-action="toggle">Details</button>' });
    }
  }

  function hide() {
    host?.remove();
    host = null;
  }

  // Results for right-click "Check with Scam Shield" come from the background script.
  api.runtime.onMessage.addListener((msg, sender) => {
    if (sender.id === api.runtime.id && msg?.type === 'show-result') show(msg);
  });

  globalThis.ScamShieldPanel = { show, hide };
})();
