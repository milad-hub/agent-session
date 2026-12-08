import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { memento } from './env';

const mock = vscode as unknown as typeof import('./mocks/vscode');

export function installTools(root: string, tools: { claude?: boolean; codex?: boolean }): void {
  const ext = fs.mkdtempSync(path.join(root, 'codex-ext-'));
  const os = ({ win32: 'windows', darwin: 'macos' } as Record<string, string>)[process.platform] ?? 'linux';
  const bin = path.join(ext, 'bin', `${os}-${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}`);
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, process.platform === 'win32' ? 'codex.exe' : 'codex'), '', { mode: 0o755 });
  for (const key of Object.keys(process.env)) if (key.toUpperCase() === 'PATH') delete process.env[key];
  process.env.PATH = '';
  mock.extensions.getExtension.mockImplementation((id: string) => {
    if (id === 'anthropic.claude-code') return tools.claude ? {} : undefined;
    if (id === 'openai.chatgpt') return tools.codex ? { extensionPath: ext } : undefined;
    return undefined;
  });
}

export function fakeView() {
  let handler: (msg: any) => void = () => {};
  let visibility: () => void = () => {};
  let disposed: () => void = () => {};
  const view = {
    visible: true,
    webview: {
      options: undefined as unknown,
      html: '',
      postMessage: jest.fn(),
      onDidReceiveMessage: jest.fn((fn: (msg: any) => void) => {
        handler = fn;
      }),
    },
    onDidChangeVisibility: jest.fn((fn: () => void) => {
      visibility = fn;
    }),
    onDidDispose: jest.fn((fn: () => void) => {
      disposed = fn;
    }),
    send: (msg: any) => handler(msg),
    changeVisibility: () => visibility(),
    dispose: () => disposed(),
  };
  return view;
}

export function context(root: string, state: Record<string, unknown> = {}) {
  return {
    globalState: memento(state),
    workspaceState: memento({ scope: 'repo' }),
    globalStorageUri: mock.Uri.file(path.join(root, 'storage')),
    subscriptions: [] as { dispose(): void }[],
    extension: { packageJSON: { version: '9.9.9' } },
  };
}

export function session(id: string, mtimeMs: number, extra: Record<string, unknown> = {}) {
  return { id, file: `/x/${id}.jsonl`, label: `Title ${id}`, mtimeMs, size: 2048, ...extra };
}

export const flush = () => new Promise((resolve) => setImmediate(resolve));
