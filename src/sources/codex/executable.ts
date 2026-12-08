import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

const PLATFORM: Partial<Record<NodeJS.Platform, string>> = { win32: 'windows', darwin: 'macos', linux: 'linux' };
const ARCH: Partial<Record<string, string>> = { x64: 'x86_64', arm64: 'aarch64' };

function runnable(file: string): boolean {
  try {
    if (!fs.statSync(file).isFile()) return false;
    if (process.platform !== 'win32') fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function findOnPath(name: string): string | undefined {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat'] : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const e of exts) {
      const file = path.join(dir, name + e);
      if (runnable(file)) return file;
    }
  }
  return undefined;
}

export function onPath(name: string): boolean {
  return findOnPath(name) !== undefined;
}

export function bundledCodex(): string | undefined {
  const ext = vscode.extensions.getExtension('openai.chatgpt');
  const os = PLATFORM[process.platform];
  const arch = ARCH[process.arch];
  if (!ext || !os || !arch) return undefined;
  const file = path.join(
    ext.extensionPath,
    'bin',
    `${os}-${arch}`,
    process.platform === 'win32' ? 'codex.exe' : 'codex',
  );
  return runnable(file) ? file : undefined;
}

export function codexExecutable(): string | undefined {
  return bundledCodex() ?? findOnPath('codex');
}
