/* Renders a Scam Shield verdict. Shared by the in-page panel and the toolbar popup.
 * Everything from the server is escaped: verdict text can quote the (attacker-written) email. */
(() => {
  if (globalThis.ScamShieldVerdict) return;

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const HEADLINE = { HIGH: 'Likely scam', MEDIUM: 'Be careful', LOW: 'No obvious red flags' };

  function headline(v) {
    return `${HEADLINE[v.risk_level] ?? v.risk_level} · ${Math.round(v.risk_score * 100)}%`;
  }

  function details(v) {
    const type = v.scam_type && !['none', 'unknown'].includes(v.scam_type)
      ? `<p class="muted">Looks like: ${esc(v.scam_type)}</p>` : '';
    const flags = (v.red_flags || []).length
      ? `<ul>${v.red_flags.map((f) => `<li>${esc(f.evidence || f.flag)}</li>`).join('')}</ul>` : '';
    return `<p class="summary">${esc(v.summary)}</p>${type}${flags}
      <p><strong>What to do:</strong> ${esc(v.recommended_action)}</p>
      <p class="muted small">${(v.signals || []).length} automated check(s)${v.llm_used ? ' + AI review' : ' (AI review unavailable)'}.
      Scam Shield can be wrong; when in doubt, contact the company through its official website or app.</p>`;
  }

  const STYLES = `
    :host, .ss { --bg:#fff; --fg:#1d1d1f; --muted:#6b6b70; --line:#e3e3e0; --accent:#1f4fd1; --on-accent:#fff;
      --HIGH:#c62828; --MEDIUM:#b26a00; --LOW:#2e7d32; }
    @media (prefers-color-scheme: dark) {
      :host, .ss { --bg:#1e1e22; --fg:#ececee; --muted:#9a9aa2; --line:#33333a; --accent:#7aa2ff; --on-accent:#0d1430;
        --HIGH:#ef5350; --MEDIUM:#ffb74d; --LOW:#66bb6a; }
    }
    .ss { font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--fg); }
    .ss p { margin: 8px 0; }
    .ss ul { margin: 8px 0; padding-left: 20px; }
    .ss li { margin: 3px 0; }
    .ss .muted { color: var(--muted); }
    .ss .small { font-size: 12px; }
    .ss .summary { font-weight: 600; }
    .ss .level { font-weight: 700; }
    .ss .level.HIGH { color: var(--HIGH); } .ss .level.MEDIUM { color: var(--MEDIUM); } .ss .level.LOW { color: var(--LOW); }
    .ss .dot { display:inline-block; width:10px; height:10px; border-radius:50%; background: var(--muted); flex: none; }
    .ss .dot.HIGH { background: var(--HIGH); } .ss .dot.MEDIUM { background: var(--MEDIUM); } .ss .dot.LOW { background: var(--LOW); }
    .ss button { font: inherit; font-weight: 600; border: 0; border-radius: 8px; padding: 8px 14px;
      background: var(--accent); color: var(--on-accent); cursor: pointer; }
    .ss button.link { background: none; color: var(--muted); padding: 4px 6px; font-weight: 400; }
    .ss button:disabled { opacity: .6; cursor: wait; }
    .ss .error { color: var(--HIGH); }
  `;

  globalThis.ScamShieldVerdict = { esc, headline, details, STYLES };
})();
