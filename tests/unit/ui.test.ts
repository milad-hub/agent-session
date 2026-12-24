import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { tempHome } from '../fixtures/env';
import { load } from '../fixtures/impl';
import { context, fakeView, flush, installTools, session } from '../fixtures/view';

const mock = vscode as unknown as typeof import('../fixtures/mocks/vscode');
const home = tempHome();
const m = load();
const NOW = Date.parse('2026-06-15T12:00:00Z');

function initialTab(html: string) {
  const key = /let tab = document\.body\.dataset\.(\w+);/.exec(html)?.[1];
  return key && new RegExp(`<body data-${key}="([a-z]+)"`).exec(html)?.[1];
}
const nonces = (html: string) =>
  [...html.matchAll(/nonce-([A-Za-z0-9+/=]+)'|nonce="([A-Za-z0-9+/=]+)"/g)].map((x) => x[1] ?? x[2]);

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: NOW, doNotFake: ['setImmediate'] });
});

afterEach(() => jest.useRealTimers());

describe('webview html', () => {
  it('shows the install page when no tool is installed', () => {
    const html = m.html(undefined, []);
    expect(html).toContain('Pick a coding agent');
    expect(html.match(/<svg viewBox="0 0 24 24"/g)).toHaveLength(2);
    expect(html).toContain('<button type="button" data-kind="claude">Install Claude Code</button>');
    expect(html).toContain('<button type="button" data-kind="codex">Install Codex</button>');
    expect(html).toContain("default-src 'none'; style-src 'nonce-");
    expect(new Set(nonces(html)).size).toBe(1);
    expect(html).not.toContain('{{');
  });

  it('uses one fresh nonce per render for the CSP, style and script', () => {
    const a = m.html('claude', ['claude', 'codex']);
    const b = m.html('claude', ['claude', 'codex']);
    expect(a).toMatch(/content="default-src 'none'; style-src 'nonce-[^']+'; script-src 'nonce-[^']+';"/);
    expect(new Set(nonces(a)).size).toBe(1);
    expect(nonces(a)).toHaveLength(4);
    expect(nonces(a)[0]).not.toBe(nonces(b)[0]);
  });

  it('renders one tab button per tool, hidden with a single tool, and the saved tab', () => {
    const both = m.html('codex', ['claude', 'codex']);
    expect(both).toContain(
      '<div class="tabs"><button data-kind="claude" aria-pressed="false">Claude Code</button><button data-kind="codex" aria-pressed="true">Codex</button></div>',
    );
    expect(initialTab(both)).toBe('codex');
    const one = m.html('codex', ['codex']);
    expect(one).toContain(
      '<div class="tabs" hidden><button data-kind="codex" aria-pressed="true">Codex</button></div>',
    );
    expect(initialTab(one)).toBe('codex');
  });

  it('keeps the panel structure', () => {
    const html = m.html('claude', ['claude']);
    for (const part of [
      'aria-controls="usage-body" title="Collapse">',
      'Account and usage</button><div id="usage-body"></div></div>',
      'New session</button>',
      '<input id="search" type="text" placeholder="Search sessions" spellcheck="false">',
      '<div id="list" tabindex="0"></div>',
      "vscode.postMessage({ type: 'ready' });",
      'title.textContent = s.title;',
    ]) {
      expect(html).toContain(part);
    }
  });
});

describe('status bar', () => {
  const resetLabel = (ms: number) =>
    new Date(ms).toLocaleString('en-GB', { weekday: 'short', hour: 'numeric', minute: '2-digit' });

  it('builds the tooltip', () => {
    const resetsAt = NOW + 3 * 3600 * 1000;
    const md = m.usageTooltip('claude', {
      plan: 'max',
      limits: [
        { label: 'Session (5hr)', percent: 42, resetsAt },
        { label: 'Weekly (7 day)', percent: 3, resetsAt: null },
      ],
      extra: ['Weekly opus: 40%'],
      email: 'me@example.com',
      at: NOW - 2 * 60 * 1000,
    });
    expect(md.supportThemeIcons).toBe(true);
    expect(md.value).toBe(
      `**Claude Code** · max\n\nSession (5hr): **42%** used · resets in **03:00** (${resetLabel(resetsAt)})\n\n` +
        'Weekly (7 day): **3%** used\n\nWeekly opus: 40%\n\nme@example.com\n\nUpdated 2m ago · click to open sessions',
    );
  });

  it('asks to retry on an error or without limits', () => {
    expect(m.usageTooltip('codex', { error: 'offline', at: NOW }).value).toBe(
      '**Codex**\n\n$(warning) offline\n\nUpdated just now · **Click to retry**',
    );
    expect(m.usageTooltip('codex', {}).value).toBe('**Codex**\n\n**Click to retry**');
    expect(
      m.usageTooltip('claude', { stale: true, note: 'As of 17h ago. Run /usage', limits: [{ label: 'x', percent: 1 }] })
        .value,
    ).toBe('**Claude Code**\n\nx: **1%** used\n\n$(history) As of 17h ago. Run /usage\n\nclick to open sessions');
    expect(m.usageTooltip('claude', { error: 'Run /usage in Claude Code to load usage.' }).value).toBe(
      '**Claude Code**\n\n$(warning) Run /usage in Claude Code to load usage.\n\n**Click to recheck local usage**',
    );
  });

  it('creates one item per tool, paints, retries and polls every minute', async () => {
    const provider = {
      kinds: ['claude', 'codex'],
      usage: {} as Record<string, any>,
      refreshUsage: jest.fn(async () => {}),
      recheckUsage: jest.fn(async () => {}),
      freshenClaude: jest.fn(async () => false),
    } as any;
    const disposables = m.usageStatusBar(provider);
    expect(mock.window.createStatusBarItem).toHaveBeenNthCalledWith(1, 'agentSession.usage.claude', 2, 102);
    expect(mock.window.createStatusBarItem).toHaveBeenNthCalledWith(2, 'agentSession.usage.codex', 2, 101);
    const [claudeItem, codexItem] = mock.window.createStatusBarItem.mock.results.map((r) => r.value);
    expect(claudeItem).toMatchObject({
      name: 'Claude Code usage',
      color: '#FF8A00',
      command: { command: 'agentSession.showUsage', title: 'Show usage', arguments: ['claude'] },
    });
    expect(codexItem.color).toBe('#33B5FF');
    expect(provider.refreshUsage.mock.calls).toEqual([['claude'], ['codex']]);
    expect(provider.freshenClaude).toHaveBeenCalledWith(60 * 60 * 1000);

    provider.onUsage('claude');
    expect(claudeItem.hide).toHaveBeenCalled();
    provider.usage.claude = {
      limits: [
        { label: 'Weekly (7 day)', percent: 10 },
        { label: 'Session (5hr)', percent: 51 },
      ],
    };
    provider.onUsage('claude');
    expect(claudeItem.text).toBe('$(agent-bar-26)51%');
    provider.usage.claude.stale = true;
    provider.onUsage('claude');
    expect(claudeItem.text).toBe('$(agent-bar-26)51% $(history)');
    expect(claudeItem.color).toEqual(new mock.ThemeColor('disabledForeground'));
    expect(claudeItem.show).toHaveBeenCalled();
    provider.usage.claude = { at: Date.now() - 16 * 60 * 1000, limits: [{ label: 'Session (5hr)', percent: 95 }] };
    provider.onUsage('claude');
    expect(claudeItem.text).toBe('$(agent-bar-48)95% $(history)');
    expect(claudeItem.backgroundColor).toBeUndefined();
    provider.usage.claude = {
      at: Date.now(),
      limits: [{ label: 'Session (5hr)', percent: 95, resetsAt: Date.now() - 1 }],
    };
    provider.onUsage('claude');
    expect(claudeItem.text).toBe('$(agent-bar-0)reset');
    expect(claudeItem.color).toBe('#FF8A00');
    expect(claudeItem.tooltip.value).toContain('Session (5hr): reset, not measured since');
    provider.usage.codex = { limits: [{ label: '2h window', percent: 7 }] };
    provider.onUsage('codex');
    expect(codexItem.text).toBe('$(agent-bar-4)7%');
    expect(codexItem.color).toBe('#33B5FF');
    provider.usage.codex = { limits: [{ label: '2h window', percent: 100 }] };
    provider.onUsage('codex');
    expect(codexItem.color).toBe('#33B5FF');
    provider.usage.codex = { error: 'x' };
    provider.onUsage('codex');
    expect(codexItem.text).toBe('$(agent-bar-0)$(warning)');
    provider.onUsage('other');

    const retry = provider.retryUsage('claude');
    expect(claudeItem.text).toBe('$(agent-bar-0)$(sync~spin)');
    await retry;
    expect(provider.recheckUsage).toHaveBeenLastCalledWith('claude');
    await provider.retryUsage('other');

    provider.refreshUsage.mockClear();
    jest.advanceTimersByTime(60 * 1000);
    expect(provider.refreshUsage.mock.calls).toEqual([['claude'], ['codex']]);
    expect(provider.freshenClaude).toHaveBeenCalledTimes(2);
    expect(disposables).toHaveLength(3);
    disposables[2].dispose();
    jest.advanceTimersByTime(5 * 60 * 1000);
    expect(provider.refreshUsage).toHaveBeenCalledTimes(2);
  });
});

describe('status bar over time', () => {
  it('repaints every minute, so old numbers get their clock without a new answer', () => {
    const provider = {
      kinds: ['claude'],
      usage: { claude: { at: Date.now(), limits: [{ label: 'Session (5hr)', percent: 50 }] } },
      refreshUsage: jest.fn(),
      freshenClaude: jest.fn(),
    } as any;
    const disposables = m.usageStatusBar(provider);
    const item = mock.window.createStatusBarItem.mock.results[0].value;
    jest.advanceTimersByTime(60 * 1000);
    expect(item.text).toBe('$(agent-bar-25)50%');
    jest.advanceTimersByTime(15 * 60 * 1000);
    expect(item.text).toBe('$(agent-bar-25)50% $(history)');
    disposables.at(-1).dispose();
  });
});

describe('activate', () => {
  function start(tools: { claude?: boolean; codex?: boolean }, state?: Record<string, unknown>) {
    installTools(home.root, tools);
    m.claude.usage = jest.fn(async () => ({ limits: [{ label: 'Session (5hr)', percent: 1 }] }));
    m.codex.usage = jest.fn(async () => ({ error: 'no codex' }));
    m.claude.list = jest.fn(async () => [session('a', NOW), session('b', NOW - 1)]);
    const ctx = context(home.root, state);
    m.activate(ctx);
    const provider = mock.window.registerWebviewViewProvider.mock.calls[0][1] as any;
    const command = (id: string) => mock.commands.registerCommand.mock.calls.find(([name]) => name === id)![1];
    return { ctx, provider, command };
  }

  it('remembers the first version that ran', () => {
    expect(start({ claude: true }).ctx.globalState.get('firstVersion')).toBe('9.9.9');
  });

  it('keeps the first version after an update', () => {
    expect(start({ claude: true }, { firstVersion: '1.0.3' }).ctx.globalState.get('firstVersion')).toBe('1.0.3');
  });

  it('registers the view, the commands and the watchers', () => {
    const { ctx } = start({ claude: true, codex: true });
    expect(mock.window.registerWebviewViewProvider.mock.calls[0][0]).toBe('agentSession.sessions');
    expect(mock.commands.registerCommand.mock.calls.map(([id]) => id)).toEqual([
      'agentSession.refresh',
      'agentSession.showUsage',
      'agentSession.open',
      'agentSession.rename',
      'agentSession.pin',
      'agentSession.unpin',
      'agentSession.lock',
      'agentSession.unlock',
      'agentSession.hide',
      'agentSession.unhide',
      'agentSession.deleteAllUnlocked',
      'agentSession.deleteOlderThan',
      'agentSession.delete',
      'agentSession.archive',
      'agentSession.unarchive',
      'agentSession.showArchived',
      'agentSession.showActive',
      'agentSession.showHidden',
      'agentSession.hideHidden',
      'agentSession.export',
      'agentSession.import',
      'agentSession.exportClaude',
      'agentSession.importClaude',
      'agentSession.exportCodex',
      'agentSession.importCodex',
      'agentSession.openRecent',
      'agentSession.resumeInTerminal',
      'agentSession.continueInCodex',
      'agentSession.continueInClaude',
      'agentSession.copyResumeCommand',
      'agentSession.diagnostics',
      'agentSession.revealFile',
      'agentSession.copyId',
    ]);
    const patterns = mock.workspace.createFileSystemWatcher.mock.calls.map(([p]: any[]) => [p.base.fsPath, p.pattern]);
    expect(patterns).toEqual([
      [m.projectsDir, '*/*.jsonl'],
      [m.codexSessionsDir, '**/*.jsonl'],
      [path.dirname(m.claudeAccountFile), path.basename(m.claudeAccountFile)],
    ]);
    expect(ctx.subscriptions).toHaveLength(2 + 2 + 3 + 1 + 1 + 1 + 1 + 33);
  });

  it('registers exactly the commands of package.json, and sets every key its menus ask for', () => {
    const { contributes } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    const { provider } = start({ claude: true, codex: true });
    provider.setShowHidden(true);
    const declared = contributes.commands.map((c: any) => c.command).sort();
    const registered = mock.commands.registerCommand.mock.calls.map(([id]) => id);
    expect(registered.filter((id) => id !== 'agentSession.showUsage').sort()).toEqual(declared);
    const entries: any[] = Object.values(contributes.menus).flat();
    expect(entries.map((e) => e.command).filter((id) => !declared.includes(id))).toEqual([]);
    const set = mock.commands.executeCommand.mock.calls.filter(([id]) => id === 'setContext').map(([, key]) => key);
    const views = Object.values<any[]>(contributes.views)
      .flat()
      .map((v) => v.id);
    const asked = entries.flatMap((e) => (e.when ?? '').match(/agentSession\.\w+/g) ?? []);
    expect(asked.filter((key) => !set.includes(key) && !views.includes(key))).toEqual([]);
    const hidden = contributes.menus.commandPalette.filter((e: any) => e.when === 'false').map((e: any) => e.command);
    const shown = contributes.commands.filter((c: any) => !hidden.includes(c.command));
    expect(shown.filter((c: any) => c.category !== 'Agent Session')).toEqual([]);
  });

  it('switches the tab when a status bar item with numbers is clicked', async () => {
    const { provider, command } = start({ claude: true, codex: true });
    provider.usage.codex = { limits: [{ label: 'Session (5hr)', percent: 1 }] };
    await command('agentSession.showUsage')('codex');
    expect(provider.tab).toBe('codex');
  });

  it('relists when workspace folders change', () => {
    const { provider } = start({ claude: true });
    provider.refresh = jest.fn();
    provider.cache = { claude: [] };
    mock.workspace.onDidChangeWorkspaceFolders.mock.calls[0][0]();
    expect(provider.cache).toEqual({});
    expect(provider.refresh).toHaveBeenCalled();
  });

  it('scans Claude project folders once per burst of file changes', () => {
    const workspace = path.join(home.root, 'repo');
    mock.setWorkspaceFolders([workspace]);
    const own = path.join(m.projectsDir, m.encodeProject(workspace));
    fs.mkdirSync(own, { recursive: true });
    const { provider } = start({ claude: true });
    provider.refresh = jest.fn();
    const changed = mock.workspace.createFileSystemWatcher.mock.results[0].value.onDidChange.mock.calls[0][0];
    changed(vscode.Uri.file(path.join(m.projectsDir, 'other', 'x.jsonl')));
    for (let i = 0; i < 5; i++) changed(vscode.Uri.file(path.join(own, `${i}.jsonl`)));
    jest.advanceTimersByTime(1499);
    expect(provider.refresh).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(provider.refresh).toHaveBeenCalledTimes(1);
    const other = vscode.Uri.file(path.join(m.projectsDir, 'other', 'x.jsonl'));
    changed(vscode.Uri.file(path.join(own, 'a.jsonl')));
    for (let i = 0; i < 6; i++) {
      jest.advanceTimersByTime(1000);
      changed(other);
    }
    expect(provider.refresh).toHaveBeenCalledTimes(2);
  });

  it('offers the archive once the first tool is installed', () => {
    start({});
    installTools(home.root, { claude: true });
    mock.extensions.onDidChange.mock.calls.at(-1)[0]();
    const set = mock.commands.executeCommand.mock.calls.filter(([, key]) => key === 'agentSession.archivable');
    expect(set.map(([, , on]) => on)).toEqual([false, true]);
  });

  it('detects a tool installed after activation without a reload', () => {
    const { provider } = start({ claude: true });
    provider.refreshUsage = jest.fn();
    const web = fakeView();
    provider.view = web;
    const changed = mock.extensions.onDidChange.mock.calls.at(-1)[0];
    changed();
    expect(provider.refreshUsage).not.toHaveBeenCalled();
    installTools(home.root, { claude: true, codex: true });
    changed();
    expect(provider.kinds).toEqual(['claude', 'codex']);
    expect(web.webview.html).toContain('codex');
    expect(provider.refreshUsage).toHaveBeenCalledWith('codex', true);
    installTools(home.root, { codex: true });
    provider.view = undefined;
    provider.tab = 'claude';
    changed();
    expect(provider.kinds).toEqual(['codex']);
    expect(provider.tab).toBe('codex');
  });

  it('refreshes the list 1.5 s after the last file change', () => {
    const { provider } = start({ claude: true });
    provider.refresh = jest.fn();
    const watcher = mock.workspace.createFileSystemWatcher.mock.results[1].value;
    const later = watcher.onDidChange.mock.calls[0][0];
    expect(watcher.onDidCreate.mock.calls[0][0]).toBe(later);
    expect(watcher.onDidDelete.mock.calls[0][0]).toBe(later);
    later();
    jest.advanceTimersByTime(1000);
    later();
    jest.advanceTimersByTime(1499);
    expect(provider.refresh).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(provider.refresh).toHaveBeenCalledTimes(1);
  });

  it('refreshes for Claude files only of the open folders', () => {
    const workspace = path.join(home.root, 'repo');
    mock.setWorkspaceFolders([workspace]);
    const own = path.join(m.projectsDir, m.encodeProject(workspace));
    const other = path.join(m.projectsDir, m.encodeProject(path.join(home.root, 'other')));
    fs.mkdirSync(own, { recursive: true });
    fs.mkdirSync(other, { recursive: true });
    const { provider } = start({ claude: true });
    provider.refresh = jest.fn();
    const watcher = mock.workspace.createFileSystemWatcher.mock.results[0].value;
    const changed = watcher.onDidDelete.mock.calls[0][0];
    changed(vscode.Uri.file(path.join(other, 'a.jsonl')));
    jest.advanceTimersByTime(1500);
    expect(provider.refresh).not.toHaveBeenCalled();
    changed(vscode.Uri.file(path.join(own, 'a.jsonl')));
    jest.advanceTimersByTime(1500);
    expect(provider.refresh).toHaveBeenCalledTimes(1);
  });

  it('re-reads Claude usage 1 s after Claude Code writes its account file, in every window', () => {
    const { provider } = start({ claude: true });
    provider.refreshUsage = jest.fn();
    const watcher = mock.workspace.createFileSystemWatcher.mock.results[2].value;
    const later = watcher.onDidChange.mock.calls[0][0];
    expect(watcher.onDidCreate.mock.calls[0][0]).toBe(later);
    later();
    later();
    jest.advanceTimersByTime(999);
    expect(provider.refreshUsage).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(provider.refreshUsage).toHaveBeenCalledTimes(1);
    expect(provider.refreshUsage).toHaveBeenCalledWith('claude', true);
  });

  it('asks Claude Code for fresh usage while Claude sessions change, once the numbers are a minute old', () => {
    const { provider } = start({ claude: true });
    provider.freshenClaude = jest.fn();
    fs.writeFileSync(
      m.claudeAccountFile,
      JSON.stringify({
        oauthAccount: { accountUuid: 'a' },
        cachedUsageUtilization: { accountUuid: 'a', fetchedAtMs: NOW - 20 * 1000 },
      }),
    );
    const watcher = mock.workspace.createFileSystemWatcher.mock.results[0].value;
    const active = watcher.onDidChange.mock.calls[1][0];
    expect(watcher.onDidCreate.mock.calls[1][0]).toBe(active);
    expect(watcher.onDidDelete).toHaveBeenCalledTimes(1);
    active();
    jest.advanceTimersByTime(39 * 1000);
    active();
    jest.advanceTimersByTime(999);
    expect(provider.freshenClaude).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(provider.freshenClaude).toHaveBeenCalledWith(60 * 1000);
    active();
    jest.advanceTimersByTime(5000);
    expect(provider.freshenClaude).toHaveBeenCalledTimes(2);
  });

  it('re-reads Codex usage 3 s after each Codex session file stops changing', () => {
    const { provider } = start({ claude: true, codex: true });
    provider.refreshUsage = jest.fn();
    const watcher = mock.workspace.createFileSystemWatcher.mock.results[1].value;
    const active = watcher.onDidChange.mock.calls[1][0];
    expect(watcher.onDidCreate.mock.calls[1][0]).toBe(active);
    const a = { fsPath: 'a.jsonl' };
    const b = { fsPath: 'b.jsonl' };
    active(a);
    jest.advanceTimersByTime(2000);
    active(a);
    active(b);
    jest.advanceTimersByTime(2999);
    expect(provider.refreshUsage).not.toHaveBeenCalled();
    active(b);
    jest.advanceTimersByTime(1);
    expect(provider.refreshUsage).toHaveBeenCalledTimes(1);
    expect(provider.refreshUsage).toHaveBeenCalledWith('codex', true);
    jest.advanceTimersByTime(2999);
    expect(provider.refreshUsage).toHaveBeenCalledTimes(2);
    provider.kinds = ['claude'];
    active(a);
    jest.advanceTimersByTime(3000);
    expect(provider.refreshUsage).toHaveBeenCalledTimes(2);
  });

  it('drops pending usage checks with the subscriptions', () => {
    const { ctx, provider } = start({ claude: true, codex: true });
    provider.freshenClaude = jest.fn();
    provider.refreshUsage = jest.fn();
    const [claude, codex, account] = mock.workspace.createFileSystemWatcher.mock.results.map((r) => r.value);
    claude.onDidChange.mock.calls[1][0]();
    codex.onDidChange.mock.calls[1][0]({ fsPath: 'a.jsonl' });
    account.onDidChange.mock.calls[0][0]();
    ctx.subscriptions.forEach((s) => s.dispose());
    jest.advanceTimersByTime(2 * 60 * 1000);
    expect(provider.freshenClaude).not.toHaveBeenCalled();
    expect(provider.refreshUsage).not.toHaveBeenCalled();
  });

  it('runs the commands against the provider', async () => {
    const { provider, command } = start({ claude: true, codex: true });
    provider.refresh = jest.fn();
    provider.freshenClaude = jest.fn();
    provider.usageAt = { claude: NOW };
    command('agentSession.refresh')();
    expect(provider.usageAt).toEqual({});
    expect(provider.refresh).toHaveBeenCalled();
    expect(provider.freshenClaude).toHaveBeenCalledWith(60 * 1000, true);

    await command('agentSession.pin')({ key: 'claude:/x/a.jsonl' });
    await command('agentSession.lock')({ key: 'claude:/x/b.jsonl' });
    expect(provider.state.data).toMatchObject({ pinned: ['a'], locked: ['b'] });
    await command('agentSession.unpin')({ key: 'claude:/x/a.jsonl' });
    await command('agentSession.unlock')({ key: 'claude:/x/b.jsonl' });
    expect(provider.state.data).toMatchObject({ pinned: [], locked: [] });

    await command('agentSession.open')({ key: 'claude:/x/b.jsonl' });
    await flush();
    expect(mock.commands.executeCommand).toHaveBeenCalledWith(
      'claude-vscode.editor.open',
      'b',
      undefined,
      undefined,
      undefined,
      undefined,
      { programmatic: 'honor-preferred-location' },
    );
    mock.commands.executeCommand.mockClear();
    await command('agentSession.open')({ key: 'claude:/x/none.jsonl' });
    expect(mock.commands.executeCommand).not.toHaveBeenCalled();
    mock.commands.executeCommand.mockRejectedValueOnce(new Error('editor gone'));
    await command('agentSession.open')({ key: 'claude:/x/a.jsonl' });
    await flush();
    expect(mock.window.showErrorMessage).toHaveBeenCalledWith('Agent Session: editor gone');

    await command('agentSession.rename')({ key: 'claude:/x/a.jsonl' });
    expect(mock.window.showInputBox).toHaveBeenCalledWith(expect.objectContaining({ prompt: 'New session name' }));
    const rename = jest.spyOn(m.claude, 'rename').mockResolvedValue(undefined);
    mock.window.showInputBox.mockResolvedValueOnce('Renamed');
    await command('agentSession.rename')({ key: 'claude:/x/a.jsonl' });
    expect(rename).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), 'Renamed');
    expect(mock.window.showWarningMessage).toHaveBeenLastCalledWith(expect.stringMatching(/^Renamed\. .*\/rename/));
    rename.mockRestore();
    mock.window.showWarningMessage.mockResolvedValue(undefined);
    await command('agentSession.delete')({ key: 'claude:/x/a.jsonl' });
    expect(mock.window.showWarningMessage).toHaveBeenLastCalledWith(
      'Delete "Title a"? This cannot be undone.',
      { modal: true, detail: '"Title a"' },
      'Delete',
    );
    await command('agentSession.deleteAllUnlocked')();
    expect(mock.window.showInformationMessage).toHaveBeenLastCalledWith(
      expect.stringMatching(
        /^No Claude Code sessions were deleted\. Kept \d+ modified in the last 10 minutes or with no known time\.$/,
      ),
    );
    await command('agentSession.deleteOlderThan')();
    expect(mock.window.showQuickPick).toHaveBeenCalled();
    command('agentSession.showArchived')();
    expect(provider.archived).toBe(true);
    command('agentSession.showActive')();
    expect(provider.archived).toBe(false);
    mock.window.showQuickPick.mockResolvedValueOnce(undefined);
    await command('agentSession.openRecent')();
    await command('agentSession.continueInCodex')();
    await command('agentSession.continueInClaude')({ key: 'claude:/x/a.jsonl' });
    await command('agentSession.diagnostics')();
    expect(mock.env.clipboard.writeText).toHaveBeenLastCalledWith(expect.stringContaining('Agent Session: 9.9.9'));
    command('agentSession.showHidden')();
    expect(provider.showHidden).toBe(true);
    command('agentSession.hideHidden')();
    expect(provider.showHidden).toBe(false);
    await command('agentSession.unarchive')({ key: 'claude:/x/a.jsonl' });
    await command('agentSession.archive')({ key: 'claude:/x/a.jsonl' });
    expect(mock.window.showInformationMessage).not.toHaveBeenCalledWith(
      expect.stringMatching(/^Archived/),
      'Unarchive',
    );
    await command('agentSession.export')({ key: 'claude:/x/a.jsonl' });
    expect(mock.window.showOpenDialog).toHaveBeenLastCalledWith(expect.objectContaining({ openLabel: 'Export here' }));
    await command('agentSession.import')();
    expect(mock.window.showOpenDialog).toHaveBeenLastCalledWith(
      expect.objectContaining({ openLabel: 'Import into Claude Code' }),
    );
    for (const tool of ['Claude', 'Codex']) {
      await command(`agentSession.export${tool}`)({ key: 'claude:/x/a.jsonl' });
      expect(mock.window.showOpenDialog).toHaveBeenLastCalledWith(
        expect.objectContaining({ openLabel: 'Export here' }),
      );
      await command(`agentSession.import${tool}`)();
      expect(mock.window.showOpenDialog).toHaveBeenLastCalledWith(
        expect.objectContaining({ title: 'Import Claude Code sessions' }),
      );
    }
    await command('agentSession.copyId')({ key: 'claude:/x/a.jsonl' });
    expect(mock.env.clipboard.writeText).toHaveBeenLastCalledWith('a');
    mock.env.clipboard.writeText.mockClear();
    await command('agentSession.copyId')({ key: 'claude:/missing.jsonl' });
    expect(mock.env.clipboard.writeText).not.toHaveBeenCalled();
    await command('agentSession.copyResumeCommand')({ key: 'claude:/x/a.jsonl' });
    expect(mock.window.showErrorMessage).toHaveBeenLastCalledWith('Agent Session: Unexpected session id: a');
    m.claude.list = jest.fn(async () => [session('a', NOW, { id: '0b9c2f3e-1111-4222-8333-944455556666' })]);
    await provider.items();
    await command('agentSession.copyResumeCommand')({ key: 'claude:/x/a.jsonl' });
    expect(mock.env.clipboard.writeText).toHaveBeenLastCalledWith(
      'claude --resume 0b9c2f3e-1111-4222-8333-944455556666',
    );
    await command('agentSession.copyResumeCommand')({ key: 'claude:/missing.jsonl' });
    await command('agentSession.revealFile')({ key: 'claude:/x/a.jsonl' });
    expect(mock.commands.executeCommand).toHaveBeenLastCalledWith(
      'revealFileInOS',
      expect.objectContaining({ fsPath: expect.stringContaining('a.jsonl') }),
    );
    await command('agentSession.revealFile')({ key: 'claude:/missing.jsonl' });
    m.claude.open = jest.fn();
    await command('agentSession.resumeInTerminal')({ key: 'claude:/x/a.jsonl' });
    expect(m.claude.open).toHaveBeenLastCalledWith(expect.objectContaining({ key: 'claude:/x/a.jsonl' }), true);
    await command('agentSession.resumeInTerminal')({ key: 'claude:/missing.jsonl' });
    expect(m.claude.open).toHaveBeenCalledTimes(1);
  });

  it('shows usage: retries without numbers, else focuses the tool tab', async () => {
    const { provider, command } = start({ claude: true, codex: true });
    provider.view = fakeView();
    provider.refresh = jest.fn();
    await flush();
    const retry = jest.spyOn(provider, 'retryUsage');
    await command('agentSession.showUsage')('other');
    expect(retry).not.toHaveBeenCalled();
    await command('agentSession.showUsage')('codex');
    expect(retry).toHaveBeenCalledWith('codex');
    await command('agentSession.showUsage')('claude');
    expect(mock.commands.executeCommand).toHaveBeenCalledWith('agentSession.sessions.focus');
    expect(provider.tab).toBe('claude');
  });

  it('disposes the Codex client on deactivate and with the subscriptions', () => {
    const { ctx } = start({ claude: true });
    const dispose = jest.spyOn(m.codexClient, 'dispose');
    m.deactivate();
    expect(dispose).toHaveBeenCalledTimes(1);
    ctx.subscriptions.forEach((s) => s.dispose());
    expect(dispose).toHaveBeenCalledTimes(2);
  });
});

describe('usage pace', () => {
  it('compares the share used with the share of the window gone', () => {
    jest.useFakeTimers({ now: NOW });
    const hour = 3600 * 1000;
    const at = (percent: number, left: number) => ({ label: 'x', percent, resetsAt: NOW + left, windowMs: 5 * hour });
    expect(m.pace(at(60, 2 * hour))).toBe(', 60% of the window gone: on pace');
    expect(m.pace(at(90, 2 * hour))).toBe(', 60% of the window gone: ahead of pace');
    expect(m.pace(at(10, 2 * hour))).toBe(', 60% of the window gone: under pace');
    expect(m.pace(at(10, 10 * hour))).toBe(', 0% of the window gone: ahead of pace');
    expect(m.pace({ label: 'x', percent: 1, resetsAt: NOW - 1, windowMs: hour })).toBe('');
    expect(m.pace({ label: 'x', percent: 1, resetsAt: null, windowMs: hour })).toBe('');
    expect(m.pace({ label: 'x', percent: 1, resetsAt: NOW + 1 })).toBe('');
    jest.useRealTimers();
  });
});
