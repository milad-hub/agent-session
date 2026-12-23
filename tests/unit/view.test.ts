import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { memento, tempHome } from '../fixtures/env';
import { load } from '../fixtures/impl';
import { context, fakeView, flush, installTools, session } from '../fixtures/view';

const mock = vscode as unknown as typeof import('../fixtures/mocks/vscode');
const home = tempHome();
const m = load();
const NOW = Date.parse('2026-06-15T12:00:00Z');

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: NOW, doNotFake: ['setImmediate'] });
  installTools(home.root, { claude: true, codex: true });
  m.claude.list = jest.fn(async () => []);
  m.codex.list = jest.fn(async () => []);
  m.claude.usage = jest.fn(async () => ({ limits: [] }));
  m.codex.usage = jest.fn(async () => ({ limits: [] }));
});

afterEach(() => jest.useRealTimers());

describe('construction', () => {
  it('restores the saved tab when that tool is installed', () => {
    expect(new m.SessionsView(context(home.root, { tab: 'codex' })).tab).toBe('codex');
    expect(new m.SessionsView(context(home.root)).tab).toBe('claude');
    installTools(home.root, { codex: true });
    const codexOnly = new m.SessionsView(context(home.root, { tab: 'claude' }));
    expect(codexOnly.kinds).toEqual(['codex']);
    expect(codexOnly.tab).toBe('codex');
    installTools(home.root, {});
    expect(new m.SessionsView(context(home.root)).tab).toBeUndefined();
  });
});

describe('items and selection', () => {
  it('puts pinned sessions first, then the most recent, and marks locks', async () => {
    m.claude.list = jest.fn(async () => [session('a', 1), session('b', 3), session('c', 2), session('d', 0)]);
    const view = new m.SessionsView(context(home.root, { pinned: ['d', 'a'], locked: ['b'] }));
    const items = await view.items();
    expect(items.map((s: any) => [s.id, s.pinned, s.locked, s.kind])).toEqual([
      ['a', true, false, 'claude'],
      ['d', true, false, 'claude'],
      ['b', false, true, 'claude'],
      ['c', false, false, 'claude'],
    ]);
    expect(view.cache.claude).toBe(items);
    expect(items[0].key).toBe('claude:/x/a.jsonl');
    expect(await view.items('other')).toEqual([]);
  });

  it('resolves a clicked row to the whole selection only when the row is part of it', async () => {
    m.claude.list = jest.fn(async () => [session('a', 1), session('b', 2), session('c', 3)]);
    const view = new m.SessionsView(context(home.root));
    const k = (id: string) => `claude:/x/${id}.jsonl`;
    view.selection = new Set([k('a'), k('b')]);
    const ids = async (arg?: unknown) => (await view.resolve(arg)).map((s: any) => s.id).sort();
    expect(await ids({ key: k('a') })).toEqual(['a', 'b']);
    expect(await ids({ key: k('a'), single: true })).toEqual(['a']);
    expect(await ids({ key: k('c') })).toEqual(['c']);
    expect(await ids(undefined)).toEqual(['a', 'b']);
    expect(m.claude.list).toHaveBeenCalledTimes(1);
  });

  it('targets exactly one row: the given one, or the only selected one', async () => {
    m.claude.list = jest.fn(async () => [session('a', 1), session('b', 2)]);
    const view = new m.SessionsView(context(home.root));
    view.selection = new Set(['claude:/x/a.jsonl', 'claude:/x/b.jsonl']);
    expect((await view.target({ key: 'claude:/x/b.jsonl' })).id).toBe('b');
    expect(await view.target()).toBeUndefined();
    view.selection = new Set(['claude:/x/a.jsonl']);
    expect((await view.target()).id).toBe('a');
  });

  it('keys Claude rows by file, so copies of one id stay apart, and Codex rows by id', async () => {
    m.claude.list = jest.fn(async () => [session('a', 1), session('a', 2, { file: '/y/a.jsonl' })]);
    m.codex.list = jest.fn(async () => [session('t', 1)]);
    const view = new m.SessionsView(context(home.root));
    expect((await view.items('claude')).map((s: any) => s.key)).toEqual(['claude:/y/a.jsonl', 'claude:/x/a.jsonl']);
    expect((await view.items('codex')).map((s: any) => s.key)).toEqual(['codex:t']);
  });

  it('stores flags and refreshes', async () => {
    const ctx = context(home.root, { pinned: ['x'] });
    const view = new m.SessionsView(ctx);
    view.refresh = jest.fn();
    await view.setFlag('pinned', ['a', 'b'], true);
    expect(ctx.globalState.data.pinned).toEqual(['x', 'a', 'b']);
    await view.setFlag('pinned', ['x', 'b'], false);
    expect(ctx.globalState.data.pinned).toEqual(['a']);
    expect(view.refresh).toHaveBeenCalledTimes(2);
  });
});

describe('refresh', () => {
  it('posts loading, then the rows with time and tooltip', async () => {
    m.claude.list = jest.fn(async () => [
      session('a', NOW - 2 * 3600 * 1000, { prompt: 'do  it\nnow' }),
      session('b', NOW - 30 * 1000, { size: undefined, prompt: ` ${'x'.repeat(250)}` }),
    ]);
    const view = new m.SessionsView(context(home.root, { pinned: ['a'] }));
    const web = fakeView();
    view.view = web;
    await view.refresh();
    expect(web.webview.postMessage).toHaveBeenNthCalledWith(1, { type: 'loading', kind: 'claude' });
    expect(web.webview.postMessage).toHaveBeenCalledWith({
      type: 'data',
      kind: 'claude',
      error: undefined,
      archived: false,
      scope: 'repo',
      sessions: [
        {
          key: 'claude:/x/a.jsonl',
          title: 'Title a',
          pinned: true,
          locked: false,
          hidden: false,
          place: '',
          missing: false,
          when: NOW - 2 * 3600 * 1000,
          date: '15 Jun, 10:00',
          tooltip: `Title a\nPrompt: do it now\nLast used: ${new Date(NOW - 2 * 3600 * 1000).toLocaleString('en-GB')}\n2 KB\na`,
        },
        {
          key: 'claude:/x/b.jsonl',
          title: 'Title b',
          pinned: false,
          locked: false,
          hidden: false,
          place: '',
          missing: false,
          when: NOW - 30 * 1000,
          date: '15 Jun, 11:59',
          tooltip: `Title b\nPrompt: ${'x'.repeat(199)}…\nLast used: ${new Date(NOW - 30 * 1000).toLocaleString('en-GB')}\nb`,
        },
      ],
    });
  });

  it('tells on a locked Claude row that Claude Code still cleans it up', async () => {
    const settings = `${home.claude}/settings.json`;
    m.claude.list = jest.fn(async () => [session('a', NOW), session('b', NOW)]);
    const view = new m.SessionsView(context(home.root, { locked: ['a'] }));
    const web = fakeView();
    view.view = web;
    const tooltips = async () => {
      await view.refresh();
      return web.webview.postMessage.mock.calls.at(-1)[0].sessions.map((r: any) => r.tooltip.split('\n').at(-1));
    };
    expect(await tooltips()).toEqual([
      "Locked against this extension's deletes only. Claude Code itself deletes sessions not used for cleanupPeriodDays, 30 days unless set. To keep it, unlock it, then archive it.",
      'b',
    ]);
    fs.writeFileSync(settings, 'null');
    expect((await tooltips())[0]).toMatch(/30 days unless set/);
    fs.writeFileSync(settings, JSON.stringify({ cleanupPeriodDays: 14 }));
    try {
      expect((await tooltips())[0]).toBe(
        "Locked against this extension's deletes only. Claude Code itself deletes sessions not used for 14 day(s) (cleanupPeriodDays in your user settings; project or managed settings can override it). To keep it, unlock it, then archive it.",
      );
      view.archived = true;
      expect((await tooltips())[0]).toBe('a');
    } finally {
      fs.rmSync(settings);
    }
  });

  it('reports a listing error', async () => {
    m.claude.list = jest.fn(async () => {
      throw new Error('broken');
    });
    const view = new m.SessionsView(context(home.root));
    view.view = fakeView();
    await view.refresh();
    expect(view.view.webview.postMessage).toHaveBeenLastCalledWith({
      type: 'data',
      kind: 'claude',
      sessions: [],
      error: 'broken',
      archived: false,
      scope: 'repo',
    });
  });

  it('switches between this repo and all repositories, remembered per window', async () => {
    mock.setWorkspaceFolders([]);
    const empty = new m.SessionsView({ ...context(home.root), workspaceState: memento() });
    expect(empty.scope).toBe('all');
    mock.setWorkspaceFolders([path.join(home.root, 'one')]);
    const view = new m.SessionsView({ ...context(home.root), workspaceState: memento() });
    expect(view.scope).toBe('repo');
    m.claude.list = jest.fn(async () => [
      session('a', NOW, { folder: path.join(home.root, 'other') }),
      session('b', NOW, { label: 'Fix login' }),
    ]);
    const web = fakeView();
    view.resolveWebviewView(web);
    expect(web.webview.html).toContain('data-scope="repo"');
    web.send({ type: 'scope', scope: 'all' });
    await flush();
    expect(view.scope).toBe('all');
    expect(view.windowState.get('scope')).toBe('all');
    expect(m.claude.list).toHaveBeenLastCalledWith(false, true);
    const rows = web.webview.postMessage.mock.calls.at(-1)[0];
    expect(rows.scope).toBe('all');
    expect(rows.sessions[0].place).toBe('other');
    web.send({ type: 'query', q: 'OTH' });
    expect(view.query).toBe('OTH');
    web.send({ type: 'query' });
    expect(view.query).toBe('');
    expect(rows.sessions.map((r: any) => r.missing)).toEqual([true, false]);
    web.send({ type: 'missing', on: true });
    expect(view.missingOnly).toBe(true);
    web.send({ type: 'missing', on: false });
    expect(view.missingOnly).toBe(false);
    web.send({ type: 'scope', scope: 'all' });
    web.send({ type: 'scope', scope: 'bogus' });
    await flush();
    expect(view.scope).toBe('repo');
    installTools(home.root, { claude: true, codex: true });
    view.redetect();
    expect(web.webview.html).toContain('data-scope="repo"');
  });

  it('drops the rows of the old scope that arrive while the new one is saved', async () => {
    const view = new m.SessionsView(context(home.root));
    const web = fakeView();
    view.view = web;
    view.refreshUsage = jest.fn();
    view.scope = 'all';
    let answer: (rows: unknown[]) => void = () => {};
    m.claude.list = jest.fn(() => new Promise((resolve) => (answer = resolve)));
    const old = view.refresh();
    let saved = () => {};
    view.windowState.update = jest.fn(() => new Promise<void>((resolve) => (saved = resolve)));
    const change = view.setScope('repo');
    answer([session('other', NOW)]);
    await old;
    expect(web.webview.postMessage.mock.calls.filter(([msg]) => msg.type === 'data')).toEqual([]);
    expect(view.cache).toEqual({});
    m.claude.list = jest.fn(async () => []);
    saved();
    await change;
    await flush();
    expect(web.webview.postMessage.mock.calls.at(-1)[0]).toMatchObject({ type: 'data', scope: 'repo', sessions: [] });
  });

  it('trusts the drawn rows only while the panel shows that tab, scope and list', () => {
    const view = new m.SessionsView(context(home.root));
    expect([...view.rows()]).toEqual([]);
    const web = fakeView();
    view.resolveWebviewView(web);
    const drawn = { type: 'rows', kind: 'claude', scope: 'repo', archived: false, keys: ['a'] };
    web.send(drawn);
    expect([...view.rows()]).toEqual(['a']);
    for (const other of [{ kind: 'codex' }, { scope: 'all' }, { archived: true }, { keys: undefined }]) {
      web.send({ ...drawn, ...other });
      expect([...view.rows()]).toEqual([]);
    }
    web.send(drawn);
    view.archived = true;
    expect([...view.rows()]).toEqual([]);
    view.archived = false;
    web.visible = false;
    expect([...view.rows()]).toEqual([]);
    web.visible = true;
    web.changeVisibility();
    expect([...view.rows()]).toEqual([]);
    web.send(drawn);
    expect([...view.rows()]).toEqual(['a']);
    web.dispose();
    view.view = web;
    expect([...view.rows()]).toEqual([]);
  });

  it('leaves hidden sessions out until Show Hidden Sessions, then marks them', async () => {
    m.claude.list = jest.fn(async () => [session('a', NOW), session('b', NOW - 1)]);
    const view = new m.SessionsView(context(home.root, { hidden: ['a'] }));
    view.view = fakeView();
    await view.refresh();
    let rows = view.view.webview.postMessage.mock.calls.at(-1)[0].sessions;
    expect(rows.map((r: any) => r.key)).toEqual(['claude:/x/b.jsonl']);
    view.setShowHidden(true);
    expect(view.view.webview.postMessage).toHaveBeenCalledWith({ type: 'deselect' });
    expect(mock.commands.executeCommand).toHaveBeenCalledWith('setContext', 'agentSession.showingHidden', true);
    await flush();
    rows = view.view.webview.postMessage.mock.calls.at(-1)[0].sessions;
    expect(rows.map((r: any) => [r.key, r.hidden])).toEqual([
      ['claude:/x/a.jsonl', true],
      ['claude:/x/b.jsonl', false],
    ]);
  });

  it('does not refresh while the view is hidden', async () => {
    m.claude.list = jest.fn(async () => [session('a', NOW)]);
    const view = new m.SessionsView(context(home.root));
    view.view = fakeView();
    view.view.visible = false;
    await view.refresh();
    expect(m.claude.list).not.toHaveBeenCalled();
    expect(view.view.webview.postMessage).not.toHaveBeenCalled();
  });

  it('names the folder of each row when several folders are open', async () => {
    const one = path.join(home.root, 'one');
    const two = path.join(home.root, 'two');
    m.claude.list = jest.fn(async () => [session('a', NOW, { folder: one }), session('b', NOW)]);
    const view = new m.SessionsView(context(home.root));
    view.view = fakeView();
    mock.setWorkspaceFolders([one, two]);
    await view.refresh();
    let rows = view.view.webview.postMessage.mock.calls.at(-1)[0].sessions;
    expect(rows[0].place).toBe('one');
    expect(rows[0].tooltip).toContain(`Folder: ${one}`);
    expect(rows[1].place).toBe('');
    mock.setWorkspaceFolders([one]);
    await view.refresh();
    rows = view.view.webview.postMessage.mock.calls.at(-1)[0].sessions;
    expect(rows[0].place).toBe('');
  });

  it('drops a result that arrives after a newer refresh started', async () => {
    let release: (v: unknown) => void = () => {};
    m.claude.list = jest
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
      .mockImplementation(async () => [session('new', NOW)]);
    const view = new m.SessionsView(context(home.root));
    view.view = fakeView();
    const first = view.refresh();
    await view.refresh();
    release([session('old', NOW)]);
    await first;
    const data = view.view.webview.postMessage.mock.calls.filter(([msg]: any[]) => msg.type === 'data');
    expect(data).toHaveLength(1);
    expect(data[0][0].sessions[0].key).toBe('claude:/x/new.jsonl');
    expect(view.cache.claude.map((s: any) => s.id)).toEqual(['new']);
    expect((await view.resolve({ key: 'claude:/x/old.jsonl' })).length).toBe(0);
  });

  it('does nothing without a view or a tab', async () => {
    const view = new m.SessionsView(context(home.root));
    await view.refresh();
    expect(m.claude.list).not.toHaveBeenCalled();
  });
});

describe('tabs', () => {
  it('switches tab, clears the selection, saves and refreshes', async () => {
    const ctx = context(home.root);
    const view = new m.SessionsView(ctx);
    view.view = fakeView();
    view.refresh = jest.fn();
    view.selection = new Set(['a']);
    await view.setTab('codex');
    expect(view.tab).toBe('codex');
    expect(view.selection.size).toBe(0);
    expect(view.view.webview.postMessage).toHaveBeenCalledWith({ type: 'setTab', kind: 'codex' });
    expect(ctx.globalState.data.tab).toBe('codex');
    expect(view.refresh).toHaveBeenCalledTimes(1);
    await view.setTab('codex');
    await view.setTab('nope');
    expect(view.refresh).toHaveBeenCalledTimes(1);
    expect(view.source).toBe(m.codex);
  });

  it('lists archived Codex sessions until the tab changes', async () => {
    const view = new m.SessionsView(context(home.root, { tab: 'codex' }));
    view.view = fakeView();
    expect(mock.commands.executeCommand).toHaveBeenCalledWith('setContext', 'agentSession.archivable', true);
    view.selection = new Set(['codex:a']);
    view.cache = { codex: [] };
    view.showArchived(true);
    expect(view.selection.size).toBe(0);
    expect(view.cache).toEqual({});
    expect(mock.commands.executeCommand).toHaveBeenCalledWith('setContext', 'agentSession.archived', true);
    await view.refresh();
    expect(m.codex.list).toHaveBeenLastCalledWith(true, false);
    expect(view.view.webview.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ archived: true }));
    await view.items('claude');
    expect(m.claude.list).toHaveBeenLastCalledWith(true, false);
    expect(view.view.webview.postMessage).toHaveBeenCalledWith({ type: 'setArchived', archived: true });
    await view.setTab('claude');
    expect(view.archived).toBe(false);
    const archive = m.claude.archive;
    m.claude.archive = undefined;
    view.showArchived(true);
    expect(view.archived).toBe(false);
    m.claude.archive = archive;
    expect(mock.commands.executeCommand).toHaveBeenCalledWith('setContext', 'agentSession.archivable', true);
    expect(mock.commands.executeCommand).toHaveBeenLastCalledWith('setContext', 'agentSession.tab', 'claude');
  });
});

describe('refreshUsage', () => {
  it('asks at most once a minute unless forced', async () => {
    const view = new m.SessionsView(context(home.root));
    await view.refreshUsage('claude');
    await view.refreshUsage('claude');
    expect(m.claude.usage).toHaveBeenCalledTimes(1);
    jest.setSystemTime(NOW + 60 * 1000);
    await view.refreshUsage('claude');
    await view.refreshUsage('claude', true);
    expect(m.claude.usage).toHaveBeenCalledTimes(3);
    expect(m.claude.usage).toHaveBeenLastCalledWith(true);
  });

  it('replaces the previous answer, even when the new one has no limits', async () => {
    const view = new m.SessionsView(context(home.root));
    const web = fakeView();
    view.view = web;
    view.onUsage = jest.fn();
    const good = { limits: [{ label: 'Session (5hr)', percent: 5 }], at: 1 };
    m.claude.usage = jest.fn(async () => good);
    await view.refreshUsage('claude', true);
    expect(view.usage.claude).toEqual(good);
    m.claude.usage = jest.fn(async () => {
      throw new Error('offline');
    });
    await view.refreshUsage('claude', true);
    expect(view.usage.claude).toEqual({ error: 'offline' });
    expect(web.webview.postMessage).toHaveBeenLastCalledWith({
      type: 'usage',
      kind: 'claude',
      usage: view.usage.claude,
    });
    expect(view.onUsage).toHaveBeenLastCalledWith('claude');
  });

  it('keeps only the answer of the latest request when answers arrive out of order', async () => {
    const view = new m.SessionsView(context(home.root));
    let finishSlow: (u: unknown) => void = () => {};
    m.codex.usage = jest
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => (finishSlow = resolve)))
      .mockResolvedValueOnce({ limits: [{ label: 'new', percent: 1 }], at: 2 });
    const slow = view.refreshUsage('codex');
    await view.refreshUsage('codex', true);
    finishSlow({ error: 'timed out' });
    await slow;
    expect(view.usage.codex).toEqual({ limits: [{ label: 'new', percent: 1 }], at: 2 });
  });

  it('stamps limits without a time as fresh, and an error without a time', async () => {
    const view = new m.SessionsView(context(home.root));
    m.claude.usage = jest.fn(async () => ({ error: 'Open Claude Code' }));
    await view.refreshUsage('claude');
    expect(view.usage.claude).toEqual({ error: 'Open Claude Code' });
    m.claude.usage = jest.fn(async () => ({ limits: [{ label: 'x', percent: 1 }] }));
    await view.refreshUsage('claude', true);
    expect(view.usage.claude.at).toBe(NOW);
  });

  it('restarts the Codex app-server only on a recheck, and asks Claude Code for fresh numbers', async () => {
    const view = new m.SessionsView(context(home.root));
    const dispose = jest.spyOn(m.codexClient, 'dispose');
    view.refreshUsage = jest.fn(async () => {});
    view.freshenClaude = jest.fn(async () => true);
    view.refresh = jest.fn(async () => {});
    view.tab = 'codex';
    await view.recheckUsage('codex');
    expect(view.refresh).toHaveBeenCalledTimes(1);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(view.refreshUsage).toHaveBeenLastCalledWith('codex', true);
    await view.recheckUsage('claude');
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(view.refresh).toHaveBeenCalledTimes(1);
    expect(view.freshenClaude).toHaveBeenCalledWith(60 * 1000, true);
    expect(view.refreshUsage).toHaveBeenLastCalledWith('claude', true);
  });

  it('keeps Claude usage fresh only when Claude Code is installed', async () => {
    installTools(home.root, { codex: true });
    const view = new m.SessionsView(context(home.root));
    expect(await view.freshenClaude(60 * 1000)).toBe(false);
    expect(view.storageDir).toBe(path.join(home.root, 'storage'));
  });
});

describe('webview messages', () => {
  it('routes every message type', async () => {
    const ctx = context(home.root);
    const view = new m.SessionsView(ctx);
    const web = fakeView();
    view.refresh = jest.fn();
    view.usage.claude = { limits: [] };
    view.resolveWebviewView(web);
    expect(web.webview.options).toEqual({ enableScripts: true, localResourceRoots: [] });
    expect(web.webview.html).toContain('<!DOCTYPE html>');
    web.send({ type: 'ready' });
    expect(web.webview.postMessage).toHaveBeenCalledWith({ type: 'setTab', kind: 'claude' });
    expect(web.webview.postMessage).toHaveBeenCalledWith({ type: 'usage', kind: 'claude', usage: { limits: [] } });
    expect(view.refresh).toHaveBeenCalledTimes(1);
    web.send({ type: 'select', keys: ['claude:/x/a.jsonl', 'claude:/x/b.jsonl'] });
    expect([...view.selection]).toEqual(['claude:/x/a.jsonl', 'claude:/x/b.jsonl']);
    web.send({ type: 'cmd', cmd: 'pin', key: 'claude:/x/a.jsonl', single: true });
    expect(mock.commands.executeCommand).toHaveBeenCalledWith('agentSession.pin', {
      key: 'claude:/x/a.jsonl',
      single: true,
    });
    const before = mock.commands.executeCommand.mock.calls.length;
    web.send({ type: 'cmd', cmd: 'deleteAllUnlocked', key: 'claude:/x/a.jsonl' });
    web.send({ type: 'install', kind: 'toString' });
    expect(mock.commands.executeCommand.mock.calls.length).toBe(before);
    web.send({ type: 'install', kind: 'codex' });
    expect(mock.commands.executeCommand).toHaveBeenLastCalledWith('extension.open', 'openai.chatgpt');
    mock.extensions.getExtension.mockReturnValue({});
    m.claude.list = jest.fn(async () => [session('a', 1)]);
    web.send({ type: 'open', key: 'claude:/x/a.jsonl' });
    await flush();
    expect(mock.commands.executeCommand).toHaveBeenCalledWith(
      'claude-vscode.editor.open',
      'a',
      undefined,
      undefined,
      undefined,
      undefined,
      { programmatic: 'honor-preferred-location' },
    );
    web.send({ type: 'new' });
    await flush();
    expect(mock.commands.executeCommand).toHaveBeenLastCalledWith(
      'claude-vscode.editor.open',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { programmatic: 'honor-preferred-location' },
    );
    web.send({ type: 'manage' });
    expect(mock.env.openExternal.mock.calls.at(-1)[0].fsPath).toBe('https://claude.ai/settings/usage');
    web.send({ type: 'tab', kind: 'codex' });
    await flush();
    expect(view.tab).toBe('codex');
  });

  it('reports a failed new session', async () => {
    const view = new m.SessionsView(context(home.root));
    const web = fakeView();
    view.resolveWebviewView(web);
    mock.extensions.getExtension.mockReturnValue({});
    mock.commands.executeCommand.mockRejectedValueOnce(new Error('no editor'));
    web.send({ type: 'new' });
    await flush();
    expect(mock.window.showErrorMessage).toHaveBeenCalledWith('Agent Session: no editor');
    view.target = jest.fn(async () => {
      throw new Error('list failed');
    });
    web.send({ type: 'open', key: 'claude:/x/a.jsonl' });
    await flush();
    expect(mock.window.showErrorMessage).toHaveBeenLastCalledWith('Agent Session: list failed');
    view.setTab = jest.fn(async () => {
      throw new Error('tab failed');
    });
    web.send({ type: 'tab', kind: 'codex' });
    await flush();
    expect(mock.window.showErrorMessage).toHaveBeenLastCalledWith('Agent Session: tab failed');
    view.setScope = jest.fn(async () => {
      throw new Error('scope failed');
    });
    web.send({ type: 'scope', scope: 'all' });
    await flush();
    expect(mock.window.showErrorMessage).toHaveBeenLastCalledWith('Agent Session: scope failed');
  });

  it('refreshes on becoming visible, not on a timer, until disposed', () => {
    const view = new m.SessionsView(context(home.root));
    const web = fakeView();
    view.resolveWebviewView(web);
    view.refresh = jest.fn();
    jest.advanceTimersByTime(5 * 60 * 1000);
    expect(view.refresh).not.toHaveBeenCalled();
    web.visible = false;
    web.changeVisibility();
    expect(view.refresh).not.toHaveBeenCalled();
    web.visible = true;
    web.changeVisibility();
    expect(view.refresh).toHaveBeenCalledTimes(1);
    web.dispose();
    expect(view.view).toBeUndefined();
  });
});
