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

export function normalizePath(p: string): string {
  return path.resolve(p.replace(/^\\\\\?\\/, '')).toLowerCase();
}

export function workspacePaths(): string[] {
  return (vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath);
}
