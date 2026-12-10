import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { findOnPath } from '../sources/codex/executable';
import { SESSION_ID } from './files';

export async function confirmOverwrite(dest: string): Promise<boolean> {
  if (!fs.existsSync(dest)) return true;
  const ok = await vscode.window.showWarningMessage(
    `${path.basename(dest)} already exists. Overwrite?`,
    { modal: true },
    'Overwrite',
  );
  return ok === 'Overwrite';
}

export function safeId(id: string): string {
  if (!SESSION_ID.test(id)) throw new Error(`Unexpected session id: ${id}`);
  return id;
}

export function runInTerminal(name: string, command: string, args: string[], cwd?: string, bundled?: string): void {
  const folder = (vscode.workspace.workspaceFolders || [])[0];
  const dir = cwd ?? (folder && folder.uri.fsPath);
  if (findOnPath(command)) {
    const terminal = vscode.window.createTerminal({ name, cwd: dir });
    terminal.sendText([command, ...args].join(' '));
    terminal.show();
    return;
  }
  if (!bundled)
    throw new Error(
      `The ${name} CLI (${command}) is not installed. Install it, or the ${name} VS Code extension, to open sessions in a terminal.`,
    );
  vscode.window.createTerminal({ name, cwd: dir, shellPath: bundled, shellArgs: args }).show();
}

export function report(e: unknown): void {
  vscode.window.showErrorMessage(`Agent Session: ${(e as Error).message || e}`);
}
