import { spawn, type ChildProcess, type SpawnOptions } from 'child_process';
import * as readline from 'readline';
import { codexExecutable } from './executable';

interface Waiter {
  resolve(value: unknown): void;
  reject(error: Error): void;
}

class Connection {
  readonly pending = new Map<number, Waiter>();
  nextId = 0;
  closed = false;
  ready: Promise<void>;

  constructor(
    readonly proc: ChildProcess,
    private readonly onBroken: (conn: Connection) => void,
  ) {
    const lines = readline.createInterface({ input: proc.stdout! });
    lines.on('error', () => {});
    lines.on('line', (line) => {
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;
      if (msg.id != null && msg.method) {
        this.write({ id: msg.id, error: { code: -32601, message: 'Not supported by Agent Session' } });
        return;
      }
      const waiter = msg.id != null && this.pending.get(msg.id);
      if (!waiter) return;
      this.pending.delete(msg.id);
      if (msg.error) waiter.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else waiter.resolve(msg.result);
    });
    this.ready = this.send('initialize', { clientInfo: { name: 'agent-session', version: '1' } }).then(() =>
      this.write({ method: 'initialized' }),
    );
    this.ready.catch(() => this.onBroken(this));
  }

  fail(err: Error): void {
    for (const w of this.pending.values()) w.reject(err);
    this.pending.clear();
  }

  write(msg: unknown): void {
    this.proc.stdin!.write(JSON.stringify(msg) + '\n');
  }

  send(method: string, params?: unknown): Promise<unknown> {
    if (this.closed) return Promise.reject(new Error('Codex app-server was restarted. Try again.'));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(
          new Error(`Codex ${method} timed out and the app-server was restarted. A change may still have happened.`),
        );
        this.onBroken(this);
      }, 30000);
      this.pending.set(id, {
        resolve: (v) => (clearTimeout(timer), resolve(v)),
        reject: (e) => (clearTimeout(timer), reject(e)),
      });
      this.write({ id, method, params });
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.fail(new Error('Codex app-server was restarted. A change may still have happened.'));
    this.proc.stdin!.end();
    if (process.platform === 'win32' && this.proc.pid) {
      spawn('taskkill', ['/pid', String(this.proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on(
        'error',
        () => {},
      );
    } else {
      this.proc.kill();
    }
  }
}

export class CodexClient {
  conn?: Connection;

  get proc(): ChildProcess | undefined {
    return this.conn?.proc;
  }

  start(): Connection {
    const file = codexExecutable();
    const options: SpawnOptions = { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true };
    const proc =
      file && process.platform === 'win32' && /\.(cmd|bat)$/i.test(file)
        ? spawn(`"${file}" app-server`, { ...options, shell: true })
        : spawn(file ?? 'codex', ['app-server'], options);
    const conn = new Connection(proc, (c) => this.drop(c));
    const fail = (err: Error) => {
      conn.fail(err);
      if (this.conn === conn) this.conn = undefined;
    };
    proc.stdin!.on('error', () => this.drop(conn));
    proc.on('error', fail);
    proc.on('exit', () =>
      fail(new Error(`Codex app-server exited (${file ?? 'codex'}). Check that the Codex CLI is installed and runs.`)),
    );
    this.conn = conn;
    return conn;
  }

  private drop(conn: Connection): void {
    if (this.conn === conn) this.conn = undefined;
    conn.close();
  }

  async call<T = unknown>(method: string, params?: unknown): Promise<T> {
    const conn = this.conn ?? this.start();
    await conn.ready;
    return (await conn.send(method, params)) as T;
  }

  dispose(): void {
    if (this.conn) this.drop(this.conn);
  }
}

export const codexClient = new CodexClient();
