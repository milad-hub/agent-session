import { spawn, type ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { readJson } from '../../util/files';
import { claudeAccountFile } from '../../util/paths';

export interface ClaudeAccount {
  oauthAccount: { emailAddress?: string; organizationType?: unknown; organizationName?: unknown; accountUuid?: string };
  cachedUsageUtilization: { accountUuid?: string; fetchedAtMs?: number; utilization?: Record<string, unknown> };
}

interface Backoff {
  failures: number;
  nextTry: number;
}

export const MINUTE = 60 * 1000;
const TIMEOUT = MINUTE;
const MAX_BACKOFF = 60 * MINUTE;
const BACKOFF = 'claude-usage-backoff.json';
const ARGS = [
  '-p',
  '/usage',
  '--model',
  'agent-session-no-model',
  '--no-session-persistence',
  '--strict-mcp-config',
  '--setting-sources',
  'user',
  '--settings',
  JSON.stringify({ disableAllHooks: true, autoMemoryEnabled: false }),
];

let running: Promise<boolean> | undefined;
let active: ChildProcess | undefined;

const CLAUDE_EXE = process.platform === 'win32' ? 'claude.exe' : 'claude';

export function bundledClaude(): string | undefined {
  const ext = vscode.extensions.getExtension('anthropic.claude-code');
  const file = ext?.extensionPath && path.join(ext.extensionPath, 'resources', 'native-binary', CLAUDE_EXE);
  return file && fs.existsSync(file) ? file : undefined;
}

export function claudeBinary(): string | undefined {
  return (
    bundledClaude() ??
    (process.env.PATH || '')
      .split(path.delimiter)
      .filter((d) => !!d && path.isAbsolute(d))
      .map((d) => path.join(d, CLAUDE_EXE))
      .find((f) => fs.existsSync(f))
  );
}

function fetchedAt(): number | undefined {
  const account = readJson<ClaudeAccount>(claudeAccountFile);
  const id = account.oauthAccount?.accountUuid;
  if (!id) return undefined;
  const cached = account.cachedUsageUtilization;
  const at = cached?.accountUuid === id ? cached.fetchedAtMs : undefined;
  return typeof at === 'number' && at <= Date.now() ? at : -Infinity;
}

export function claudeWait(): number {
  return Math.max(5000, (fetchedAt() ?? 0) + MINUTE - Date.now());
}

function claim(lock: string): boolean {
  try {
    fs.mkdirSync(path.dirname(lock), { recursive: true });
    const at = fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs;
    if (at !== undefined && Date.now() - at > 2 * TIMEOUT) fs.rmSync(lock, { recursive: true, force: true });
    fs.mkdirSync(lock);
    return true;
  } catch {
    return false;
  }
}

function run(bin: string, cwd: string): Promise<void> {
  return new Promise((resolve) => {
    const child = spawn(bin, ARGS, {
      cwd,
      stdio: 'ignore',
      windowsHide: true,
      env: { ...process.env, DISABLE_AUTOUPDATER: '1' },
    });
    active = child;
    const done = () => {
      clearTimeout(timer);
      if (active === child) active = undefined;
      resolve();
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      done();
    }, TIMEOUT);
    child.on('error', done);
    child.on('exit', done);
  });
}

export function stopClaudeUsage(): void {
  active?.kill('SIGKILL');
}

async function attempt(bin: string, olderThan: number, dir: string): Promise<boolean> {
  const backoff = path.join(dir, BACKOFF);
  const before = fetchedAt();
  if (before === undefined || Date.now() - before < Math.max(olderThan, MINUTE)) return false;
  await run(bin, dir);
  const ok = (fetchedAt() ?? before) > before;
  if (ok) fs.rmSync(backoff, { force: true });
  else {
    const failures = (readJson<Backoff>(backoff).failures || 0) + 1;
    const nextTry = Date.now() + Math.min(MINUTE * 2 ** failures, MAX_BACKOFF);
    fs.writeFileSync(backoff, JSON.stringify({ failures, nextTry }));
  }
  return ok;
}

export function refreshClaudeUsage(dir: string, olderThan: number, now = false): Promise<boolean> {
  if (running) return running;
  const on = vscode.workspace.getConfiguration('agentSession').get<boolean>('refreshClaudeUsage', true);
  if (on === false || (!now && Date.now() < (readJson<Backoff>(path.join(dir, BACKOFF)).nextTry ?? 0)))
    return Promise.resolve(false);
  const bin = claudeBinary();
  const lock = path.join(dir, 'claude-usage.lock');
  if (!bin || !claim(lock)) return Promise.resolve(false);
  running = attempt(bin, olderThan, dir)
    .finally(() => {
      running = undefined;
      fs.rmSync(lock, { recursive: true, force: true });
    })
    .catch(() => false);
  return running;
}
