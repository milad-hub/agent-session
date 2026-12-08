import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { fileSize } from '../../util/files';
import { codexSessionsDir, normalizePath, workspacePaths } from '../../util/paths';
import { confirmOverwrite, runInTerminal, safeId } from '../../util/ui';
import { windowLabel } from '../limits';
import type { Limit, SessionSource } from '../types';
import { codexClient } from './client';

interface Thread {
  id: string;
  cwd?: string;
  path?: string;
  name?: string;
  preview?: string;
  updatedAt?: number;
  recencyAt?: number;
  createdAt?: number;
}

interface RateWindow {
  windowDurationMins: number;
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

export const codex: SessionSource = {
  kind: 'codex',
  name: 'Codex',
  async list(archived) {
    const current = workspacePaths().map(normalizePath);
    const threads: Thread[] = [];
    let cursor = null;
    do {
      const page = await codexClient.call(
        'thread/list',
        archived ? { limit: 200, cursor, archived } : { limit: 200, cursor },
      );
      threads.push(...page.data);
      cursor = page.nextCursor;
    } while (cursor);
    return threads
      .filter((t) => t.cwd && current.includes(normalizePath(t.cwd)))
      .map((t) => ({
        id: t.id,
        file: t.path,
        folder: t.cwd,
        label: t.name || t.preview || t.id,
        mtimeMs: (t.updatedAt || t.recencyAt || t.createdAt || 0) * 1000,
        size: t.path ? fileSize(t.path) : undefined,
      }));
  },

  open(session) {
    if (!vscode.extensions.getExtension('openai.chatgpt'))
      return runInTerminal('Codex', 'codex', ['resume', safeId(session.id)], session.folder);
    const uri = vscode.Uri.from({ scheme: 'openai-codex', authority: 'route', path: `/local/${session.id}` });
    return vscode.commands.executeCommand('vscode.openWith', uri, 'chatgpt.conversationEditor');
  },

  create() {
    if (!vscode.extensions.getExtension('openai.chatgpt')) return runInTerminal('Codex', 'codex', []);
    return vscode.commands.executeCommand('chatgpt.newCodexPanel');
  },

  async usage() {
    const [{ rateLimits = {}, rateLimitResetCredits }, { account }] = await Promise.all([
      codexClient.call('account/rateLimits/read'),
      codexClient.call('account/read', {}),
    ]);
    const limit = (w?: RateWindow): Limit | undefined =>
      w && {
        label: windowLabel(w.windowDurationMins),
        percent: Math.round(w.usedPercent),
        resetsAt: w.resetsAt ? w.resetsAt * 1000 : null,
      };
    const resets = rateLimitResetCredits?.availableCount;
    const extra = [
      resets ? `Free limit resets available: ${resets}` : '',
      rateLimits.credits?.hasCredits
        ? `Credits: ${rateLimits.credits.unlimited ? 'unlimited' : rateLimits.credits.balance}`
        : '',
    ];
    const reached: string | undefined = rateLimits.rateLimitReachedType;
    const outOfCredits = !!reached && /credits_depleted/.test(reached);
    if (reached && !outOfCredits) {
      const text = reached.replace(/_/g, ' ');
      extra.push(`Limit reached: ${text.charAt(0).toUpperCase()}${text.slice(1)}`);
    }
    return {
      email: account?.email,
      plan: rateLimits.planType || account?.planType,
      extra: extra.filter(Boolean),
      ...(outOfCredits && { credits: { warning: "You're out of usage credits" } }),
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
    fs.copyFileSync(item.file, path.join(dest, path.basename(item.file)));
  },

  async importFiles(files) {
    let count = 0;
    for (const f of files) {
      const dir = codexDayDir(f);
      fs.mkdirSync(dir, { recursive: true });
      const dest = path.join(dir, path.basename(f));
      if (!(await confirmOverwrite(dest))) continue;
      fs.copyFileSync(f, dest);
      count++;
    }
    return count;
  },
};
