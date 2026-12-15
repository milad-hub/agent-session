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
