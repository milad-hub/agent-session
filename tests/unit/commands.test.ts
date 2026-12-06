import * as vscode from 'vscode';
import { tempHome } from '../fixtures/env';
import { load } from '../fixtures/impl';
import { context, installTools, session } from '../fixtures/view';

const mock = vscode as unknown as typeof import('../fixtures/mocks/vscode');
const home = tempHome();
const m = load();
const NOW = Date.parse('2026-06-15T12:00:00Z');
const DAY = 86400 * 1000;
const TRASH =
  '\n\nYou can restore them from the trash: put the .jsonl file and its folder, if any, back in their project folder.';
const key = (id: string) => `claude:/x/${id}.jsonl`;
let listed: any[] = [];

function provider(state: Record<string, unknown> = {}) {
  const view = new m.SessionsView(context(home.root, state));
  view.refresh = jest.fn();
  return view;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: NOW });
  installTools(home.root, { claude: true, codex: true });
  listed = [
    session('fresh', NOW - DAY / 2),
    session('week', NOW - 8 * DAY),
    session('month', NOW - 40 * DAY),
    session('lockedOld', NOW - 40 * DAY),
  ];
  m.claude.list = jest.fn(async () => [...listed]);
  m.claude.keepPin = jest.fn(() => false);
  m.claude.remove = jest.fn(async (s: any) => {
    listed = listed.filter((l) => l.file !== s.file);
  });
  mock.window.showWarningMessage.mockResolvedValue('Move to Trash');
});

afterEach(() => jest.useRealTimers());

const removed = () => (m.claude.remove as jest.Mock).mock.calls.map(([s]) => s.id);

describe('delete', () => {
  it('deletes the chosen unlocked sessions, names a single one, and unpins them', async () => {
    const view = provider({ locked: ['lockedOld'], pinned: ['week', 'fresh'] });
    view.selection = new Set([key('week')]);
    await m.deleteSessions(view, { key: key('week') });
    expect(mock.window.showWarningMessage).toHaveBeenCalledWith(
      'Move to Trash: "Title week"?',
      { modal: true, detail: `"Title week"${TRASH}` },
      'Move to Trash',
    );
    expect(removed()).toEqual(['week']);
    expect(view.state.data.pinned).toEqual(['fresh']);
  });

  it('counts sessions and locked ones skipped', async () => {
    const view = provider({ locked: ['lockedOld'] });
    view.selection = new Set([key('week'), key('month'), key('lockedOld')]);
    await m.deleteSessions(view, undefined);
    expect(mock.window.showWarningMessage.mock.calls[0][0]).toBe('Move to Trash: 2 sessions (1 locked skipped)?');
    expect(removed().sort()).toEqual(['month', 'week']);
  });

  it('refuses when only locked sessions are chosen, and does nothing for none', async () => {
    const view = provider({ locked: ['lockedOld'] });
    await m.deleteSessions(view, { key: key('lockedOld') });
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith(
      'Locked sessions cannot be removed. Unlock them first.',
    );
    await m.deleteSessions(view, { key: key('missing') });
    expect(mock.window.showInformationMessage).toHaveBeenCalledTimes(1);
    expect(mock.window.showWarningMessage).not.toHaveBeenCalled();
  });

  it('acts on the clicked row only when a row button asks for it', async () => {
    const view = provider();
    view.selection = new Set([key('week'), key('month')]);
    await m.deleteSessions(view, { key: key('week'), single: true });
    expect(removed()).toEqual(['week']);
  });

  it('names up to five sessions and the folders affected', async () => {
    listed = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id, i) =>
      session(id, NOW - i, { folder: i % 2 ? '/repo/two' : '/repo/one' }),
    );
    const view = provider();
    view.selection = new Set(listed.map((l) => l.key ?? key(l.id)));
    await m.deleteSessions(view);
    expect(mock.window.showWarningMessage.mock.calls[0][1].detail).toBe(
      '"Title a"\n"Title b"\n"Title c"\n"Title d"\n"Title e"\nand 2 more\nFolders: /repo/one, /repo/two' + TRASH,
    );
  });

  it('names the one folder of a single session', async () => {
    listed = [session('solo', NOW, { folder: '/repo/one' })];
    await m.deleteSessions(provider(), { key: key('solo') });
    expect(mock.window.showWarningMessage.mock.calls[0][1].detail).toBe('"Title solo"\nFolder: /repo/one' + TRASH);
  });

  it('keeps sessions locked after the confirmation and says so', async () => {
    const view = provider();
    view.selection = new Set([key('week'), key('month')]);
    mock.window.showWarningMessage.mockImplementationOnce(async () => {
      await view.state.update('locked', ['month']);
      return 'Move to Trash';
    });
    await m.deleteSessions(view);
    expect(removed()).toEqual(['week']);
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith('Kept 1 session(s) locked after the confirmation.');
  });

  it('keeps a pin while a copy may survive, and drops it once the session is gone', async () => {
    const view = provider({ pinned: ['week', 'month'] });
    m.claude.keepPin = jest.fn((id: string) => id === 'week');
    view.selection = new Set([key('week')]);
    await m.deleteSessions(view);
    expect(view.state.data.pinned).toEqual(['week', 'month']);
    m.claude.keepPin = jest.fn(() => {
      throw new Error('unreadable');
    });
    view.selection = new Set([key('month')]);
    await m.deleteSessions(view);
    expect(view.state.data.pinned).toEqual(['week', 'month']);
    const codex = { ...session('t', NOW), kind: 'codex', key: 'codex:t' };
    m.codex.remove = jest.fn(async () => {});
    mock.window.showWarningMessage.mockResolvedValueOnce('Archive');
    await view.setFlag('pinned', ['t'], true);
    await m.removeSessions(view, [codex], 'x');
    expect(m.codex.remove).toHaveBeenCalled();
    expect(view.state.data.pinned).toEqual(['week', 'month', 't']);
  });

  it('says where Claude sessions went', async () => {
    const view = provider();
    await m.deleteSessions(view, { key: key('week') });
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith('Moved 1 session(s) to the trash.');
    m.claude.remove = jest.fn(async () => {
      throw new Error('no trash');
    });
    await m.deleteSessions(view, { key: key('month') });
    expect(mock.window.showErrorMessage).toHaveBeenCalledWith(expect.stringMatching(/no trash/));
    expect(mock.window.showInformationMessage).toHaveBeenCalledTimes(1);
  });

  it('archives Codex sessions and unarchives only those archived', async () => {
    const view = provider();
    view.refresh = jest.fn();
    const codex = (id: string) => ({ ...session(id, NOW), kind: 'codex', key: `codex:${id}` });
    m.codex.remove = jest.fn(async (s: any) => {
      if (s.id === 'bad') throw new Error('no such thread');
    });
    m.codex.restore = jest.fn(async (id: string) => {
      if (id === 'b') throw new Error('restore failed');
    });
    mock.window.showWarningMessage.mockResolvedValueOnce('Archive');
    mock.window.showInformationMessage.mockResolvedValueOnce('Unarchive');
    await m.removeSessions(view, [codex('a'), codex('bad'), codex('b')], '3 sessions');
    const [title, options, button] = mock.window.showWarningMessage.mock.calls[0];
    expect(title).toBe('Archive: 3 sessions?');
    expect(options.detail).toMatch(
      /Archiving also archives the threads these sessions started, and unarchiving brings those back too/,
    );
    expect(button).toBe('Archive');
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith('Archived "Title a", "Title b".', 'Unarchive');
    await jest.runAllTimersAsync();
    expect((m.codex.restore as jest.Mock).mock.calls.map(([id]) => id)).toEqual(['a', 'b']);
    expect(mock.window.showErrorMessage).toHaveBeenCalledWith(expect.stringMatching(/restore failed/));
    expect(mock.window.showErrorMessage).toHaveBeenCalledWith(expect.stringMatching(/no such thread/));
    expect(view.refresh).toHaveBeenCalled();
  });

  it('leaves archived Codex sessions alone when Unarchive is not chosen', async () => {
    const view = provider();
    view.refresh = jest.fn();
    m.codex.remove = jest.fn(async () => {});
    m.codex.restore = jest.fn(async () => {});
    view.state.update = jest.fn(async () => {
      throw new Error('storage full');
    });
    mock.window.showWarningMessage.mockResolvedValueOnce('Archive');
    const codex = ['a', 'b', 'c', 'd'].map((id) => ({ ...session(id, NOW), kind: 'codex', key: `codex:${id}` }));
    await m.removeSessions(view, codex, 'x');
    await jest.runAllTimersAsync();
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith(
      'Archived "Title a", "Title b", "Title c", and 1 more.',
      'Unarchive',
    );
    expect(view.state.update).not.toHaveBeenCalled();
    expect(view.refresh).toHaveBeenCalledTimes(1);
    expect(m.codex.restore).not.toHaveBeenCalled();
  });

  it('keeps the tool chosen when a bulk delete started, even if the tab changes meanwhile', async () => {
    const view = provider();
    m.claude.list = jest.fn(async () => {
      view.tab = 'codex';
      return [...listed];
    });
    m.codex.list = jest.fn(async () => []);
    await m.deleteAllUnlocked(view);
    expect(mock.window.showWarningMessage.mock.calls[0][0]).toMatch(
      /^Move to Trash: all 4 unlocked Claude Code sessions/,
    );
    expect(removed()).toHaveLength(4);
    view.tab = 'claude';
    mock.window.showQuickPick.mockImplementationOnce(async (items: any[]) => {
      view.tab = 'codex';
      return items.find((i) => i.days === 1);
    });
    listed = [session('old', NOW - 2 * DAY)];
    await m.deleteOlderThan(view);
    expect(mock.window.showWarningMessage.mock.calls[1][0]).toMatch(/^Move to Trash: 1 unlocked Claude Code session/);
    expect(m.codex.list).not.toHaveBeenCalled();
  });

  it('does nothing when the confirmation is dismissed', async () => {
    const view = provider();
    mock.window.showWarningMessage.mockResolvedValueOnce(undefined);
    await m.deleteSessions(view, { key: key('week') });
    expect(m.claude.remove).not.toHaveBeenCalled();
  });

  it('unpins only the sessions that were really removed', async () => {
    const view = provider({ pinned: ['week', 'month'] });
    const remove = m.claude.remove;
    m.claude.remove = jest.fn(async (s: any) => {
      if (s.id === 'month') throw new Error('busy');
      await remove(s);
    });
    view.selection = new Set([key('week'), key('month')]);
    await m.deleteSessions(view);
    expect(mock.window.showErrorMessage).toHaveBeenCalledWith('Agent Session: busy');
    expect(view.state.data.pinned).toEqual(['month']);
  });

  it('deletes all unlocked sessions of the tab', async () => {
    const view = provider({ locked: ['lockedOld'] });
    await m.deleteAllUnlocked(view);
    expect(mock.window.showWarningMessage.mock.calls[0][0]).toBe(
      'Move to Trash: all 3 unlocked Claude Code sessions in every folder of this workspace (1 locked kept), including any session open right now?',
    );
    expect(removed()).toEqual(['fresh', 'week', 'month']);
    listed = [session('only', NOW)];
    const allLocked = provider({ locked: ['only'] });
    await m.deleteAllUnlocked(allLocked);
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith('No unlocked sessions to remove.');
  });
});

describe('delete older than', () => {
  it('offers presets and deletes unlocked sessions older than the cutoff', async () => {
    const view = provider({ locked: ['lockedOld'] });
    mock.window.showQuickPick.mockImplementationOnce(async (items: any[]) => items.find((i) => i.days === 7));
    await m.deleteOlderThan(view);
    const [items, options] = mock.window.showQuickPick.mock.calls[0];
    expect(items.map((i: any) => i.label)).toEqual([
      '1 day',
      '3 days',
      '7 days',
      '14 days',
      '30 days',
      '90 days',
      'Custom…',
    ]);
    expect(options).toEqual({ placeHolder: 'Remove unlocked Claude Code sessions not used for more than…' });
    expect(mock.window.showWarningMessage.mock.calls[0][0]).toBe(
      'Move to Trash: 2 unlocked Claude Code session(s) in every folder of this workspace not used for more than 7 day(s) (1 locked kept)?',
    );
    expect(removed()).toEqual(['week', 'month']);
  });

  it('accepts a custom number of days and validates it', async () => {
    const view = provider();
    mock.window.showQuickPick.mockImplementationOnce(async (items: any[]) => items[items.length - 1]);
    mock.window.showInputBox.mockResolvedValueOnce('30.5');
    await m.deleteOlderThan(view);
    const { validateInput, prompt } = mock.window.showInputBox.mock.calls[0][0];
    expect(prompt).toBe('Days since last use');
    expect(validateInput('2')).toBeUndefined();
    expect(validateInput(' 1.5 ')).toBeUndefined();
    expect(validateInput('0')).toBe('Enter a positive number');
    expect(validateInput('-1')).toBe('Enter a positive number');
    expect(validateInput('x')).toBe('Enter a positive number');
    expect(removed()).toEqual(['month', 'lockedOld']);
  });

  it('stops on cancel and reports when nothing matches', async () => {
    const view = provider();
    mock.window.showQuickPick.mockResolvedValueOnce(undefined);
    await m.deleteOlderThan(view);
    mock.window.showQuickPick.mockImplementationOnce(async (items: any[]) => items[items.length - 1]);
    mock.window.showInputBox.mockResolvedValueOnce(undefined);
    await m.deleteOlderThan(view);
    mock.window.showQuickPick.mockImplementationOnce(async (items: any[]) => items.find((i) => i.days === 90));
    await m.deleteOlderThan(view);
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith(
      'No unlocked Claude Code sessions older than 90 day(s).',
    );
    expect(m.claude.remove).not.toHaveBeenCalled();
    installTools(home.root, {});
    await m.deleteOlderThan(provider());
    expect(mock.window.showQuickPick).toHaveBeenCalledTimes(3);
  });
});

describe('rename', () => {
  it('renames with the trimmed name and refreshes', async () => {
    const view = provider();
    m.claude.rename = jest.fn(async () => {});
    mock.window.showInputBox.mockResolvedValueOnce('  New  ');
    await m.renameSession(view, { key: key('week') });
    expect(mock.window.showInputBox).toHaveBeenCalledWith({
      prompt: 'New session name',
      value: 'Title week',
      valueSelection: [0, 10],
    });
    expect(m.claude.rename).toHaveBeenCalledWith(expect.objectContaining({ id: 'week' }), 'New');
    expect(view.refresh).toHaveBeenCalled();
  });

  it('ignores an empty, unchanged or cancelled name, and reports errors', async () => {
    const view = provider();
    m.claude.rename = jest.fn(async () => {
      throw new Error('read-only');
    });
    for (const answer of [undefined, '   ', 'Title week ']) {
      mock.window.showInputBox.mockResolvedValueOnce(answer);
      await m.renameSession(view, { key: key('week') });
    }
    expect(m.claude.rename).not.toHaveBeenCalled();
    await m.renameSession(view, { key: key('missing') });
    expect(mock.window.showInputBox).toHaveBeenCalledTimes(3);
    mock.window.showInputBox.mockResolvedValueOnce('Other');
    await m.renameSession(view, { key: key('week') });
    expect(mock.window.showErrorMessage).toHaveBeenCalledWith('Agent Session: read-only');
  });
});

describe('export and import', () => {
  it('exports the chosen sessions and counts the successes', async () => {
    const view = provider();
    m.claude.exportTo = jest.fn((s: any) => {
      if (s.id === 'month') throw new Error('gone');
    });
    view.selection = new Set([key('week'), key('month')]);
    mock.window.showOpenDialog.mockResolvedValueOnce([mock.Uri.file('/dest')]);
    await m.exportSessions(view);
    expect(mock.window.showOpenDialog).toHaveBeenCalledWith({
      canSelectFolders: true,
      canSelectFiles: false,
      openLabel: 'Export here',
    });
    expect(mock.window.showErrorMessage).toHaveBeenCalledWith('Agent Session: gone');
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith('Exported 1 session(s) to /dest');
  });

  it('refuses to export two copies that would overwrite each other', async () => {
    listed.push(session('week', NOW, { file: '/y/week.jsonl' }));
    const view = provider();
    view.selection = new Set([key('week'), 'claude:/y/week.jsonl']);
    await m.exportSessions(view);
    expect(mock.window.showErrorMessage).toHaveBeenCalledWith(
      'Two selected sessions would both be saved as week.jsonl. Export them one at a time.',
    );
    expect(mock.window.showOpenDialog).not.toHaveBeenCalled();
  });

  it('opens a session that has a copy elsewhere in a terminal in its own folder', async () => {
    m.claude.open = jest.fn();
    const a = { ...session('week', NOW), kind: 'claude', key: key('week') };
    const b = { ...session('week', NOW, { file: '/y/week.jsonl' }), kind: 'claude', key: 'claude:/y/week.jsonl' };
    await m.openSession(a, [a]);
    expect(m.claude.open).toHaveBeenLastCalledWith(a, false);
    await m.openSession(a, [a, b]);
    expect(m.claude.open).toHaveBeenLastCalledWith(a, true);
    await m.openSession(a);
    expect(m.claude.open).toHaveBeenLastCalledWith(a, false);
  });

  it('stops without a selection or a folder', async () => {
    const view = provider();
    await m.exportSessions(view);
    expect(mock.window.showOpenDialog).not.toHaveBeenCalled();
    view.selection = new Set([key('week')]);
    mock.window.showOpenDialog.mockResolvedValueOnce(undefined);
    m.claude.exportTo = jest.fn();
    await m.exportSessions(view);
    expect(m.claude.exportTo).not.toHaveBeenCalled();
  });

  it('imports .jsonl files into the current tab', async () => {
    const view = provider();
    m.claude.importFiles = jest.fn(async () => 2);
    mock.window.showOpenDialog.mockResolvedValueOnce([mock.Uri.file('/a.jsonl'), mock.Uri.file('/b.jsonl')]);
    await m.importSessions(view);
    expect(mock.window.showOpenDialog).toHaveBeenCalledWith({
      canSelectMany: true,
      filters: { 'Claude Code session': ['jsonl'] },
      openLabel: 'Import into Claude Code',
    });
    expect(m.claude.importFiles).toHaveBeenCalledWith(['/a.jsonl', '/b.jsonl']);
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith('Imported 2 Claude Code session(s)');
    expect(view.refresh).toHaveBeenCalled();
  });

  it('reports an import error, and stops when cancelled or nothing is installed', async () => {
    const view = provider();
    m.claude.importFiles = jest.fn(async () => {
      throw new Error('bad file');
    });
    mock.window.showOpenDialog.mockResolvedValueOnce([mock.Uri.file('/a.jsonl')]);
    await m.importSessions(view);
    expect(mock.window.showErrorMessage).toHaveBeenCalledWith('Agent Session: bad file');
    mock.window.showOpenDialog.mockResolvedValueOnce(undefined);
    await m.importSessions(view);
    expect(m.claude.importFiles).toHaveBeenCalledTimes(1);
    installTools(home.root, {});
    await m.importSessions(provider());
    expect(mock.window.showOpenDialog).toHaveBeenCalledTimes(2);
  });
});
