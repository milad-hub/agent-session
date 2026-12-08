import * as crypto from 'crypto';
import { sources } from '../sources';
import type { Kind } from '../sources/types';
import css from './assets/main.css?text';
import template from './assets/main.html?text';
import script from './assets/main.js?text';

export function html(tab: Kind | undefined, kinds: Kind[], scope = 'repo'): string {
  const nonce = crypto.randomBytes(16).toString('base64');
  if (!kinds.length) {
    return `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}';"><style nonce="${nonce}">body { padding: 8px 12px; font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-descriptionForeground); }</style></head><body>Neither Claude Code nor Codex is installed.</body></html>`;
  }
  const values: Record<string, string> = {
    nonce,
    css,
    script,
    tab: tab ?? '',
    scope,
    tabsHidden: kinds.length < 2 ? ' hidden' : '',
    tabs: kinds.map((k) => `<button data-kind="${k}">${sources[k].name}</button>`).join(''),
  };
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key]);
}
