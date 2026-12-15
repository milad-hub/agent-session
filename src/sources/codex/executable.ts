import * as path from 'path';
import * as vscode from 'vscode';
import { findOnPath, runnable } from '../../util/executable';

const PLATFORM: Partial<Record<NodeJS.Platform, string>> = { win32: 'windows', darwin: 'macos', linux: 'linux' };
const ARCH: Partial<Record<string, string>> = { x64: 'x86_64', arm64: 'aarch64' };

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
