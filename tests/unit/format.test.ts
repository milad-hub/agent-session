import * as os from 'os';
import * as path from 'path';
import { load } from '../fixtures/impl';

describe('paths', () => {
  afterEach(() => {
    delete process.env.CLAUDE_CONFIG_DIR;
    delete process.env.CODEX_HOME;
  });

  it('defaults to the home folder', () => {
    delete process.env.CLAUDE_CONFIG_DIR;
    delete process.env.CODEX_HOME;
    const m = load();
    expect(m.claudeDir).toBe(path.join(os.homedir(), '.claude'));
    expect(m.claudeAccountFile).toBe(path.join(os.homedir(), '.claude.json'));
    expect(m.projectsDir).toBe(path.join(os.homedir(), '.claude', 'projects'));
    expect(m.codexSessionsDir).toBe(path.join(os.homedir(), '.codex', 'sessions'));
  });

  it('follows CLAUDE_CONFIG_DIR and CODEX_HOME', () => {
    process.env.CLAUDE_CONFIG_DIR = path.join('x', 'claude');
    process.env.CODEX_HOME = path.join('x', 'codex');
    const m = load();
    expect(m.claudeDir).toBe(path.join('x', 'claude'));
    expect(m.claudeAccountFile).toBe(path.join('x', 'claude', '.claude.json'));
    expect(m.projectsDir).toBe(path.join('x', 'claude', 'projects'));
    expect(m.codexSessionsDir).toBe(path.join('x', 'codex', 'sessions'));
  });
});

describe('formatting', () => {
  const m = load();

  afterEach(() => jest.useRealTimers());

  it('encodes every non-alphanumeric character as a dash', () => {
    expect(m.encodeProject('c:\\Users\\me\\Desktop\\work')).toBe('c--Users-me-Desktop-work');
    expect(m.encodeProject('/home/me/my.repo_x')).toBe('-home-me-my-repo-x');
  });

  it('normalizes paths, keeping case only on Linux, and strips the long-path prefixes', () => {
    const fold = (p: string) => (process.platform === 'linux' ? p : p.toLowerCase());
    expect(m.normalizePath('\\\\?\\' + path.resolve('A', 'B'))).toBe(fold(path.resolve('A', 'B')));
    expect(m.normalizePath(path.join('Some', '..', 'Dir'))).toBe(fold(path.resolve('Dir')));
    expect(m.foldCase('AbC')).toBe(fold('AbC'));
    if (process.platform === 'win32') {
      expect(m.normalizePath('\\\\?\\UNC\\Server\\Share\\Repo')).toBe('\\\\server\\share\\repo');
    }
  });

  it('formats relative times', () => {
    jest.useFakeTimers({ now: new Date('2026-06-15T12:00:00Z') });
    const now = Date.now();
    expect(m.relativeTime(now - 59 * 1000)).toBe('now');
    expect(m.relativeTime(now - 60 * 1000)).toBe('1m');
    expect(m.relativeTime(now - 3599 * 1000)).toBe('59m');
    expect(m.relativeTime(now - 3600 * 1000)).toBe('1h');
    expect(m.relativeTime(now - 86399 * 1000)).toBe('23h');
    expect(m.relativeTime(now - 3 * 86400 * 1000)).toBe('3d');
  });

  it('formats dates in en-GB, with the year only when it differs', () => {
    jest.useFakeTimers({ now: new Date('2026-06-15T12:00:00Z') });
    expect(m.formatDate(Date.parse('2026-03-04T05:06:00Z'))).toBe('4 Mar, 05:06');
    expect(m.formatDate(Date.parse('2025-12-31T23:59:00Z'))).toBe('31 Dec 2025, 23:59');
    const env = jest.requireMock('vscode').env;
    env.language = '';
    expect(m.formatDate(Date.parse('2026-03-04T05:06:00Z'))).toBe('Mar 4, 05:06');
    env.language = 'en-GB';
  });

  it('labels limit windows', () => {
    expect(m.windowLabel(300)).toBe('Session (5hr)');
    expect(m.windowLabel(10080)).toBe('Weekly (7 day)');
    expect(m.windowLabel(120)).toBe('2h window');
    expect(m.windowLabel(2880)).toBe('2 day window');
  });

  it('accepts only session UUIDs', () => {
    const id = '0198a3c2-5f1e-7b2a-9c4d-1e2f3a4b5c6d';
    expect(m.safeId(id)).toBe(id);
    expect(m.safeId(id.toUpperCase())).toBe(id.toUpperCase());
    expect(() => m.safeId('a1-B2')).toThrow('Unexpected session id: a1-B2');
    expect(() => m.safeId(`--${id}`)).toThrow();
    expect(() => m.safeId(`${id} --flag`)).toThrow();
    expect(() => m.safeId('x; rm -rf /')).toThrow('Unexpected session id: x; rm -rf /');
    expect(() => m.safeId('')).toThrow();
  });

  it('maps a percentage to one of 51 bar glyphs', () => {
    expect(m.meter(0)).toBe('$(agent-bar-0)');
    expect(m.meter(51)).toBe('$(agent-bar-26)');
    expect(m.meter(100)).toBe('$(agent-bar-50)');
    expect(m.meter(150)).toBe('$(agent-bar-50)');
    expect(m.meter(-5)).toBe('$(agent-bar-0)');
  });

  it('formats a countdown', () => {
    expect(m.clock(-1000)).toBe('00:00');
    expect(m.clock((3 * 3600 + 7 * 60) * 1000)).toBe('03:07');
    expect(m.clock((2 * 86400 + 5 * 3600 + 1 * 60) * 1000)).toBe('2d 05:01');
  });
});
