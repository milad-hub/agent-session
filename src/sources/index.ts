import * as vscode from 'vscode';
import { claude } from './claude';
import { codex } from './codex';
import { bundledCodex, onPath } from './codex/executable';
import type { Kind, SessionSource } from './types';

export const sources: Record<Kind, SessionSource> = { claude, codex };

export function installedKinds(): Kind[] {
  const installed: Record<Kind, boolean> = {
    claude: !!vscode.extensions.getExtension('anthropic.claude-code') || onPath('claude'),
    codex: onPath('codex') || !!bundledCodex(),
  };
  return (Object.keys(sources) as Kind[]).filter((k) => installed[k]);
}
