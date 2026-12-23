import * as fs from 'fs';
import * as path from 'path';
import { storedIn } from '../../util/paths';

type Entry = { mtimeMs: number; size: number; title: string; cwd?: string; empty?: boolean; prompt?: string };

const titleCache = new Map<string, Entry>();
let store: string | undefined;
let dirty = false;

export function lastRecord(lines: string[], type: string): Record<string, unknown> | undefined {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes(`"type":"${type}"`)) continue;
    try {
      const record: unknown = JSON.parse(lines[i]);
      if (typeof record === 'object' && record !== null && !Array.isArray(record))
        return record as Record<string, unknown>;
    } catch {}
  }
  return undefined;
}

export function forgetTitle(file: string): void {
  dirty = titleCache.delete(file) || dirty;
}

export function useTitleStore(file: string): void {
  store = file;
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, Entry>;
    for (const [key, entry] of Object.entries(saved)) {
      if (!fs.existsSync(key)) dirty = true;
      else if (entry && typeof entry.title === 'string' && !titleCache.has(key)) titleCache.set(key, entry);
    }
  } catch {}
}

export function saveTitles(): void {
  if (!store || !dirty) return;
  dirty = false;
  for (const file of titleCache.keys()) if (!fs.existsSync(file)) titleCache.delete(file);
  try {
    fs.mkdirSync(path.dirname(store), { recursive: true });
    const tmp = `${store}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(titleCache)));
    fs.renameSync(tmp, store);
  } catch {}
}

async function readAt(handle: fs.promises.FileHandle, start: number, length: number): Promise<string> {
  const buf = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buf, 0, length, start);
  return buf.toString('utf8', 0, bytesRead);
}

function headTailCovers(stat: fs.Stats): boolean {
  return stat.size <= 512 * 1024;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}

function isUserRecord(line: string): boolean {
  if (!line.includes('"user"')) return false;
  try {
    return JSON.parse(line).type === 'user';
  } catch {
    return false;
  }
}

function ownCwd(lines: string[], dir: string): string | undefined {
  let first: string | undefined;
  for (const line of lines) {
    if (!line.includes('"cwd"')) continue;
    try {
      const cwd = JSON.parse(line).cwd;
      if (typeof cwd !== 'string' || !cwd) continue;
      if (storedIn(cwd, dir)) return cwd;
      first ??= cwd;
    } catch {}
  }
  return first;
}

export async function claudeTitle(file: string, stat: fs.Stats): Promise<string> {
  return (await claudeMeta(file, stat)).title;
}

export async function claudeMeta(file: string, stat: fs.Stats): Promise<Entry> {
  const cached = titleCache.get(file);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached;
  const tailSize = Math.min(stat.size, 512 * 1024);
  const handle = await fs.promises.open(file, 'r');
  let all: string[];
  try {
    const lines = (await readAt(handle, stat.size - tailSize, tailSize)).split('\n');
    const headLines = stat.size > tailSize ? (await readAt(handle, 0, 256 * 1024)).split('\n') : [];
    all = headLines.concat(lines);
  } finally {
    await handle.close();
  }
  const prompt = text(lastRecord(all, 'last-prompt')?.lastPrompt);
  const title =
    text(lastRecord(all, 'custom-title')?.customTitle) ||
    text(lastRecord(all, 'ai-title')?.aiTitle) ||
    prompt ||
    path.basename(file, '.jsonl');
  const empty = headTailCovers(stat) && !all.some(isUserRecord);
  const entry: Entry = {
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    title,
    cwd: ownCwd(all, path.dirname(file)),
    empty,
    prompt: prompt && prompt.length > 200 ? prompt.slice(0, 200) : prompt,
  };
  titleCache.set(file, entry);
  dirty = true;
  return entry;
}
