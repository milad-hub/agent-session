import * as crypto from 'crypto';
import { sources } from '../sources';
import type { Kind } from '../sources/types';
import css from './assets/main.css?text';
import empty from './assets/empty.html?text';
import template from './assets/main.html?text';
import script from './assets/main.js?text';

export function html(tab: Kind | undefined, kinds: Kind[], scope = 'repo'): string {
  const nonce = crypto.randomBytes(16).toString('base64');
  if (!kinds.length) return empty.replace(/\{\{nonce\}\}/g, nonce);
  const values: Record<string, string> = {
    nonce,
    css,
    script,
    tab: tab ?? '',
    scope,
    tabsHidden: kinds.length < 2 ? ' hidden' : '',
    tabs: kinds.map((k) => `<button data-kind="${k}" aria-pressed="${k === tab}">${sources[k].name}</button>`).join(''),
  };
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key]);
}
