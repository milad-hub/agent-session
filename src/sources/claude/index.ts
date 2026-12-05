import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { checkSessionFile, isSessionFile, plainDir, readChunk, readJson, sidecarDir } from '../../util/files';
import { claudeAccountFile, claudeDir, encodeProject, projectsDir, workspacePaths } from '../../util/paths';
import { confirmOverwrite, runInTerminal, safeId } from '../../util/ui';
import { windowLabel } from '../limits';
import type { Limit, SessionSource, Usage } from '../types';
import { claudeTitle } from './titles';
import { fetchClaudeUsage } from './usage';

interface UsageWindow {
  utilization?: number | null;
  resets_at?: string | null;
}

function claudeProjectDirs(): string[] {
  if (!fs.existsSync(projectsDir)) return [];
  const current = workspacePaths().map((p) => encodeProject(p).toLowerCase());
  return fs
    .readdirSync(projectsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && current.includes(d.name.toLowerCase()))
    .map((d) => path.join(projectsDir, d.name));
}

export const claude: SessionSource = {
  kind: 'claude',
  name: 'Claude Code',

  async list() {
    return claudeProjectDirs().flatMap((dir) =>
      fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((d) => d.isFile() && isSessionFile(d.name))
        .map(({ name: n }) => {
          const file = path.join(dir, n);
          const stat = fs.statSync(file);
          return {
            id: path.basename(n, '.jsonl'),
            file,
            label: claudeTitle(file, stat),
            mtimeMs: stat.mtimeMs,
            size: stat.size,
          };
        }),
    );
  },

  open(id) {
    if (!vscode.extensions.getExtension('anthropic.claude-code'))
      return runInTerminal('Claude Code', 'claude', ['--resume', safeId(id)]);
    return vscode.commands.executeCommand('claude-vscode.editor.open', id);
  },

  create() {
    if (!vscode.extensions.getExtension('anthropic.claude-code')) return runInTerminal('Claude Code', 'claude', []);
    return vscode.commands.executeCommand('claude-vscode.editor.open');
  },

  async usage(force = false): Promise<Usage> {
    const oauth = readJson(path.join(claudeDir, '.credentials.json')).claudeAiOauth || {};
    const account = readJson(claudeAccountFile);
    const email = account.oauthAccount?.emailAddress;
    const plan = oauth.subscriptionType;
    if (!oauth.accessToken) return { email, error: 'Sign in to Claude Code to see usage.' };
    const fetched = await fetchClaudeUsage(oauth.accessToken, force);
    const cached = account.cachedUsageUtilization;
    const local =
      cached?.utilization && (!cached.accountUuid || cached.accountUuid === account.oauthAccount?.accountUuid)
        ? { data: cached.utilization as Record<string, any>, at: (cached.fetchedAtMs as number) || 0 }
        : undefined;
    const best = [fetched.data && (fetched as { data: Record<string, any>; at: number }), local]
      .filter((x): x is { data: Record<string, any>; at: number } => Boolean(x))
      .sort((a, b) => b.at - a.at)[0];
    if (!best) return { email, plan, error: fetched.error || 'Usage unavailable.' };
    const data = best.data;
    const limit = (mins: number, w: UsageWindow | undefined): Limit | undefined => {
      if (!w || w.utilization == null) return undefined;
      const resetsAt = w.resets_at ? Date.parse(w.resets_at) : null;
      const expired = resetsAt && resetsAt < Date.now();
      return {
        label: windowLabel(mins),
        percent: expired ? 0 : Math.round(w.utilization),
        resetsAt: expired ? null : resetsAt,
      };
    };
    const extra = Object.entries(data)
      .filter(([key, w]) => /^seven_day_./.test(key) && w && w.utilization != null)
      .map(([key, w]) => `Weekly ${key.slice(10).replace(/_/g, ' ')}: ${Math.round(w.utilization)}%`);
    return {
      email,
      plan,
      extra,
      at: best.at,
      limits: [limit(300, data.five_hour), limit(10080, data.seven_day)].filter((l): l is Limit => Boolean(l)),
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
    const hasDir = plainDir(dir);
    fs.rmSync(file, { force: true });
    if (hasDir) fs.rmSync(dir, { recursive: true, force: true });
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
      claudeProjectDirs().find((d) => path.basename(d).toLowerCase() === encoded.toLowerCase()) ||
      path.join(projectsDir, encoded);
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
