import * as fs from 'fs';
import * as path from 'path';
import { readChunk } from '../../util/files';

const titleCache = new Map<string, { mtimeMs: number; size: number; title: string }>();

export function lastRecord(lines: string[], type: string): any {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes(`"type":"${type}"`)) continue;
    try {
      return JSON.parse(lines[i]);
    } catch {}
  }
  return undefined;
}

export function forgetTitle(file: string): void {
  titleCache.delete(file);
}

export function claudeTitle(file: string, stat: fs.Stats): string {
  const cached = titleCache.get(file);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.title;
  const tailSize = Math.min(stat.size, 512 * 1024);
  const lines = readChunk(file, stat.size - tailSize, tailSize).split('\n');
  const headLines = stat.size > tailSize ? readChunk(file, 0, 256 * 1024).split('\n') : [];
  const all = headLines.concat(lines);
  const title =
    lastRecord(all, 'custom-title')?.customTitle ||
    lastRecord(all, 'ai-title')?.aiTitle ||
    lastRecord(all, 'last-prompt')?.lastPrompt ||
    path.basename(file, '.jsonl');
  titleCache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, title });
  return title;
}
