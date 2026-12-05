import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

export function onPath(name: string): boolean {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  return (process.env.PATH || '')
    .split(path.delimiter)
    .some((dir) => dir && exts.some((e) => fs.existsSync(path.join(dir, name + e))));
}

export function bundledCodex(): string | undefined {
  const ext = vscode.extensions.getExtension('openai.chatgpt');
  const bin = ext && path.join(ext.extensionPath, 'bin');
  if (!bin || !fs.existsSync(bin)) return undefined;
  const exe = process.platform === 'win32' ? 'codex.exe' : 'codex';
  return fs
    .readdirSync(bin)
    .map((d) => path.join(bin, d, exe))
    .find((p) => fs.existsSync(p));
}
