import * as fs from 'fs';
import * as path from 'path';

export function runnable(file: string): boolean {
  try {
    if (!fs.statSync(file).isFile()) return false;
    if (process.platform !== 'win32') fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function findOnPath(name: string): string | undefined {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat'] : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const e of exts) {
      const file = path.join(dir, name + e);
      if (runnable(file)) return file;
    }
  }
  return undefined;
}

export function onPath(name: string): boolean {
  return findOnPath(name) !== undefined;
}
