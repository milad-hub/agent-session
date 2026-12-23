import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { tempHome } from '../fixtures/env';
import { load } from '../fixtures/impl';

const mock = vscode as unknown as typeof import('../fixtures/mocks/vscode');
const childProcess: typeof import('child_process') = jest.requireActual('child_process');
const spawnSpy = jest.spyOn(childProcess, 'spawn');
const { EventEmitter } = jest.requireActual('events');
const home = tempHome();
const NOW = Date.parse('2026-06-15T12:00:00Z');
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const exe = process.platform === 'win32' ? 'claude.exe' : 'claude';
const extDir = path.join(home.root, 'claude-ext');
const extBin = path.join(extDir, 'resources', 'native-binary', exe);
const pathDir = path.join(home.root, 'bin');
const pathBin = path.join(pathDir, exe);
const dir = path.join(home.root, 'storage');
const lock = path.join(dir, 'claude-usage.lock');
const backoff = path.join(dir, 'claude-usage-backoff.json');
let m: any;

function account(fetchedAtMs?: number, signedIn = true, accountUuid = 'acc-1') {
  fs.writeFileSync(
    m.claudeAccountFile,
    JSON.stringify({
      ...(signedIn && { oauthAccount: { accountUuid: 'acc-1' } }),
      ...(fetchedAtMs !== undefined && { cachedUsageUtilization: { accountUuid, fetchedAtMs, utilization: {} } }),
    }),
  );
}

function child() {
  const proc = Object.assign(new EventEmitter(), { kill: jest.fn() });
  spawnSpy.mockImplementationOnce((() => proc) as any);
  return proc;
}

function finish(proc: any, writes: boolean) {
  if (writes) account(Date.now());
  proc.emit('exit', writes ? 0 : 1);
}

function setPath(value: string) {
  for (const key of Object.keys(process.env)) if (key.toUpperCase() === 'PATH') delete process.env[key];
  process.env.PATH = value;
}

beforeAll(() => {
  for (const file of [extBin, pathBin]) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '');
  }
});

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  spawnSpy.mockReset().mockImplementation(() => {
    throw new Error('unexpected spawn');
  });
  m = load();
  mock.extensions.getExtension.mockImplementation((id: string) =>
    id === 'anthropic.claude-code' ? { extensionPath: extDir } : undefined,
  );
  setPath(pathDir);
  delete mock.settings['agentSession.refreshClaudeUsage'];
  fs.rmSync(dir, { recursive: true, force: true });
  account(NOW - 2 * MINUTE);
});

afterEach(() => jest.useRealTimers());

describe('refreshClaudeUsage', () => {
  it("runs Claude Code's own /usage quietly, once at a time, with no model and nothing saved", async () => {
    const proc = child();
    const run = m.refreshClaudeUsage(dir, MINUTE);
    expect(spawnSpy).toHaveBeenCalledWith(
      extBin,
      [
        '-p',
        '/usage',
        '--model',
        'agent-session-no-model',
        '--no-session-persistence',
        '--strict-mcp-config',
        '--setting-sources',
        'user',
        '--settings',
        '{"disableAllHooks":true,"autoMemoryEnabled":false}',
      ],
      {
        cwd: dir,
        stdio: 'ignore',
        windowsHide: true,
        env: expect.objectContaining({ DISABLE_AUTOUPDATER: '1' }),
      },
    );
    expect(fs.existsSync(lock)).toBe(true);
    expect(m.refreshClaudeUsage(dir, MINUTE, true)).toBe(run);
    finish(proc, true);
    expect(await run).toBe(true);
    expect(fs.existsSync(lock)).toBe(false);
    jest.advanceTimersByTime(MINUTE);
    expect(proc.kill).not.toHaveBeenCalled();
    expect(spawnSpy).toHaveBeenCalledTimes(1);
  });

  it('falls back to claude on an absolute PATH entry, and does nothing without one', async () => {
    mock.extensions.getExtension.mockImplementation((id: string) => (id === 'anthropic.claude-code' ? {} : undefined));
    const proc = child();
    const run = m.refreshClaudeUsage(dir, MINUTE);
    expect(spawnSpy.mock.calls[0][0]).toBe(pathBin);
    finish(proc, true);
    await run;
    account(NOW - 2 * MINUTE);
    mock.extensions.getExtension.mockImplementation(() => undefined);
    setPath('');
    expect(await m.refreshClaudeUsage(dir, MINUTE)).toBe(false);
    const cwd = process.cwd();
    process.chdir(home.root);
    try {
      setPath('bin');
      expect(fs.existsSync(path.join('bin', exe))).toBe(true);
      expect(await m.refreshClaudeUsage(dir, MINUTE)).toBe(false);
    } finally {
      process.chdir(cwd);
    }
    expect(spawnSpy).toHaveBeenCalledTimes(1);
  });

  it('skips without a Claude sign-in, with numbers newer than asked, or when turned off', async () => {
    account(undefined, false);
    expect(await m.refreshClaudeUsage(dir, MINUTE)).toBe(false);
    account(NOW - 59 * 1000);
    expect(await m.refreshClaudeUsage(dir, 0)).toBe(false);
    account(NOW - 30 * MINUTE);
    expect(await m.refreshClaudeUsage(dir, HOUR)).toBe(false);
    expect(fs.existsSync(lock)).toBe(false);
    account(NOW - 2 * HOUR);
    mock.settings['agentSession.refreshClaudeUsage'] = false;
    expect(await m.refreshClaudeUsage(dir, HOUR, true)).toBe(false);
    expect(spawnSpy).not.toHaveBeenCalled();
  });

  it('runs when there are no numbers yet, or only those of another account', async () => {
    for (const write of [() => account(), () => account(NOW, true, 'acc-2'), () => account(NaN)]) {
      write();
      const proc = child();
      const run = m.refreshClaudeUsage(dir, HOUR);
      finish(proc, true);
      expect(await run).toBe(true);
    }
    expect(spawnSpy).toHaveBeenCalledTimes(3);
  });

  it('runs when the numbers are from the future, after a clock that was ahead', async () => {
    account(NOW + 60 * MINUTE);
    expect(m.claudeWait()).toBe(5000);
    const proc = child();
    const run = m.refreshClaudeUsage(dir, MINUTE, true);
    expect(spawnSpy).toHaveBeenCalledTimes(1);
    finish(proc, true);
    expect(await run).toBe(true);
  });

  it('leaves the run to the window holding the lock, and takes over a lock left behind', async () => {
    fs.mkdirSync(lock, { recursive: true });
    fs.utimesSync(lock, (NOW - 2 * MINUTE) / 1000, (NOW - 2 * MINUTE) / 1000);
    expect(await m.refreshClaudeUsage(dir, MINUTE)).toBe(false);
    fs.utimesSync(lock, (NOW - 3 * MINUTE) / 1000, (NOW - 3 * MINUTE) / 1000);
    const proc = child();
    const run = m.refreshClaudeUsage(dir, MINUTE);
    finish(proc, true);
    expect(await run).toBe(true);
    expect(await m.refreshClaudeUsage(path.join(home.root, 'bad\0'), MINUTE, true)).toBe(false);
    expect(spawnSpy).toHaveBeenCalledTimes(1);
  });

  it('backs off in every window after runs that leave the numbers unchanged, unless asked directly', async () => {
    let proc = child();
    let run = m.refreshClaudeUsage(dir, MINUTE);
    finish(proc, false);
    expect(await run).toBe(false);
    expect(JSON.parse(fs.readFileSync(backoff, 'utf8'))).toEqual({ failures: 1, nextTry: NOW + 2 * MINUTE });
    expect(await m.refreshClaudeUsage(dir, MINUTE)).toBe(false);
    expect(await load().refreshClaudeUsage(dir, MINUTE)).toBe(false);
    jest.advanceTimersByTime(2 * MINUTE);
    proc = child();
    run = m.refreshClaudeUsage(dir, MINUTE);
    account(undefined, false);
    finish(proc, false);
    expect(await run).toBe(false);
    expect(JSON.parse(fs.readFileSync(backoff, 'utf8'))).toEqual({ failures: 2, nextTry: NOW + 6 * MINUTE });
    account(NOW - 2 * MINUTE);
    jest.advanceTimersByTime(2 * MINUTE);
    expect(await m.refreshClaudeUsage(dir, MINUTE)).toBe(false);
    proc = child();
    run = m.refreshClaudeUsage(dir, MINUTE, true);
    finish(proc, true);
    expect(await run).toBe(true);
    expect(fs.existsSync(backoff)).toBe(false);
    account(NOW - 2 * MINUTE);
    proc = child();
    run = load().refreshClaudeUsage(dir, MINUTE);
    finish(proc, true);
    expect(await run).toBe(true);
    expect(spawnSpy).toHaveBeenCalledTimes(4);
  });

  it('kills a run after a minute or on dispose, and survives a failed start', async () => {
    const hung = child();
    let run = m.refreshClaudeUsage(dir, MINUTE);
    jest.advanceTimersByTime(MINUTE);
    expect(hung.kill).toHaveBeenCalledWith('SIGKILL');
    expect(await run).toBe(false);
    const failed = child();
    run = m.refreshClaudeUsage(dir, MINUTE, true);
    hung.emit('exit', null);
    m.stopClaudeUsage();
    expect(failed.kill).toHaveBeenCalledWith('SIGKILL');
    failed.emit('error', new Error('spawn EACCES'));
    expect(await run).toBe(false);
    m.stopClaudeUsage();
    spawnSpy.mockImplementationOnce(() => {
      throw new Error('spawn EINVAL');
    });
    expect(await m.refreshClaudeUsage(dir, MINUTE, true)).toBe(false);
    expect(fs.existsSync(lock)).toBe(false);
  });
});

describe('claudeWait', () => {
  it('waits until the numbers are a minute old, and at least 5 s', () => {
    account(NOW - 10 * 1000);
    expect(m.claudeWait()).toBe(50 * 1000);
    account(NOW - 2 * MINUTE);
    expect(m.claudeWait()).toBe(5000);
    account();
    expect(m.claudeWait()).toBe(5000);
    account(undefined, false);
    expect(m.claudeWait()).toBe(5000);
  });
});
