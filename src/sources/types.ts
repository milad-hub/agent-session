export type Kind = 'claude' | 'codex';

export interface Session {
  id: string;
  file?: string;
  label: string;
  mtimeMs: number;
  size?: number;
}

export interface Item extends Session {
  kind: Kind;
  pinned: boolean;
  locked: boolean;
}

export interface Limit {
  label: string;
  percent: number;
  resetsAt: number | null;
}

export interface Usage {
  email?: string;
  plan?: string;
  extra?: string[];
  limits?: Limit[];
  at?: number;
  note?: string;
  error?: string;
}

export interface SessionSource {
  kind: Kind;
  name: string;
  list(): Promise<Session[]>;
  open(id: string): unknown;
  create(): unknown;
  usage(force?: boolean): Promise<Usage>;
  rename(item: Session, name: string): Promise<unknown>;
  remove(item: Session): Promise<unknown>;
  exportTo(item: Session, dest: string): void;
  importFiles(files: string[]): Promise<number>;
}
