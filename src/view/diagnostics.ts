import * as fs from 'fs';
import * as os from 'os';
import * as vscode from 'vscode';
import { sources } from '../sources';
import { codexClient } from '../sources/codex/client';
import { bundledCodex } from '../sources/codex/executable';
import { findOnPath } from '../util/executable';
import type { Kind } from '../sources/types';
import { claudeDir, codexSessionsDir, projectsDir } from '../util/paths';
import type { SessionsView } from './sessionsView';

function home(p: string): string {
  return p.split(os.homedir()).join('~');
}

function folder(p: string): string {
  return `${home(p)} (${fs.existsSync(p) ? 'found' : 'missing'})`;
}

function ext(id: string): string {
  return vscode.extensions.getExtension(id)?.packageJSON?.version ?? 'not installed';
}

async function count(provider: SessionsView, kind: Kind): Promise<string> {
  if (!sources[kind].installed()) return 'not installed';
  try {
    return String((await provider.items(kind, 'all')).length);
  } catch (e) {
    return `error: ${(e as Error).message}`;
  }
}

export async function diagnostics(provider: SessionsView, self: string): Promise<string> {
  const conn = codexClient.conn;
  const lines = [
    `OS: ${process.platform} ${os.release()} ${process.arch}`,
    `VS Code: ${vscode.version}`,
    `Agent Session: ${self}`,
    `Claude Code extension: ${ext('anthropic.claude-code')}`,
    `claude on PATH: ${home(findOnPath('claude') ?? 'no')}`,
    `Codex extension: ${ext('openai.chatgpt')}`,
    `codex on PATH: ${home(findOnPath('codex') ?? 'no')}`,
    `Codex bundled: ${home(bundledCodex() ?? 'no')}`,
    `Codex app-server: ${conn && !conn.closed ? 'running' : 'not running'}`,
    `Claude folder: ${folder(claudeDir)}`,
    `Claude projects: ${folder(projectsDir)}`,
    `Codex sessions folder: ${folder(codexSessionsDir)}`,
    `Claude sessions: ${await count(provider, 'claude')}`,
    `Codex sessions: ${await count(provider, 'codex')}`,
  ];
  return lines.join('\n');
}
