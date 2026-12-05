import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { readChunk, readJson, sidecarDir } from '../../util/files';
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
        .readdirSync(dir)
        .filter((n) => n.endsWith('.jsonl'))
        .map((n) => {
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
    const file = item.file!;
    const stat = fs.statSync(file);
    const tail = stat.size ? readChunk(file, stat.size - 1, 1) : '\n';
    const record = JSON.stringify({ type: 'custom-title', sessionId: item.id, customTitle: name });
    fs.appendFileSync(file, (tail === '\n' ? '' : '\n') + record + '\n');
    fs.utimesSync(file, stat.atime, stat.mtime);
  },

  async remove(item) {
    const file = item.file!;
    fs.rmSync(file, { force: true });
    fs.rmSync(sidecarDir(file), { recursive: true, force: true });
  },

  exportTo(item, dest) {
    const file = item.file!;
    fs.copyFileSync(file, path.join(dest, path.basename(file)));
    const dir = sidecarDir(file);
    if (fs.existsSync(dir)) fs.cpSync(dir, path.join(dest, path.basename(dir)), { recursive: true });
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
    fs.mkdirSync(target, { recursive: true });
    let count = 0;
    for (const f of files) {
      const dest = path.join(target, path.basename(f));
      if (!(await confirmOverwrite(dest))) continue;
      fs.copyFileSync(f, dest);
      const dir = sidecarDir(f);
      if (fs.existsSync(dir)) fs.cpSync(dir, sidecarDir(dest), { recursive: true });
      count++;
    }
    return count;
  },
};
