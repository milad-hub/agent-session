import * as fs from 'fs';
import * as path from 'path';

export const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isSessionFile(name: string): boolean {
  return name.endsWith('.jsonl') && SESSION_ID.test(name.slice(0, -'.jsonl'.length));
}

export function checkSessionFile(file: string): string {
  const name = path.basename(file);
  if (!isSessionFile(name) || fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() === false) {
    throw new Error(`Not a session file: ${name}`);
  }
  return file;
}

export function plainDir(dir: string): boolean {
  const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!stat) return false;
  if (!stat.isDirectory()) throw new Error(`Not a plain folder: ${dir}`);
  return true;
}

export function readChunk(file: string, start: number, length: number): string {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(length);
    const n = fs.readSync(fd, buf, 0, length, start);
    return buf.toString('utf8', 0, n);
  } finally {
    fs.closeSync(fd);
  }
}

export function firstLine(file: string, max = 16 * 1024 * 1024): string {
  const fd = fs.openSync(file, 'r');
  try {
    const chunks: Buffer[] = [];
    const buf = Buffer.alloc(64 * 1024);
    let total = 0;
    while (total < max) {
      const n = fs.readSync(fd, buf, 0, Math.min(buf.length, max - total), total);
      if (!n) break;
      const end = buf.subarray(0, n).indexOf(10);
      chunks.push(Buffer.from(buf.subarray(0, end < 0 ? n : end)));
      total += n;
      if (end >= 0) break;
    }
    return Buffer.concat(chunks).toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

export function sidecarDir(file: string): string {
  return checkSessionFile(file).slice(0, -'.jsonl'.length);
}

export function fileSize(file: string): number | undefined {
  try {
    return fs.statSync(file).size;
  } catch {
    return undefined;
  }
}

export function readJson<T extends object>(file: string): Partial<T> {
  try {
    const value: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Partial<T>) : {};
  } catch {
    return {};
  }
}
