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
let sessions = [];
let error = null;
let loading = true;
let selected = new Set();
let anchor = null;
const usageBox = document.getElementById('usage');
const usageBody = document.getElementById('usage-body');
const saved = vscode.getState() || {};
const remember = change => vscode.setState({ ...(vscode.getState() || {}), ...change });
search.value = saved.q || '';
usageBox.open = saved.usageOpen !== false;
usageBox.addEventListener('toggle', () => remember({ usageOpen: usageBox.open }));
const usage = {};
document.getElementById('new').addEventListener('click', () => vscode.postMessage({ type: 'new' }));

function resetText(ms) {
  const d = new Date(ms);
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === new Date().toDateString()) return 'Resets at ' + time;
  return 'Resets ' + d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) + ' at ' + time;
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

function renderUsage() {
  const u = usage[tab];
  if (!u) return usageBody.replaceChildren(note('Loading…'));
  const parts = [];
  if (u.email) parts.push(line('Email', u.email, 'u-email'));
  for (const l of u.limits || []) {
    const bar = document.createElement('div');
    bar.className = 'u-bar' + (l.percent >= 80 ? ' high' : '');
    const fill = document.createElement('span');
    fill.style.width = Math.max(0, Math.min(100, l.percent)) + '%';
    bar.append(fill);
    parts.push(line(l.label, l.percent + '%'), bar);
    if (l.resetsAt) {
      const reset = line(resetText(l.resetsAt), '', 'u-count');
      reset.classList.add('u-note');
      reset.lastChild.dataset.at = l.resetsAt;
      reset.lastChild.dataset.long = /^Weekly/.test(l.label) ? '1' : '';
      parts.push(reset);
    }
  }
  if (u.note) parts.push(note(u.note));
  if (u.error) parts.push(note(u.error));
  usageBody.replaceChildren(...parts);
  tick();
}

function countdown(ms, long) {
  const minutes = Math.max(0, Math.floor(ms / 60000));
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  if (long && d) return d + 'd ' + h + 'h ' + m + 'm';
  const hhmm = String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  if (long) return hhmm;
  return hhmm + ':' + String(Math.max(0, Math.floor(ms / 1000)) % 60).padStart(2, '0');
}

function tick() {
  for (const el of usageBody.querySelectorAll('.u-count')) el.textContent = countdown(Number(el.dataset.at) - Date.now(), el.dataset.long);
}

setInterval(tick, 1000);

function paintTabs() {
  tabs.forEach(b => b.classList.toggle('active', b.dataset.kind === tab));
}

tabs.forEach(b => b.addEventListener('click', () => {
  if (b.dataset.kind === tab) return;
  tab = b.dataset.kind;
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
  return sessions.filter(s => s.title.toLowerCase().includes(q));
}

function setSelection(ids) {
  selected = new Set(ids);
  vscode.postMessage({ type: 'select', ids: [...selected] });
  render();
}

function button(cmd, icon, title, id) {
  const b = document.createElement('button');
  b.innerHTML = ICONS[icon];
  b.title = title;
  b.addEventListener('click', e => {
    e.stopPropagation();
    vscode.postMessage({ type: 'cmd', cmd, id });
  });
  return b;
}

function row(s) {
  const el = document.createElement('div');
  el.className = 'row' + (selected.has(s.id) ? ' selected' : '');
  el.title = s.tooltip;
  el.dataset.vscodeContext = JSON.stringify({ webviewSection: 'session', sessionId: s.id, csmPinned: s.pinned, csmLocked: s.locked, preventDefaultContextMenuItems: true });
  const icon = document.createElement('span');
  icon.className = 'icon';
  icon.innerHTML = ICONS[s.pinned ? 'pin' : 'chat'];
  const title = document.createElement('span');
  title.className = 'title';
  title.dir = 'auto';
  title.textContent = s.title;
  const actions = document.createElement('span');
  actions.className = 'actions';
  actions.append(
    s.pinned ? button('unpin', 'unpin', 'Unpin', s.id) : button('pin', 'pin', 'Pin', s.id),
    s.locked ? button('unlock', 'unlock', 'Unlock', s.id) : button('lock', 'lock', 'Lock', s.id),
    button('rename', 'rename', 'Rename', s.id),
    button('export', 'export', 'Export', s.id)
  );
  if (!s.locked) actions.append(button('delete', 'delete', 'Delete', s.id));
  const time = document.createElement('span');
  time.className = 'time';
  time.textContent = s.time;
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
      next.has(s.id) ? next.delete(s.id) : next.add(s.id);
      anchor = s.id;
      setSelection(next);
      return;
    }
    if (e.shiftKey && anchor) {
      const ids = visible().map(v => v.id);
      const [a, b] = [ids.indexOf(anchor), ids.indexOf(s.id)].sort((x, y) => x - y);
      setSelection(a < 0 ? [s.id] : ids.slice(a, b + 1));
      return;
    }
    anchor = s.id;
    setSelection([s.id]);
    vscode.postMessage({ type: 'open', id: s.id });
  });
  el.addEventListener('contextmenu', () => {
    if (!selected.has(s.id)) {
      anchor = s.id;
      setSelection([s.id]);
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
  if (error) return message(error, true);
  const items = visible();
  if (!items.length) {
    if (loading) return message('Loading…');
    return message(sessions.length ? 'No matching sessions.' : 'No sessions for this repo.');
  }
  list.replaceChildren(...items.map(row));
}

list.addEventListener('keydown', e => {
  const ids = visible().map(v => v.id);
  const current = anchor && ids.includes(anchor) ? ids.indexOf(anchor) : -1;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const next = Math.max(0, Math.min(ids.length - 1, current + (e.key === 'ArrowDown' ? 1 : -1)));
    if (ids[next]) {
      anchor = ids[next];
      setSelection([anchor]);
    }
  } else if (e.key === 'Enter' && anchor) {
    vscode.postMessage({ type: 'open', id: anchor });
  } else if (e.key === 'Delete' && anchor) {
    vscode.postMessage({ type: 'cmd', cmd: 'delete', id: anchor });
  } else if (e.key === 'F2' && anchor) {
    vscode.postMessage({ type: 'cmd', cmd: 'rename', id: anchor });
  }
});

search.addEventListener('input', () => {
  remember({ q: search.value });
  render();
});

window.addEventListener('message', e => {
  const msg = e.data;
  if (msg.type === 'setTab') {
    if (msg.kind === tab) return;
    tab = msg.kind;
    sessions = [];
    selected = new Set();
    anchor = null;
    loading = true;
    paintTabs();
    render();
    renderUsage();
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
  loading = false;
  error = msg.error || null;
  sessions = msg.sessions;
  const ids = new Set(sessions.map(s => s.id));
  selected = new Set([...selected].filter(id => ids.has(id)));
  render();
});

paintTabs();
render();
renderUsage();
vscode.postMessage({ type: 'ready' });
