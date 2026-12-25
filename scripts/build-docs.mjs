// Builds the partner docs website from docs/partners/*.md, so the web pages can never drift from the files.
// Output: apps/widget/public/docs/  (served at https://pay.goodcash.xyz/docs/). No scripts, no external requests.
//   node scripts/build-docs.mjs
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'docs/partners');
const OUT = path.join(root, 'apps/widget/public/docs');
const REPO = 'https://github.com/OtowoSamuel/goodcash';
const SITE = '/docs';

/** Pages, in menu order. `file` is relative to docs/partners; `slug` is the web address under /docs/. */
export const PAGES = [
  { group: 'Start', file: 'README.md', slug: '', title: 'Overview' },
  { group: 'Start', custom: 'keys-form', slug: 'get-test-keys', title: 'Get test keys' },
  { group: 'Start', custom: 'keys-confirm', slug: 'get-test-keys/confirm', title: 'Your test keys', hidden: true },
  { group: 'Start', custom: 'live-keys-confirm', slug: 'get-live-keys/confirm', title: 'Your live keys', hidden: true },
  { group: 'Start', file: 'test-mode.md', slug: 'test-mode', title: 'Test mode' },
  { group: 'Start', file: 'go-live.md', slug: 'go-live', title: 'Go-live checklist' },
  { group: 'Quickstarts', file: 'quickstarts/game.md', slug: 'quickstarts/game', title: 'Games' },
  { group: 'Quickstarts', file: 'quickstarts/react.md', slug: 'quickstarts/react', title: 'React apps' },
  { group: 'Quickstarts', file: 'quickstarts/react-native.md', slug: 'quickstarts/react-native', title: 'React Native' },
  { group: 'Quickstarts', file: 'quickstarts/fintech-server.md', slug: 'quickstarts/fintech-server', title: 'Fintech and servers' },
  { group: 'Quickstarts', file: 'quickstarts/ai-builder.md', slug: 'quickstarts/ai-builder', title: 'AI app builders' },
  { group: 'Quickstarts', file: 'quickstarts/topups.md', slug: 'quickstarts/topups', title: 'Add G$ with naira' },
  { group: 'Reference', file: 'send-again.md', slug: 'send-again', title: "When a bank can't be paid" },
  { group: 'Reference', file: 'usernames.md', slug: 'usernames', title: 'Pay rewards to a username' },
  { group: 'Reference', file: 'webhooks.md', slug: 'webhooks', title: 'Webhooks' },
  { group: 'Reference', file: 'errors.md', slug: 'errors', title: 'Errors' },
  { group: 'Reference', file: 'FEES.md', slug: 'fees', title: 'Fees' },
  { group: 'Reference', file: 'CHANGELOG.md', slug: 'changelog', title: 'Changelog' },
];
/** Files served as they are. */
export const RAW = ['openapi.yaml', 'llms.txt', 'llms-full.txt'];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const urlFor = (page) => `${SITE}/${page.slug ? page.slug + '/' : ''}`;

/** Where a link written in a Markdown file should go on the website. */
export function resolveLink(href, fromFile) {
  if (!href || /^(https?:|mailto:|#|\/)/i.test(href)) return href;
  const [target, hash = ''] = href.split('#');
  const frag = hash ? `#${hash}` : '';
  const abs = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), target));
  const page = PAGES.find((p) => p.file && p.file === abs);
  if (page) return urlFor(page) + frag;
  if (RAW.includes(abs)) return `${SITE}/${abs}`;
  // Anything else points into the repository (packages, examples): send it to GitHub
  const fromRepo = path.posix.normalize(path.posix.join('docs/partners', path.posix.dirname(fromFile), target));
  const isDir = !/\.[A-Za-z0-9]+$/.test(fromRepo);
  return `${REPO}/${isDir ? 'tree' : 'blob'}/main/${fromRepo.replace(/^\/+/, '')}`;
}

function render(markdown, fromFile) {
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      link(href, title, text) {
        const to = resolveLink(href, fromFile);
        const external = /^https?:/i.test(to) && !to.startsWith('https://pay.goodcash.xyz');
        return `<a href="${esc(to)}"${title ? ` title="${esc(title)}"` : ''}${external ? ' rel="noopener noreferrer"' : ''}>${text}</a>`;
      },
      // Lets the headings be linked to
      heading(text, depth) {
        const id = text.replace(/<[^>]+>/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        return `<h${depth} id="${id}">${text}</h${depth}>\n`;
      },
    },
  });
  return marked.parse(markdown);
}

const CUSTOM = {
  'keys-form': `<h1>Get test keys</h1>
<p>Test keys let you try the whole cash out flow, from your own app, with <b>no real money</b>. They work right away. Live keys come later, after you have tested and we have agreed the details.</p>
<form id="gcd-form" class="gcd-form">
  <label>Your app or company name<input id="gcd-name" type="text" required minlength="2" maxlength="60" autocomplete="organization"></label>
  <label>Your email<input id="gcd-email" type="email" required autocomplete="email"></label>
  <label>Websites you will test from <span class="gcd-hint">One per line. Exact addresses, like <code>https://mygame.example</code>. For development you can use <code>http://localhost</code>.</span>
    <textarea id="gcd-origins" rows="3" required placeholder="https://mygame.example"></textarea></label>
  <button id="gcd-submit" type="submit">Email me a link</button>
</form>
<p id="gcd-msg" class="gcd-msg" hidden></p>
<h2>What happens next</h2>
<ol>
  <li>We email you a link to confirm it is you. It works once and expires in one hour.</li>
  <li>The link opens a page that shows your test keys <b>one time</b>. Save them somewhere safe.</li>
  <li>Follow a <a href="/docs/">quickstart</a> and try a cash out in <a href="/docs/test-mode/">test mode</a>.</li>
  <li>When you are ready, ask for live access from your server (see <a href="/docs/go-live/">Go-live checklist</a>). A person at GoodCash reviews it.</li>
</ol>`,
  'live-keys-confirm': `<h1>Your live keys</h1>
<p id="gcd-msg" class="gcd-msg gcd-info">One moment…</p>
<div id="gcd-keys" data-mode="live" hidden>
  <p class="gcd-msg gcd-warn"><b>Save these now.</b> They are shown only once and we cannot show them again. These keys move real money. If you lose them, contact GoodCash for new ones.</p>
  <p>Account: <b id="gcd-name"></b><br>Allowed websites: <span id="gcd-sites"></span></p>
  <h2>Publishable key</h2>
  <p>Goes in your website or app. It only works from the websites above.</p>
  <pre><code id="gcd-pk"></code></pre><button type="button" data-copy="gcd-pk">Copy</button>
  <h2>Secret key</h2>
  <p>Stays on your server only. It is refused from browsers. Never put it in an app or a repository, and never send it in a chat or an email.</p>
  <pre><code id="gcd-sk"></code></pre><button type="button" data-copy="gcd-sk">Copy</button>
  <h2>Next</h2>
  <ul>
    <li>Switch your app from the test keys to these live keys, then do one small cash out yourself first.</li>
    <li>Checklist: <a href="/docs/go-live/">Go-live checklist</a>.</li>
  </ul>
</div>`,
  'keys-confirm': `<h1>Your test keys</h1>
<p id="gcd-msg" class="gcd-msg gcd-info">One moment…</p>
<div id="gcd-keys" hidden>
  <p class="gcd-msg gcd-warn"><b>Save these now.</b> They are shown only once and we cannot show them again. If you lose them, ask for new test keys.</p>
  <p>Account: <b id="gcd-name"></b><br>Allowed websites: <span id="gcd-sites"></span></p>
  <h2>Publishable key</h2>
  <p>Goes in your website or app. It only works from the websites above.</p>
  <pre><code id="gcd-pk"></code></pre><button type="button" data-copy="gcd-pk">Copy</button>
  <h2>Secret key</h2>
  <p>Stays on your server only. It is refused from browsers. Never put it in an app or a repository.</p>
  <pre><code id="gcd-sk"></code></pre><button type="button" data-copy="gcd-sk">Copy</button>
  <h2>Next</h2>
  <ul>
    <li>Try it: <a href="/docs/quickstarts/game/">Games</a>, <a href="/docs/quickstarts/react/">React</a>, <a href="/docs/quickstarts/fintech-server/">servers</a>.</li>
    <li>Test mode never moves money: <a href="/docs/test-mode/">how test mode works</a>.</li>
    <li>Ready for live? <code>POST https://api.goodcash.xyz/v1/live-access</code> with your secret key asks GoodCash to review.</li>
  </ul>
</div>`,
};

const EXTRA_CSS = `
.gcd-form label{display:block;margin:14px 0;font-weight:600}.gcd-form input,.gcd-form textarea{display:block;width:100%;margin-top:6px;padding:10px 12px;font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:10px}
.gcd-hint{display:block;font-weight:400;color:var(--mut);font-size:14px}
button{font:inherit;font-weight:600;color:#fff;background:var(--brand);border:0;border-radius:999px;padding:12px 22px;min-height:44px;cursor:pointer}button:disabled{opacity:.6;cursor:default}
.gcd-msg{padding:12px 14px;border-radius:16px;background:var(--soft)}.gcd-err{border:1px solid #d33;color:#d33}.gcd-ok{border:1px solid #2a9d63}.gcd-warn{border:1px solid #d99a00}
`;

const CSS = `
:root{--bg:#f5f4fd;--fg:#1c1434;--mut:#5c5670;--line:#ebe8fe;--brand:#7145d2;--brand-text:#5b39a9;--soft:#ebe8fe;--code:#ffffff}
@media (prefers-color-scheme:dark){:root{--bg:#161127;--fg:#f1eefb;--mut:#aaa3c4;--line:#2f2650;--brand:#7145d2;--brand-text:#bcaef9;--soft:#231c3d;--code:#1d1733}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.6 Manrope,system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
a{color:var(--brand-text)}
header{background:var(--code);border-bottom:1px solid var(--line);padding:16px;display:flex;gap:12px;align-items:center;flex-wrap:wrap}
header b{font-size:20px;font-weight:800;letter-spacing:-.01em}header span{color:var(--mut)}
.wrap{display:flex;gap:32px;max-width:1080px;margin:0 auto;padding:0 16px}
nav{width:220px;flex:none;padding:20px 0;font-size:15px}
nav h2{font-size:13px;font-weight:600;color:var(--mut);margin:18px 0 6px}
nav a{display:block;padding:6px 12px;border-radius:999px;text-decoration:none;color:var(--fg)}
nav a[aria-current=page]{background:var(--soft);color:var(--brand-text);font-weight:600}
main{min-width:0;flex:1;padding:20px 0 64px}
main h1{font-size:32px;font-weight:700;letter-spacing:-.02em;line-height:1.2;margin:.2em 0 .6em}main h2{margin-top:2em;border-bottom:1px solid var(--line);padding-bottom:.2em}
table{border-collapse:collapse;display:block;overflow-x:auto;max-width:100%}th,td{border:1px solid var(--line);padding:8px 10px;text-align:left;vertical-align:top}th{background:var(--soft)}
code{background:var(--code);padding:.1em .35em;border-radius:6px;font-size:.92em}
pre{background:var(--code);border:1px solid var(--line);padding:14px;border-radius:16px;overflow-x:auto}pre code{background:none;padding:0}
blockquote{margin:1em 0;padding:.4em 1.1em;border:0;background:var(--soft);border-radius:16px}
li input[type=checkbox]{margin-right:8px}${EXTRA_CSS}
@media (max-width:760px){.wrap{display:block}nav{width:auto;padding:12px 0;border-bottom:1px solid var(--line)}nav div{display:inline-block;margin-right:12px;vertical-align:top}}
`;

function nav(current) {
  const groups = [...new Set(PAGES.map((p) => p.group))];
  const parts = groups.map((g) => {
    const links = PAGES.filter((p) => p.group === g && !p.hidden)
      .map((p) => `<a href="${urlFor(p)}"${p === current ? ' aria-current="page"' : ''}>${esc(p.title)}</a>`)
      .join('');
    return `<div><h2>${esc(g)}</h2>${links}</div>`;
  });
  const raw = `<div><h2>For tools</h2><a href="${SITE}/openapi.yaml">OpenAPI (YAML)</a><a href="${SITE}/llms.txt">llms.txt</a><a href="${SITE}/llms-full.txt">llms-full.txt</a></div>`;
  return `<nav aria-label="Documentation">${parts.join('')}${raw}</nav>`;
}

export function pageHtml(page, body) {
  const script = page.custom ? '<script src="/docs/keys.js" defer></script>' : '';
  const title = page.slug ? `${page.title} · GoodCash for Partners` : 'GoodCash for Partners';
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="Let your users turn G$ into naira in their own Nigerian bank account. Documentation for GoodCash partners.">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>${CSS}</style>
</head><body>
<header><b>GoodCash</b><span>Partner docs</span></header>
<div class="wrap">${nav(page)}<main>${body}</main></div>
${script}
</body></html>
`;
}

export function build() {
  rmSync(OUT, { recursive: true, force: true });
  for (const page of PAGES) {
    const body = page.custom ? CUSTOM[page.custom] : render(readFileSync(path.join(SRC, page.file), 'utf8'), page.file);
    const dir = path.join(OUT, page.slug);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'index.html'), pageHtml(page, body));
  }
  copyFileSync(path.join(root, 'scripts/docs-assets/keys.js'), path.join(OUT, 'keys.js'));
  for (const f of RAW) copyFileSync(path.join(SRC, f), path.join(OUT, f));
  return PAGES.length + RAW.length;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(`docs: wrote ${build()} files to apps/widget/public/docs`);
}
