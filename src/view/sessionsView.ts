import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { installedKinds, sources } from '../sources';
import { lockNote } from '../sources/claude';
import { useTitleStore } from '../sources/claude/titles';
import { MINUTE, refreshClaudeUsage } from '../sources/claude/usageRefresh';
import { codexClient } from '../sources/codex/client';
import type { Item, Kind, SessionSource, Usage } from '../sources/types';
import { folderMissing, workspacePaths } from '../util/paths';
import { clip, formatDate, locale } from '../util/time';
import { report } from '../util/ui';
import { html } from '../webview/html';
import { openSession } from './commands';
import { EXTENSION_ID } from './handoff';

const MANAGE_USAGE: Record<Kind, string> = {
  claude: 'https://claude.ai/settings/usage',
  codex: 'https://chatgpt.com/codex/settings/usage',
};

export type Scope = 'repo' | 'all';

export interface SessionArg {
  key?: string;
  single?: boolean;
}

interface Message {
  type: string;
  kind?: Kind;
  keys?: string[];
  key?: string;
  single?: boolean;
  cmd?: string;
  scope?: Scope;
  q?: string;
  on?: boolean;
  archived?: boolean;
}

const WEBVIEW_CMDS = new Set(['pin', 'unpin', 'lock', 'unlock', 'rename', 'export', 'delete']);

export class SessionsView implements vscode.WebviewViewProvider {
  state: vscode.Memento;
  selection: Set<string>;
  kinds: Kind[];
  tab: Kind | undefined;
  archived = false;
  cache: Partial<Record<Kind, Item[]>>;
  usageAt: Partial<Record<Kind, number>>;
  usageSeq: Partial<Record<Kind, number>> = {};
  itemsSeq: Partial<Record<Kind, number>> = {};
  usage: Partial<Record<Kind, Usage>>;
  onUsage: (kind: Kind) => void;
  retryUsage?: (kind: Kind) => Promise<void>;
  view?: vscode.WebviewView;
  seq?: number;
  storageDir: string;
  windowState: vscode.Memento;
  scope: Scope;
  query = '';
  missingOnly = false;
  showHidden = false;
  drawn: Message | undefined;

  constructor(context: vscode.ExtensionContext) {
    this.state = context.globalState;
    this.storageDir = context.globalStorageUri.fsPath;
    this.windowState = context.workspaceState;
    this.scope = this.windowState.get<Scope>('scope', workspacePaths().length ? 'repo' : 'all');
    for (const old of ['claude-titles.json', 'claude-titles-2.json'])
      fs.rmSync(path.join(this.storageDir, old), { force: true });
    useTitleStore(path.join(this.storageDir, 'claude-titles-3.json'));
    this.selection = new Set();
    this.kinds = installedKinds();
    const saved = this.state.get<Kind>('tab', 'claude');
    this.tab = this.kinds.includes(saved) ? saved : this.kinds[0];
    this.cache = {};
    this.usageAt = {};
    this.usage = {};
    this.onUsage = () => {};
    this.showArchived(false);
    this.extensionKeys();
  }

  extensionKeys(): void {
    for (const kind of Object.keys(EXTENSION_ID) as Kind[])
      vscode.commands.executeCommand(
        'setContext',
        `agentSession.${kind}Extension`,
        !!vscode.extensions.getExtension(EXTENSION_ID[kind]),
      );
  }

  redetect(): boolean {
    this.extensionKeys();
    const kinds = installedKinds();
    if (kinds.join() === this.kinds.join()) return false;
    this.kinds = kinds;
    if (!kinds.includes(this.tab!)) this.tab = kinds[0];
    this.tabKeys();
    if (this.view) this.view.webview.html = html(this.tab, this.kinds, this.scope);
    return true;
  }

  postUsage(kind: Kind): void {
    if (this.view && this.usage[kind]) this.view.webview.postMessage({ type: 'usage', kind, usage: this.usage[kind] });
  }

  async refreshUsage(kind: Kind, force = false): Promise<void> {
    if (!force && Date.now() - (this.usageAt[kind] || 0) < 60 * 1000) return;
    this.usageAt[kind] = Date.now();
    const seq = (this.usageSeq[kind] = (this.usageSeq[kind] || 0) + 1);
    let usage: Usage;
    try {
      usage = await sources[kind].usage(force);
    } catch (e) {
      usage = { error: (e as Error).message };
    }
    if (seq !== this.usageSeq[kind]) return;
    this.usage[kind] = usage.limits?.length ? { ...usage, at: usage.at || Date.now() } : usage;
    this.postUsage(kind);
    this.onUsage(kind);
  }

  freshenClaude(olderThan: number, now = false): Promise<boolean> {
    if (!this.kinds.includes('claude')) return Promise.resolve(false);
    return refreshClaudeUsage(this.storageDir, olderThan, now);
  }

  async recheckUsage(kind: Kind): Promise<void> {
    if (kind === 'codex') codexClient.dispose();
    else await this.freshenClaude(MINUTE, true);
    await this.refreshUsage(kind, true);
    if (kind === 'codex' && this.tab === kind) await this.refresh();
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

  async items(
    kind: Kind | undefined = this.tab,
    scope: Scope = this.scope,
    archived = this.archived,
    remember = true,
  ): Promise<Item[]> {
    if (!kind || !this.kinds.includes(kind)) return [];
    const seq =
      remember && scope === this.scope && archived === this.archived
        ? (this.itemsSeq[kind] = (this.itemsSeq[kind] || 0) + 1)
        : -1;
    const list = await sources[kind].list(archived && !!sources[kind].archive, scope === 'all');
    const pinned = this.flagged('pinned');
    const locked = this.flagged('locked');
    const hidden = this.flagged('hidden');
    const items = list
      .filter((s) => this.showHidden || !hidden.has(s.id))
      .map((s) => ({
        ...s,
        kind,
        key: `${kind}:${kind === 'claude' && s.file ? s.file : s.id}`,
        pinned: pinned.has(s.id),
        locked: locked.has(s.id),
        hidden: hidden.has(s.id),
      }))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.mtimeMs - a.mtimeMs);
    if (seq === this.itemsSeq[kind] && scope === this.scope) this.cache[kind] = items;
    return items;
  }

  rows(): Set<string> {
    const { kind, scope, archived, keys } = this.drawn ?? {};
    const current = this.view?.visible && kind === this.tab && scope === this.scope && !archived && !this.archived;
    return new Set(current ? keys : []);
  }

  place(s: Item): string {
    return (this.scope === 'all' || workspacePaths().length > 1) && s.folder ? path.basename(s.folder) : '';
  }

  setShowHidden(on: boolean): void {
    this.showHidden = on;
    this.selection = new Set();
    this.cache = {};
    this.view?.webview.postMessage({ type: 'deselect' });
    vscode.commands.executeCommand('setContext', 'agentSession.showingHidden', on);
    this.refresh();
  }

  async setScope(scope: Scope): Promise<void> {
    if (scope === this.scope) return;
    this.scope = scope;
    this.seq = (this.seq || 0) + 1;
    this.selection = new Set();
    this.cache = {};
    await this.windowState.update('scope', scope);
    this.refresh();
  }

  async resolve(arg?: SessionArg): Promise<Item[]> {
    const key = arg && arg.key;
    const keys = key ? (!arg.single && this.selection.has(key) ? this.selection : new Set([key])) : this.selection;
    const items = this.cache[this.tab!] || (await this.items());
    return items.filter((s) => keys.has(s.key));
  }

  async target(arg?: SessionArg): Promise<Item | undefined> {
    const items = await this.resolve(arg && arg.key ? { key: arg.key, single: true } : undefined);
    return items.length === 1 ? items[0] : undefined;
  }

  async refresh(): Promise<void> {
    if (!this.view || !this.tab || !this.view.visible) return;
    const kind = this.tab;
    const seq = (this.seq = (this.seq || 0) + 1);
    this.view.webview.postMessage({ type: 'loading', kind });
    this.refreshUsage(kind);
    let sessions: object[] = [];
    let error: string | undefined;
    try {
      const note = kind === 'claude' && !this.archived ? lockNote() : '';
      const missing = new Map<string, boolean>();
      const isMissing = (folder: string | undefined) => {
        if (this.scope !== 'all' || !folder) return false;
        if (!missing.has(folder)) missing.set(folder, folderMissing(folder));
        return missing.get(folder)!;
      };
      sessions = (await this.items(kind)).map((s) => ({
        key: s.key,
        title: s.label,
        pinned: s.pinned,
        locked: s.locked,
        hidden: s.hidden,
        place: this.place(s),
        missing: isMissing(s.folder),
        when: s.mtimeMs,
        date: formatDate(s.mtimeMs),
        tooltip: [
          s.label,
          s.prompt && s.prompt !== s.label && clip(s.prompt) !== s.label ? `Prompt: ${clip(s.prompt)}` : '',
          `Last used: ${new Date(s.mtimeMs).toLocaleString(locale())}`,
          s.size != null ? `${(s.size / 1024).toFixed(0)} KB` : '',
          s.id,
          s.folder ? `Folder: ${s.folder}` : '',
          s.locked ? note : '',
        ]
          .filter(Boolean)
          .join('\n'),
      }));
    } catch (e) {
      error = (e as Error).message;
    }
    if (seq !== this.seq || !this.view) return;
    this.view.webview.postMessage({
      type: 'data',
      kind,
      sessions,
      error,
      archived: this.archived && !!sources[kind].archive,
      scope: this.scope,
    });
  }

  async setTab(kind: Kind): Promise<void> {
    if (!this.kinds.includes(kind) || kind === this.tab) return;
    this.tab = kind;
    this.selection = new Set();
    this.showArchived(false);
    if (this.view) this.view.webview.postMessage({ type: 'setTab', kind });
    await this.state.update('tab', kind);
    this.refresh();
  }

  showArchived(on: boolean): void {
    if (on && !(this.tab && sources[this.tab].archive)) return;
    this.archived = on;
    this.selection = new Set();
    this.cache = {};
    this.view?.webview.postMessage({ type: 'setArchived', archived: on });
    vscode.commands.executeCommand('setContext', 'agentSession.archived', on);
    this.tabKeys();
  }

  tabKeys(): void {
    vscode.commands.executeCommand('setContext', 'agentSession.archivable', !!(this.tab && sources[this.tab].archive));
    vscode.commands.executeCommand('setContext', 'agentSession.tab', this.tab);
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    view.webview.options = { enableScripts: true, localResourceRoots: [] };
    view.webview.html = html(this.tab, this.kinds, this.scope);
    view.webview.onDidReceiveMessage((msg: Message) => {
      if (msg.type === 'ready') {
        if (this.tab) view.webview.postMessage({ type: 'setTab', kind: this.tab });
        this.kinds.forEach((kind) => this.postUsage(kind));
        this.refresh();
      }
      if (msg.type === 'tab') this.setTab(msg.kind!).catch(report);
      if (msg.type === 'select') this.selection = new Set(msg.keys);
      if (msg.type === 'scope') this.setScope(msg.scope === 'all' ? 'all' : 'repo').catch(report);
      if (msg.type === 'query') this.query = String(msg.q ?? '');
      if (msg.type === 'missing') this.missingOnly = !!msg.on;
      if (msg.type === 'rows') this.drawn = msg;
      if (msg.type === 'open')
        this.target({ key: msg.key })
          .then((s) => s && openSession(s, this.cache[s.kind]))
          .catch(report);
      if (msg.type === 'new')
        Promise.resolve()
          .then(() => this.source.create())
          .catch(report);
      if (msg.type === 'install' && msg.kind && Object.hasOwn(EXTENSION_ID, msg.kind))
        vscode.commands.executeCommand('extension.open', EXTENSION_ID[msg.kind as Kind]);
      if (msg.type === 'manage' && this.tab) vscode.env.openExternal(vscode.Uri.parse(MANAGE_USAGE[this.tab]));
      if (msg.type === 'cmd' && WEBVIEW_CMDS.has(String(msg.cmd)))
        vscode.commands.executeCommand(`agentSession.${msg.cmd}`, { key: msg.key, single: msg.single });
    });
    view.onDidChangeVisibility(() => {
      this.drawn = undefined;
      if (view.visible) this.refresh();
    });
    view.onDidDispose(() => {
      this.drawn = undefined;
      this.view = undefined;
    });
  }
}
