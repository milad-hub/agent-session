import { claude } from './claude';
import { codex } from './codex';
import type { Kind, SessionSource } from './types';

export const sources: Record<Kind, SessionSource> = { claude, codex };

export function installedKinds(): Kind[] {
  return (Object.keys(sources) as Kind[]).filter((k) => sources[k].installed());
}
