import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { tempHome } from '../fixtures/env';
import { load } from '../fixtures/impl';

tempHome();
const m = load();
const settingsFile = path.join(m.claudeDir, 'settings.json');
const script = path.join(m.liveDir, 'statusline.js');
const original = { type: 'command', command: 'echo mine', padding: 2 };
const run = `node "${script.replace(/\\/g, '/')}"`;
const settings = () => JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
const account = (accountUuid: string) =>
  fs.writeFileSync(
    m.claudeAccountFile,
    JSON.stringify({ oauthAccount: { accountUuid, organizationType: 'claude_max' } }),
  );

beforeEach(() => {
  fs.rmSync(m.liveDir, { recursive: true, force: true });
  fs.rmSync(settingsFile, { force: true });
  fs.rmSync(m.claudeAccountFile, { force: true });
});

describe('enable and disable', () => {
  it('wraps the existing status line, keeps its options and later edits, and unwraps it', () => {
    fs.writeFileSync(settingsFile, JSON.stringify({ model: 'opus', statusLine: original }));
    m.enableLiveUsage();
    expect(settings()).toEqual({ model: 'opus', statusLine: { ...original, command: `${run} --pass | echo mine` } });
    m.enableLiveUsage();
    expect(settings().statusLine.command).toBe(`${run} --pass | echo mine`);
    expect(m.liveUsageEnabled()).toBe(true);
    fs.writeFileSync(
      settingsFile,
      JSON.stringify({ ...settings(), statusLine: { ...settings().statusLine, padding: 0 } }),
    );
    m.disableLiveUsage();
    expect(settings()).toEqual({ model: 'opus', statusLine: { ...original, padding: 0 } });
    expect(fs.existsSync(m.liveDir)).toBe(false);
    expect(m.liveUsageEnabled()).toBe(false);
  });

  it('writes through a linked settings file and keeps the link', () => {
    const real = path.join(m.claudeDir, 'dotfiles-settings.json');
    fs.writeFileSync(real, JSON.stringify({ statusLine: original }));
    try {
      fs.symlinkSync(real, settingsFile, 'file');
    } catch {
      fs.rmSync(real);
      return;
    }
    try {
      m.enableLiveUsage();
      expect(fs.lstatSync(settingsFile).isSymbolicLink()).toBe(true);
      expect(JSON.parse(fs.readFileSync(real, 'utf8')).statusLine.command).toBe(`${run} --pass | echo mine`);
      m.disableLiveUsage();
      expect(JSON.parse(fs.readFileSync(real, 'utf8'))).toEqual({ statusLine: original });
    } finally {
      fs.rmSync(settingsFile);
      fs.rmSync(real);
    }
  });

  it('adds a status line when there is none and removes it again', () => {
    m.enableLiveUsage();
    expect(settings()).toEqual({ statusLine: { type: 'command', command: run } });
    if (process.platform !== 'win32') expect(fs.statSync(settingsFile).mode & 0o777).toBe(0o600);
    m.disableLiveUsage();
    expect(settings()).toEqual({});
  });

  it('leaves a status line the user replaced, and files it does not own', () => {
    m.enableLiveUsage();
    fs.writeFileSync(path.join(m.liveDir, 'mine.txt'), 'keep');
    fs.writeFileSync(settingsFile, JSON.stringify({ statusLine: original }));
    m.disableLiveUsage();
    expect(settings()).toEqual({ statusLine: original });
    expect(fs.readdirSync(m.liveDir)).toEqual(['mine.txt']);
  });

  it('refuses a compound status line command', () => {
    for (const command of ['cd x && ./render', 'a; b', 'a | b', 'a > log']) {
      fs.writeFileSync(settingsFile, JSON.stringify({ statusLine: { type: 'command', command } }));
      expect(() => m.enableLiveUsage()).toThrow('runs several commands or redirects');
      expect(settings().statusLine.command).toBe(command);
    }
  });

  it('refuses broken settings without touching them, and needs node on PATH', () => {
    for (const text of ['{ broken', '[]']) {
      fs.writeFileSync(settingsFile, text);
      expect(() => m.enableLiveUsage()).toThrow(`${settingsFile} is not valid JSON. Fix it, then try again.`);
      expect(() => m.disableLiveUsage()).toThrow('is not valid JSON');
      expect(fs.readFileSync(settingsFile, 'utf8')).toBe(text);
      expect(m.liveUsageEnabled()).toBe(false);
    }
    expect(fs.existsSync(m.liveDir)).toBe(false);
    fs.rmSync(settingsFile);
    const keys = Object.keys(process.env).filter((k) => k.toUpperCase() === 'PATH');
    const before = keys.map((k) => process.env[k]);
    keys.forEach((k) => (process.env[k] = ''));
    try {
      expect(() => m.enableLiveUsage()).toThrow('Live Claude usage needs Node.js on PATH.');
    } finally {
      keys.forEach((k, i) => (process.env[k] = before[i]));
    }
  });

  it('rewrites an outdated script only while enabled', () => {
    m.installScript();
    expect(fs.existsSync(script)).toBe(false);
    m.enableLiveUsage();
    const body = fs.readFileSync(script, 'utf8');
    fs.rmSync(m.liveDir, { recursive: true });
    m.installScript();
    expect(fs.readFileSync(script, 'utf8')).toBe(body);
    fs.writeFileSync(script, 'old');
    m.enableLiveUsage();
    expect(fs.readFileSync(script, 'utf8')).toBe(body);
    m.installScript();
    expect(fs.readFileSync(script, 'utf8')).toBe(body);
  });
});

describe('status line script', () => {
  const limits = { five_hour: { used_percentage: 42, resets_at: 1781532000 } };
  const input = JSON.stringify({ model: { display_name: 'Opus' }, rate_limits: limits });
  const exec = (args: string[], text: string) =>
    execFileSync(process.execPath, [script, ...args], {
      input: text,
      env: { ...process.env, CLAUDE_CONFIG_DIR: m.claudeDir },
    }).toString();
  const saved = () => JSON.parse(fs.readFileSync(m.liveUsageFile, 'utf8'));

  it('passes the input on with --pass and saves the limits with the account', () => {
    account('acc-1');
    m.enableLiveUsage();
    expect(exec(['--pass'], input)).toBe(input);
    expect(saved()).toEqual({ fetchedAtMs: expect.any(Number), accountUuid: 'acc-1', rate_limits: limits });
  });

  it('keeps the time while the limits and account stay the same', () => {
    account('acc-1');
    m.enableLiveUsage();
    exec([], input);
    fs.writeFileSync(m.liveUsageFile, JSON.stringify({ ...saved(), fetchedAtMs: 5 }));
    exec([], input);
    expect(saved().fetchedAtMs).toBe(5);
    account('acc-2');
    exec([], input);
    expect(saved()).toMatchObject({ accountUuid: 'acc-2' });
    expect(saved().fetchedAtMs).not.toBe(5);
  });

  it('keeps the newer number of each window and fills in a missing one', () => {
    account('acc-1');
    m.enableLiveUsage();
    const send = (limits: unknown) => exec([], JSON.stringify({ rate_limits: limits }));
    const at = (pct: number, resets: number) => ({ used_percentage: pct, resets_at: resets });
    const stamp = () => fs.writeFileSync(m.liveUsageFile, JSON.stringify({ ...saved(), fetchedAtMs: 1 }));
    send({ five_hour: at(40, 100) });
    stamp();
    send({ five_hour: at(30, 100) });
    send({ five_hour: at(90, 50) });
    expect(saved()).toEqual({ fetchedAtMs: 1, accountUuid: 'acc-1', rate_limits: { five_hour: at(40, 100) } });
    send({ seven_day: at(9, 300) });
    expect(saved().rate_limits).toEqual({ five_hour: at(40, 100), seven_day: at(9, 300) });
    send({ five_hour: at(41, 100) });
    expect(saved().rate_limits.five_hour).toEqual(at(41, 100));
    send({ five_hour: at(5, 200) });
    expect(saved().rate_limits.five_hour).toEqual(at(5, 200));
    fs.writeFileSync(
      m.liveUsageFile,
      JSON.stringify({ fetchedAtMs: 1, accountUuid: 'acc-1', rate_limits: { five_hour: { used_percentage: 70 } } }),
    );
    send({ five_hour: at(3, 400) });
    expect(saved().rate_limits.five_hour).toEqual(at(3, 400));
  });

  it('prints and saves nothing without limits or valid input', () => {
    account('acc-1');
    m.enableLiveUsage();
    for (const text of ['{"model":{}}', 'not json']) expect(exec([], text)).toBe('');
    expect(fs.existsSync(m.liveUsageFile)).toBe(false);
  });
});

describe('claude.usage with live data', () => {
  const NOW = Date.parse('2026-06-15T12:00:00Z');

  beforeEach(() => jest.useFakeTimers({ now: NOW }));
  afterEach(() => jest.useRealTimers());

  function write(cacheAt: number, liveAt: number, live: unknown = undefined, liveAccount = 'acc-1') {
    fs.writeFileSync(
      m.claudeAccountFile,
      JSON.stringify({
        oauthAccount: { accountUuid: 'acc-1', organizationType: 'claude_max' },
        cachedUsageUtilization: {
          fetchedAtMs: cacheAt,
          accountUuid: 'acc-1',
          utilization: { five_hour: { utilization: 10 } },
        },
      }),
    );
    fs.mkdirSync(m.liveDir, { recursive: true });
    fs.writeFileSync(settingsFile, JSON.stringify({ statusLine: { type: 'command', command: run } }));
    fs.writeFileSync(
      m.liveUsageFile,
      JSON.stringify({
        fetchedAtMs: liveAt,
        accountUuid: liveAccount,
        rate_limits: live ?? {
          five_hour: { used_percentage: 55, resets_at: NOW / 1000 + 3600 },
          seven_day: { used_percentage: 20 },
        },
      }),
    );
  }

  const cacheOnly = [{ label: 'Session (5hr)', percent: 10, resetsAt: null }];

  it('uses whichever is newer, the live numbers or the /usage cache', async () => {
    write(NOW - 60_000, NOW - 1000);
    expect((await m.claude.usage()).limits).toEqual([
      { label: 'Session (5hr)', percent: 55, resetsAt: NOW + 3600_000 },
      { label: 'Weekly (7 day)', percent: 20, resetsAt: null },
    ]);
    write(NOW - 1000, NOW - 60_000);
    expect((await m.claude.usage()).limits).toEqual(cacheOnly);
  });

  it('says live numbers refresh after the next reply when they are old', async () => {
    write(NOW - 5 * 3600_000, NOW - 2 * 3600_000);
    const u = await m.claude.usage();
    expect(u.stale).toBe(true);
    expect(u.note).toBe('As of 2h ago. It updates after the next Claude Code reply.');
  });

  it('keeps weekly per-model limits from the cache and ignores a bad reset time', async () => {
    write(NOW - 60_000, NOW - 1000, { five_hour: { used_percentage: 55, resets_at: 1e300 } });
    const cache = JSON.parse(fs.readFileSync(m.claudeAccountFile, 'utf8'));
    cache.cachedUsageUtilization.utilization.seven_day_opus = { utilization: 39.5 };
    fs.writeFileSync(m.claudeAccountFile, JSON.stringify(cache));
    const u = await m.claude.usage();
    expect(u.limits).toEqual([{ label: 'Session (5hr)', percent: 55, resetsAt: null }]);
    expect(u.extra).toEqual(['Weekly opus: 40%']);
  });

  it('ignores live data of another account, from the future, or without usable windows', async () => {
    write(NOW - 1000, NOW, undefined, 'acc-2');
    expect((await m.claude.usage()).limits).toEqual(cacheOnly);
    write(NOW - 1000, NOW + 60_000);
    expect((await m.claude.usage()).limits).toEqual(cacheOnly);
    write(NOW - 1000, NOW, { five_hour: { used_percentage: 'x' } });
    expect((await m.claude.usage()).limits).toEqual(cacheOnly);
    write(NOW - 1000, NOW, 'nope');
    expect((await m.claude.usage()).limits).toEqual(cacheOnly);
  });
});

describe('config path', () => {
  it('refuses a Claude config folder the shell would change', () => {
    const before = process.env.CLAUDE_CONFIG_DIR;
    process.env.CLAUDE_CONFIG_DIR = path.join(m.claudeDir, 'odd$dir');
    try {
      expect(() => load().enableLiveUsage()).toThrow('the path has a character the shell would change');
    } finally {
      process.env.CLAUDE_CONFIG_DIR = before;
    }
  });
});
