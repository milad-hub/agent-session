import * as fs from 'fs';
import * as path from 'path';

type Entry = { mtimeMs: number; size: number; title: string };

const titleCache = new Map<string, Entry>();
let store: string | undefined;
let dirty = false;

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
  dirty = titleCache.delete(file) || dirty;
}

export function useTitleStore(file: string): void {
  store = file;
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, Entry>;
    for (const [key, entry] of Object.entries(saved)) {
      if (entry && typeof entry.title === 'string' && !titleCache.has(key)) titleCache.set(key, entry);
    }
  } catch {}
}

export function saveTitles(): void {
  if (!store || !dirty) return;
  dirty = false;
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

export async function claudeTitle(file: string, stat: fs.Stats): Promise<string> {
  const cached = titleCache.get(file);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.title;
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
  const title =
    lastRecord(all, 'custom-title')?.customTitle ||
    lastRecord(all, 'ai-title')?.aiTitle ||
    lastRecord(all, 'last-prompt')?.lastPrompt ||
    path.basename(file, '.jsonl');
  titleCache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, title });
  dirty = true;
  return title;
}
