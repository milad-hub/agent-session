import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

export const claudeDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
export const claudeAccountFile = process.env.CLAUDE_CONFIG_DIR
  ? path.join(claudeDir, '.claude.json')
  : path.join(os.homedir(), '.claude.json');
export const claudeSettingsFile = path.join(claudeDir, 'settings.json');
export const projectsDir = path.join(claudeDir, 'projects');
export const claudeArchiveDir = path.join(claudeDir, 'agent-session-archive');
export const codexSessionsDir = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions');

export function encodeProject(fsPath: string): string {
  return fsPath.replace(/[^a-zA-Z0-9]/g, '-');
}

export function foldCase(s: string): string {
  return process.platform === 'linux' ? s : s.toLowerCase();
}

export const MAX_NAME = 200;

export function storedIn(folder: string, dir: string): boolean {
  const encoded = foldCase(encodeProject(folder));
  const name = foldCase(path.basename(dir));
  return name === encoded || (encoded.length > MAX_NAME && name.startsWith(`${encoded.slice(0, MAX_NAME)}-`));
}

export function normalizePath(p: string): string {
  return foldCase(path.resolve(p.replace(/^\\\\\?\\UNC\\/i, '\\\\').replace(/^\\\\\?\\/, '')));
}

export function isOpenFolder(folder: string | undefined): boolean {
  return !!folder && workspacePaths().map(normalizePath).includes(normalizePath(folder));
}

export function folderMissing(folder: string | undefined): boolean {
  return !!folder && !fs.existsSync(folder);
}

export function workspacePaths(): string[] {
  return (vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath);
}

const worktreeCache = new Map<string, { at: number; paths: string[] }>();

export function forgetWorktrees(): void {
  worktreeCache.clear();
}

function worktrees(folder: string): string[] {
  const hit = worktreeCache.get(folder);
  if (hit && Date.now() - hit.at < 60000) return hit.paths;
  let paths: string[] = [];
  try {
    paths = execFileSync('git', ['-C', folder, 'worktree', 'list', '--porcelain'], {
      encoding: 'utf8',
      timeout: 3000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .split(/\r?\n/)
      .filter((l) => l.startsWith('worktree '))
      .map((l) => path.resolve(l.slice(9)));
  } catch {}
  worktreeCache.set(folder, { at: Date.now(), paths });
  return paths;
}

export function repoPaths(): string[] {
  const seen = new Set<string>();
  return workspacePaths()
    .flatMap((f) => [f, ...worktrees(f)])
    .filter((p) => {
      const key = normalizePath(p);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}
