const vscode = acquireVsCodeApi();
const ICONS = {
  chat: '<svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M9 4h6l-1 6 3 3H7l3-3z"/><path d="M12 13v7"/></svg>',
  unpin: '<svg viewBox="0 0 24 24"><path d="M9 4h6l-1 6 3 3H7l3-3z"/><path d="M12 13v7"/><path d="M4 4l16 16"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  unlock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/></svg>',
  rename: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  export: '<svg viewBox="0 0 24 24"><path d="M12 4v11"/><path d="M7 9l5-5 5 5"/><path d="M5 20h14"/></svg>',
  delete: '<svg viewBox="0 0 24 24"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/></svg>'
};
const list = document.getElementById('list');
const search = document.getElementById('search');
const tabs = [...document.querySelectorAll('.tabs button')];
let tab = document.body.dataset.tab;
let scope = document.body.dataset.scope;
const scopes = [...document.querySelectorAll('.scope button[data-scope]')];
const missingButton = document.getElementById('missing');
let missingOnly = false;
let sessions = [];
let error = null;
let loading = true;
let archived = false;
let selected = new Set();
let anchor = null;
const usageBody = document.getElementById('usage-body');
const saved = vscode.getState() || {};
const remember = change => vscode.setState({ ...(vscode.getState() || {}), ...change });
search.value = saved.q || '';
const usage = {};
const usageBox = document.getElementById('usage');
const usageToggle = document.getElementById('usage-toggle');
function setCollapsed(on) {
  usageBox.classList.toggle('collapsed', on);
  usageToggle.setAttribute('aria-expanded', String(!on));
  usageToggle.title = on ? 'Expand' : 'Collapse';
}
setCollapsed(!!saved.usageCollapsed);
usageToggle.addEventListener('click', () => {
  const on = !usageBox.classList.contains('collapsed');
  setCollapsed(on);
  remember({ usageCollapsed: on });
});
document.getElementById('new').addEventListener('click', () => vscode.postMessage({ type: 'new' }));

function resetText(ms, windowMs) {
  const d = new Date(ms);
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (windowMs <= 86400000 || d.toDateString() === new Date().toDateString()) return 'Resets at ' + time;
  return 'Resets ' + d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) + ' at ' + time;
}

function line(left, right, cls) {
  const el = document.createElement('div');
  el.className = 'u-line';
  const a = document.createElement('span');
  a.textContent = left;
  const b = document.createElement('span');
  b.textContent = right;
  if (cls) b.className = cls;
  el.append(a, b);
  return el;
}

function note(text) {
  const el = document.createElement('div');
  el.className = 'u-note';
  el.textContent = text;
  return el;
}

const BRAND = { claude: 'Claude', codex: 'ChatGPT' };
const TOOL = { claude: 'Claude Code', codex: 'Codex' };

function limitName(label) {
  if (/^Session/.test(label)) return '5-hour limit';
  if (/^Weekly \(/.test(label)) return 'Weekly limit';
  return label;
}

function div(cls, text) {
  const el = document.createElement('div');
  el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

function level(percent) {
  return percent >= 100 ? ' full' : percent >= 80 ? ' high' : '';
}

function fold(el) {
  const outer = div('u-fold');
  const inner = div('u-fold-in');
  inner.append(el);
  outer.append(inner);
  return outer;
}

function renderUsage() {
  const u = usage[tab];
  usageBody.parentElement.dataset.kind = tab;
  if (!u) return usageBody.replaceChildren(note('Loading…'));
  const parts = [];
  const keep = new Set();
  const limits = u.limits || [];
  const primary = limits.find((l) => /^Session/.test(l.label) || (l.windowMs && l.windowMs <= 86400000)) || limits[0];
  if (u.email || u.plan) {
    const head = div('u-head');
    if (u.email) head.append(div('u-email', u.email));
    if (u.plan) head.append(div('u-plan', BRAND[tab] + ' ' + u.plan.charAt(0).toUpperCase() + u.plan.slice(1) + (u.org ? ' · ' + u.org : '')));
    parts.push(head);
  }
  for (const l of u.limits || []) {
    const item = div('u-limit');
    const top = line(limitName(l.label), l.percent + '%', 'u-pct' + level(l.percent));
    top.firstChild.className = 'u-label';
    item.append(top);
    if (l.resetsAt) {
      const sub = div('u-note', resetText(l.resetsAt, l.windowMs) + ' · ');
      const count = document.createElement('span');
      count.className = 'u-count';
      count.dataset.at = l.resetsAt;
      sub.append(count);
      item.append(sub);
    }
    const bar = div('u-bar' + level(l.percent));
    const fill = document.createElement('span');
    fill.style.width = Math.max(0, Math.min(100, l.percent)) + '%';
    bar.append(fill);
    item.append(bar);
    parts.push(item);
    if (l === primary || l.percent >= 80) keep.add(item);
  }
  if (u.credits) {
    const item = div('u-limit');
    const pct = u.credits.percent;
    const top = line('Usage credits', pct + '%', 'u-pct' + level(pct));
    top.firstChild.className = 'u-label';
    item.append(top, div('u-note', u.credits.spent));
    const bar = div('u-bar' + level(pct));
    const fill = document.createElement('span');
    fill.style.width = Math.max(0, Math.min(100, pct)) + '%';
    bar.append(fill);
    item.append(bar);
    parts.push(item);
    if (primary && primary.percent >= 80) keep.add(item);
  }
  for (const text of u.extra || []) parts.push(note(text));
  if (u.credits || (tab === 'codex' && limits.length)) {
    const manage = document.createElement('button');
    manage.type = 'button';
    manage.className = 'u-link';
    manage.textContent = 'Manage usage on ' + (tab === 'codex' ? 'chatgpt.com' : 'claude.ai');
    manage.addEventListener('click', () => vscode.postMessage({ type: 'manage' }));
    parts.push(manage);
  }
  if (u.note) parts.push(note(u.note));
  if (u.error) {
    const err = note(u.error);
    parts.push(err);
    keep.add(err);
  }
  usageBody.replaceChildren(...parts.map((p) => (keep.has(p) ? p : fold(p))));
  tick();
}

function countdown(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (d) return 'in ' + d + 'd ' + h + 'h';
  const s = total % 60;
  if (h) return 'in ' + h + 'h ' + m + 'm ' + s + 's';
  if (m) return 'in ' + m + 'm ' + s + 's';
  return 'in ' + s + 's';
}

function ago(ms) {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return Math.floor(s / 60) + 'm';
  if (s < 86400) return Math.floor(s / 3600) + 'h';
  return Math.floor(s / 86400) + 'd';
}

function timeText(el) {
  return el.dataset.place + ago(Number(el.dataset.when)) + ' · ' + el.dataset.date;
}

function tick() {
  for (const el of usageBody.querySelectorAll('.u-count')) el.textContent = countdown(Number(el.dataset.at) - Date.now());
  for (const el of document.querySelectorAll('.time[data-when]')) {
    const text = timeText(el);
    if (el.textContent !== text) el.textContent = text;
  }
}

setInterval(tick, 1000);

function paintTabs() {
  tabs.forEach(b => {
    b.classList.toggle('active', b.dataset.kind === tab);
    b.setAttribute('aria-pressed', String(b.dataset.kind === tab));
  });
}

tabs.forEach(b => b.addEventListener('click', () => {
  if (b.dataset.kind === tab) return;
  tab = b.dataset.kind;
  error = null;
  sessions = [];
  selected = new Set();
  anchor = null;
  loading = true;
  paintTabs();
  render();
  renderUsage();
  vscode.postMessage({ type: 'tab', kind: tab });
}));

function visible() {
  const q = search.value.toLowerCase();
  return sessions.filter(s => (!missingOnly || scope !== 'all' || s.missing) && (s.title.toLowerCase().includes(q) || (s.place || '').toLowerCase().includes(q)));
}

function setSelection(keys) {
  selected = new Set(keys);
  vscode.postMessage({ type: 'select', keys: [...selected] });
  paintSelection();
}

function paintSelection() {
  for (const el of list.children) {
    if (!el.dataset.key) continue;
    const on = selected.has(el.dataset.key);
    el.classList.toggle('selected', on);
    if (on) el.setAttribute('aria-current', 'true');
    else el.removeAttribute('aria-current');
    if (el.dataset.key === anchor && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }
}

function reconcile() {
  const keys = new Set(visible().map(v => v.key));
  if (anchor && !keys.has(anchor)) anchor = null;
  const next = [...selected].filter(k => keys.has(k));
  if (next.length === selected.size) return;
  selected = new Set(next);
  vscode.postMessage({ type: 'select', keys: next });
}

function button(cmd, icon, title, key) {
  const b = document.createElement('button');
  b.innerHTML = ICONS[icon];
  b.title = title;
  b.addEventListener('click', e => {
    e.stopPropagation();
    vscode.postMessage({ type: 'cmd', cmd, key, single: true });
  });
  return b;
}

function row(s) {
  const el = document.createElement('div');
  el.className = 'row' + (selected.has(s.key) ? ' selected' : '') + (s.hidden ? ' hidden-row' : '');
  if (selected.has(s.key)) el.setAttribute('aria-current', 'true');
  el.dataset.key = s.key;
  el.title = s.tooltip;
  el.dataset.vscodeContext = JSON.stringify({ webviewSection: 'session', key: s.key, agentSessionPinned: s.pinned, agentSessionLocked: s.locked, agentSessionHidden: !!s.hidden, agentSessionKind: tab, agentSessionArchived: archived, preventDefaultContextMenuItems: true });
  const icon = document.createElement('span');
  icon.className = `icon ${tab}`;
  icon.innerHTML = ICONS[s.pinned ? 'pin' : 'chat'];
  const title = document.createElement('span');
  title.className = 'title';
  title.dir = 'auto';
  title.textContent = s.title;
  const actions = document.createElement('span');
  actions.className = 'actions';
  if (!archived) actions.append(
    s.pinned ? button('unpin', 'unpin', 'Unpin', s.key) : button('pin', 'pin', 'Pin', s.key),
    s.locked ? button('unlock', 'unlock', 'Unlock', s.key) : button('lock', 'lock', 'Lock', s.key),
    button('rename', 'rename', 'Rename', s.key),
    button('export', 'export', 'Export ' + TOOL[tab] + ' session', s.key)
  );
  if (!s.locked) actions.append(button('delete', 'delete', 'Delete', s.key));
  const time = document.createElement('span');
  time.className = 'time';
  time.dataset.when = s.when;
  time.dataset.place = s.place ? s.place + ' · ' : '';
  time.dataset.date = s.date;
  time.textContent = timeText(time);
  el.append(icon, title, actions);
  if (s.locked) {
    const lock = document.createElement('span');
    lock.className = 'lock';
    lock.innerHTML = ICONS.lock;
    el.append(lock);
  }
  el.append(time);
  el.addEventListener('click', e => {
    list.focus();
    if (e.ctrlKey || e.metaKey) {
      const next = new Set(selected);
      if (!next.delete(s.key)) next.add(s.key);
      anchor = next.has(s.key) ? s.key : null;
      setSelection(next);
      return;
    }
    if (e.shiftKey && anchor) {
      const keys = visible().map(v => v.key);
      const [a, b] = [keys.indexOf(anchor), keys.indexOf(s.key)].sort((x, y) => x - y);
      setSelection(a < 0 ? [s.key] : keys.slice(a, b + 1));
      return;
    }
    anchor = s.key;
    setSelection([s.key]);
    vscode.postMessage({ type: 'open', key: s.key });
  });
  el.addEventListener('contextmenu', () => {
    if (!selected.has(s.key)) {
      anchor = s.key;
      setSelection([s.key]);
    }
  });
  return el;
}

function message(text, isError) {
  const el = document.createElement('div');
  el.className = 'empty' + (isError ? ' error' : '');
  el.textContent = text;
  list.replaceChildren(el);
}

function render() {
  const items = error ? [] : visible();
  vscode.postMessage({ type: 'rows', kind: tab, scope, archived, keys: items.map(s => s.key) });
  if (error) return message(error, true);
  if (!items.length) {
    if (loading) return message('Loading…');
    return message(sessions.length ? 'No matching sessions.' : (archived ? 'No archived sessions' : 'No sessions') + (scope === 'all' ? '.' : ' for this repo.'));
  }
  list.replaceChildren(...items.map(row));
  const current = anchor && [...list.children].find(el => el.dataset.key === anchor);
  if (current && current.scrollIntoView) current.scrollIntoView({ block: 'nearest' });
}

list.addEventListener('keydown', e => {
  if (e.target !== list) return;
  const keys = visible().map(v => v.key);
  const current = anchor && keys.includes(anchor) ? keys.indexOf(anchor) : -1;
  const target = anchor && selected.has(anchor) && keys.includes(anchor) ? anchor : null;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const next = Math.max(0, Math.min(keys.length - 1, current + (e.key === 'ArrowDown' ? 1 : -1)));
    if (keys[next]) {
      anchor = keys[next];
      setSelection([anchor]);
    }
  } else if (e.key === 'Enter' && target) {
    vscode.postMessage({ type: 'open', key: target });
  } else if (e.key === 'Delete' && target) {
    vscode.postMessage({ type: 'cmd', cmd: 'delete', key: target });
  } else if (e.key === 'F2' && target && !archived) {
    vscode.postMessage({ type: 'cmd', cmd: 'rename', key: target, single: true });
  }
});

document.addEventListener('keydown', e => {
  if (e.key === '/' && e.target !== search) {
    e.preventDefault();
    search.focus();
  } else if (e.key === 'Escape' && e.target === search && search.value) {
    search.value = '';
    search.dispatchEvent(new Event('input'));
  }
});

function paintScope() {
  for (const b of scopes) b.setAttribute('aria-pressed', String(b.dataset.scope === scope));
  missingButton.hidden = scope !== 'all';
  missingButton.setAttribute('aria-pressed', String(missingOnly));
}

missingButton.addEventListener('click', () => {
  missingOnly = !missingOnly;
  paintScope();
  reconcile();
  render();
  vscode.postMessage({ type: 'missing', on: missingOnly });
});

for (const b of scopes) {
  b.addEventListener('click', () => {
    if (b.dataset.scope === scope) return;
    scope = b.dataset.scope;
    paintScope();
    selected = new Set();
    anchor = null;
    loading = true;
    error = null;
    sessions = [];
    render();
    vscode.postMessage({ type: 'scope', scope });
  });
}
paintScope();

search.addEventListener('input', () => {
  remember({ q: search.value });
  vscode.postMessage({ type: 'query', q: search.value });
  reconcile();
  render();
});

window.addEventListener('message', e => {
  const msg = e.data;
  if (msg.type === 'setArchived') {
    archived = msg.archived;
    error = null;
    sessions = [];
    selected = new Set();
    anchor = null;
    loading = true;
    search.placeholder = archived ? 'Search archived sessions' : 'Search sessions';
    render();
    return;
  }
  if (msg.type === 'setTab') {
    if (msg.kind === tab) return;
    tab = msg.kind;
    error = null;
    sessions = [];
    selected = new Set();
    anchor = null;
    loading = true;
    paintTabs();
    render();
    renderUsage();
    return;
  }
  if (msg.type === 'deselect') {
    selected = new Set();
    anchor = null;
    paintSelection();
    return;
  }
  if (msg.type === 'usage') {
    usage[msg.kind] = msg.usage;
    if (msg.kind === tab) renderUsage();
    return;
  }
  if (msg.kind !== tab) return;
  if (msg.type === 'loading') {
    loading = true;
    if (!sessions.length) render();
    return;
  }
  if (msg.type !== 'data') return;
  if (msg.scope && msg.scope !== scope) {
    scope = msg.scope;
    paintScope();
  }
  loading = false;
  error = msg.error || null;
  archived = !!msg.archived;
  search.placeholder = archived ? 'Search archived sessions' : 'Search sessions';
  sessions = msg.sessions;
  reconcile();
  render();
});

paintTabs();
render();
renderUsage();
vscode.postMessage({ type: 'query', q: search.value });
vscode.postMessage({ type: 'missing', on: missingOnly });
vscode.postMessage({ type: 'ready' });
