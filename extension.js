const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const { spawn } = require('child_process');

const claudeDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const claudeAccountFile = process.env.CLAUDE_CONFIG_DIR ? path.join(claudeDir, '.claude.json') : path.join(os.homedir(), '.claude.json');
const projectsDir = path.join(claudeDir, 'projects');
const codexSessionsDir = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions');
const titleCache = new Map();

function encodeProject(fsPath) {
  return fsPath.replace(/[^a-zA-Z0-9]/g, '-');
}

function normalizePath(p) {
  return path.resolve(p.replace(/^\\\\\?\\/, '')).toLowerCase();
}

function workspacePaths() {
  return (vscode.workspace.workspaceFolders || []).map(f => f.uri.fsPath);
}

function readChunk(file, start, length) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(length);
    const n = fs.readSync(fd, buf, 0, length, start);
    return buf.toString('utf8', 0, n);
  } finally {
    fs.closeSync(fd);
  }
}

function lastRecord(lines, type) {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes(`"type":"${type}"`)) continue;
    try {
      return JSON.parse(lines[i]);
    } catch {}
  }
  return undefined;
}

function claudeTitle(file, stat) {
  const key = `${file}|${stat.mtimeMs}`;
  if (titleCache.has(key)) return titleCache.get(key);
  const tailSize = Math.min(stat.size, 512 * 1024);
  const lines = readChunk(file, stat.size - tailSize, tailSize).split('\n');
  const headLines = stat.size > tailSize ? readChunk(file, 0, 256 * 1024).split('\n') : [];
  const all = headLines.concat(lines);
  const title =
    lastRecord(all, 'custom-title')?.customTitle ||
    lastRecord(all, 'ai-title')?.aiTitle ||
    lastRecord(all, 'last-prompt')?.lastPrompt ||
    path.basename(file, '.jsonl');
  titleCache.set(key, title);
  return title;
}

function relativeTime(ms) {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

function formatDate(ms) {
  const d = new Date(ms);
  const opts = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
  return d.toLocaleString('en-GB', opts);
}

function sidecarDir(file) {
  return file.slice(0, -'.jsonl'.length);
}

function fileSize(file) {
  try {
    return fs.statSync(file).size;
  } catch {
    return undefined;
  }
}

function claudeProjectDirs() {
  if (!fs.existsSync(projectsDir)) return [];
  const current = workspacePaths().map(p => encodeProject(p).toLowerCase());
  return fs.readdirSync(projectsDir, { withFileTypes: true })
    .filter(d => d.isDirectory() && current.includes(d.name.toLowerCase()))
    .map(d => path.join(projectsDir, d.name));
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

function windowLabel(mins) {
  if (mins === 300) return 'Session (5hr)';
  if (mins === 10080) return 'Weekly (7 day)';
  return mins % 1440 ? `${mins / 60}h window` : `${mins / 1440} day window`;
}

async function confirmOverwrite(dest) {
  if (!fs.existsSync(dest)) return true;
  const ok = await vscode.window.showWarningMessage(`${path.basename(dest)} already exists. Overwrite?`, { modal: true }, 'Overwrite');
  return ok === 'Overwrite';
}

function safeId(id) {
  if (!/^[A-Za-z0-9-]+$/.test(id)) throw new Error(`Unexpected session id: ${id}`);
  return id;
}

function runInTerminal(name, command, args) {
  const folder = (vscode.workspace.workspaceFolders || [])[0];
  const terminal = vscode.window.createTerminal({ name, cwd: folder && folder.uri.fsPath });
  terminal.sendText([command, ...args].join(' '));
  terminal.show();
}

let sharedUsageFile;

function writeSharedUsage(value) {
  if (!sharedUsageFile) return;
  try {
    fs.mkdirSync(path.dirname(sharedUsageFile), { recursive: true });
    fs.writeFileSync(sharedUsageFile, JSON.stringify(value));
  } catch {}
}

async function fetchClaudeUsage(token, force) {
  const shared = sharedUsageFile ? readJson(sharedUsageFile) : {};
  const now = Date.now();
  if (!force && shared.at && now - shared.at < 5 * 60 * 1000) return shared;
  if (!force && shared.nextTryAt && now < shared.nextTryAt) return shared;
  writeSharedUsage({ ...shared, nextTryAt: now + 60 * 1000 });
  let next;
  try {
    const res = await fetch('https://api.anthropic.com/api/oauth/usage', {
      headers: { Authorization: `Bearer ${token}`, 'anthropic-beta': 'oauth-2025-04-20' },
      signal: AbortSignal.timeout(15000)
    });
    if (res.ok) {
      next = { at: now, data: await res.json() };
    } else if (res.status === 429) {
      const backoff = Math.max((Number(res.headers.get('retry-after')) || 0) * 1000, Math.min((shared.backoff || 2.5 * 60 * 1000) * 2, 30 * 60 * 1000));
      next = { ...shared, backoff, nextTryAt: now + backoff, error: `Rate limited by Anthropic. Next try at ${new Date(now + backoff).toLocaleTimeString()}.` };
    } else {
      next = { ...shared, nextTryAt: now + 5 * 60 * 1000, error: res.status === 401 ? 'Login expired. Open Claude Code to refresh it.' : `Usage unavailable (${res.status}).` };
    }
  } catch (e) {
    next = { ...shared, nextTryAt: now + 2 * 60 * 1000, error: `Usage request failed: ${e.cause?.code || e.message}` };
  }
  writeSharedUsage(next);
  return next;
}

const claude = {
  kind: 'claude',
  name: 'Claude Code',

  async list() {
    return claudeProjectDirs().flatMap(dir =>
      fs.readdirSync(dir)
        .filter(n => n.endsWith('.jsonl'))
        .map(n => {
          const file = path.join(dir, n);
          const stat = fs.statSync(file);
          return { id: path.basename(n, '.jsonl'), file, label: claudeTitle(file, stat), mtimeMs: stat.mtimeMs, size: stat.size };
        })
    );
  },

  open(id) {
    if (!vscode.extensions.getExtension('anthropic.claude-code')) return runInTerminal('Claude Code', 'claude', ['--resume', safeId(id)]);
    return vscode.commands.executeCommand('claude-vscode.editor.open', id);
  },

  create() {
    if (!vscode.extensions.getExtension('anthropic.claude-code')) return runInTerminal('Claude Code', 'claude', []);
    return vscode.commands.executeCommand('claude-vscode.editor.open');
  },

  async usage(force = false) {
    const oauth = readJson(path.join(claudeDir, '.credentials.json')).claudeAiOauth || {};
    const account = readJson(claudeAccountFile);
    const email = account.oauthAccount?.emailAddress;
    const plan = oauth.subscriptionType;
    if (!oauth.accessToken) return { email, error: 'Sign in to Claude Code to see usage.' };
    const fetched = await fetchClaudeUsage(oauth.accessToken, force);
    const cached = account.cachedUsageUtilization;
    const local = cached?.utilization && (!cached.accountUuid || cached.accountUuid === account.oauthAccount?.accountUuid)
      ? { data: cached.utilization, at: cached.fetchedAtMs || 0 }
      : undefined;
    const best = [fetched.data && fetched, local].filter(Boolean).sort((a, b) => b.at - a.at)[0];
    if (!best) return { email, plan, error: fetched.error || 'Usage unavailable.' };
    const data = best.data;
    const limit = (mins, w) => {
      if (!w || w.utilization == null) return undefined;
      const resetsAt = w.resets_at ? Date.parse(w.resets_at) : null;
      const expired = resetsAt && resetsAt < Date.now();
      return { label: windowLabel(mins), percent: expired ? 0 : Math.round(w.utilization), resetsAt: expired ? null : resetsAt };
    };
    const extra = Object.entries(data)
      .filter(([key, w]) => /^seven_day_./.test(key) && w && w.utilization != null)
      .map(([key, w]) => `Weekly ${key.slice(10).replace(/_/g, ' ')}: ${Math.round(w.utilization)}%`);
    return { email, plan, extra, at: best.at, limits: [limit(300, data.five_hour), limit(10080, data.seven_day)].filter(Boolean) };
  },

  async rename(item, name) {
    const stat = fs.statSync(item.file);
    const tail = stat.size ? readChunk(item.file, stat.size - 1, 1) : '\n';
    const record = JSON.stringify({ type: 'custom-title', sessionId: item.id, customTitle: name });
    fs.appendFileSync(item.file, (tail === '\n' ? '' : '\n') + record + '\n');
    fs.utimesSync(item.file, stat.atime, stat.mtime);
  },

  async remove(item) {
    fs.rmSync(item.file, { force: true });
    fs.rmSync(sidecarDir(item.file), { recursive: true, force: true });
  },

  exportTo(item, dest) {
    fs.copyFileSync(item.file, path.join(dest, path.basename(item.file)));
    const dir = sidecarDir(item.file);
    if (fs.existsSync(dir)) fs.cpSync(dir, path.join(dest, path.basename(dir)), { recursive: true });
  },

  async importFiles(files) {
    const folders = vscode.workspace.workspaceFolders || [];
    if (!folders.length) {
      vscode.window.showErrorMessage('Open a folder first: sessions are imported into the current repo.');
      return 0;
    }
    const folder = folders.length === 1 ? folders[0] : await vscode.window.showWorkspaceFolderPick({ placeHolder: 'Import into which folder?' });
    if (!folder) return 0;
    const encoded = encodeProject(folder.uri.fsPath);
    const target = claudeProjectDirs().find(d => path.basename(d).toLowerCase() === encoded.toLowerCase()) || path.join(projectsDir, encoded);
    fs.mkdirSync(target, { recursive: true });
    let count = 0;
    for (const f of files) {
      const dest = path.join(target, path.basename(f));
      if (!(await confirmOverwrite(dest))) continue;
      fs.copyFileSync(f, dest);
      const dir = sidecarDir(f);
      if (fs.existsSync(dir)) fs.cpSync(dir, sidecarDir(dest), { recursive: true });
      count++;
    }
    return count;
  }
};

class CodexClient {
  start() {
    const bundled = onPath('codex') ? undefined : bundledCodex();
    const options = { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true };
    this.proc = bundled ? spawn(bundled, ['app-server'], options) : spawn('codex app-server', { ...options, shell: true });
    this.pending = new Map();
    this.nextId = 0;
    const proc = this.proc;
    readline.createInterface({ input: proc.stdout }).on('line', line => {
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }
      const waiter = msg.id != null && this.pending.get(msg.id);
      if (!waiter) return;
      this.pending.delete(msg.id);
      msg.error ? waiter.reject(new Error(msg.error.message || JSON.stringify(msg.error))) : waiter.resolve(msg.result);
    });
    const fail = err => {
      for (const w of this.pending.values()) w.reject(err);
      this.pending.clear();
      if (this.proc === proc) this.proc = undefined;
    };
    proc.on('error', fail);
    proc.on('exit', () => fail(new Error('Codex app-server exited. Is the Codex CLI installed and on PATH?')));
    this.ready = this.send('initialize', { clientInfo: { name: 'claude-session-manager', version: '1' } }).then(() => {
      proc.stdin.write(JSON.stringify({ method: 'initialized' }) + '\n');
    });
  }

  send(method, params) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Codex ${method} timed out`));
      }, 30000);
      this.pending.set(id, {
        resolve: v => (clearTimeout(timer), resolve(v)),
        reject: e => (clearTimeout(timer), reject(e))
      });
      this.proc.stdin.write(JSON.stringify({ id, method, params }) + '\n');
    });
  }

  async call(method, params) {
    if (!this.proc) this.start();
    await this.ready;
    return this.send(method, params);
  }

  dispose() {
    if (this.proc) this.proc.kill();
    this.proc = undefined;
  }
}

const codexClient = new CodexClient();

function codexDayDir(file) {
  const m = /rollout-(\d{4})-(\d{2})-(\d{2})T/.exec(path.basename(file));
  const d = new Date();
  const [y, mo, da] = m ? m.slice(1) : [String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')];
  return path.join(codexSessionsDir, y, mo, da);
}

const codex = {
  kind: 'codex',
  name: 'Codex',

  async list() {
    const current = workspacePaths().map(normalizePath);
    const threads = [];
    let cursor = null;
    do {
      const page = await codexClient.call('thread/list', { limit: 200, cursor });
      threads.push(...page.data);
      cursor = page.nextCursor;
    } while (cursor);
    return threads
      .filter(t => t.cwd && current.includes(normalizePath(t.cwd)))
      .map(t => ({
        id: t.id,
        file: t.path,
        label: t.name || t.preview || t.id,
        mtimeMs: (t.updatedAt || t.recencyAt || t.createdAt || 0) * 1000,
        size: t.path ? fileSize(t.path) : undefined
      }));
  },

  open(id) {
    if (!vscode.extensions.getExtension('openai.chatgpt')) return runInTerminal('Codex', 'codex', ['resume', safeId(id)]);
    const uri = vscode.Uri.from({ scheme: 'openai-codex', authority: 'route', path: `/local/${id}` });
    return vscode.commands.executeCommand('vscode.openWith', uri, 'chatgpt.conversationEditor');
  },

  create() {
    if (!vscode.extensions.getExtension('openai.chatgpt')) return runInTerminal('Codex', 'codex', []);
    return vscode.commands.executeCommand('chatgpt.newCodexPanel');
  },

  async usage() {
    const [{ rateLimits = {}, rateLimitResetCredits }, { account }] = await Promise.all([codexClient.call('account/rateLimits/read'), codexClient.call('account/read', {})]);
    const limit = w => w && { label: windowLabel(w.windowDurationMins), percent: Math.round(w.usedPercent), resetsAt: w.resetsAt ? w.resetsAt * 1000 : null };
    const resets = rateLimitResetCredits?.availableCount;
    const extra = [
      resets ? `Free limit resets available: ${resets}` : '',
      rateLimits.credits?.hasCredits ? `Credits: ${rateLimits.credits.unlimited ? 'unlimited' : rateLimits.credits.balance}` : '',
      rateLimits.rateLimitReachedType ? `Limit reached: ${rateLimits.rateLimitReachedType}` : ''
    ].filter(Boolean);
    return { email: account?.email, plan: rateLimits.planType || account?.planType, extra, limits: [limit(rateLimits.primary), limit(rateLimits.secondary)].filter(Boolean) };
  },

  rename(item, name) {
    return codexClient.call('thread/name/set', { threadId: item.id, name });
  },

  remove(item) {
    return codexClient.call('thread/delete', { threadId: item.id });
  },

  exportTo(item, dest) {
    if (!item.file || !fs.existsSync(item.file)) throw new Error(`No rollout file for "${item.label}"`);
    fs.copyFileSync(item.file, path.join(dest, path.basename(item.file)));
  },

  async importFiles(files) {
    let count = 0;
    for (const f of files) {
      const dir = codexDayDir(f);
      fs.mkdirSync(dir, { recursive: true });
      const dest = path.join(dir, path.basename(f));
      if (!(await confirmOverwrite(dest))) continue;
      fs.copyFileSync(f, dest);
      count++;
    }
    return count;
  }
};

const sources = { claude, codex };

function onPath(name) {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  return (process.env.PATH || '').split(path.delimiter).some(dir => dir && exts.some(e => fs.existsSync(path.join(dir, name + e))));
}

function bundledCodex() {
  const ext = vscode.extensions.getExtension('openai.chatgpt');
  const bin = ext && path.join(ext.extensionPath, 'bin');
  if (!bin || !fs.existsSync(bin)) return undefined;
  const exe = process.platform === 'win32' ? 'codex.exe' : 'codex';
  return fs.readdirSync(bin).map(d => path.join(bin, d, exe)).find(p => fs.existsSync(p));
}

function installedKinds() {
  const installed = {
    claude: !!vscode.extensions.getExtension('anthropic.claude-code') || onPath('claude'),
    codex: onPath('codex') || !!bundledCodex()
  };
  return Object.keys(sources).filter(k => installed[k]);
}

class SessionsView {
  constructor(context) {
    this.state = context.globalState;
    this.selection = new Set();
    this.kinds = installedKinds();
    const saved = this.state.get('tab', 'claude');
    this.tab = this.kinds.includes(saved) ? saved : this.kinds[0];
    this.cache = {};
    this.usageAt = {};
    this.usage = {};
    this.onUsage = () => {};
  }

  postUsage(kind) {
    if (this.view && this.usage[kind]) this.view.webview.postMessage({ type: 'usage', kind, usage: this.usage[kind] });
  }

  async refreshUsage(kind, force = false) {
    if (!force && Date.now() - (this.usageAt[kind] || 0) < 60 * 1000) return;
    this.usageAt[kind] = Date.now();
    let usage;
    try {
      if (force && kind === 'codex') codexClient.dispose();
      usage = await sources[kind].usage(force);
    } catch (e) {
      usage = { error: e.message };
    }
    const previous = this.usage[kind];
    const fresh = { ...usage, at: usage.at || Date.now() };
    const next = !usage.limits?.length && previous?.limits?.length ? previous : fresh;
    this.usage[kind] = next.limits?.length ? { ...next, error: undefined } : next;
    this.postUsage(kind);
    this.onUsage(kind);
  }

  get source() {
    return sources[this.tab];
  }

  flagged(key) {
    return new Set(this.state.get(key, []));
  }

  async setFlag(key, ids, on) {
    const set = this.flagged(key);
    for (const id of ids) on ? set.add(id) : set.delete(id);
    await this.state.update(key, [...set]);
    this.refresh();
  }

  async items(kind = this.tab) {
    if (!this.kinds.includes(kind)) return [];
    const pinned = this.flagged('pinned');
    const locked = this.flagged('locked');
    const list = await sources[kind].list();
    const items = list
      .map(s => ({ ...s, kind, pinned: pinned.has(s.id), locked: locked.has(s.id) }))
      .sort((a, b) => (b.pinned - a.pinned) || (b.mtimeMs - a.mtimeMs));
    this.cache[kind] = items;
    return items;
  }

  async resolve(arg) {
    const id = arg && arg.sessionId;
    const ids = id ? (this.selection.has(id) ? this.selection : new Set([id])) : this.selection;
    const items = this.cache[this.tab] || (await this.items());
    return items.filter(s => ids.has(s.id));
  }

  async refresh() {
    if (!this.view || !this.tab) return;
    const kind = this.tab;
    const seq = (this.seq = (this.seq || 0) + 1);
    this.view.webview.postMessage({ type: 'loading', kind });
    this.refreshUsage(kind);
    let sessions = [];
    let error;
    try {
      sessions = (await this.items(kind)).map(s => ({
        id: s.id,
        title: s.label,
        pinned: s.pinned,
        locked: s.locked,
        time: `${relativeTime(s.mtimeMs)} · ${formatDate(s.mtimeMs)}`,
        tooltip: [s.label, `Last used: ${new Date(s.mtimeMs).toLocaleString()}`, s.size != null ? `${(s.size / 1024).toFixed(0)} KB` : '', s.id].filter(Boolean).join('\n')
      }));
    } catch (e) {
      error = e.message;
    }
    if (seq !== this.seq || !this.view) return;
    this.view.webview.postMessage({ type: 'data', kind, sessions, error });
  }

  async setTab(kind) {
    if (!this.kinds.includes(kind) || kind === this.tab) return;
    this.tab = kind;
    this.selection = new Set();
    if (this.view) this.view.webview.postMessage({ type: 'setTab', kind });
    await this.state.update('tab', kind);
    this.refresh();
  }

  resolveWebviewView(view) {
    this.view = view;
    view.webview.options = { enableScripts: true };
    view.webview.html = html(this.tab, this.kinds);
    view.webview.onDidReceiveMessage(msg => {
      if (msg.type === 'ready') {
        this.kinds.forEach(kind => this.postUsage(kind));
        this.refresh();
      }
      if (msg.type === 'tab') this.setTab(msg.kind);
      if (msg.type === 'select') this.selection = new Set(msg.ids);
      if (msg.type === 'open') openSessions(this, [msg.id]);
      if (msg.type === 'new') Promise.resolve(this.source.create()).catch(report);
      if (msg.type === 'cmd') vscode.commands.executeCommand(`claudeSessionManager.${msg.cmd}`, { sessionId: msg.id });
    });
    const timer = setInterval(() => view.visible && this.refresh(), 60 * 1000);
    view.onDidChangeVisibility(() => view.visible && this.refresh());
    view.onDidDispose(() => {
      clearInterval(timer);
      this.view = undefined;
    });
  }
}

function report(e) {
  vscode.window.showErrorMessage(`Agent Sessions: ${e.message || e}`);
}

async function openSessions(provider, ids) {
  try {
    await provider.source.open(ids[0]);
  } catch (e) {
    report(e);
  }
}

async function removeSessions(provider, sessions, what) {
  const ok = await vscode.window.showWarningMessage(`Delete ${what}? This cannot be undone.`, { modal: true }, 'Delete');
  if (ok !== 'Delete') return;
  const removed = [];
  for (const s of sessions) {
    try {
      await sources[s.kind].remove(s);
      removed.push(s.id);
    } catch (e) {
      report(e);
    }
  }
  await provider.setFlag('pinned', removed, false);
}

async function deleteSessions(provider, arg) {
  const chosen = await provider.resolve(arg);
  const sessions = chosen.filter(s => !s.locked);
  if (!sessions.length) {
    if (chosen.length) vscode.window.showInformationMessage('Locked sessions cannot be deleted. Unlock them first.');
    return;
  }
  const skipped = chosen.length - sessions.length;
  const what = (sessions.length === 1 ? `"${sessions[0].label}"` : `${sessions.length} sessions`) + (skipped ? ` (${skipped} locked skipped)` : '');
  await removeSessions(provider, sessions, what);
}

async function deleteAllUnlocked(provider) {
  const all = await provider.items();
  const sessions = all.filter(s => !s.locked);
  if (!sessions.length) {
    vscode.window.showInformationMessage('No unlocked sessions to delete.');
    return;
  }
  await removeSessions(provider, sessions, `all ${sessions.length} unlocked ${provider.source.name} sessions of this repo (${all.length - sessions.length} locked kept), including any session open right now`);
}

async function deleteOlderThan(provider) {
  if (!provider.source) return;
  const presets = [1, 3, 7, 14, 30, 90].map(d => ({ label: `${d} day${d > 1 ? 's' : ''}`, days: d }));
  const pick = await vscode.window.showQuickPick([...presets, { label: 'Custom…', days: 0 }], { placeHolder: `Delete unlocked ${provider.source.name} sessions not used for more than…` });
  if (!pick) return;
  let days = pick.days;
  if (!days) {
    const input = await vscode.window.showInputBox({
      prompt: 'Days since last use',
      validateInput: v => (/^\d+(\.\d+)?$/.test(v.trim()) && Number(v) > 0 ? undefined : 'Enter a positive number')
    });
    if (!input) return;
    days = Number(input);
  }
  const cutoff = Date.now() - days * 86400 * 1000;
  const old = (await provider.items()).filter(s => s.mtimeMs < cutoff);
  const sessions = old.filter(s => !s.locked);
  if (!sessions.length) {
    vscode.window.showInformationMessage(`No unlocked ${provider.source.name} sessions older than ${days} day(s).`);
    return;
  }
  const kept = old.length - sessions.length;
  await removeSessions(provider, sessions, `${sessions.length} unlocked ${provider.source.name} session(s) not used for more than ${days} day(s)${kept ? ` (${kept} locked kept)` : ''}`);
}

async function renameSession(provider, arg) {
  const target = (await provider.resolve(arg))[0];
  if (!target) return;
  const name = await vscode.window.showInputBox({ prompt: 'New session name', value: target.label, valueSelection: [0, target.label.length] });
  if (!name || !name.trim() || name.trim() === target.label) return;
  try {
    await sources[target.kind].rename(target, name.trim());
  } catch (e) {
    report(e);
  }
  provider.refresh();
}

async function exportSessions(provider, arg) {
  const sessions = await provider.resolve(arg);
  if (!sessions.length) return;
  const picked = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, openLabel: 'Export here' });
  if (!picked) return;
  const dest = picked[0].fsPath;
  let count = 0;
  for (const s of sessions) {
    try {
      sources[s.kind].exportTo(s, dest);
      count++;
    } catch (e) {
      report(e);
    }
  }
  vscode.window.showInformationMessage(`Exported ${count} session(s) to ${dest}`);
}

async function importSessions(provider) {
  const source = provider.source;
  if (!source) return;
  const files = await vscode.window.showOpenDialog({ canSelectMany: true, filters: { [`${source.name} session`]: ['jsonl'] }, openLabel: `Import into ${source.name}` });
  if (!files) return;
  try {
    const count = await source.importFiles(files.map(f => f.fsPath));
    vscode.window.showInformationMessage(`Imported ${count} ${source.name} session(s)`);
  } catch (e) {
    report(e);
  }
  provider.refresh();
}

function html(tab, kinds) {
  const nonce = crypto.randomBytes(16).toString('base64');
  if (!kinds.length) {
    return `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}';"><style nonce="${nonce}">body { padding: 8px 12px; font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-descriptionForeground); }</style></head><body>Neither Claude Code nor Codex is installed.</body></html>`;
  }
  const tabButtons = kinds.map(k => `<button data-kind="${k}">${sources[k].name}</button>`).join('');
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">
  body { margin: 0; padding: 0; font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); }
  .tabs { display: flex; gap: 2px; padding: 6px 8px 0; }
  .tabs[hidden] { display: none; }
  .tabs button { flex: 1; padding: 3px 0; border: none; border-bottom: 2px solid transparent; background: none; color: var(--vscode-descriptionForeground); font: inherit; cursor: pointer; }
  .tabs button:hover { color: var(--vscode-foreground); }
  .tabs button.active { color: var(--vscode-foreground); border-bottom-color: var(--vscode-focusBorder); }
  .search { padding: 6px 8px; }
  .search input { box-sizing: border-box; width: 100%; padding: 3px 6px; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); border-radius: 2px; outline: none; font: inherit; }
  .search input:focus { border-color: var(--vscode-focusBorder); }
  #list { outline: none; }
  .row { display: flex; align-items: center; gap: 6px; height: 22px; padding: 0 8px 0 12px; cursor: pointer; user-select: none; }
  .row:hover { background: var(--vscode-list-hoverBackground); }
  .row.selected { background: var(--vscode-list-inactiveSelectionBackground); color: var(--vscode-list-inactiveSelectionForeground); }
  #list:focus .row.selected { background: var(--vscode-list-activeSelectionBackground); color: var(--vscode-list-activeSelectionForeground); }
  .icon { display: flex; flex: none; opacity: .85; }
  .title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; unicode-bidi: plaintext; }
  .actions { display: none; flex: none; gap: 1px; }
  .row:hover .actions { display: flex; }
  .actions button { display: flex; padding: 2px; border: none; border-radius: 3px; background: none; color: inherit; cursor: pointer; }
  .actions button:hover { background: var(--vscode-toolbar-hoverBackground); }
  .lock { display: flex; flex: none; color: var(--vscode-descriptionForeground); }
  .time { flex: none; margin-left: auto; white-space: nowrap; font-size: .9em; font-variant-numeric: tabular-nums; color: var(--vscode-descriptionForeground); }
  .row.selected .time { color: inherit; opacity: .8; }
  .empty { padding: 8px 12px; color: var(--vscode-descriptionForeground); }
  .empty.error { color: var(--vscode-errorForeground); }
  #new { display: flex; align-items: center; gap: 6px; width: 100%; height: 24px; padding: 0 12px; border: none; background: none; color: inherit; font: inherit; cursor: pointer; text-align: left; }
  #new:hover { background: var(--vscode-list-hoverBackground); }
  #new:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
  #usage { padding: 4px 12px 2px; }
  #usage summary { cursor: pointer; user-select: none; font-size: .85em; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--vscode-descriptionForeground); }
  .u-line { display: flex; justify-content: space-between; gap: 8px; margin-top: 6px; }
  .u-email { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .u-bar { height: 6px; margin-top: 4px; border-radius: 3px; background: rgba(128, 128, 128, .25); overflow: hidden; }
  .u-bar span { display: block; height: 100%; border-radius: 3px; background: var(--vscode-progressBar-background, #0e70c0); }
  .u-bar.high span { background: var(--vscode-editorWarning-foreground); }
  .u-count { font-variant-numeric: tabular-nums; }
  .u-note { margin-top: 2px; font-size: .85em; color: var(--vscode-descriptionForeground); }
  svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
</style>
</head>
<body>
<div class="tabs"${kinds.length < 2 ? ' hidden' : ''}>${tabButtons}</div>
<details id="usage"><summary>Account &amp; Usage</summary><div id="usage-body"></div></details>
<button id="new" type="button"><svg viewBox="0 0 24 24"><path d="M12 5v14"/><path d="M5 12h14"/></svg>New session</button>
<div class="search"><input id="search" type="text" placeholder="Search sessions" spellcheck="false"></div>
<div id="list" tabindex="0"></div>
<script nonce="${nonce}">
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
  let tab = ${JSON.stringify(tab)};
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
</script>
</body>
</html>`;
}

const STATUS = {
  claude: { name: 'Claude Code', color: '#FF8A3D', priority: 102 },
  codex: { name: 'Codex', color: '#33B5FF', priority: 101 }
};

function meter(percent) {
  return `$(agent-bar-${Math.round(Math.max(0, Math.min(100, percent)) / 2)})`;
}

function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const pad = n => String(n).padStart(2, '0');
  const days = Math.floor(s / 86400);
  return (days ? `${days}d ` : '') + `${pad(Math.floor(s / 3600) % 24)}:${pad(Math.floor(s / 60) % 60)}`;
}

function usageTooltip(kind, u) {
  const md = new vscode.MarkdownString();
  md.appendMarkdown(`**${STATUS[kind].name}**${u.plan ? ` · ${u.plan}` : ''}\n\n`);
  for (const l of u.limits || []) {
    const when = l.resetsAt ? ` · resets in **${clock(l.resetsAt - Date.now())}** (${new Date(l.resetsAt).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })})` : '';
    md.appendMarkdown(`${l.label}: **${l.percent}%** used${when}\n\n`);
  }
  for (const line of u.extra || []) md.appendMarkdown(`${line}\n\n`);
  if (u.error) md.appendMarkdown(`$(warning) ${u.error}\n\n`);
  if (u.email) md.appendMarkdown(`${u.email}\n\n`);
  const updated = u.at ? `Updated ${relativeTime(u.at) === 'now' ? 'just now' : `${relativeTime(u.at)} ago`} · ` : '';
  md.appendMarkdown(updated + (u.error || !u.limits?.length ? '**Click to retry**' : 'click to open sessions'));
  md.supportThemeIcons = true;
  return md;
}

function usageStatusBar(provider) {
  const items = {};
  for (const kind of provider.kinds) {
    const s = STATUS[kind];
    const item = vscode.window.createStatusBarItem(`claudeSessionManager.usage.${kind}`, vscode.StatusBarAlignment.Right, s.priority);
    item.name = `${s.name} usage`;
    item.color = s.color;
    item.command = { command: 'claudeSessionManager.showUsage', title: 'Show usage', arguments: [kind] };
    items[kind] = item;
  }
  const paint = kind => {
    const item = items[kind];
    const u = provider.usage[kind];
    if (!item) return;
    if (!u) return item.hide();
    const session = (u.limits || []).find(l => l.label === 'Session (5hr)') || (u.limits || [])[0];
    item.text = session ? `${meter(session.percent)} ${session.percent}%` : `${meter(0)} $(warning)`;
    item.tooltip = usageTooltip(kind, u);
    item.show();
  };
  provider.onUsage = paint;
  provider.retryUsage = async kind => {
    if (items[kind]) items[kind].text = `${meter(0)} $(sync~spin)`;
    await provider.refreshUsage(kind, true);
  };
  const poll = () => provider.kinds.forEach(kind => provider.refreshUsage(kind));
  poll();
  const timer = setInterval(() => {
    poll();
    provider.kinds.forEach(paint);
  }, 60 * 1000);
  return [...Object.values(items), { dispose: () => clearInterval(timer) }];
}

function activate(context) {
  sharedUsageFile = path.join(context.globalStorageUri.fsPath, 'claude-usage.json');
  const provider = new SessionsView(context);
  let timer;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => provider.refresh(), 1500);
  };
  const watchers = [
    vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(projectsDir), '*/*.jsonl')),
    vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(codexSessionsDir), '**/*.jsonl'))
  ];
  for (const w of watchers) {
    w.onDidCreate(later);
    w.onDidDelete(later);
    w.onDidChange(later);
  }
  const flagCommands = [['pin', 'pinned', true], ['unpin', 'pinned', false], ['lock', 'locked', true], ['unlock', 'locked', false]];
  context.subscriptions.push(
    ...watchers,
    ...usageStatusBar(provider),
    { dispose: () => codexClient.dispose() },
    vscode.window.registerWebviewViewProvider('claudeSessionManager.sessions', provider),
    vscode.commands.registerCommand('claudeSessionManager.refresh', () => {
      provider.usageAt = {};
      provider.refresh();
    }),
    vscode.commands.registerCommand('claudeSessionManager.showUsage', async kind => {
      if (!provider.kinds.includes(kind)) return;
      const u = provider.usage[kind];
      if (!u || u.error || !u.limits?.length) return provider.retryUsage(kind);
      await vscode.commands.executeCommand('claudeSessionManager.sessions.focus');
      provider.setTab(kind);
      provider.refreshUsage(kind);
    }),
    vscode.commands.registerCommand('claudeSessionManager.open', async arg => {
      const items = await provider.resolve(arg);
      if (items.length) openSessions(provider, [items[0].id]);
    }),
    vscode.commands.registerCommand('claudeSessionManager.rename', arg => renameSession(provider, arg)),
    ...flagCommands.map(([cmd, key, on]) =>
      vscode.commands.registerCommand(`claudeSessionManager.${cmd}`, async arg => provider.setFlag(key, (await provider.resolve(arg)).map(s => s.id), on))
    ),
    vscode.commands.registerCommand('claudeSessionManager.deleteAllUnlocked', () => deleteAllUnlocked(provider)),
    vscode.commands.registerCommand('claudeSessionManager.deleteOlderThan', () => deleteOlderThan(provider)),
    vscode.commands.registerCommand('claudeSessionManager.delete', arg => deleteSessions(provider, arg)),
    vscode.commands.registerCommand('claudeSessionManager.export', arg => exportSessions(provider, arg)),
    vscode.commands.registerCommand('claudeSessionManager.import', () => importSessions(provider))
  );
}

module.exports = { activate, deactivate() { codexClient.dispose(); } };
