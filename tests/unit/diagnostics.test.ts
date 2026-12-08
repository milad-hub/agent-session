import * as os from 'os';
import * as vscode from 'vscode';
import { tempHome } from '../fixtures/env';
import { load } from '../fixtures/impl';

const mock = vscode as unknown as typeof import('../fixtures/mocks/vscode');
tempHome();

const m = load();

function view(items: jest.Mock) {
  return { items } as any;
}

describe('diagnostics', () => {
  afterEach(() => {
    m.codexClient.conn = undefined;
    jest.restoreAllMocks();
  });

  it('reports versions, folders and counts without the home path', async () => {
    mock.extensions.getExtension.mockImplementation((id: string) =>
      id === 'anthropic.claude-code' ? { packageJSON: { version: '2.1.0' } } : undefined,
    );
    jest.spyOn(m.claude, 'installed').mockReturnValue(true);
    jest.spyOn(m.codex, 'installed').mockReturnValue(false);
    m.codexClient.conn = { closed: false };
    const text = await m.diagnostics(view(jest.fn().mockResolvedValue([{}, {}])), '1.2.3');
    expect(text).toContain('VS Code: 1.99.0');
    expect(text).toContain('Agent Session: 1.2.3');
    expect(text).toContain('Claude Code extension: 2.1.0');
    expect(text).toContain('Codex extension: not installed');
    expect(text).toContain('Codex app-server: running');
    expect(text).toContain('Claude sessions: 2');
    expect(text).toContain('Codex sessions: not installed');
    expect(text).toMatch(/Claude folder: .* \((found|missing)\)/);
    expect(text).not.toContain(os.homedir());
  });

  it('reports a failed listing and a stopped app-server', async () => {
    mock.extensions.getExtension.mockReturnValue(undefined);
    jest.spyOn(m.claude, 'installed').mockReturnValue(true);
    jest.spyOn(m.codex, 'installed').mockReturnValue(true);
    m.codexClient.conn = { closed: true };
    const text = await m.diagnostics(view(jest.fn().mockRejectedValue(new Error('boom'))), '1');
    expect(text).toContain('Claude sessions: error: boom');
    expect(text).toContain('Codex app-server: not running');
  });
});
