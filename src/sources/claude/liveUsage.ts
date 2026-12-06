import * as fs from 'fs';
import * as path from 'path';
import { claudeDir } from '../../util/paths';
import { readJson } from '../../util/files';
import { onPath } from '../codex/executable';

export const liveDir = path.join(claudeDir, 'agent-session');
export const liveUsageFile = path.join(liveDir, 'usage.json');
const scriptFile = path.join(liveDir, 'statusline.js');
const settingsFile = path.join(claudeDir, 'settings.json');
const run = `node "${process.platform === 'win32' ? scriptFile.replace(/\\/g, '/') : scriptFile}"`;
const pass = `${run} --pass | `;

const SCRIPT = `const fs = require('fs');
const pick = (a, b) => {
  if (!a || !b) return a || b;
  const ra = Number(a.resets_at) || 0;
  const rb = Number(b.resets_at) || 0;
  if (ra !== rb) return ra > rb ? a : b;
  return a.used_percentage >= b.used_percentage ? a : b;
};
const os = require('os');
const path = require('path');
const chunks = [];
process.stdin.on('data', (c) => chunks.push(c));
process.stdin.on('end', () => {
  const input = Buffer.concat(chunks);
  if (process.argv.includes('--pass')) process.stdout.write(input);
  try {
    const limits = JSON.parse(input.toString('utf8')).rate_limits;
    if (!limits || !(limits.five_hour || limits.seven_day)) return;
    const file = path.join(__dirname, 'usage.json');
    let old = {};
    try {
      old = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {}
    const config = process.env.CLAUDE_CONFIG_DIR;
    const account = JSON.parse(fs.readFileSync(config ? path.join(config, '.claude.json') : path.join(os.homedir(), '.claude.json'), 'utf8'));
    const accountUuid = account.oauthAccount && account.oauthAccount.accountUuid;
    const same = (old.accountUuid === accountUuid && old.rate_limits) || {};
    const merged = {};
    for (const k of ['five_hour', 'seven_day']) {
      const w = pick(limits[k], same[k]);
      if (w) merged[k] = w;
    }
    if (JSON.stringify(merged) === JSON.stringify(same)) return;
    const tmp = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ fetchedAtMs: Date.now(), accountUuid, rate_limits: merged }));
    fs.renameSync(tmp, file);
  } catch {}
});
`;

interface StatusLine {
  type?: string;
  command?: string;
  [key: string]: unknown;
}

type Settings = { statusLine?: StatusLine } & Record<string, unknown>;

function readSettings(): Settings {
  if (!fs.existsSync(settingsFile)) return {};
  try {
    const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    if (settings && typeof settings === 'object' && !Array.isArray(settings)) return settings;
  } catch {}
  throw new Error(`${settingsFile} is not valid JSON. Fix it, then try again.`);
}

function writeSettings(settings: Settings): void {
  const target = fs.existsSync(settingsFile) ? fs.realpathSync(settingsFile) : settingsFile;
  const tmp = `${target}.${process.pid}.tmp`;
  const mode = fs.existsSync(target) ? fs.statSync(target).mode & 0o777 : 0o600;
  fs.writeFileSync(tmp, JSON.stringify(settings, null, 2) + '\n', { mode });
  fs.chmodSync(tmp, mode);
  fs.renameSync(tmp, target);
}

function wrapped(command: unknown): boolean {
  return command === run || (typeof command === 'string' && command.startsWith(pass));
}

export function liveUsageEnabled(): boolean {
  try {
    return wrapped(readSettings().statusLine?.command);
  } catch {
    return false;
  }
}

export function installScript(): void {
  if (!liveUsageEnabled()) return;
  if (fs.existsSync(scriptFile) && fs.readFileSync(scriptFile, 'utf8') === SCRIPT) return;
  fs.mkdirSync(liveDir, { recursive: true });
  fs.writeFileSync(scriptFile, SCRIPT);
}

export function enableLiveUsage(): void {
  if (/["$`%!]/.test(scriptFile)) {
    throw new Error(`Live Claude usage cannot use ${claudeDir}: the path has a character the shell would change.`);
  }
  if (!onPath('node')) throw new Error('Live Claude usage needs Node.js on PATH.');
  const settings = readSettings();
  const current = settings.statusLine;
  if (wrapped(current?.command)) return installScript();
  const own = current?.type === 'command' && typeof current.command === 'string' && current.command.trim();
  if (own && /[;&|\n<>]/.test(own)) {
    throw new Error(
      'Your Claude Code status line command runs several commands or redirects. Put it in a script file, set that as the command, then try again.',
    );
  }
  fs.mkdirSync(liveDir, { recursive: true });
  fs.writeFileSync(scriptFile, SCRIPT);
  settings.statusLine = { ...current, type: 'command', command: own ? pass + own : run };
  writeSettings(settings);
}

export function disableLiveUsage(): void {
  const settings = readSettings();
  const command = settings.statusLine?.command;
  if (wrapped(command)) {
    if (command === run) delete settings.statusLine;
    else settings.statusLine = { ...settings.statusLine, command: (command as string).slice(pass.length) };
    writeSettings(settings);
  }
  for (const f of [scriptFile, liveUsageFile]) fs.rmSync(f, { force: true });
  try {
    fs.rmdirSync(liveDir);
  } catch {}
}

function resetTime(seconds: unknown): string | null {
  const date = new Date(typeof seconds === 'number' ? seconds * 1000 : NaN);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function readLiveUsage():
  { fetchedAtMs: number; accountUuid: unknown; utilization: Record<string, unknown> } | undefined {
  const live = readJson(liveUsageFile);
  const limits = live?.rate_limits;
  if (!limits || typeof limits !== 'object' || !Number.isFinite(live.fetchedAtMs)) return undefined;
  const utilization: Record<string, unknown> = {};
  for (const key of ['five_hour', 'seven_day']) {
    const w = limits[key];
    if (typeof w?.used_percentage !== 'number') continue;
    utilization[key] = {
      utilization: w.used_percentage,
      resets_at: resetTime(w.resets_at),
    };
  }
  return Object.keys(utilization).length
    ? { fetchedAtMs: live.fetchedAtMs, accountUuid: live.accountUuid, utilization }
    : undefined;
}
