import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { checkSessionFile, isSessionFile, plainDir, readChunk, readJson, sidecarDir } from '../../util/files';
import { claudeAccountFile, encodeProject, projectsDir, workspacePaths } from '../../util/paths';
import { relativeTime } from '../../util/time';
import { confirmOverwrite, runInTerminal, safeId } from '../../util/ui';
import { windowLabel } from '../limits';
import type { Limit, SessionSource, Usage } from '../types';
import { claudeTitle } from './titles';

const MAX_CACHE_AGE = 60 * 60 * 1000;

interface UsageWindow {
  utilization?: number | null;
  resets_at?: string | null;
}

function usageWindow(label: string, w: UsageWindow | null | undefined): Limit | undefined {
  if (typeof w?.utilization !== 'number' || !Number.isFinite(w.utilization)) return undefined;
  const resetsAt = w.resets_at ? Date.parse(w.resets_at) : null;
  const expired = resetsAt !== null && resetsAt < Date.now();
  return { label, percent: expired ? 0 : Math.round(w.utilization), resetsAt: expired ? null : resetsAt };
}

function claudeProjectDirs(): { dir: string; folder: string }[] {
  if (!fs.existsSync(projectsDir)) return [];
  const folders = workspacePaths();
  const encoded = folders.map((p) => encodeProject(p).toLowerCase());
  return fs.readdirSync(projectsDir, { withFileTypes: true }).flatMap((d) => {
    const i = encoded.indexOf(d.name.toLowerCase());
    return d.isDirectory() && i >= 0 ? [{ dir: path.join(projectsDir, d.name), folder: folders[i] }] : [];
  });
}

export const claude: SessionSource = {
  kind: 'claude',
  name: 'Claude Code',
  async list() {
    return claudeProjectDirs().flatMap(({ dir, folder }) =>
      fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((d) => d.isFile() && isSessionFile(d.name))
        .map(({ name: n }) => {
          const file = path.join(dir, n);
          const stat = fs.statSync(file);
          return {
            id: path.basename(n, '.jsonl'),
            file,
            folder,
            label: claudeTitle(file, stat),
            mtimeMs: stat.mtimeMs,
            size: stat.size,
          };
        }),
    );
  },

  open(session, inTerminal) {
    if (inTerminal || !vscode.extensions.getExtension('anthropic.claude-code'))
      return runInTerminal('Claude Code', 'claude', ['--resume', safeId(session.id)], session.folder);
    return vscode.commands.executeCommand('claude-vscode.editor.open', session.id);
  },

  keepPin(id) {
    return fs
      .readdirSync(projectsDir, { withFileTypes: true })
      .some((d) => d.isDirectory() && fs.existsSync(path.join(projectsDir, d.name, `${id}.jsonl`)));
  },

  create() {
    if (!vscode.extensions.getExtension('anthropic.claude-code')) return runInTerminal('Claude Code', 'claude', []);
    return vscode.commands.executeCommand('claude-vscode.editor.open');
  },

  async usage(): Promise<Usage> {
    const account = readJson(claudeAccountFile);
    const oauth = account.oauthAccount || {};
    const email = oauth.emailAddress;
    const plan =
      typeof oauth.organizationType === 'string' ? oauth.organizationType.replace(/^claude_/, '') : undefined;
    const unavailable = { email, plan, error: 'Run /usage in Claude Code to load usage.' };
    const cached = account.cachedUsageUtilization;
    const age = Date.now() - cached?.fetchedAtMs;
    if (
      !cached?.utilization ||
      cached.accountUuid !== oauth.accountUuid ||
      !Number.isFinite(cached.fetchedAtMs) ||
      !(age >= 0)
    ) {
      return unavailable;
    }
    const data: Record<string, UsageWindow | null | undefined> = cached.utilization;
    const limits = [
      usageWindow(windowLabel(300), data.five_hour),
      usageWindow(windowLabel(10080), data.seven_day),
    ].filter((l): l is Limit => Boolean(l));
    if (!limits.length) return unavailable;
    const extra = Object.entries(data)
      .filter(([key]) => /^seven_day_./.test(key))
      .map(([key, w]) => usageWindow(`Weekly ${key.slice(10).replace(/_/g, ' ')}`, w))
      .filter((l): l is Limit => Boolean(l))
      .map((l) => `${l.label}: ${l.percent}%`);
    const minutes = Math.floor(age / 60000);
    const stale = age > MAX_CACHE_AGE;
    return {
      email,
      plan,
      extra,
      at: cached.fetchedAtMs,
      stale,
      note: stale
        ? `As of ${relativeTime(cached.fetchedAtMs)} ago. Run /usage in Claude Code to refresh.`
        : minutes
          ? `As of ${minutes} min ago`
          : undefined,
      limits,
    };
  },

  async rename(item, name) {
    const file = checkSessionFile(item.file!);
    const stat = fs.statSync(file);
    const tail = stat.size ? readChunk(file, stat.size - 1, 1) : '\n';
    const record = JSON.stringify({ type: 'custom-title', sessionId: item.id, customTitle: name });
    fs.appendFileSync(file, (tail === '\n' ? '' : '\n') + record + '\n');
    fs.utimesSync(file, stat.atime, stat.mtime);
  },

  async remove(item) {
    const file = checkSessionFile(item.file!);
    plainDir(path.dirname(file));
    const dir = sidecarDir(file);
    const folder = plainDir(dir) ? fs.lstatSync(dir).ino : undefined;
    try {
      fs.rmSync(file);
    } catch (e) {
      throw new Error(`Could not delete ${file}: ${(e as Error).message}`, { cause: e });
    }
    try {
      if (folder !== undefined && plainDir(dir)) {
        const doomed = `${dir}.deleting`;
        fs.renameSync(dir, doomed);
        if (fs.lstatSync(doomed).ino !== folder) {
          fs.renameSync(doomed, dir);
          throw new Error('it was replaced meanwhile');
        }
        try {
          fs.rmSync(doomed, { recursive: true });
        } catch (e) {
          fs.renameSync(doomed, dir);
          throw e;
        }
      }
    } catch (e) {
      throw new Error(
        `Deleted ${path.basename(file)}, but its folder ${dir} was not deleted: ${(e as Error).message}`,
        { cause: e },
      );
    }
  },

  exportTo(item, dest) {
    const file = checkSessionFile(item.file!);
    const copy = checkSessionFile(path.join(dest, path.basename(file)));
    const dir = sidecarDir(file);
    const target = path.join(dest, path.basename(dir));
    plainDir(target);
    const hasDir = plainDir(dir);
    fs.copyFileSync(file, copy);
    if (hasDir) fs.cpSync(dir, target, { recursive: true });
  },

  async importFiles(files) {
    const folders = vscode.workspace.workspaceFolders || [];
    if (!folders.length) {
      vscode.window.showErrorMessage('Open a folder first: sessions are imported into the current repo.');
      return 0;
    }
    const folder =
      folders.length === 1
        ? folders[0]
        : await vscode.window.showWorkspaceFolderPick({ placeHolder: 'Import into which folder?' });
    if (!folder) return 0;
    const encoded = encodeProject(folder.uri.fsPath);
    const target =
      claudeProjectDirs()
        .map((p) => p.dir)
        .find((d) => path.basename(d).toLowerCase() === encoded.toLowerCase()) || path.join(projectsDir, encoded);
    plainDir(target);
    const valid = files.filter((f) => isSessionFile(path.basename(f)));
    if (valid.length < files.length) {
      vscode.window.showWarningMessage(
        `Skipped ${files.length - valid.length} file(s) not named like a Claude Code session (<uuid>.jsonl).`,
      );
    }
    const plan = valid.map((f) => {
      const dest = checkSessionFile(path.join(target, path.basename(checkSessionFile(f))));
      plainDir(sidecarDir(dest));
      return { f, dest, dir: plainDir(sidecarDir(f)) ? sidecarDir(f) : undefined };
    });
    if (!plan.length) return 0;
    fs.mkdirSync(target, { recursive: true });
    let count = 0;
    for (const { f, dest, dir } of plan) {
      if (!(await confirmOverwrite(dest))) continue;
      fs.copyFileSync(f, dest);
      if (dir) fs.cpSync(dir, sidecarDir(dest), { recursive: true });
      count++;
    }
    return count;
  },
};
