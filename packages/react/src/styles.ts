/** Scoped styles: every class starts with gcw- and everything lives under .gcw, so it never clashes with the host app. */
export const CSS = `
.gcw{font-family:var(--gcw-font);color:var(--gcw-ink);background:var(--gcw-bg);border-radius:calc(var(--gcw-radius) + 6px);padding:20px;box-sizing:border-box;max-width:480px;width:100%;line-height:1.5;-webkit-font-smoothing:antialiased}
.gcw *{box-sizing:border-box}
.gcw-h{font-size:24px;font-weight:700;margin:0 0 6px;letter-spacing:-.3px}
.gcw-sub{font-size:15px;margin:0 0 14px;opacity:.85}
.gcw-card{background:var(--gcw-surface);border:1px solid var(--gcw-line);border-radius:var(--gcw-radius);padding:16px;margin:0 0 14px}
.gcw-card--ok{background:var(--gcw-success)}
.gcw-card--back{background:var(--gcw-warn);border-color:var(--gcw-warn-line)}
.gcw-mid{display:block;font-size:20px;font-weight:700;line-height:1.3;margin:0 0 4px}
.gcw-note.gcw-note--warn{background:var(--gcw-warn);border:1px solid var(--gcw-warn-line)}
.gcw-lab{font-size:14px;font-weight:600;opacity:.8;margin:0 0 10px;display:block}
.gcw-big{font-size:32px;font-weight:700;letter-spacing:-.02em}
.gcw-row{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:2px 10px;font-size:15px;padding:4px 0}
.gcw-row>:first-child{white-space:nowrap}
.gcw-row>:last-child:not(:first-child){margin-left:auto;text-align:right}
.gcw-input{width:100%;font:inherit;font-size:18px;font-weight:700;color:var(--gcw-ink);background:var(--gcw-surface);border:1px solid var(--gcw-line);border-radius:calc(var(--gcw-radius) - 6px);padding:14px 16px;outline:none}
.gcw-input:focus-visible,.gcw-btn:focus-visible,.gcw-bank:focus-visible,.gcw-x:focus-visible{outline:3px solid var(--gcw-accent);outline-offset:2px}
.gcw-btn{display:flex;align-items:center;justify-content:center;width:100%;min-height:54px;font:inherit;font-size:18px;font-weight:600;color:var(--gcw-accent-ink);background:var(--gcw-accent);border:0;border-radius:999px;cursor:pointer;margin-top:10px}
.gcw-btn:active{filter:brightness(.9)}
.gcw-btn[disabled]{opacity:.55;cursor:not-allowed}
.gcw-btn--ghost{background:var(--gcw-surface);color:var(--gcw-ink);border:1px solid var(--gcw-line)}
.gcw-note{font-size:15px;background:var(--gcw-highlight);border:0;border-radius:calc(var(--gcw-radius) - 6px);padding:12px 14px;margin:10px 0}
.gcw-link{font:inherit;font-size:15px;font-weight:600;color:var(--gcw-ink);background:none;border:0;padding:10px 0 10px 12px;min-height:44px;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.gcw-link:focus-visible{outline:3px solid var(--gcw-accent);outline-offset:2px}
.gcw-err{font-size:15px;font-weight:700;background:#ffe1e1;color:#8a1c1c;border:0;border-radius:calc(var(--gcw-radius) - 6px);padding:12px 14px;margin:10px 0}
.gcw-steps{display:flex;gap:8px;margin:0 0 14px}
.gcw-step{flex:1;height:6px;border-radius:99px;background:var(--gcw-line)}
.gcw-step--done{background:var(--gcw-accent);opacity:.45}
.gcw-step--on{background:var(--gcw-accent)}
.gcw-banks{max-height:260px;overflow-y:auto;display:flex;flex-direction:column;gap:10px;margin-top:12px}
.gcw-bank{display:flex;align-items:center;gap:10px;width:100%;text-align:left;font:inherit;font-weight:600;color:var(--gcw-ink);background:var(--gcw-surface);border:1px solid var(--gcw-line);border-radius:calc(var(--gcw-radius) - 6px);padding:13px 14px;cursor:pointer}
.gcw-bank[aria-selected=true]{background:var(--gcw-highlight);border-color:var(--gcw-accent)}
.gcw-chip{display:inline-block;font-size:13px;font-weight:600;background:var(--gcw-highlight);color:var(--gcw-ink);border:0;border-radius:99px;padding:2px 10px}
.gcw-top{display:flex;justify-content:space-between;align-items:center;gap:12px;margin:0 0 14px}
.gcw-top .gcw-h{flex:1;min-width:0;margin:0}
.gcw-x{flex:none;font:inherit;font-size:18px;font-weight:600;width:44px;height:44px;border-radius:99px;border:1px solid var(--gcw-line);background:var(--gcw-surface);color:var(--gcw-ink);cursor:pointer}
.gcw-foot{font-size:13px;text-align:center;opacity:.75;margin-top:16px}
.gcw-spin{width:40px;height:40px;border-radius:99px;border:4px solid var(--gcw-line);border-top-color:var(--gcw-accent);margin:10px auto;animation:gcw-spin 1s linear infinite}
@keyframes gcw-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.gcw-spin{animation:none}}
.gcw-overlay{position:fixed;inset:0;background:rgba(28,20,52,.5);display:flex;align-items:flex-end;justify-content:center;z-index:2147483000;padding:16px}
@media (min-width:560px){.gcw-overlay{align-items:center}}
.gcw-dialog{max-height:calc(100vh - 32px);overflow-y:auto;width:100%;max-width:480px;border:0;border-radius:24px;box-shadow:0 24px 60px rgba(28,20,52,.25)}
.gcw-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
`;

let injected = false;
export function injectStyles(): void {
  if (injected || typeof document === 'undefined') return;
  if (document.querySelector('style[data-goodcash]')) {
    injected = true;
    return;
  }
  const el = document.createElement('style');
  el.setAttribute('data-goodcash', '');
  el.textContent = CSS;
  document.head.appendChild(el);
  injected = true;
}
