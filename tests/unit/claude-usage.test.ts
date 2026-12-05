import * as fs from 'fs';
import * as path from 'path';
import { tempHome } from '../fixtures/env';
import { load } from '../fixtures/impl';

const home = tempHome();
const m = load();
const NOW = Date.parse('2026-06-15T12:00:00Z');
const shared = path.join(home.root, 'storage', 'claude-usage.json');
const fetchMock = jest.fn();

function response(status: number, body: unknown = {}, headers: Record<string, string> = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
  };
}

function writeShared(value: unknown) {
  fs.mkdirSync(path.dirname(shared), { recursive: true });
  fs.writeFileSync(shared, JSON.stringify(value));
}

const readShared = () => JSON.parse(fs.readFileSync(shared, 'utf8'));

function signIn(token: string | undefined, account: unknown = {}) {
  fs.writeFileSync(
    path.join(m.claudeDir, '.credentials.json'),
    JSON.stringify({ claudeAiOauth: { accessToken: token, subscriptionType: 'max' } }),
  );
  fs.writeFileSync(m.claudeAccountFile, JSON.stringify(account));
}

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
  fs.rmSync(path.dirname(shared), { recursive: true, force: true });
  m.setSharedUsageFile(shared);
});

afterEach(() => jest.useRealTimers());

describe('fetchClaudeUsage', () => {
  it('calls the usage endpoint and shares the result', async () => {
    fetchMock.mockResolvedValue(response(200, { five_hour: { utilization: 10 } }));
    const result = await m.fetchClaudeUsage('tok', false);
    expect(fetchMock).toHaveBeenCalledWith('https://api.anthropic.com/api/oauth/usage', {
      headers: { Authorization: 'Bearer tok', 'anthropic-beta': 'oauth-2025-04-20' },
      signal: expect.anything(),
    });
    expect(result).toEqual({ at: NOW, data: { five_hour: { utilization: 10 } } });
    expect(readShared()).toEqual(result);
  });

  it('reuses a shared result younger than 5 minutes unless forced', async () => {
    writeShared({ at: NOW - 4 * 60 * 1000, data: { x: 1 } });
    expect(await m.fetchClaudeUsage('tok', false)).toEqual({ at: NOW - 4 * 60 * 1000, data: { x: 1 } });
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValue(response(200, { y: 2 }));
    expect(await m.fetchClaudeUsage('tok', true)).toEqual({ at: NOW, data: { y: 2 } });
  });

  it('waits until nextTryAt unless forced', async () => {
    writeShared({ nextTryAt: NOW + 1000, error: 'wait' });
    expect(await m.fetchClaudeUsage('tok', false)).toEqual({ nextTryAt: NOW + 1000, error: 'wait' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('claims the next minute before the request goes out', async () => {
    let during: unknown;
    fetchMock.mockImplementation(async () => {
      during = readShared();
      return response(200, {});
    });
    await m.fetchClaudeUsage('tok', false);
    expect(during).toEqual({ nextTryAt: NOW + 60 * 1000 });
  });

  it('backs off on 429, doubling from 5 to 30 minutes or following retry-after', async () => {
    fetchMock.mockResolvedValue(response(429));
    const first = await m.fetchClaudeUsage('tok', true);
    expect(first.backoff).toBe(5 * 60 * 1000);
    expect(first.nextTryAt).toBe(NOW + 5 * 60 * 1000);
    expect(first.error).toMatch(/^Rate limited by Anthropic\. Next try at .+\.$/);
    expect((await m.fetchClaudeUsage('tok', true)).backoff).toBe(10 * 60 * 1000);
    writeShared({ backoff: 25 * 60 * 1000 });
    expect((await m.fetchClaudeUsage('tok', true)).backoff).toBe(30 * 60 * 1000);
    fetchMock.mockResolvedValue(response(429, {}, { 'retry-after': '3600' }));
    expect((await m.fetchClaudeUsage('tok', true)).backoff).toBe(3600 * 1000);
  });

  it('keeps the previous data with an error on other failures', async () => {
    writeShared({ at: NOW - 10 * 60 * 1000, data: { old: true } });
    fetchMock.mockResolvedValue(response(401));
    expect(await m.fetchClaudeUsage('tok', false)).toEqual({
      at: NOW - 10 * 60 * 1000,
      data: { old: true },
      nextTryAt: NOW + 5 * 60 * 1000,
      error: 'Login expired. Open Claude Code to refresh it.',
    });
    fetchMock.mockResolvedValue(response(500));
    expect((await m.fetchClaudeUsage('tok', true)).error).toBe('Usage unavailable (500).');
    fetchMock.mockRejectedValue(Object.assign(new Error('fetch failed'), { cause: { code: 'ENOTFOUND' } }));
    const failed = await m.fetchClaudeUsage('tok', true);
    expect(failed.error).toBe('Usage request failed: ENOTFOUND');
    expect(failed.nextTryAt).toBe(NOW + 2 * 60 * 1000);
    fetchMock.mockRejectedValue(new Error('boom'));
    expect((await m.fetchClaudeUsage('tok', true)).error).toBe('Usage request failed: boom');
  });

  it('works without a shared file', async () => {
    m.setSharedUsageFile(undefined);
    fetchMock.mockResolvedValue(response(200, { z: 1 }));
    expect(await m.fetchClaudeUsage('tok', false)).toEqual({ at: NOW, data: { z: 1 } });
    expect(fs.existsSync(shared)).toBe(false);
  });
});

describe('claude.usage', () => {
  const account = (extra: unknown = {}) => ({
    oauthAccount: { emailAddress: 'me@example.com', accountUuid: 'acc-1' },
    ...(extra as object),
  });

  it('asks to sign in without a token', async () => {
    signIn(undefined, account());
    expect(await m.claude.usage()).toEqual({ email: 'me@example.com', error: 'Sign in to Claude Code to see usage.' });
  });

  it('maps the fetched windows and extra weekly limits', async () => {
    signIn('tok', account());
    fetchMock.mockResolvedValue(
      response(200, {
        five_hour: { utilization: 41.6, resets_at: '2026-06-15T14:00:00Z' },
        seven_day: { utilization: 12, resets_at: null },
        seven_day_opus: { utilization: 39.5 },
        seven_day_sonnet_4: { utilization: null },
        seven_day_x: null,
      }),
    );
    expect(await m.claude.usage()).toEqual({
      email: 'me@example.com',
      plan: 'max',
      at: NOW,
      extra: ['Weekly opus: 40%'],
      limits: [
        { label: 'Session (5hr)', percent: 42, resetsAt: Date.parse('2026-06-15T14:00:00Z') },
        { label: 'Weekly (7 day)', percent: 12, resetsAt: null },
      ],
    });
  });

  it('counts a window whose reset time has passed as 0 % and drops missing windows', async () => {
    signIn('tok', account());
    fetchMock.mockResolvedValue(
      response(200, {
        five_hour: { utilization: 90, resets_at: '2026-06-15T11:00:00Z' },
        seven_day: { utilization: null },
      }),
    );
    expect((await m.claude.usage()).limits).toEqual([{ label: 'Session (5hr)', percent: 0, resetsAt: null }]);
  });

  it('uses the newer of the fetched result and Claude Code own cache', async () => {
    const cache = { fetchedAtMs: NOW - 1000, accountUuid: 'acc-1', utilization: { five_hour: { utilization: 70 } } };
    signIn('tok', account({ cachedUsageUtilization: cache }));
    writeShared({ at: NOW - 2000, data: { five_hour: { utilization: 20 } } });
    const local = await m.claude.usage();
    expect(local.limits[0].percent).toBe(70);
    expect(local.at).toBe(NOW - 1000);
    writeShared({ at: NOW - 500, data: { five_hour: { utilization: 20 } } });
    expect((await m.claude.usage()).limits[0].percent).toBe(20);
  });

  it('ignores the local cache of another account, and accepts one without an account id', async () => {
    const cache = { fetchedAtMs: NOW, accountUuid: 'other', utilization: { five_hour: { utilization: 70 } } };
    signIn('tok', account({ cachedUsageUtilization: cache }));
    writeShared({ nextTryAt: NOW + 1000, error: 'later' });
    expect(await m.claude.usage()).toEqual({ email: 'me@example.com', plan: 'max', error: 'later' });
    signIn('tok', account({ cachedUsageUtilization: { utilization: { five_hour: { utilization: 5 } } } }));
    const noId = await m.claude.usage();
    expect(noId.limits[0].percent).toBe(5);
    expect(noId.at).toBe(0);
  });

  it('reports a generic error when nothing is known', async () => {
    signIn('tok', {});
    writeShared({ nextTryAt: NOW + 1000 });
    expect(await m.claude.usage()).toEqual({ email: undefined, plan: 'max', error: 'Usage unavailable.' });
  });
});
