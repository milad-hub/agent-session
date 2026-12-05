import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export function uuid(name: string): string {
  const h = createHash('md5').update(name).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

export function tempHome(): { root: string; claude: string; codex: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-session-'));
  const claude = path.join(root, 'claude');
  const codex = path.join(root, 'codex');
  fs.mkdirSync(claude, { recursive: true });
  fs.mkdirSync(codex, { recursive: true });
  process.env.CLAUDE_CONFIG_DIR = claude;
  process.env.CODEX_HOME = codex;
  return { root, claude, codex };
}

export function memento(initial: Record<string, unknown> = {}) {
  const data = { ...initial };
  return {
    data,
    get: (key: string, fallback?: unknown) => (key in data ? data[key] : fallback),
    update: jest.fn(async (key: string, value: unknown) => {
      data[key] = value;
    }),
    keys: () => Object.keys(data),
  };
}

export function jsonl(...records: unknown[]): string {
  return records.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n';
}
