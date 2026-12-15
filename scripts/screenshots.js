const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const assets = path.join(root, 'src', 'webview', 'assets');
const read = (name) => fs.readFileSync(path.join(assets, name), 'utf8');
const pages = path.join(root, 'artifacts', 'screenshots');
const images = path.join(root, 'docs', 'images');
const nonce = 'screenshot';
const now = Date.now();
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const theme = `
html { background: #181818; }
:root {
  --vscode-font-family: "Segoe UI", -apple-system, system-ui, sans-serif;
  --vscode-font-size: 13px;
  --vscode-foreground: #cccccc;
  --vscode-descriptionForeground: #9d9d9d;
  --vscode-errorForeground: #f85149;
  --vscode-focusBorder: #0078d4;
  --vscode-button-background: #0078d4;
  --vscode-button-foreground: #ffffff;
  --vscode-button-hoverBackground: #026ec1;
  --vscode-button-secondaryBackground: #313131;
  --vscode-button-secondaryForeground: #cccccc;
  --vscode-charts-orange: #d18616;
  --vscode-charts-blue: #3794ff;
  --vscode-editorWidget-background: #202020;
  --vscode-input-background: #313131;
  --vscode-input-border: #3c3c3c;
  --vscode-input-foreground: #cccccc;
  --vscode-list-activeSelectionBackground: #04395e;
  --vscode-list-activeSelectionForeground: #ffffff;
  --vscode-list-hoverBackground: #2a2d2e;
  --vscode-list-inactiveSelectionBackground: #37373d;
  --vscode-list-inactiveSelectionForeground: #cccccc;
  --vscode-textLink-foreground: #4daafc;
  --vscode-textLink-activeForeground: #4daafc;
  --vscode-toolbar-hoverBackground: #5a5d5e50;
  --vscode-widget-border: #313131;
}
body { margin: 0; padding: 0 20px 0 8px; color: var(--vscode-foreground); font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); }
`;

function row(kind, n, title, ago, extra = {}) {
  return {
    key: `${kind}:${n}`,
    title,
    pinned: false,
    locked: false,
    hidden: false,
    when: now - ago,
    date: new Date(now - ago).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
    tooltip: title,
    ...extra,
  };
}

const scenes = {
  claude: {
    tab: 'claude',
    scope: 'repo',
    usage: {
      email: 'dev@example.com',
      plan: 'max',
      limits: [
        { label: 'Session (5hr)', percent: 42, resetsAt: now + 2 * HOUR + 13 * MIN, windowMs: 5 * HOUR },
        { label: 'Weekly (7 day)', percent: 67, resetsAt: now + 3 * DAY + 5 * HOUR, windowMs: 7 * DAY },
      ],
    },
    sessions: [
      row('claude', 1, 'Release checklist for 1.0', 4 * DAY, { pinned: true, locked: true }),
      row('claude', 2, 'Fix flaky upload test on Windows', 3 * MIN),
      row('claude', 3, 'Add dark mode to the settings page', 48 * MIN),
      row('claude', 4, 'Refactor the payment webhook handler', 5 * HOUR, { locked: true }),
      row('claude', 5, 'Explain the caching layer', 26 * HOUR),
      row('claude', 6, 'Speed up the CI pipeline', 3 * DAY),
      row('claude', 7, 'Migrate tests to the new runner', 9 * DAY),
    ],
  },
  codex: {
    tab: 'codex',
    scope: 'all',
    usage: {
      email: 'dev@example.com',
      plan: 'plus',
      limits: [
        { label: 'Session (5hr)', percent: 18, resetsAt: now + 4 * HOUR + 2 * MIN, windowMs: 5 * HOUR },
        { label: 'Weekly (7 day)', percent: 83, resetsAt: now + DAY + 7 * HOUR, windowMs: 7 * DAY },
      ],
    },
    sessions: [
      row('codex', 1, 'Write the API rate limiter', 12 * MIN, { place: 'api-server', pinned: true }),
      row('codex', 2, 'Review the login flow', 2 * HOUR, { place: 'web-app' }),
      row('codex', 3, 'Add pagination to the orders list', 7 * HOUR, { place: 'web-app' }),
      row('codex', 4, 'Port the CLI to TypeScript', 2 * DAY, { place: 'tools' }),
      row('codex', 5, 'Find the memory leak in the worker', 6 * DAY, { place: 'api-server', locked: true }),
      row('codex', 6, 'Draft the migration plan', 12 * DAY, { place: 'docs' }),
    ],
  },
};

function harness() {
  return `<script nonce="${nonce}">
window.acquireVsCodeApi = () => ({ postMessage() {}, getState() { return {}; }, setState() {} });
</script>`;
}

function feed(scene) {
  return `<script nonce="${nonce}">
window.postMessage({ type: 'usage', kind: '${scene.tab}', usage: ${JSON.stringify(scene.usage)} }, '*');
window.postMessage({ type: 'data', kind: '${scene.tab}', scope: '${scene.scope}', sessions: ${JSON.stringify(scene.sessions)} }, '*');
</script>`;
}

function panel(scene) {
  const values = {
    nonce,
    css: read('main.css') + theme,
    script: read('main.js'),
    tab: scene.tab,
    scope: scene.scope,
    tabsHidden: '',
    tabs: '<button data-kind="claude">Claude Code</button><button data-kind="codex">Codex</button>',
  };
  return read('main.html')
    .replace(/\{\{(\w+)\}\}/g, (_, key) => values[key])
    .replace('<script nonce', `${harness()}\n<script nonce`)
    .replace('</body>', `${feed(scene)}\n</body>`);
}

function install() {
  return read('empty.html')
    .replace(/\{\{nonce\}\}/g, nonce)
    .replace('</head>', `<style nonce="${nonce}">${theme}</style>${harness()}</head>`);
}

function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const pad = (n) => String(n).padStart(2, '0');
  const days = Math.floor(s / 86400);
  return (days ? `${days}d ` : '') + `${pad(Math.floor(s / 3600) % 24)}:${pad(Math.floor(s / 60) % 60)}`;
}

function pace(l) {
  const gone = Math.round(100 - ((l.resetsAt - now) / l.windowMs) * 100);
  const verdict = l.percent > gone + 5 ? 'ahead of pace' : l.percent < gone - 5 ? 'under pace' : 'on pace';
  return `, ${gone}% of the window gone: ${verdict}`;
}

function tooltip(name, u) {
  const when = (at) => new Date(at).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  const limits = u.limits.map(
    (l) =>
      `<p>${l.label}: <b>${l.percent}%</b> used · resets in <b>${clock(l.resetsAt - now)}</b> (${when(l.resetsAt)})${pace(l)}</p>`,
  );
  return `<div class="tip"><p><b>${name}</b> · ${u.plan}</p>${limits.join('')}<p><a>${u.email}</a></p><p>Updated just now · click to open sessions</p></div>`;
}

function statusBar() {
  const font = fs.readFileSync(path.join(root, 'media', 'bar.woff')).toString('base64');
  const item = (u, color) => {
    const percent = u.limits[0].percent;
    const glyph = String.fromCharCode(0xe000 + Math.round(percent / 2));
    return `<span class="item" style="color:${color}"><i>${glyph}</i>${percent}%</span>`;
  };
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@font-face { font-family: bar; src: url(data:font/woff;base64,${font}) format('woff'); }
html, body { margin: 0; height: 100%; background: #1f1f1f; font: 13px "Segoe UI", -apple-system, system-ui, sans-serif; color: #cccccc; }
body { display: flex; flex-direction: column; justify-content: flex-end; }
.tip { align-self: flex-end; margin: 0 16px 6px; max-width: 500px; padding: 4px 10px; background: #202020; border: 1px solid #454545; border-radius: 4px; box-shadow: 0 2px 8px #0009; }
.tip p { margin: 8px 0; line-height: 1.45; }
.tip a { color: #4daafc; }
.bar { display: flex; justify-content: flex-end; gap: 2px; height: 24px; align-items: center; padding: 0 8px; background: #181818; border-top: 1px solid #2b2b2b; font-size: 12px; color: #cccccc; }
.item { padding: 0 6px; height: 100%; display: flex; align-items: center; }
.item.hover { background: #2b2b2b; }
.item i { font: 16px bar; font-style: normal; }
</style></head><body>${tooltip('Claude Code', scenes.claude.usage)}<div class="bar">
<span class="item">Ln 24, Col 9</span><span class="item">Spaces: 2</span><span class="item">UTF-8</span><span class="item">TypeScript</span>
${item(scenes.claude.usage, '#FF8A00').replace('class="item"', 'class="item hover"')}${item(scenes.codex.usage, '#33B5FF')}
</div></body></html>`;
}

function menuItems(context) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const titles = Object.fromEntries(manifest.contributes.commands.map((c) => [c.command, c.title]));
  const holds = (when) =>
    when.split('&&').every((term) => {
      const [key, value] = term.trim().split(/\s*==\s*/);
      if (value !== undefined) return context[key] === value.replace(/'/g, '');
      return key.startsWith('!') ? !context[key.slice(1)] : !!context[key];
    });
  const entries = manifest.contributes.menus['webview/context']
    .filter((e) => holds(e.when))
    .map((e) => ({ title: titles[e.command], group: e.group.split('@')[0], order: Number(e.group.split('@')[1]) }))
    .sort((a, b) => a.group.localeCompare(b.group) || a.order - b.order);
  return entries.map((e, i) => (i && e.group !== entries[i - 1].group ? [null, e.title] : [e.title])).flat();
}

function menu() {
  const items = menuItems({
    webviewId: 'agentSession.sessions',
    webviewSection: 'session',
    agentSessionKind: 'claude',
    'agentSession.codexExtension': true,
    'agentSession.claudeExtension': true,
  });
  const html = items
    .map((title) =>
      title === null
        ? '<div class="sep"></div>'
        : `<div class="mi${/^Continue/.test(title) ? ' on' : ''}">${title}</div>`,
    )
    .join('');
  const style = `<style nonce="${nonce}">
.menu { position: absolute; left: 70px; top: 248px; width: 250px; padding: 4px 0; background: #1f1f1f; border: 1px solid #454545; border-radius: 6px; box-shadow: 0 4px 14px #000a; font-size: 13px; color: #cccccc; z-index: 9; }
.mi { margin: 0 4px; padding: 3px 18px; border-radius: 4px; line-height: 20px; }
.mi.on { background: #2b2d31; color: #ffffff; }
.sep { height: 1px; margin: 4px 0; background: #454545; }
* { transition: none !important; }
</style>`;
  const pick = `<script nonce="${nonce}">
setTimeout(() => {
  document.getElementById('usage-toggle').click();
  const row = document.querySelectorAll('.row')[1];
  row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
  setTimeout(() => (document.querySelector('.menu').style.top = row.getBoundingClientRect().bottom - 4 + 'px'), 400);
}, 50);
</script>`;
  return panel(scenes.claude).replace('</body>', `${style}<div class="menu">${html}</div>${pick}\n</body>`);
}

function browser() {
  const candidates = [
    process.env.BROWSER,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  const found = candidates.find((file) => file && fs.existsSync(file));
  if (!found) throw new Error('No Chromium browser found. Set BROWSER to its executable.');
  return found;
}

function frame(names, width, height) {
  const gap = 24;
  const frames = names
    .map((name) => `<iframe src="${name}.html" width="${width}" height="${height}"></iframe>`)
    .join('');
  const html = `<!DOCTYPE html><html><head><style>
html, body { margin: 0; background: #0e0e0e; }
body { display: flex; gap: ${gap}px; padding: ${gap}px; }
iframe { border: 1px solid #2b2b2b; border-radius: 8px; background: #181818; }
</style></head><body>${frames}</body></html>`;
  const size = [names.length * (width + 2 + gap) + gap, height + 2 + 2 * gap];
  return { html, size };
}

function shoot(image, { html, size }) {
  const page = path.join(pages, `${image}.html`);
  const file = path.join(images, `${image}.png`);
  fs.writeFileSync(page, html);
  execFileSync(
    browser(),
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--allow-file-access-from-files',
      '--force-device-scale-factor=2',
      `--window-size=${size[0]},${size[1]}`,
      '--virtual-time-budget=1000',
      `--screenshot=${file}`,
      `file:///${page.replace(/\\/g, '/')}`,
    ],
    { stdio: 'ignore' },
  );
  console.log(`Wrote ${path.relative(root, file)}`);
}

fs.mkdirSync(pages, { recursive: true });
fs.mkdirSync(images, { recursive: true });
fs.writeFileSync(path.join(pages, 'claude.html'), panel(scenes.claude));
fs.writeFileSync(path.join(pages, 'codex.html'), panel(scenes.codex));
fs.writeFileSync(path.join(pages, 'empty.html'), install());
shoot('panels', frame(['claude', 'codex'], 360, 560));
shoot('install', frame(['empty'], 450, 450));
fs.writeFileSync(path.join(pages, 'status.html'), statusBar());
shoot('statusbar', frame(['status'], 620, 232));
fs.writeFileSync(path.join(pages, 'menu-panel.html'), menu());
shoot('menu', frame(['menu-panel'], 360, 700));
