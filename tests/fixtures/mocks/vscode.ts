export class Uri {
  private constructor(
    public readonly scheme: string,
    public readonly fsPath: string,
    public readonly authority = '',
    public readonly path = fsPath,
  ) {}

  static file(fsPath: string): Uri {
    return new Uri('file', fsPath);
  }

  static parse(value: string): Uri {
    return new Uri(value.split(':')[0], value, '', value);
  }

  static from(parts: { scheme: string; authority?: string; path?: string }): Uri {
    return new Uri(parts.scheme, parts.path ?? '', parts.authority ?? '', parts.path ?? '');
  }
}

export const ProgressLocation = { Notification: 15 };

export class ThemeColor {
  constructor(public id: string) {}
}

export class RelativePattern {
  constructor(
    public readonly base: Uri,
    public readonly pattern: string,
  ) {}
}

export class MarkdownString {
  value = '';
  supportThemeIcons = false;

  appendMarkdown(text: string): this {
    this.value += text;
    return this;
  }
}

export enum StatusBarAlignment {
  Left = 1,
  Right = 2,
}

export interface Disposable {
  dispose(): void;
}

const disposable = (): Disposable => ({ dispose: jest.fn() });

export const settings: Record<string, unknown> = {};

export const version = '1.99.0';

export const env = { language: 'en-GB', openExternal: jest.fn(), clipboard: { writeText: jest.fn() } };

export const workspace = {
  workspaceFolders: undefined as { uri: Uri; name: string; index: number }[] | undefined,
  getConfiguration: jest.fn((section: string) => ({
    get: (key: string, fallback?: unknown) => settings[`${section}.${key}`] ?? fallback,
  })),
  createFileSystemWatcher: jest.fn(() => ({
    onDidCreate: jest.fn() as jest.Mock,
    onDidDelete: jest.fn() as jest.Mock,
    onDidChange: jest.fn() as jest.Mock,
    dispose: jest.fn() as jest.Mock,
  })),
  onDidChangeWorkspaceFolders: jest.fn(() => ({ dispose: jest.fn() })) as jest.Mock,
};

export const window = {
  withProgress: jest.fn((_options: unknown, task: () => unknown) => task()) as jest.Mock,
  showWarningMessage: jest.fn() as jest.Mock,
  showInformationMessage: jest.fn() as jest.Mock,
  showErrorMessage: jest.fn() as jest.Mock,
  showQuickPick: jest.fn() as jest.Mock,
  showInputBox: jest.fn() as jest.Mock,
  showOpenDialog: jest.fn() as jest.Mock,
  showWorkspaceFolderPick: jest.fn() as jest.Mock,
  createTerminal: jest.fn(() => ({ sendText: jest.fn(), show: jest.fn() })) as jest.Mock,
  createStatusBarItem: jest.fn(() => ({
    text: '',
    tooltip: undefined as unknown,
    name: '',
    color: '',
    command: undefined as unknown,
    show: jest.fn() as jest.Mock,
    hide: jest.fn() as jest.Mock,
    dispose: jest.fn() as jest.Mock,
  })),
  registerWebviewViewProvider: jest.fn(disposable) as jest.Mock,
};

export const commands = {
  executeCommand: jest.fn() as jest.Mock,
  registerCommand: jest.fn(disposable) as jest.Mock,
};

export const extensions = {
  getExtension: jest.fn() as jest.Mock,
  onDidChange: jest.fn(disposable) as jest.Mock,
};

export function setWorkspaceFolders(paths: string[]): void {
  workspace.workspaceFolders = paths.length
    ? paths.map((p, index) => ({ uri: Uri.file(p), name: p, index }))
    : undefined;
}
