import * as fs from 'fs';
import * as path from 'path';
import { tempHome } from '../fixtures/env';
import { load } from '../fixtures/impl';

tempHome();
const m = load();
const NOW = Date.parse('2026-06-15T12:00:00Z');
const HOUR = 60 * 60 * 1000;
const fetchMock = jest.fn();

function account(cache: unknown, oauth: Record<string, unknown> = { accountUuid: 'acc-1' }) {
  fs.writeFileSync(
    m.claudeAccountFile,
    JSON.stringify({
      oauthAccount: { emailAddress: 'me@example.com', organizationType: 'claude_max', ...oauth },
      cachedUsageUtilization: cache,
    }),
  );
}

const cache = (extra: Record<string, unknown> = {}) => ({
  fetchedAtMs: NOW - 1000,
  accountUuid: 'acc-1',
  utilization: { five_hour: { utilization: 70 } },
  ...extra,
});

const unavailable = { email: 'me@example.com', plan: 'max', error: 'Run /usage in Claude Code to load usage.' };

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  jest.useRealTimers();
  expect(fetchMock).not.toHaveBeenCalled();
});

describe('claude.usage', () => {
  it('maps the cached windows and extra weekly limits, keeping the cache time', async () => {
    account(
      cache({
        utilization: {
          five_hour: { utilization: 41.6, resets_at: '2026-06-15T14:00:00Z' },
          seven_day: { utilization: 12, resets_at: null },
          seven_day_opus: { utilization: 39.5 },
          seven_day_sonnet_4: { utilization: null },
          seven_day_x: null,
        },
      }),
    );
    expect(await m.claude.usage()).toEqual({
      email: 'me@example.com',
      plan: 'max',
      at: NOW - 1000,
      stale: false,
      credits: undefined,
      limits: [
        { label: 'Session (5hr)', percent: 42, resetsAt: Date.parse('2026-06-15T14:00:00Z'), windowMs: 18_000_000 },
        { label: 'Weekly (7 day)', percent: 12, resetsAt: null, windowMs: 604_800_000 },
        { label: 'Weekly opus', percent: 40, resetsAt: null, windowMs: 604_800_000 },
      ],
    });
  });

  it('adds the organization name for team and enterprise plans only', async () => {
    account(cache(), { accountUuid: 'acc-1', organizationType: 'claude_team', organizationName: 'Acme' });
    expect((await m.claude.usage()).org).toBe('Acme');
    account(cache(), { accountUuid: 'acc-1', organizationName: 'Personal org' });
    expect((await m.claude.usage()).org).toBeUndefined();
  });

  it('reads usage credits, an out-of-credits warning, and odd currencies', async () => {
    const credits = async (extra_usage: unknown) => {
      account(cache({ utilization: { five_hour: { utilization: 1 }, extra_usage } }));
      return (await m.claude.usage()).credits;
    };
    expect(await credits({ monthly_limit: 1500, used_credits: 7, utilization: 0.4, currency: 'GBP' })).toEqual({
      percent: 0,
      spent: '£0.07 / £15.00 spent',
    });
    expect(
      await credits({ monthly_limit: 4000, decimal_places: 2, utilization: 0, disabled_reason: 'out_of_credits' }),
    ).toBeUndefined();
    expect(await credits({ monthly_limit: 500, used_credits: 250, utilization: 50, currency: '??' })).toEqual({
      percent: 50,
      spent: '2.50 / 5.00 spent',
    });
    expect((await credits({ monthly_limit: 4000, decimal_places: 2 }))?.spent).toBe('0.00 / 40.00 spent');
    expect((await credits({ monthly_limit: 4000, decimal_places: 0 }))?.spent).toBe('0 / 4000 spent');
    expect((await credits({ monthly_limit: 100 }))?.percent).toBe(0);
    expect(await credits({ monthly_limit: null })).toBeUndefined();
    expect(await credits(null)).toBeUndefined();
  });

  it('counts a window whose reset time has passed as 0 % and drops missing windows', async () => {
    account(
      cache({
        utilization: {
          five_hour: { utilization: 90, resets_at: '2026-06-15T11:00:00Z' },
          seven_day: { utilization: null },
        },
      }),
    );
    expect((await m.claude.usage()).limits).toEqual([
      { label: 'Session (5hr)', percent: 0, resetsAt: null, windowMs: 18_000_000 },
    ]);
  });

  it('treats extra weekly windows like the main ones', async () => {
    account(
      cache({
        utilization: {
          five_hour: { utilization: 1 },
          seven_day_opus: { utilization: 90, resets_at: '2026-06-15T11:00:00Z' },
          seven_day_sonnet: { utilization: 'x' },
        },
      }),
    );
    expect((await m.claude.usage()).limits.slice(1)).toEqual([
      { label: 'Weekly opus', percent: 0, resetsAt: null, windowMs: 604_800_000 },
    ]);
  });

  it('says how old the numbers are from one minute on', async () => {
    account(cache({ fetchedAtMs: NOW - 59 * 1000 }));
    expect((await m.claude.usage()).note).toBeUndefined();
    account(cache({ fetchedAtMs: NOW - 40 * 60 * 1000 }));
    expect((await m.claude.usage()).note).toBe('As of 40 min ago');
  });

  it('says to run /usage in Claude Code when the cache has no usable numbers', async () => {
    account(cache({ utilization: {} }));
    expect(await m.claude.usage()).toEqual(unavailable);
    account(cache({ utilization: { five_hour: { utilization: 'x' }, seven_day: { utilization: Infinity } } }));
    expect(await m.claude.usage()).toEqual(unavailable);
    account(cache({ utilization: { five_hour: null, seven_day_opus: { utilization: 5 } } }));
    expect(await m.claude.usage()).toEqual(unavailable);
  });

  it('never reads the credentials file', async () => {
    const credentials = path.join(m.claudeDir, '.credentials.json');
    fs.writeFileSync(credentials, JSON.stringify({ claudeAiOauth: { accessToken: 'tok' } }));
    const read = jest.spyOn(jest.requireActual<typeof fs>('fs'), 'readFileSync');
    account(cache());
    expect((await m.claude.usage()).limits[0].percent).toBe(70);
    expect(read.mock.calls.map(([f]) => String(f))).not.toContain(credentials);
    read.mockRestore();
  });

  it('accepts the cache only for the same account, like Claude Code', async () => {
    account(cache({ accountUuid: 'other' }));
    expect(await m.claude.usage()).toEqual(unavailable);
    account(cache({ accountUuid: undefined }));
    expect(await m.claude.usage()).toEqual(unavailable);
    account(cache(), {});
    expect(await m.claude.usage()).toEqual(unavailable);
    account(cache({ accountUuid: undefined }), {});
    expect((await m.claude.usage()).limits[0].percent).toBe(70);
  });

  it('shows older numbers with their age and how to refresh them, but no future ones', async () => {
    account(cache({ fetchedAtMs: NOW }));
    expect((await m.claude.usage()).at).toBe(NOW);
    account(cache({ fetchedAtMs: NOW - HOUR }));
    expect((await m.claude.usage()).note).toBe('As of 60 min ago');
    expect((await m.claude.usage()).stale).toBe(false);
    account(
      cache({
        fetchedAtMs: NOW - 17 * HOUR,
        utilization: {
          five_hour: { utilization: 80, resets_at: '2026-06-14T23:00:00Z' },
          seven_day: { utilization: 34, resets_at: '2026-06-18T00:00:00Z' },
        },
      }),
    );
    const old = await m.claude.usage();
    expect(old.at).toBe(NOW - 17 * HOUR);
    expect(old.limits.map((l: any) => l.percent)).toEqual([0, 34]);
    expect(old.stale).toBe(true);
    expect(old.note).toBe('As of 17h ago. Run /usage in Claude Code to refresh.');
    account(cache({ fetchedAtMs: null }));
    expect(await m.claude.usage()).toEqual(unavailable);
    account(cache({ fetchedAtMs: '1' }));
    expect(await m.claude.usage()).toEqual(unavailable);
    account(cache({ fetchedAtMs: NOW + 1 }));
    expect(await m.claude.usage()).toEqual(unavailable);
    account(cache({ fetchedAtMs: undefined }));
    expect(await m.claude.usage()).toEqual(unavailable);
  });

  it('says to run /usage in Claude Code when there is no cache or no account file', async () => {
    account(undefined);
    expect(await m.claude.usage()).toEqual(unavailable);
    account(cache({ utilization: undefined }));
    expect(await m.claude.usage()).toEqual(unavailable);
    account(cache(), { accountUuid: 'acc-1', organizationType: 42 });
    expect((await m.claude.usage()).plan).toBeUndefined();
    fs.rmSync(m.claudeAccountFile);
    expect(await m.claude.usage()).toEqual({
      email: undefined,
      plan: undefined,
      error: 'Run /usage in Claude Code to load usage.',
    });
  });
});
