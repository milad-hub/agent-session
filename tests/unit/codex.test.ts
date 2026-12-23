import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { NO_CWD, onlyOnPath, tempHome, uuid } from '../fixtures/env';
import { load } from '../fixtures/impl';

const mock = vscode as unknown as typeof import('../fixtures/mocks/vscode');
const home = tempHome();
const childProcess: typeof import('child_process') = jest.requireActual('child_process');
const realSpawn = childProcess.spawn;
const spawnSpy = jest.spyOn(childProcess, 'spawn').mockImplementation(((command: string, ...rest: unknown[]) => {
  const args = Array.isArray(rest[0]) ? (rest.shift() as string[]) : [];
  const options = { ...(rest[0] as object), env: { ...process.env } };
  return realSpawn(command, args, options);
}) as typeof childProcess.spawn);
const m = load();
const workspace = path.join(home.root, 'Repo');
const originalPath = process.env.PATH ?? process.env.Path;

function setPath(value: string | undefined): void {
  for (const key of Object.keys(process.env)) if (key.toUpperCase() === 'PATH') delete process.env[key];
  if (value !== undefined) process.env.PATH = value;
}
const win = process.platform === 'win32';

function shimDir(): string {
  const dir = fs.mkdtempSync(path.join(home.root, 'bin-'));
  const script = path.join(__dirname, '..', 'fixtures', 'fake-codex.js');
  if (win) {
    fs.writeFileSync(path.join(dir, 'codex.cmd'), `@"${process.execPath}" "${script}" %*\r\n`);
  } else {
    fs.writeFileSync(path.join(dir, 'codex'), `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`, {
      mode: 0o755,
    });
  }
  return dir;
}

beforeEach(() => {
  jest.clearAllMocks();
  mock.setWorkspaceFolders([workspace]);
  setPath(originalPath);
});

afterAll(() => {
  setPath(originalPath);
  m.codexClient.dispose();
});

describe('codex source', () => {
  const realCall = m.codexClient.call;
  afterEach(() => {
    m.codexClient.call = realCall;
  });

  it('pages through thread/list and keeps threads of the open folders', async () => {
    const file = path.join(home.root, 'rollout.jsonl');
    fs.writeFileSync(file, 'abcd');
    const pages: Record<string, unknown> = {
      first: {
        data: [
          { id: 't1', cwd: workspace.toUpperCase(), name: 'Named', path: file, updatedAt: 100 },
          { id: 't2', cwd: path.join(home.root, 'elsewhere'), preview: 'other' },
        ],
        nextCursor: 'c2',
      },
      c2: {
        data: [
          { id: 't3', cwd: workspace, preview: 'Preview', recencyAt: 50 },
          { id: 't4', cwd: workspace, createdAt: 7, path: path.join(home.root, 'missing.jsonl') },
          { id: 't5' },
        ],
        nextCursor: null,
      },
    };
    m.codexClient.call = jest.fn(
      async (_method: string, params: { cursor: string | null }) => pages[params.cursor ?? 'first'],
    );
    expect(await m.codex.list()).toEqual([
      ...(process.platform === 'linux'
        ? []
        : [
            { id: 't1', file, folder: workspace.toUpperCase(), label: 'Named', empty: false, mtimeMs: 100000, size: 4 },
          ]),
      {
        id: 't3',
        file: undefined,
        folder: workspace,
        label: 'Preview',
        prompt: 'Preview',
        empty: false,
        mtimeMs: 50000,
        size: undefined,
      },
      {
        id: 't4',
        file: path.join(home.root, 'missing.jsonl'),
        folder: workspace,
        label: 't4',
        empty: true,
        mtimeMs: 7000,
        size: undefined,
      },
    ]);
    expect(m.codexClient.call).toHaveBeenNthCalledWith(1, 'thread/list', {
      limit: 200,
      cursor: null,
      modelProviders: [],
      cwd: [workspace],
    });
    expect(m.codexClient.call).toHaveBeenNthCalledWith(2, 'thread/list', {
      limit: 200,
      cursor: 'c2',
      modelProviders: [],
      cwd: [workspace],
    });
    await m.codex.list(true);
    expect(m.codexClient.call).toHaveBeenNthCalledWith(3, 'thread/list', {
      limit: 200,
      cursor: null,
      modelProviders: [],
      cwd: [workspace],
      archived: true,
    });
    mock.setWorkspaceFolders([]);
    expect(await m.codex.list()).toEqual([]);
    expect(m.codexClient.call).toHaveBeenCalledTimes(4);
  });

  it('maps rate limits, credits and the account', async () => {
    m.codexClient.call = jest.fn(async (method: string) =>
      method === 'account/read'
        ? { account: { email: 'me@example.com', planType: 'plus' } }
        : {
            rateLimits: {
              primary: { windowDurationMins: 300, usedPercent: 33.4, resetsAt: 1_800_000_000 },
              secondary: { windowDurationMins: 10080, usedPercent: 80, resetsAt: null },
              credits: { hasCredits: true, unlimited: false, balance: '12.50' },
              rateLimitReachedType: 'primary',
              planType: 'pro',
            },
            rateLimitResetCredits: { availableCount: 2 },
          },
    );
    expect(await m.codex.usage()).toEqual({
      email: 'me@example.com',
      plan: 'pro',
      extra: ['Free limit resets available: 2', 'Credits: 12.50', 'Limit reached: Primary'],
      limits: [
        { label: 'Session (5hr)', percent: 33, resetsAt: 1_800_000_000_000, windowMs: 18_000_000 },
        { label: 'Weekly (7 day)', percent: 80, resetsAt: null, windowMs: 604_800_000 },
      ],
    });
    expect(m.codexClient.call).toHaveBeenCalledWith('account/rateLimits/read');
    expect(m.codexClient.call).toHaveBeenCalledWith('account/read', {});
  });

  it('leaves out a credits line with no balance', async () => {
    m.codexClient.call = jest.fn(async (method: string) =>
      method === 'account/read'
        ? { account: {} }
        : { rateLimits: { credits: { hasCredits: true, unlimited: false, balance: null } } },
    );
    expect((await m.codex.usage()).extra).toEqual([]);
  });

  it('shows nothing for depleted workspace credits', async () => {
    m.codexClient.call = jest.fn(async (method: string) =>
      method === 'account/read'
        ? { account: {} }
        : { rateLimits: { rateLimitReachedType: 'workspace_member_credits_depleted' } },
    );
    const usage = await m.codex.usage();
    expect(usage.credits).toBeUndefined();
    expect(usage.extra).toEqual([]);
  });

  it('falls back to the account plan and tolerates missing limits', async () => {
    m.codexClient.call = jest.fn(async (method: string) =>
      method === 'account/read'
        ? { account: { planType: 'plus' } }
        : { rateLimits: { credits: { hasCredits: true, unlimited: true } } },
    );
    expect(await m.codex.usage()).toEqual({
      email: undefined,
      plan: 'plus',
      extra: ['Credits: unlimited'],
      limits: [],
    });
    m.codexClient.call = jest.fn(async (method: string) => (method === 'account/read' ? {} : {}));
    expect(await m.codex.usage()).toEqual({ email: undefined, plan: undefined, extra: [], limits: [] });
  });

  it('accepts null fields from the app-server and leaves out a window with no duration', async () => {
    m.codexClient.call = jest.fn(async (method: string) =>
      method === 'account/read'
        ? { account: { email: null, planType: null } }
        : { rateLimits: null, rateLimitResetCredits: null },
    );
    expect(await m.codex.usage()).toEqual({ email: undefined, plan: undefined, extra: [], limits: [] });
    m.codexClient.call = jest.fn(async (method: string) =>
      method === 'account/read'
        ? { account: null }
        : {
            rateLimits: {
              primary: { windowDurationMins: null, usedPercent: 40, resetsAt: null },
              secondary: null,
              credits: null,
              planType: null,
              rateLimitReachedType: null,
            },
          },
    );
    expect((await m.codex.usage()).limits).toEqual([]);
  });

  it('renames and deletes through the app-server, and drops the pin', async () => {
    m.codexClient.call = jest.fn(async () => 'done');
    await m.codex.rename({ id: 't1' }, 'New');
    await m.codex.remove({ id: 't1' });
    expect(m.codexClient.call).toHaveBeenCalledWith('thread/name/set', { threadId: 't1', name: 'New' });
    expect(m.codexClient.call).toHaveBeenCalledWith('thread/delete', { threadId: 't1' });
    expect(m.codex.keepPin('t1')).toBe(false);
    await m.codex.archive({ id: 't1' });
    await m.codex.unarchive({ id: 't1' });
    expect(m.codexClient.call).toHaveBeenCalledWith('thread/archive', { threadId: 't1' });
    expect(m.codexClient.call).toHaveBeenCalledWith('thread/unarchive', { threadId: 't1' });
  });

  it('exports the rollout file, and fails without one', () => {
    const file = path.join(home.root, `rollout-2026-01-02T03-04-05-${uuid('x')}.jsonl`);
    fs.writeFileSync(file, 'r');
    const dest = fs.mkdtempSync(path.join(home.root, 'out-'));
    m.codex.exportTo({ file, label: 'L' }, dest);
    expect(fs.readFileSync(path.join(dest, path.basename(file)), 'utf8')).toBe('r');
    expect(() => m.codex.exportTo({ file: undefined, label: 'L' }, dest)).toThrow('No rollout file for "L"');
    expect(() => m.codex.exportTo({ file: path.join(dest, 'nope'), label: 'M' }, dest)).toThrow(
      'No rollout file for "M"',
    );
    const odd = path.join(home.root, 'notes.jsonl');
    fs.writeFileSync(odd, 'n');
    expect(() => m.codex.exportTo({ file: odd, label: 'N' }, dest)).toThrow(`Not a Codex rollout file: ${odd}`);
    const blocked = fs.mkdtempSync(path.join(home.root, 'out-'));
    fs.mkdirSync(path.join(blocked, path.basename(file)));
    expect(() => m.codex.exportTo({ file, label: 'L' }, blocked)).toThrow('Not a file');
    expect(() => m.codex.exportTo({ file, label: 'L' }, path.dirname(file))).toThrow(
      "Choose a folder outside the session's own folder.",
    );
    const realFs = jest.requireActual<typeof fs>('fs');
    const spy = jest.spyOn(realFs, 'renameSync').mockImplementation(() => {
      throw new Error('busy');
    });
    try {
      expect(() => m.codex.exportTo({ file, label: 'L' }, dest)).toThrow('busy');
    } finally {
      spy.mockRestore();
    }
    expect(fs.readdirSync(dest)).toEqual([path.basename(file)]);
  });

  it('imports into the day folder from the file name, or today', async () => {
    jest.useFakeTimers({ now: new Date(2026, 4, 6, 12) });
    const dir = fs.mkdtempSync(path.join(home.root, 'import-'));
    const dated = path.join(dir, `rollout-2025-11-09T08-00-00-${uuid('abc')}.jsonl`);
    const undated = path.join(dir, 'thread.jsonl');
    const meta = (id: string, cwd = workspace) => JSON.stringify({ type: 'session_meta', payload: { id, cwd } }) + '\n';
    fs.writeFileSync(dated, meta(uuid('abc')));
    fs.writeFileSync(undated, meta(uuid('und')));
    expect(m.codexDayDir(dated)).toBe(path.join(m.codexSessionsDir, '2025', '11', '09'));
    expect(m.codexDayDir(undated)).toBe(path.join(m.codexSessionsDir, '2026', '05', '06'));
    expect(await m.codex.importFiles([dated, undated])).toBe(2);
    expect(fs.existsSync(path.join(m.codexSessionsDir, '2025', '11', '09', path.basename(dated)))).toBe(true);
    mock.window.showWarningMessage.mockResolvedValueOnce(undefined);
    expect(await m.codex.importFiles([dated])).toBe(0);
    jest.useRealTimers();
  });

  it('names a rollout after its own session id, reads a long first record and matches locks in any case', async () => {
    jest.useFakeTimers({ now: new Date(2026, 4, 6, 12, 3, 4) });
    mock.setWorkspaceFolders([workspace]);
    const dir = fs.mkdtempSync(path.join(home.root, 'import-'));
    const locked = path.join(
      m.codexSessionsDir,
      '2026',
      '05',
      '06',
      `rollout-2026-05-06T00-00-00-${uuid('lck')}.jsonl`,
    );
    fs.mkdirSync(path.dirname(locked), { recursive: true });
    fs.writeFileSync(locked, 'locked');
    const disguised = path.join(dir, `rollout-2026-05-06T00-00-00-${uuid('lck')}.jsonl`);
    const big = 'x'.repeat(200 * 1024);
    fs.writeFileSync(
      disguised,
      JSON.stringify({ type: 'session_meta', payload: { id: uuid('new'), cwd: workspace, base: big } }) + '\n',
    );
    expect(await m.codex.importFiles([disguised])).toBe(1);
    expect(fs.readFileSync(locked, 'utf8')).toBe('locked');
    expect(
      fs.existsSync(
        path.join(m.codexSessionsDir, '2026', '05', '06', `rollout-2026-05-06T12-03-04-${uuid('new')}.jsonl`),
      ),
    ).toBe(true);
    const upper = path.join(dir, `rollout-2026-05-06T00-00-00-${uuid('up')}.jsonl`);
    fs.writeFileSync(upper, JSON.stringify({ type: 'session_meta', payload: { id: uuid('up').toUpperCase() } }) + '\n');
    expect(await m.codex.importFiles([upper], new Set([uuid('up')]))).toBe(0);
    jest.useRealTimers();
  });

  it('checks the first record, skips locked threads, reuses an existing rollout and names other folders', async () => {
    mock.setWorkspaceFolders([workspace]);
    const dir = fs.mkdtempSync(path.join(home.root, 'import-'));
    const write = (name: string, text: string) => (fs.writeFileSync(path.join(dir, name), text), path.join(dir, name));
    const meta = (id: string, cwd?: string) =>
      JSON.stringify({ type: 'session_meta', payload: { id, ...(cwd && { cwd }) } }) + '\n';
    const old = path.join(m.codexSessionsDir, '2024', '01', '01', `rollout-2024-01-01T00-00-00-${uuid('same')}.jsonl`);
    fs.mkdirSync(path.dirname(old), { recursive: true });
    fs.writeFileSync(old, meta(uuid('same')));
    const files = [
      write('junk.jsonl', 'nope'),
      write(`${uuid('cl')}.jsonl`, JSON.stringify({ type: 'user' }) + '\n'),
      write('other.jsonl', JSON.stringify({ type: 'event' }) + '\n'),
      write(`rollout-2026-01-01T00-00-00-${uuid('lck')}.jsonl`, meta(uuid('lck'), workspace)),
      write(`rollout-2026-02-02T00-00-00-${uuid('same')}.jsonl`, meta(uuid('same'), '/elsewhere')),
      write(`rollout-2026-03-03T00-00-00-${uuid('bare')}.jsonl`, meta(uuid('bare'))),
    ];
    mock.window.showWarningMessage.mockResolvedValueOnce('Overwrite');
    expect(await m.codex.importFiles(files, new Set([uuid('lck')]))).toBe(2);
    expect(fs.readFileSync(old, 'utf8')).toContain('/elsewhere');
    expect(fs.existsSync(path.join(m.codexSessionsDir, '2026', '02', '02'))).toBe(false);
    expect(mock.window.showWarningMessage).toHaveBeenLastCalledWith(
      `Skipped: junk.jsonl (not a Codex session), ${uuid('cl')}.jsonl (a Claude Code session: import it on the Claude Code tab), other.jsonl (not a Codex session), rollout-2026-01-01T00-00-00-${uuid('lck')}.jsonl (locked).`,
    );
    expect(mock.window.showInformationMessage).toHaveBeenLastCalledWith(
      'Imported session(s) of another folder, listed only when that folder is open: /elsewhere.',
    );
    fs.mkdirSync(path.join(dir, 'folder.jsonl'));
    expect(await m.codex.importFiles([path.join(dir, 'folder.jsonl')])).toBe(0);
    expect(mock.window.showWarningMessage).toHaveBeenLastCalledWith('Skipped: folder.jsonl (not a Codex session).');
  });

  it('titles a thread without a name with one short line of its first prompt', async () => {
    const preview = `first\nline ${'x'.repeat(40000)}`;
    m.codexClient.call = jest.fn(async () => ({ data: [{ id: 'a', cwd: workspace, preview }], nextCursor: null }));
    const [thread] = await m.codex.list();
    expect(thread.label).toHaveLength(200);
    expect(thread.label).toMatch(/^first line x+…$/);
  });

  it('says nothing about an imported session of a git worktree of an open folder', async () => {
    const repo = path.join(fs.realpathSync.native(home.root), 'wt-repo');
    const tree = `${repo}-tree`;
    fs.mkdirSync(repo);
    const git = (...args: string[]) =>
      childProcess.execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
        cwd: repo,
        stdio: 'ignore',
      });
    git('init', '-q');
    git('commit', '-q', '--allow-empty', '-m', 'x');
    git('worktree', 'add', '-q', tree);
    mock.setWorkspaceFolders([repo]);
    const id = uuid('in-worktree');
    const src = path.join(home.root, `rollout-2026-01-02T03-04-05-${id}.jsonl`);
    fs.writeFileSync(src, JSON.stringify({ type: 'session_meta', payload: { id, cwd: tree } }));
    expect(await m.codex.importFiles([src])).toBe(1);
    expect(mock.window.showInformationMessage).not.toHaveBeenCalled();
  });

  it('skips a session that is archived', async () => {
    const id = uuid('archived');
    const name = `rollout-2026-01-02T03-04-05-${id}.jsonl`;
    const text = JSON.stringify({ type: 'session_meta', payload: { id, cwd: workspace } });
    const dir = path.join(path.dirname(m.codexSessionsDir), 'archived_sessions');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
    const src = path.join(home.root, name);
    fs.writeFileSync(src, text);
    expect(await m.codex.importFiles([src])).toBe(0);
    expect(mock.window.showWarningMessage).toHaveBeenCalledWith(`Skipped: ${name} (archived: unarchive it first).`);
    expect(fs.existsSync(path.join(m.codexSessionsDir, '2026', '01', '02', name))).toBe(false);
  });

  it('keeps a rollout holding another session, writes one file per id and cleans up a failed rename', async () => {
    mock.setWorkspaceFolders([workspace]);
    const dir = fs.mkdtempSync(path.join(home.root, 'import-'));
    const meta = (id: string) => JSON.stringify({ type: 'session_meta', payload: { id, cwd: workspace } }) + '\n';
    const day = path.join(m.codexSessionsDir, '2023', '03', '03');
    const holder = path.join(day, `rollout-2023-03-03T00-00-00-${uuid('held')}.jsonl`);
    fs.mkdirSync(day, { recursive: true });
    fs.writeFileSync(holder, meta(uuid('owner')));
    const incoming = path.join(dir, `rollout-2023-03-03T01-00-00-${uuid('held')}.jsonl`);
    fs.writeFileSync(incoming, meta(uuid('held')));
    expect(await m.codex.importFiles([incoming])).toBe(0);
    expect(mock.window.showWarningMessage).toHaveBeenLastCalledWith(
      `Skipped: ${path.basename(incoming)} (${path.basename(holder)} holds another session).`,
    );
    expect(fs.readFileSync(holder, 'utf8')).toContain(uuid('owner'));
    const first = path.join(dir, `rollout-2023-04-04T00-00-00-${uuid('twice')}.jsonl`);
    const again = path.join(dir, `rollout-2023-04-05T00-00-00-${uuid('twice')}.jsonl`);
    fs.writeFileSync(first, meta(uuid('twice')));
    fs.writeFileSync(again, meta(uuid('twice')));
    mock.window.showWarningMessage.mockResolvedValueOnce('Overwrite');
    expect(await m.codex.importFiles([first, again])).toBe(2);
    expect(fs.existsSync(path.join(m.codexSessionsDir, '2023', '04', '05'))).toBe(false);
    const realFs = jest.requireActual<typeof fs>('fs');
    const spy = jest.spyOn(realFs, 'renameSync').mockImplementation(() => {
      throw new Error('busy');
    });
    const fresh = path.join(dir, `rollout-2023-06-06T00-00-00-${uuid('fresh')}.jsonl`);
    fs.writeFileSync(fresh, meta(uuid('fresh')));
    try {
      await expect(m.codex.importFiles([fresh])).rejects.toThrow('busy');
    } finally {
      spy.mockRestore();
    }
    expect(fs.readdirSync(path.join(m.codexSessionsDir, '2023', '06', '06'))).toEqual([]);
  });

  it('opens in the Codex editor when the extension is installed, else in a terminal', async () => {
    mock.extensions.getExtension.mockReturnValue({ extensionPath: home.root });
    await m.codex.open({ id: 't-1' });
    expect(mock.commands.executeCommand).toHaveBeenCalledWith(
      'vscode.openWith',
      expect.objectContaining({ scheme: 'openai-codex', authority: 'route', path: '/local/t-1' }),
      'chatgpt.conversationEditor',
    );
    await m.codex.create();
    expect(mock.commands.executeCommand).toHaveBeenLastCalledWith('chatgpt.newCodexPanel');
    mock.extensions.getExtension.mockReturnValue(undefined);
    const restore = onlyOnPath(home.root, 'codex');
    m.codex.open({ id: uuid('t-1'), folder: '/repo' });
    expect(mock.window.createTerminal).toHaveBeenCalledWith({ name: 'Codex', cwd: '/repo', env: NO_CWD });
    expect(mock.window.createTerminal.mock.results[0].value.sendText).toHaveBeenCalledWith(
      `codex resume ${uuid('t-1')}`,
    );
    m.codex.create();
    expect(mock.window.createTerminal.mock.results[1].value.sendText).toHaveBeenCalledWith('codex');
    restore();
  });
});

describe('executables', () => {
  it('finds a command on PATH with the platform extensions', () => {
    const dir = shimDir();
    setPath(dir);
    expect(m.onPath('codex')).toBe(true);
    expect(m.onPath('claude')).toBe(false);
    setPath(undefined);
    expect(m.onPath('codex')).toBe(false);
  });

  it('finds the executable bundled with the Codex extension', () => {
    const ext = fs.mkdtempSync(path.join(home.root, 'ext-'));
    mock.extensions.getExtension.mockReturnValue(undefined);
    expect(m.bundledCodex()).toBeUndefined();
    mock.extensions.getExtension.mockReturnValue({ extensionPath: ext });
    expect(m.bundledCodex()).toBeUndefined();
    const folder = `${{ win32: 'windows', darwin: 'macos' }[process.platform as string] ?? 'linux'}-${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}`;
    const other = path.join(ext, 'bin', 'other-x86_64', win ? 'codex.exe' : 'codex');
    fs.mkdirSync(path.dirname(other), { recursive: true });
    fs.writeFileSync(other, '', { mode: 0o755 });
    expect(m.bundledCodex()).toBeUndefined();
    const exe = path.join(ext, 'bin', folder, win ? 'codex.exe' : 'codex');
    fs.mkdirSync(path.dirname(exe), { recursive: true });
    fs.writeFileSync(exe, '', { mode: 0o755 });
    expect(m.bundledCodex()).toBe(exe);
    const dir = shimDir();
    setPath(dir);
    expect(m.codexExecutable()).toBe(exe);
    mock.extensions.getExtension.mockReturnValue(undefined);
    expect(m.codexExecutable()).toBe(path.join(dir, win ? 'codex.cmd' : 'codex'));
  });

  it('checks the execute bit outside Windows and knows no binary for other platforms', () => {
    const real = process.platform;
    const dir = shimDir();
    const file = path.join(dir, win ? 'codex.cmd' : 'codex');
    mock.extensions.getExtension.mockReturnValue({ extensionPath: home.root });
    try {
      for (const platform of ['linux', 'win32']) {
        Object.defineProperty(process, 'platform', { value: platform });
        setPath(dir);
        fs.copyFileSync(file, path.join(dir, platform === 'win32' ? 'codex.exe' : 'codex'));
        expect(m.onPath('codex')).toBe(true);
      }
      Object.defineProperty(process, 'platform', { value: 'aix' });
      expect(m.bundledCodex()).toBeUndefined();
    } finally {
      Object.defineProperty(process, 'platform', { value: real });
    }
  });

  it('skips a codex on PATH that is a folder or, outside Windows, not executable', () => {
    const dir = fs.mkdtempSync(path.join(home.root, 'bad-'));
    const plain = fs.mkdtempSync(path.join(home.root, 'plain-'));
    fs.mkdirSync(path.join(dir, win ? 'codex.exe' : 'codex'));
    if (!win) fs.writeFileSync(path.join(plain, 'codex'), '', { mode: 0o644 });
    setPath(['', dir, plain].join(path.delimiter));
    expect(m.onPath('codex')).toBe(false);
  });

  it('lists installed tools in Claude, Codex order', () => {
    setPath('');
    mock.extensions.getExtension.mockReturnValue(undefined);
    expect(m.installedKinds()).toEqual([]);
    mock.extensions.getExtension.mockImplementation((id: string) => (id === 'anthropic.claude-code' ? {} : undefined));
    expect(m.installedKinds()).toEqual(['claude']);
    setPath(shimDir());
    expect(m.installedKinds()).toEqual(['claude', 'codex']);
    mock.extensions.getExtension.mockReturnValue(undefined);
    expect(m.installedKinds()).toEqual(['codex']);
  });
});

describe('CodexClient', () => {
  let log: string;

  beforeEach(() => {
    log = path.join(fs.mkdtempSync(path.join(home.root, 'log-')), 'calls.log');
    process.env.FAKE_CODEX_LOG = log;
    setPath([shimDir(), path.dirname(process.execPath), originalPath].join(path.delimiter));
    mock.extensions.getExtension.mockReturnValue(undefined);
  });

  const calls = () => fs.readFileSync(log, 'utf8').trim().split('\n');

  it('starts one app-server, initializes once for concurrent calls, then answers', async () => {
    const client = new m.CodexClient();
    try {
      const [a, b] = await Promise.all([client.call('echo', { n: 1 }), client.call('echo', { n: 2 })]);
      expect(a).toEqual({ n: 1 });
      expect(b).toEqual({ n: 2 });
      expect(calls()).toEqual(['start app-server', 'initialize', 'initialized', 'echo', 'echo']);
      const options = { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true };
      const shim = spawnSpy.mock.calls.at(-1)![0] as string;
      if (win) {
        expect(shim).toMatch(/^".*codex\.cmd" app-server$/);
        expect(spawnSpy).toHaveBeenLastCalledWith(shim, { ...options, shell: true });
      } else {
        expect(spawnSpy).toHaveBeenLastCalledWith(expect.stringMatching(/codex$/), ['app-server'], options);
      }
    } finally {
      client.dispose();
    }
  });

  it('rejects errors, ignores noise and unknown ids', async () => {
    const client = new m.CodexClient();
    try {
      await expect(client.call('fail')).rejects.toThrow('nope');
      await expect(client.call('failRaw')).rejects.toThrow('{"code":7}');
      expect(await client.call('noise')).toBe('after noise');
    } finally {
      client.dispose();
    }
  });

  it('fails pending calls when the process exits, and restarts on the next call', async () => {
    const client = new m.CodexClient();
    try {
      await expect(client.call('exit')).rejects.toThrow(/^Codex app-server exited \(.*codex(\.cmd)?\)\. Check/);
      expect(client.proc).toBeUndefined();
      expect(await client.call('echo', 'again')).toBe('again');
      expect(calls().filter((c) => c.startsWith('start'))).toHaveLength(2);
    } finally {
      client.dispose();
    }
  });

  function fakeProc() {
    const { PassThrough } = jest.requireActual('stream');
    const { EventEmitter } = jest.requireActual('events');
    const proc = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      kill: jest.fn(),
    });
    const sent: any[] = [];
    proc.stdin.on('data', (d: Buffer) =>
      d
        .toString()
        .trim()
        .split('\n')
        .forEach((l) => sent.push(JSON.parse(l))),
    );
    const answer = (id: number, result: unknown) => proc.stdout.write(JSON.stringify({ id, result }) + '\n');
    spawnSpy.mockImplementationOnce((() => proc) as any);
    return { proc, sent, answer };
  }

  const tick = () => new Promise((r) => jest.requireActual('timers').setImmediate(r));

  it('times out after 30 seconds, closes that process and starts a new one next time', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    const client = new m.CodexClient();
    try {
      const first = fakeProc();
      const call = client.call('slow');
      await tick();
      first.answer(1, {});
      await tick();
      jest.advanceTimersByTime(30000);
      await expect(call).rejects.toThrow(
        'Codex slow timed out and the app-server was restarted. A change may still have happened.',
      );
      expect(first.proc.kill).toHaveBeenCalled();
      expect(first.proc.stdin.writableEnded).toBe(true);
      expect(client.proc).toBeUndefined();
      const second = fakeProc();
      const again = client.call('echo');
      await tick();
      second.answer(1, {});
      await tick();
      first.proc.emit('exit');
      first.answer(2, 'stale');
      second.answer(2, 'fresh');
      await expect(again).resolves.toBe('fresh');
      expect(client.proc).toBe(second.proc);
    } finally {
      client.dispose();
      jest.useRealTimers();
    }
  });

  it('ignores non-object lines, refuses server requests and starts afresh after a failed initialize', async () => {
    const client = new m.CodexClient();
    try {
      const first = fakeProc();
      const call = client.call('echo');
      await tick();
      first.proc.stdout.write('null\n[1]\n7\n');
      first.proc.stdout.write(JSON.stringify({ id: 99, method: 'item/commandExecution/requestApproval' }) + '\n');
      await tick();
      expect(first.sent.at(-1)).toEqual({
        id: 99,
        error: { code: -32601, message: 'Not supported by Agent Session' },
      });
      first.proc.stdout.write(JSON.stringify({ id: 1, error: { message: 'bad init' } }) + '\n');
      await expect(call).rejects.toThrow('bad init');
      await tick();
      expect(first.proc.kill).toHaveBeenCalled();
      expect(client.proc).toBeUndefined();
      const second = fakeProc();
      const again = client.call('echo', 'ok');
      await tick();
      second.answer(1, {});
      await tick();
      second.answer(2, 'ok');
      await expect(again).resolves.toBe('ok');
    } finally {
      client.dispose();
    }
  });

  it('restarts when initialize hangs, and ignores a write error on a closed stdin', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    const client = new m.CodexClient();
    try {
      const first = fakeProc();
      const call = client.call('echo');
      await tick();
      jest.advanceTimersByTime(30000);
      await expect(call).rejects.toThrow('Codex initialize timed out');
      expect(() => first.proc.stdin.emit('error', new Error('EPIPE'))).not.toThrow();
      const second = fakeProc();
      const again = client.call('echo', 'ok');
      await tick();
      second.answer(1, {});
      await tick();
      second.answer(2, 'ok');
      await expect(again).resolves.toBe('ok');
    } finally {
      client.dispose();
      jest.useRealTimers();
    }
  });

  it('drops a connection whose stdin fails and fails its pending calls', async () => {
    const client = new m.CodexClient();
    const first = fakeProc();
    const call = client.call('echo');
    await tick();
    first.proc.stdin.emit('error', new Error('EPIPE'));
    await expect(call).rejects.toThrow('Codex app-server was restarted. A change may still have happened.');
    expect(client.proc).toBeUndefined();
    expect(first.proc.kill).toHaveBeenCalledTimes(1);
  });

  it('refuses a call that was waiting for a process disposed meanwhile', async () => {
    const client = new m.CodexClient();
    const first = fakeProc();
    const call = client.call('echo');
    await tick();
    first.answer(1, {});
    client.dispose();
    await expect(call).rejects.toThrow('Codex app-server was restarted. Try again.');
  });

  it('kills the whole process tree on Windows', async () => {
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    const client = new m.CodexClient();
    try {
      const first = fakeProc();
      Object.assign(first.proc, { pid: 4242 });
      client.call('echo').catch(() => {});
      const killer = { on: jest.fn() };
      spawnSpy.mockImplementationOnce((() => killer) as any);
      client.dispose();
      expect(() => killer.on.mock.calls[0][1](new Error('ENOENT'))).not.toThrow();
      expect(() => first.proc.stdout.emit('error', new Error('EIO'))).not.toThrow();
      expect(spawnSpy).toHaveBeenLastCalledWith('taskkill', ['/pid', '4242', '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
      expect(first.proc.kill).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(process, 'platform', platform);
    }
  });

  it('disposes safely when never started', () => {
    const client = new m.CodexClient();
    expect(() => client.dispose()).not.toThrow();
  });
});

describe('all repositories', () => {
  it('lists threads of every folder without a cwd filter, and resumes one of a closed folder in a terminal', async () => {
    mock.setWorkspaceFolders([]);
    m.codexClient.call = jest.fn(async () => ({
      data: [{ id: 't1', cwd: path.join(home.root, 'gone'), preview: 'p' }, { id: 't2' }],
      nextCursor: null,
    }));
    expect((await m.codex.list(false, true)).map((t: any) => t.id)).toEqual(['t1', 't2']);
    expect(m.codexClient.call).toHaveBeenCalledWith('thread/list', { limit: 200, cursor: null, modelProviders: [] });
    await m.codex.list(true, true);
    expect(m.codexClient.call).toHaveBeenLastCalledWith('thread/list', {
      limit: 200,
      cursor: null,
      modelProviders: [],
      archived: true,
    });
    mock.extensions.getExtension.mockReturnValue({ extensionPath: home.root });
    const restore = onlyOnPath(home.root, 'codex');
    m.codex.open({ id: uuid('t-1'), folder: path.join(home.root, 'gone') });
    restore();
    expect(mock.window.createTerminal).toHaveBeenCalledWith({
      name: 'Codex',
      cwd: path.join(home.root, 'gone'),
      env: NO_CWD,
    });
    mock.setWorkspaceFolders([workspace]);
  });
});
