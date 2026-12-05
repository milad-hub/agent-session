import * as vscode from 'vscode';
import { installedKinds, sources } from '../sources';
import { codexClient } from '../sources/codex/client';
import type { Item, Kind, SessionSource, Usage } from '../sources/types';
import { formatDate, relativeTime } from '../util/time';
import { report } from '../util/ui';
import { html } from '../webview/html';
import { openSessions } from './commands';

export interface SessionArg {
  sessionId?: string;
}

interface Message {
  type: string;
  kind?: Kind;
  ids?: string[];
  id?: string;
  cmd?: string;
}

export class SessionsView implements vscode.WebviewViewProvider {
  state: vscode.Memento;
  selection: Set<string>;
  kinds: Kind[];
  tab: Kind | undefined;
  cache: Partial<Record<Kind, Item[]>>;
  usageAt: Partial<Record<Kind, number>>;
  usage: Partial<Record<Kind, Usage>>;
  onUsage: (kind: Kind) => void;
  retryUsage?: (kind: Kind) => Promise<void>;
  view?: vscode.WebviewView;
  seq?: number;

  constructor(context: vscode.ExtensionContext) {
    this.state = context.globalState;
    this.selection = new Set();
    this.kinds = installedKinds();
    const saved = this.state.get<Kind>('tab', 'claude');
    this.tab = this.kinds.includes(saved) ? saved : this.kinds[0];
    this.cache = {};
    this.usageAt = {};
    this.usage = {};
    this.onUsage = () => {};
  }

  postUsage(kind: Kind): void {
    if (this.view && this.usage[kind]) this.view.webview.postMessage({ type: 'usage', kind, usage: this.usage[kind] });
  }

  async refreshUsage(kind: Kind, force = false): Promise<void> {
    if (!force && Date.now() - (this.usageAt[kind] || 0) < 60 * 1000) return;
    this.usageAt[kind] = Date.now();
    let usage: Usage;
    try {
      if (force && kind === 'codex') codexClient.dispose();
      usage = await sources[kind].usage(force);
    } catch (e) {
      usage = { error: (e as Error).message };
    }
    const previous = this.usage[kind];
    const fresh = { ...usage, at: usage.at || Date.now() };
    const next = !usage.limits?.length && previous?.limits?.length ? previous : fresh;
    this.usage[kind] = next.limits?.length ? { ...next, error: undefined } : next;
    this.postUsage(kind);
    this.onUsage(kind);
  }

  get source(): SessionSource {
    return sources[this.tab!];
  }

  flagged(key: string): Set<string> {
    return new Set(this.state.get<string[]>(key, []));
  }

  async setFlag(key: string, ids: string[], on: boolean): Promise<void> {
    const set = this.flagged(key);
    for (const id of ids) {
      if (on) set.add(id);
      else set.delete(id);
    }
    await this.state.update(key, [...set]);
    this.refresh();
  }

  async items(kind: Kind | undefined = this.tab): Promise<Item[]> {
    if (!kind || !this.kinds.includes(kind)) return [];
    const pinned = this.flagged('pinned');
    const locked = this.flagged('locked');
    const list = await sources[kind].list();
    const items = list
      .map((s) => ({ ...s, kind, pinned: pinned.has(s.id), locked: locked.has(s.id) }))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.mtimeMs - a.mtimeMs);
    this.cache[kind] = items;
    return items;
  }

  async resolve(arg?: SessionArg): Promise<Item[]> {
    const id = arg && arg.sessionId;
    const ids = id ? (this.selection.has(id) ? this.selection : new Set([id])) : this.selection;
    const items = this.cache[this.tab!] || (await this.items());
    return items.filter((s) => ids.has(s.id));
  }

  async refresh(): Promise<void> {
    if (!this.view || !this.tab) return;
    const kind = this.tab;
    const seq = (this.seq = (this.seq || 0) + 1);
    this.view.webview.postMessage({ type: 'loading', kind });
    this.refreshUsage(kind);
    let sessions: object[] = [];
    let error: string | undefined;
    try {
      sessions = (await this.items(kind)).map((s) => ({
        id: s.id,
        title: s.label,
        pinned: s.pinned,
        locked: s.locked,
        time: `${relativeTime(s.mtimeMs)} · ${formatDate(s.mtimeMs)}`,
        tooltip: [
          s.label,
          `Last used: ${new Date(s.mtimeMs).toLocaleString()}`,
          s.size != null ? `${(s.size / 1024).toFixed(0)} KB` : '',
          s.id,
        ]
          .filter(Boolean)
          .join('\n'),
      }));
    } catch (e) {
      error = (e as Error).message;
    }
    if (seq !== this.seq || !this.view) return;
    this.view.webview.postMessage({ type: 'data', kind, sessions, error });
  }

  async setTab(kind: Kind): Promise<void> {
    if (!this.kinds.includes(kind) || kind === this.tab) return;
    this.tab = kind;
    this.selection = new Set();
    if (this.view) this.view.webview.postMessage({ type: 'setTab', kind });
    await this.state.update('tab', kind);
    this.refresh();
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    view.webview.options = { enableScripts: true };
    view.webview.html = html(this.tab, this.kinds);
    view.webview.onDidReceiveMessage((msg: Message) => {
      if (msg.type === 'ready') {
        this.kinds.forEach((kind) => this.postUsage(kind));
        this.refresh();
      }
      if (msg.type === 'tab') this.setTab(msg.kind!);
      if (msg.type === 'select') this.selection = new Set(msg.ids);
      if (msg.type === 'open') openSessions(this, [msg.id!]);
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
