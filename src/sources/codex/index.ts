import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { onPath } from '../../util/executable';
import { bundledCodex } from './executable';
import { fileSize, firstLine, isSessionFile, SESSION_ID } from '../../util/files';
import { codexSessionsDir, isOpenFolder, normalizePath, repoPaths } from '../../util/paths';
import { clip } from '../../util/time';
import { confirmOverwrite, runInTerminal, safeId } from '../../util/ui';
import { windowLabel } from '../limits';
import type { Limit, SessionSource } from '../types';
import { codexClient } from './client';

interface Thread {
  id: string;
  cwd?: string | null;
  path?: string | null;
  name?: string | null;
  preview?: string | null;
  updatedAt?: number | null;
  recencyAt?: number | null;
  createdAt?: number | null;
}

interface Page<T> {
  data: T[];
  nextCursor: string | null;
}

interface RateLimits {
  primary?: RateWindow | null;
  secondary?: RateWindow | null;
  credits?: { unlimited?: boolean; balance?: string | null; hasCredits?: boolean } | null;
  planType?: string | null;
  rateLimitReachedType?: string | null;
}

interface RateWindow {
  windowDurationMins: number | null;
  usedPercent: number;
  resetsAt?: number | null;
}

export function codexDayDir(file: string): string {
  const m = /rollout-(\d{4})-(\d{2})-(\d{2})T/.exec(path.basename(file));
  const d = new Date();
  const [y, mo, da] = m
    ? m.slice(1)
    : [String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')];
  return path.join(codexSessionsDir, y, mo, da);
}

const ROLLOUT = /^rollout-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-[0-9a-f-]{36}\.jsonl$/i;

function rolloutStamp(): string {
  const d = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}`;
}

function rolloutMeta(file: string): { id: string; cwd?: string } | undefined {
  try {
    if (!fs.lstatSync(file).isFile()) return undefined;
    const record = JSON.parse(firstLine(file));
    const id = record?.type === 'session_meta' ? record.payload?.id : undefined;
    if (typeof id !== 'string' || !SESSION_ID.test(id)) return undefined;
    return { id, cwd: typeof record.payload.cwd === 'string' ? record.payload.cwd : undefined };
  } catch {
    return undefined;
  }
}

const archivedSessionsDir = path.join(path.dirname(codexSessionsDir), 'archived_sessions');

function rolloutIndex(root: string): Map<string, string> {
  const index = new Map<string, string>();
  if (!fs.existsSync(root)) return index;
  for (const name of fs.readdirSync(root, { recursive: true }) as string[]) {
    const base = path.basename(name);
    if (ROLLOUT.test(base)) index.set(base.slice(-42, -6).toLowerCase(), path.join(root, name));
  }
  return index;
}

export const codex: SessionSource = {
  kind: 'codex',
  name: 'Codex',
  color: '#33B5FF',
  priority: 101,
  installed: () => onPath('codex') || !!bundledCodex(),
  async list(archived, all) {
    const folders = repoPaths();
    if (!folders.length && !all) return [];
    const current = folders.map(normalizePath);
    const threads: Thread[] = [];
    let cursor: string | null = null;
    do {
      const page: Page<Thread> = await codexClient.call('thread/list', {
        limit: 200,
        cursor,
        modelProviders: [],
        ...(all ? {} : { cwd: folders }),
        ...(archived ? { archived } : {}),
      });
      threads.push(...page.data);
      cursor = page.nextCursor;
    } while (cursor);
    return threads
      .filter((t) => all || (t.cwd && current.includes(normalizePath(t.cwd))))
      .map((t) => ({
        id: t.id,
        file: t.path ?? undefined,
        folder: t.cwd ?? undefined,
        label: t.name || clip(t.preview ?? '') || t.id,
        empty: !t.name && !t.preview,
        prompt: t.preview ?? undefined,
        mtimeMs: (t.updatedAt || t.recencyAt || t.createdAt || 0) * 1000,
        size: t.path ? fileSize(t.path) : undefined,
      }));
  },

  resumeCommand: (session) => `codex resume ${safeId(session.id)}`,

  open(session, inTerminal) {
    if (
      inTerminal ||
      !vscode.extensions.getExtension('openai.chatgpt') ||
      (session.folder && !isOpenFolder(session.folder))
    )
      return runInTerminal('Codex', 'codex', ['resume', safeId(session.id)], session.folder, bundledCodex());
    const uri = vscode.Uri.from({ scheme: 'openai-codex', authority: 'route', path: `/local/${session.id}` });
    return vscode.commands.executeCommand('vscode.openWith', uri, 'chatgpt.conversationEditor');
  },

  create() {
    if (!vscode.extensions.getExtension('openai.chatgpt'))
      return runInTerminal('Codex', 'codex', [], undefined, bundledCodex());
    return vscode.commands.executeCommand('chatgpt.newCodexPanel');
  },

  async usage() {
    const [read, { account }] = await Promise.all([
      codexClient.call<{ rateLimits?: RateLimits | null; rateLimitResetCredits?: { availableCount?: number } | null }>(
        'account/rateLimits/read',
      ),
      codexClient.call<{ account?: { email?: string | null; planType?: string | null } | null }>('account/read', {}),
    ]);
    const rateLimits: RateLimits = read.rateLimits ?? {};
    const limit = (w?: RateWindow | null): Limit | undefined =>
      w && w.windowDurationMins
        ? {
            label: windowLabel(w.windowDurationMins),
            percent: Math.round(w.usedPercent),
            resetsAt: w.resetsAt ? w.resetsAt * 1000 : null,
            windowMs: w.windowDurationMins * 60 * 1000,
          }
        : undefined;
    const resets = read.rateLimitResetCredits?.availableCount;
    const credits = rateLimits.credits;
    const balance = credits?.unlimited ? 'unlimited' : credits?.balance;
    const extra = [
      resets ? `Free limit resets available: ${resets}` : '',
      credits?.hasCredits && balance != null && balance !== '' ? `Credits: ${balance}` : '',
    ];
    const reached = rateLimits.rateLimitReachedType;
    if (reached && !/credits_depleted/.test(reached)) {
      const text = reached.replace(/_/g, ' ');
      extra.push(`Limit reached: ${text.charAt(0).toUpperCase()}${text.slice(1)}`);
    }
    return {
      email: account?.email ?? undefined,
      plan: rateLimits.planType || account?.planType || undefined,
      extra: extra.filter(Boolean),
      limits: [limit(rateLimits.primary), limit(rateLimits.secondary)].filter((l): l is Limit => Boolean(l)),
    };
  },

  rename(item, name) {
    return codexClient.call('thread/name/set', { threadId: item.id, name });
  },

  remove(item) {
    return codexClient.call('thread/delete', { threadId: item.id });
  },

  keepPin() {
    return false;
  },

  archive(item) {
    return codexClient.call('thread/archive', { threadId: item.id });
  },

  unarchive(item) {
    return codexClient.call('thread/unarchive', { threadId: item.id });
  },

  exportTo(item, dest) {
    if (!item.file || !fs.existsSync(item.file)) throw new Error(`No rollout file for "${item.label}"`);
    const target = path.join(dest, path.basename(item.file));
    if (!ROLLOUT.test(path.basename(item.file)) || !fs.lstatSync(item.file).isFile())
      throw new Error(`Not a Codex rollout file: ${item.file}`);
    const existing = fs.lstatSync(target, { throwIfNoEntry: false });
    if (existing?.isFile() === false) throw new Error(`Not a file: ${target}`);
    const source = fs.statSync(item.file);
    if (existing && existing.ino === source.ino && existing.dev === source.dev)
      throw new Error("Choose a folder outside the session's own folder.");
    const temp = `${target}.${randomUUID()}.exporting`;
    fs.copyFileSync(item.file, temp, fs.constants.COPYFILE_EXCL);
    try {
      fs.renameSync(temp, target);
    } catch (e) {
      fs.rmSync(temp, { force: true });
      throw e;
    }
  },

  async importFiles(files, locked = new Set()) {
    const current = repoPaths().map(normalizePath);
    const lockedIds = new Set([...locked].map((id) => id.toLowerCase()));
    const skipped: string[] = [];
    const elsewhere = new Set<string>();
    const index = rolloutIndex(codexSessionsDir);
    const archived = rolloutIndex(archivedSessionsDir);
    let count = 0;
    for (const f of files) {
      const meta = rolloutMeta(f);
      if (!meta) {
        const claude = isSessionFile(path.basename(f));
        skipped.push(
          `${path.basename(f)} (${claude ? 'a Claude Code session: import it on the Claude Code tab' : 'not a Codex session'})`,
        );
        continue;
      }
      if (lockedIds.has(meta.id.toLowerCase())) {
        skipped.push(`${path.basename(f)} (locked)`);
        continue;
      }
      const id = meta.id.toLowerCase();
      const existing = index.get(id);
      if (!existing && archived.has(id)) {
        skipped.push(`${path.basename(f)} (archived: unarchive it first)`);
        continue;
      }
      if (existing && rolloutMeta(existing)?.id.toLowerCase() !== id) {
        skipped.push(`${path.basename(f)} (${path.basename(existing)} holds another session)`);
        continue;
      }
      const named = ROLLOUT.test(path.basename(f)) && path.basename(f).toLowerCase().endsWith(`-${id}.jsonl`);
      const dest =
        existing ?? path.join(codexDayDir(f), named ? path.basename(f) : `rollout-${rolloutStamp()}-${meta.id}.jsonl`);
      if (!(await confirmOverwrite(dest))) continue;
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const temp = `${dest}.${randomUUID()}.importing`;
      fs.copyFileSync(f, temp, fs.constants.COPYFILE_EXCL);
      try {
        fs.renameSync(temp, dest);
      } catch (e) {
        fs.rmSync(temp, { force: true });
        throw e;
      }
      index.set(id, dest);
      count++;
      if (meta.cwd && !current.includes(normalizePath(meta.cwd))) elsewhere.add(meta.cwd);
    }
    if (skipped.length) vscode.window.showWarningMessage(`Skipped: ${skipped.join(', ')}.`);
    if (elsewhere.size) {
      vscode.window.showInformationMessage(
        `Imported session(s) of another folder, listed only when that folder is open: ${[...elsewhere].join(', ')}.`,
      );
    }
    return count;
  },
};
