import { spawn, type ChildProcess, type SpawnOptions } from 'child_process';
import * as readline from 'readline';
import { bundledCodex, onPath } from './executable';

interface Waiter {
  resolve(value: any): void;
  reject(error: Error): void;
}

export class CodexClient {
  proc?: ChildProcess;
  pending!: Map<number, Waiter>;
  nextId!: number;
  ready?: Promise<void>;

  start(): void {
    const bundled = onPath('codex') ? undefined : bundledCodex();
    const options: SpawnOptions = { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true };
    this.proc = bundled
      ? spawn(bundled, ['app-server'], options)
      : spawn('codex app-server', { ...options, shell: true });
    this.pending = new Map();
    this.nextId = 0;
    const proc = this.proc;
    readline.createInterface({ input: proc.stdout! }).on('line', (line) => {
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }
      const waiter = msg.id != null && this.pending.get(msg.id);
      if (!waiter) return;
      this.pending.delete(msg.id);
      if (msg.error) waiter.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else waiter.resolve(msg.result);
    });
    const fail = (err: Error) => {
      for (const w of this.pending.values()) w.reject(err);
      this.pending.clear();
      if (this.proc === proc) this.proc = undefined;
    };
    proc.on('error', fail);
    proc.on('exit', () => fail(new Error('Codex app-server exited. Is the Codex CLI installed and on PATH?')));
    this.ready = this.send('initialize', { clientInfo: { name: 'claude-session-manager', version: '1' } }).then(() => {
      proc.stdin!.write(JSON.stringify({ method: 'initialized' }) + '\n');
    });
  }

  send(method: string, params?: unknown): Promise<any> {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Codex ${method} timed out`));
      }, 30000);
      this.pending.set(id, {
        resolve: (v) => (clearTimeout(timer), resolve(v)),
        reject: (e) => (clearTimeout(timer), reject(e)),
      });
      this.proc!.stdin!.write(JSON.stringify({ id, method, params }) + '\n');
    });
  }

  async call(method: string, params?: unknown): Promise<any> {
    if (!this.proc) this.start();
    await this.ready;
    return this.send(method, params);
  }

  dispose(): void {
    if (this.proc) this.proc.kill();
    this.proc = undefined;
  }
}

export const codexClient = new CodexClient();
