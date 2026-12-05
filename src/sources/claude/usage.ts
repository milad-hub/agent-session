import * as fs from 'fs';
import * as path from 'path';
import { readJson } from '../../util/files';

export interface SharedUsage {
  at?: number;
  data?: Record<string, any>;
  backoff?: number;
  nextTryAt?: number;
  error?: string;
}

let sharedUsageFile: string | undefined;

export function setSharedUsageFile(file: string | undefined): void {
  sharedUsageFile = file;
}

function writeSharedUsage(value: SharedUsage): void {
  if (!sharedUsageFile) return;
  try {
    fs.mkdirSync(path.dirname(sharedUsageFile), { recursive: true });
    fs.writeFileSync(sharedUsageFile, JSON.stringify(value));
  } catch {}
}

export async function fetchClaudeUsage(token: string, force: boolean): Promise<SharedUsage> {
  const shared: SharedUsage = sharedUsageFile ? readJson(sharedUsageFile) : {};
  const now = Date.now();
  if (!force && shared.at && now - shared.at < 5 * 60 * 1000) return shared;
  if (!force && shared.nextTryAt && now < shared.nextTryAt) return shared;
  writeSharedUsage({ ...shared, nextTryAt: now + 60 * 1000 });
  let next: SharedUsage;
  try {
    const res = await fetch('https://api.anthropic.com/api/oauth/usage', {
      headers: { Authorization: `Bearer ${token}`, 'anthropic-beta': 'oauth-2025-04-20' },
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) {
      next = { at: now, data: (await res.json()) as Record<string, any> };
    } else if (res.status === 429) {
      const backoff = Math.max(
        (Number(res.headers.get('retry-after')) || 0) * 1000,
        Math.min((shared.backoff || 2.5 * 60 * 1000) * 2, 30 * 60 * 1000),
      );
      next = {
        ...shared,
        backoff,
        nextTryAt: now + backoff,
        error: `Rate limited by Anthropic. Next try at ${new Date(now + backoff).toLocaleTimeString()}.`,
      };
    } else {
      next = {
        ...shared,
        nextTryAt: now + 5 * 60 * 1000,
        error:
          res.status === 401 ? 'Login expired. Open Claude Code to refresh it.' : `Usage unavailable (${res.status}).`,
      };
    }
  } catch (e) {
    const err = e as Error & { cause?: { code?: string } };
    next = {
      ...shared,
      nextTryAt: now + 2 * 60 * 1000,
      error: `Usage request failed: ${err.cause?.code || err.message}`,
    };
  }
  writeSharedUsage(next);
  return next;
}
