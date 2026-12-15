export type Kind = 'claude' | 'codex';

export interface Session {
  id: string;
  file?: string;
  folder?: string;
  empty?: boolean;
  prompt?: string;
  label: string;
  mtimeMs: number;
  size?: number;
  ino?: number;
}

export interface Item extends Session {
  kind: Kind;
  key: string;
  pinned: boolean;
  locked: boolean;
  hidden?: boolean;
}

export interface Limit {
  label: string;
  percent: number;
  resetsAt: number | null;
  windowMs?: number;
}

export interface Credits {
  percent: number;
  spent: string;
}

export interface Usage {
  email?: string;
  plan?: string;
  org?: string;
  extra?: string[];
  credits?: Credits;
  limits?: Limit[];
  at?: number;
  note?: string;
  stale?: boolean;
  error?: string;
}

export interface SessionSource {
  kind: Kind;
  name: string;
  color: string;
  priority: number;
  installed(): boolean;
  list(archived?: boolean, all?: boolean): Promise<Session[]>;
  open(session: Session, inTerminal?: boolean): unknown;
  resumeCommand(session: Session): string;
  keepPin(id: string): boolean;
  archive?(item: Session): Promise<unknown>;
  unarchive?(item: Session): Promise<unknown>;
  create(): unknown;
  usage(force?: boolean): Promise<Usage>;
  rename(item: Session, name: string): Promise<unknown>;
  remove(item: Session): Promise<unknown>;
  exportTo(item: Session, dest: string): void;
  importFiles(files: string[], locked?: Set<string>): Promise<number>;
}
