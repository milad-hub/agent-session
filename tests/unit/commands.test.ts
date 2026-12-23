import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { tempHome } from '../fixtures/env';
import { load } from '../fixtures/impl';
import { context, installTools, session as bare } from '../fixtures/view';

const mock = vscode as unknown as typeof import('../fixtures/mocks/vscode');
const home = tempHome();
const m = load();
const NOW = Date.parse('2026-06-15T12:00:00Z');
const DAY = 86400 * 1000;
const FOLDER = '/work/proj';
const fileOf = (id: string, folder = FOLDER) => path.join(home.root, m.encodeProject(folder), `${id}.jsonl`);
const key = (id: string) => `claude:${fileOf(id)}`;
let listed: any[] = [];

function session(id: string, mtimeMs: number, extra: Record<string, unknown> = {}) {
  const file = fileOf(id, extra.folder as string | undefined);
  const s: any = bare(id, mtimeMs, { file, folder: FOLDER, ...extra });
  if (s.file === file) {
    fs.mkdirSync(path.dirname(s.file), { recursive: true });
    fs.writeFileSync(s.file, `${JSON.stringify({ cwd: s.folder })}\n`);
    fs.utimesSync(s.file, mtimeMs / 1000, mtimeMs / 1000);
  }
  return s;
}

function draw(view: any, ids: string[]) {
  view.view = { visible: true };
  view.drawn = {
    type: 'rows',
    kind: view.tab,
    scope: view.scope,
    archived: false,
    keys: ids.map((id) => `claude:${listed.find((s) => s.id === id)?.file ?? fileOf(id)}`),
  };
}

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
  mock.window.showWarningMessage.mockResolvedValue('Delete');
});

afterEach(() => jest.useRealTimers());

const removed = () => (m.claude.remove as jest.Mock).mock.calls.map(([s]) => s.id);

describe('delete', () => {
  it('deletes the chosen unlocked sessions, names a single one, and unpins them', async () => {
    const view = provider({ locked: ['lockedOld'], pinned: ['week', 'fresh'] });
    view.selection = new Set([key('week')]);
    await m.deleteSessions(view, { key: key('week') });
    expect(mock.window.showWarningMessage).toHaveBeenCalledWith(
      'Delete "Title week"? This cannot be undone.',
      { modal: true, detail: `"Title week"\nFolder: ${FOLDER}` },
      'Delete',
    );
    expect(removed()).toEqual(['week']);
    expect(view.state.data.pinned).toEqual(['fresh']);
  });

  it('counts sessions and locked ones skipped', async () => {
    const view = provider({ locked: ['lockedOld'] });
    view.selection = new Set([key('week'), key('month'), key('lockedOld')]);
    await m.deleteSessions(view, undefined);
    expect(mock.window.showWarningMessage.mock.calls[0][0]).toBe(
      'Delete 2 sessions (1 locked skipped)? This cannot be undone.',
    );
    expect(removed().sort()).toEqual(['month', 'week']);
  });

  it('refuses when only locked sessions are chosen, and does nothing for none', async () => {
    const view = provider({ locked: ['lockedOld'] });
    await m.deleteSessions(view, { key: key('lockedOld') });
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith(
      'Locked sessions cannot be deleted. Unlock them first.',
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
    view.selection = new Set(listed.map((l) => `claude:${l.file}`));
    await m.deleteSessions(view);
    expect(mock.window.showWarningMessage.mock.calls[0][1].detail).toBe(
      '"Title a"\n"Title b"\n"Title c"\n"Title d"\n"Title e"\nand 2 more\nFolders: /repo/one, /repo/two',
    );
  });

  it('names the one folder of a single session', async () => {
    listed = [session('solo', NOW, { folder: '/repo/one' })];
    await m.deleteSessions(provider(), { key: `claude:${listed[0].file}` });
    expect(mock.window.showWarningMessage.mock.calls[0][1].detail).toBe('"Title solo"\nFolder: /repo/one');
  });

  it('keeps sessions locked after the confirmation and says so', async () => {
    const view = provider();
    view.selection = new Set([key('week'), key('month')]);
    mock.window.showWarningMessage.mockImplementationOnce(async () => {
      await view.state.update('locked', ['month']);
      return 'Delete';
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
    await view.setFlag('pinned', ['t'], true);
    await m.removeSessions(view, [codex], 'x');
    expect(m.codex.remove).toHaveBeenCalled();
    expect(mock.window.showWarningMessage.mock.calls.at(-1)[1].detail).toBe(
      `"Title t"\nFolder: ${FOLDER}\n\nThis also deletes the threads these sessions started.`,
    );
    expect(view.state.data.pinned).toEqual(['week', 'month']);
  });

  it('does not touch pin storage when no deleted session was pinned', async () => {
    const view = provider();
    view.state.update = jest.fn(async () => {
      throw new Error('storage full');
    });
    await m.deleteSessions(view, { key: key('week') });
    expect(removed()).toEqual(['week']);
    expect(view.state.update).not.toHaveBeenCalled();
    expect(view.refresh).toHaveBeenCalledTimes(1);
  });

  it('keeps the tool chosen when a bulk delete started, even if the tab changes meanwhile', async () => {
    const view = provider();
    m.claude.list = jest.fn(async () => {
      view.tab = 'codex';
      return [...listed];
    });
    m.codex.list = jest.fn(async () => []);
    await m.deleteAllUnlocked(view);
    expect(mock.window.showWarningMessage.mock.calls[0][0]).toMatch(/^Delete 4 unlocked Claude Code session/);
    expect(removed()).toHaveLength(4);
    view.tab = 'claude';
    mock.window.showQuickPick.mockImplementationOnce(async (items: any[]) => {
      view.tab = 'codex';
      return items.find((i) => i.days === 1);
    });
    listed = [session('old', NOW - 2 * DAY)];
    await m.deleteOlderThan(view);
    expect(mock.window.showWarningMessage.mock.calls[1][0]).toMatch(/^Delete 1 unlocked Claude Code session/);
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
      'Delete 3 unlocked Claude Code session(s) in every folder of this workspace (1 locked kept)? This cannot be undone.',
    );
    expect(removed()).toEqual(['fresh', 'week', 'month']);
    listed = [session('only', NOW)];
    const allLocked = provider({ locked: ['only'] });
    await m.deleteAllUnlocked(allLocked);
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith('No unlocked Claude Code sessions to delete.');
  });
});

describe('archive', () => {
  const codex = (id: string, extra: Record<string, unknown> = {}) => ({
    ...session(id, NOW),
    kind: 'codex',
    key: `codex:${id}`,
    ...extra,
  });

  it('archives the chosen unlocked Codex sessions, keeps pins, and unarchives only those archived', async () => {
    const view = provider({ pinned: ['a'] });
    view.tab = 'codex';
    const rows = [codex('a'), codex('bad'), codex('b'), codex('c'), codex('d'), codex('held', { locked: true })];
    view.resolve = jest.fn(async () => rows);
    m.codex.archive = jest.fn(async (s: any) => {
      if (s.id === 'bad') throw new Error('no such thread');
    });
    m.codex.unarchive = jest.fn(async (s: any) => {
      if (s.id === 'b') throw new Error('unarchive failed');
    });
    mock.window.showInformationMessage.mockResolvedValueOnce('Unarchive');
    await m.archiveSessions(view, { key: 'codex:a' });
    expect((m.codex.archive as jest.Mock).mock.calls.map(([s]) => s.id)).toEqual(['a', 'bad', 'b', 'c', 'd']);
    expect(mock.window.showWarningMessage).not.toHaveBeenCalled();
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith(
      'Archived "Title a", "Title b", "Title c", and 1 more.',
      'Unarchive',
    );
    expect((m.codex.unarchive as jest.Mock).mock.calls.map(([s]) => s.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(mock.window.showErrorMessage).toHaveBeenCalledWith(expect.stringMatching(/no such thread/));
    expect(mock.window.showErrorMessage).toHaveBeenCalledWith(expect.stringMatching(/unarchive failed/));
    expect(view.state.data.pinned).toEqual(['a']);
    expect(view.refresh).toHaveBeenCalledTimes(2);
  });

  it('skips a session locked while the archive runs', async () => {
    const view = provider();
    view.resolve = jest.fn(async () => [codex('a'), codex('b')]);
    m.codex.archive = jest.fn(async () => {
      await view.state.update('locked', ['b']);
    });
    await m.archiveSessions(view);
    expect((m.codex.archive as jest.Mock).mock.calls.map(([s]) => s.id)).toEqual(['a']);
  });

  it('does nothing more when Unarchive is not chosen or nothing was archived', async () => {
    const view = provider();
    view.resolve = jest.fn(async () => [codex('a')]);
    m.codex.archive = jest.fn(async () => {});
    m.codex.unarchive = jest.fn(async () => {});
    await m.archiveSessions(view);
    expect(m.codex.unarchive).not.toHaveBeenCalled();
    expect(view.refresh).toHaveBeenCalledTimes(1);
    view.resolve = jest.fn(async () => [{ ...session('week', NOW), kind: 'claude' }]);
    await m.archiveSessions(view);
    expect(m.codex.archive).toHaveBeenCalledTimes(1);
    expect(mock.window.showInformationMessage).toHaveBeenCalledTimes(1);
  });
});

describe('archived list', () => {
  const codex = (id: string) => ({ ...session(id, NOW), kind: 'codex', key: `codex:${id}` });

  it('unarchives the chosen sessions and reports failures', async () => {
    const view = provider();
    view.resolve = jest.fn(async () => [codex('a'), codex('bad')]);
    m.codex.unarchive = jest.fn(async (s: any) => {
      if (s.id === 'bad') throw new Error('gone');
    });
    await m.unarchiveSessions(view, { key: 'codex:a' });
    expect(mock.window.showErrorMessage).toHaveBeenCalledWith(expect.stringMatching(/gone/));
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith('Unarchived 1 session(s).');
    expect(view.refresh).toHaveBeenCalled();
    view.resolve = jest.fn(async () => []);
    await m.unarchiveSessions(view);
    expect(mock.window.showInformationMessage).toHaveBeenCalledTimes(1);
  });

  it('refuses bulk deletes while the archived list is shown', async () => {
    const view = provider();
    view.archived = true;
    await m.deleteAllUnlocked(view);
    await m.deleteOlderThan(view);
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith('Go back to the active sessions first.');
    expect(mock.window.showQuickPick).not.toHaveBeenCalled();
    expect(m.claude.remove).not.toHaveBeenCalled();
    await m.importSessions(view);
    expect(mock.window.showOpenDialog).not.toHaveBeenCalled();
  });

  it('does not delete archived sessions when the list is switched during a bulk delete', async () => {
    const view = provider();
    m.claude.list = jest.fn(async () => {
      view.archived = true;
      return [...listed];
    });
    await m.deleteAllUnlocked(view);
    mock.window.showQuickPick.mockImplementationOnce(async (items: any[]) => items.find((i) => i.days === 1));
    view.archived = false;
    await m.deleteOlderThan(view);
    expect(mock.window.showWarningMessage).not.toHaveBeenCalled();
    expect(m.claude.remove).not.toHaveBeenCalled();
  });
});

describe('sessions of another folder', () => {
  function recorded(id: string, records: string) {
    const file = fileOf(id, '/work/proj-v2');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, records);
    const old = (NOW - DAY) / 1000;
    fs.utimesSync(file, old, old);
    return bare(id, NOW - DAY, { file, folder: '/work/proj-v2' }) as any;
  }

  it('keeps sessions whose recorded folder is another one or cannot be read', async () => {
    listed = [
      recorded('mine', '{"type":"summary"}\nnot json\n{"cwd":"/work/proj-v2","type":"user"}\n'),
      recorded('theirs', '{"cwd":"/work/proj.v2","type":"user"}\n'),
      recorded('unknown', '{"type":"user"}\n'),
      recorded('empty', '{"cwd":""}\n'),
      bare('nofile', NOW - DAY, { file: undefined, folder: '/work/proj-v2' }),
      session('nofolder', NOW - DAY, { folder: undefined }),
    ];
    await m.deleteAllUnlocked(provider());
    expect(mock.window.showWarningMessage.mock.calls[0][0]).toBe(
      'Delete 1 unlocked Claude Code session(s) in every folder of this workspace (5 of another or unknown folder skipped)? This cannot be undone.',
    );
    expect(removed()).toEqual(['mine']);
    m.claude.remove.mockClear();
    listed = listed.filter((s) => s.id !== 'mine');
    await m.deleteAllUnlocked(provider());
    expect(mock.window.showInformationMessage).toHaveBeenLastCalledWith(
      'No Claude Code sessions were deleted. Kept 5 whose recorded working folder is another folder or could not be read.',
    );
    expect(removed()).toEqual([]);
    expect(m.unverifiedFolder({ file: fileOf('missing', '/x'), folder: '/x' })).toBe(true);
    const big = fileOf('big', '/work/proj-v2');
    fs.writeFileSync(big, 'x'.repeat(1024 * 1024 - 10) + '\n{"cwd":"/work/proj-v2"}\n');
    expect(m.unverifiedFolder({ file: big, folder: '/work/proj-v2' })).toBe(true);
    if (process.platform !== 'linux') {
      expect(m.unverifiedFolder({ file: fileOf('mine', '/work/proj-v2'), folder: '/WORK/Proj-V2' })).toBe(false);
    }
  });

  it.each(['Shown', 'All repositories', 'Empty'])(
    'keeps a session of an unknown folder with the target %s',
    async (label) => {
      listed = [
        session('unknown', NOW - DAY, { folder: undefined, empty: true }),
        session('known', NOW - DAY, { empty: true }),
      ];
      const view = provider();
      view.scope = 'all';
      draw(view, ['unknown', 'known']);
      mock.window.showQuickPick.mockImplementationOnce(async (items: any[]) =>
        items.find((i) => i.label.startsWith(label)),
      );
      await m.deleteAllUnlocked(view);
      expect(removed()).toEqual(['known']);
    },
  );

  it('keeps a session recorded under a path that only resolves to the folder it is stored under', () => {
    const folder = path.resolve('/work/app');
    const file = fileOf('foreign', folder);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({ cwd: '/work/app' })}\n`);
    expect(m.unverifiedFolder({ file, folder })).toBe(folder !== '/work/app');
  });

  it('keeps an imported session that still shows the folder of its original', async () => {
    const original = path.join(home.root, 'not-here');
    const file = fileOf('imported');
    listed = [session('imported', NOW - DAY, { file, folder: original })];
    fs.writeFileSync(file, `${JSON.stringify({ cwd: original })}\n`);
    fs.utimesSync(file, (NOW - DAY) / 1000, (NOW - DAY) / 1000);
    const view = provider();
    view.scope = 'all';
    view.missingOnly = true;
    draw(view, ['imported']);
    mock.window.showQuickPick.mockImplementationOnce(async (items: any[]) => {
      expect(items[0].label).toBe('Shown (1)');
      return items[0];
    });
    await m.deleteAllUnlocked(view);
    expect(removed()).toEqual([]);
  });

  it('keeps a session that another folder took over while the confirmation was open', async () => {
    listed = [session('moved', NOW - DAY)];
    mock.window.showWarningMessage.mockImplementationOnce(async () => {
      fs.writeFileSync(fileOf('moved'), '{"cwd":"/work/other"}\n');
      return 'Delete';
    });
    await m.deleteAllUnlocked(provider());
    expect(removed()).toEqual([]);
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith(
      'Kept 1 session(s) whose recorded working folder is another folder or could not be read.',
    );
  });

  it('deletes a chosen session even if its recorded folder differs', async () => {
    listed = [recorded('theirs', '{"cwd":"/work/proj.v2"}\n')];
    await m.deleteSessions(provider(), { key: `claude:${listed[0].file}` });
    expect(removed()).toEqual(['theirs']);
  });
});

describe('recently modified sessions', () => {
  it('leaves sessions modified in the last 10 minutes out of both bulk deletes and says so', async () => {
    listed = [session('now', NOW - 9 * 60 * 1000), session('older', NOW - 11 * 60 * 1000), session('held', NOW - DAY)];
    const view = provider({ locked: ['held'] });
    await m.deleteAllUnlocked(view);
    expect(mock.window.showWarningMessage.mock.calls[0][0]).toBe(
      'Delete 1 unlocked Claude Code session(s) in every folder of this workspace (1 locked kept, 1 recently modified skipped)? This cannot be undone.',
    );
    expect(removed()).toEqual(['older']);
    listed = [session('now', NOW - 60 * 1000), session('older', NOW - 11 * 60 * 1000)];
    mock.window.showQuickPick.mockImplementationOnce(async (items: any[]) => items[items.length - 1]);
    mock.window.showInputBox.mockResolvedValueOnce('0.0001');
    await m.deleteOlderThan(provider());
    expect(mock.window.showWarningMessage.mock.calls[1][0]).toMatch(/\(1 recently modified skipped\)\?/);
  });

  it('keeps a session written to while the confirmation was open', async () => {
    listed = [session('busy', NOW - DAY), session('idle', NOW - DAY)];
    mock.window.showWarningMessage.mockImplementationOnce(async () => {
      fs.utimesSync(fileOf('busy'), NOW / 1000, NOW / 1000);
      return 'Delete';
    });
    await m.deleteAllUnlocked(provider());
    expect(removed()).toEqual(['idle']);
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith(
      'Kept 1 session(s) modified since they were listed.',
    );
  });

  it.each(['deleteAllUnlocked', 'deleteOlderThan'])(
    '%s keeps a session used right after it started, however late the answer comes',
    async (command) => {
      listed = [session('busy', NOW - 2 * DAY), session('idle', NOW - 2 * DAY)];
      mock.window.showQuickPick.mockImplementationOnce(async (items: any[]) => items[0]);
      mock.window.showWarningMessage.mockImplementationOnce(async () => {
        fs.utimesSync(fileOf('busy'), NOW / 1000 + 1, NOW / 1000 + 1);
        jest.setSystemTime(NOW + 60 * 60 * 1000);
        return 'Delete';
      });
      await m[command](provider());
      expect(removed()).toEqual(['idle']);
      mock.window.showQuickPick.mockReset();
    },
  );

  it('treats exactly 10 minutes as old and an unknown time as recent', async () => {
    listed = [session('edge', NOW - 10 * 60 * 1000), session('newer', NOW - 10 * 60 * 1000 + 1), session('unknown', 0)];
    await m.deleteAllUnlocked(provider());
    expect(removed()).toEqual(['edge']);
  });

  it('counts a recently written file as not old and an unknown time as recent', async () => {
    const file = `${home.root}/old.jsonl`;
    fs.writeFileSync(file, '');
    fs.utimesSync(file, NOW / 1000, NOW / 1000);
    listed = [session('old', NOW - 8 * DAY, { file })];
    mock.window.showQuickPick.mockImplementation(async (items: any[]) => items.find((i) => i.days === 7));
    await m.deleteOlderThan(provider());
    expect(mock.window.showInformationMessage).toHaveBeenLastCalledWith(
      'No unlocked Claude Code sessions not used for more than 7 day(s) to delete.',
    );
    listed = [session('unknown', 0)];
    await m.deleteOlderThan(provider());
    expect(mock.window.showInformationMessage).toHaveBeenLastCalledWith(
      'No Claude Code sessions were deleted. Kept 1 modified in the last 10 minutes or with no known time.',
    );
    expect(removed()).toEqual([]);
  });

  it('treats a file it cannot read as recent', async () => {
    listed = [session('unreadable', NOW - DAY, { file: `${home.root}/bad .jsonl` })];
    await m.deleteAllUnlocked(provider());
    expect(removed()).toEqual([]);
  });

  it('says why nothing was deleted when every unlocked session is recent', async () => {
    listed = [session('now', NOW - 60 * 1000)];
    await m.deleteAllUnlocked(provider());
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith(
      'No Claude Code sessions were deleted. Kept 1 modified in the last 10 minutes or with no known time.',
    );
    expect(mock.window.showWarningMessage).not.toHaveBeenCalled();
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
    expect(options).toEqual({ placeHolder: 'Delete unlocked Claude Code sessions not used for more than…' });
    expect(mock.window.showWarningMessage.mock.calls[0][0]).toBe(
      'Delete 2 unlocked Claude Code session(s) in every folder of this workspace not used for more than 7 day(s) (1 locked kept)? This cannot be undone.',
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
      'No unlocked Claude Code sessions not used for more than 90 day(s) to delete.',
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
      title: 'Export Claude Code sessions',
      openLabel: 'Export here',
    });
    expect(mock.window.showErrorMessage).toHaveBeenCalledWith('Agent Session: gone');
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith('Exported 1 Claude Code session(s) to /dest');
  });

  it('asks before overwriting an exported file and skips it when declined', async () => {
    const dest = fs.mkdtempSync(path.join(home.root, 'out-'));
    fs.writeFileSync(path.join(dest, 'week.jsonl'), 'old');
    const view = provider();
    m.claude.exportTo = jest.fn();
    view.selection = new Set([key('week')]);
    mock.window.showOpenDialog.mockResolvedValueOnce([mock.Uri.file(dest)]);
    mock.window.showWarningMessage.mockResolvedValueOnce(undefined);
    await m.exportSessions(view);
    expect(mock.window.showWarningMessage).toHaveBeenCalledWith(
      'week.jsonl already exists. Overwrite?',
      { modal: true },
      'Overwrite',
    );
    expect(m.claude.exportTo).not.toHaveBeenCalled();
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith(`Exported 0 Claude Code session(s) to ${dest}`);
  });

  it('asks before replacing only the folder of an exported session', async () => {
    const dest = fs.mkdtempSync(path.join(home.root, 'out-'));
    fs.mkdirSync(path.join(dest, 'week'));
    const view = provider();
    m.claude.exportTo = jest.fn();
    view.selection = new Set([key('week')]);
    mock.window.showOpenDialog.mockResolvedValueOnce([mock.Uri.file(dest)]);
    mock.window.showWarningMessage.mockResolvedValueOnce(undefined);
    await m.exportSessions(view);
    expect(mock.window.showWarningMessage.mock.calls[0][0]).toBe('week already exists. Overwrite?');
    expect(m.claude.exportTo).not.toHaveBeenCalled();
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
    const view = provider({ locked: ['kept'] });
    m.claude.importFiles = jest.fn(async () => 2);
    mock.window.showOpenDialog.mockResolvedValueOnce([mock.Uri.file('/a.jsonl'), mock.Uri.file('/b.jsonl')]);
    await m.importSessions(view);
    expect(mock.window.showOpenDialog).toHaveBeenCalledWith({
      canSelectMany: true,
      filters: { 'Claude Code session': ['jsonl'] },
      title: 'Import Claude Code sessions',
      openLabel: 'Import into Claude Code',
    });
    expect(m.claude.importFiles).toHaveBeenCalledWith(['/a.jsonl', '/b.jsonl'], new Set(['kept']));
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

describe('bulk target', () => {
  it('leaves hidden sessions out while they are not shown', async () => {
    const view = provider({ hidden: ['month'] });
    draw(view, ['week']);
    mock.window.showWarningMessage.mockResolvedValueOnce('Delete');
    await m.deleteAllUnlocked(view);
    expect(removed()).not.toContain('month');
    expect(removed()).toContain('week');
  });

  it('asks which sessions when the list is searched or shows every repository', async () => {
    mock.setWorkspaceFolders([path.join(home.root, 'repo')]);
    const view = provider();
    const every = [...listed, session('elsewhere', NOW - 40 * DAY, { folder: path.join(home.root, 'other') })];
    m.claude.list = jest.fn(async (_archived: boolean, all: boolean) => (all ? [...every] : [...listed]));
    view.query = 'week';
    draw(view, ['week']);
    mock.window.showQuickPick.mockImplementationOnce(async (items: any[]) => {
      expect(items.map((i) => i.label)).toEqual(['Shown (1)', 'All in this repository (4)', 'All repositories (5)']);
      return items[0];
    });
    await m.deleteAllUnlocked(view);
    expect(mock.window.showWarningMessage.mock.calls[0][0]).toBe(
      'Delete 1 unlocked Claude Code session(s) shown for "week"? This cannot be undone.',
    );
    expect(removed()).toEqual(['week']);

    view.query = '';
    view.scope = 'all';
    listed = listed.filter((s) => s.id !== 'week');
    every.splice(1, 1);
    draw(view, []);
    view.drawn.keys = every.map((s) => `claude:${s.file}`);
    mock.window.showQuickPick.mockImplementationOnce(async (items: any[]) => items.find((i) => i.days === 30));
    mock.window.showQuickPick.mockImplementationOnce(async (items: any[]) => {
      expect(items.map((i) => i.label)).toEqual(['Shown (3)', 'All in this repository (2)', 'All repositories (3)']);
      return items[2];
    });
    await m.deleteOlderThan(view);
    expect(mock.window.showWarningMessage.mock.calls[1][0]).toMatch(/session\(s\) in every repository not used/);

    mock.setWorkspaceFolders([]);
    mock.window.showQuickPick.mockImplementationOnce(async (items: any[]) => {
      expect(items.map((i) => i.label)).toEqual(['Shown (4)', 'All repositories (4)']);
      return items[0];
    });
    await m.deleteAllUnlocked(view);
    expect(mock.window.showWarningMessage.mock.calls.at(-1)[0]).toMatch(/session\(s\) in every folder\?/);
    mock.window.showQuickPick.mockResolvedValueOnce(undefined);
    const calls = mock.window.showWarningMessage.mock.calls.length;
    await m.deleteAllUnlocked(view);
    expect(mock.window.showWarningMessage.mock.calls).toHaveLength(calls);
  });
});

describe('empty sessions', () => {
  it('offers the sessions with no prompt as a bulk target', async () => {
    mock.setWorkspaceFolders([path.join(home.root, 'repo')]);
    const view = provider();
    draw(view, ['blank', 'used']);
    listed = [session('blank', NOW - 40 * DAY, { empty: true }), session('used', NOW - 40 * DAY)];
    mock.window.showQuickPick.mockImplementationOnce(async (items: any[]) => {
      expect(items.map((i) => i.label)).toEqual(['Shown (2)', 'All repositories (2)', 'Empty (1)']);
      return items[2];
    });
    await m.deleteAllUnlocked(view);
    expect(mock.window.showWarningMessage.mock.calls[0][0]).toBe(
      'Delete 1 unlocked Claude Code session(s) with no prompt? This cannot be undone.',
    );
    expect(removed()).toEqual(['blank']);
  });
});

describe('open in', () => {
  it('opens in the editor, a terminal or asks, as agentSession.openIn says', async () => {
    const item = { ...session('o', NOW), kind: 'codex', key: 'codex:o' };
    m.codex.open = jest.fn();
    await m.openSession(item);
    expect(m.codex.open).toHaveBeenLastCalledWith(item, false);
    mock.settings['agentSession.openIn'] = 'terminal';
    await m.openSession(item);
    expect(m.codex.open).toHaveBeenLastCalledWith(item, true);
    mock.settings['agentSession.openIn'] = 'ask';
    mock.window.showQuickPick.mockResolvedValueOnce('Editor');
    await m.openSession(item);
    expect(m.codex.open).toHaveBeenLastCalledWith(item, false);
    mock.window.showQuickPick.mockResolvedValueOnce(undefined);
    await m.openSession(item);
    expect(m.codex.open).toHaveBeenCalledTimes(3);
    delete mock.settings['agentSession.openIn'];
    expect(m.codex.resumeCommand({ id: '0b9c2f3e-1111-4222-8333-944455556666' })).toBe(
      'codex resume 0b9c2f3e-1111-4222-8333-944455556666',
    );
  });
});

describe('open recent', () => {
  it('lists the sessions of every tool, newest first, and opens the pick', async () => {
    const view = provider();
    m.codex.list = jest.fn(async () => [session('c', NOW - 1000)]);
    m.claude.open = jest.fn();
    mock.window.showQuickPick.mockImplementationOnce(async (items: any[]) => {
      expect(items.map((i) => [i.label, i.description])).toEqual([
        ['Title c', 'Codex · now'],
        ['Title fresh', 'Claude Code · 12h'],
        ['Title week', 'Claude Code · 8d'],
        ['Title month', 'Claude Code · 40d'],
        ['Title lockedOld', 'Claude Code · 40d'],
      ]);
      return items[1];
    });
    await m.openRecent(view);
    expect(m.claude.open).toHaveBeenCalledWith(expect.objectContaining({ id: 'fresh' }), false);
    mock.window.showQuickPick.mockResolvedValueOnce(undefined);
    await m.openRecent(view);
    expect(m.claude.open).toHaveBeenCalledTimes(1);
    m.claude.list = jest.fn(async () => {
      throw new Error('x');
    });
    m.codex.list = jest.fn(async () => []);
    await m.openRecent(view);
    expect(mock.window.showWarningMessage).toHaveBeenLastCalledWith('Could not list sessions. Claude Code: x');
    expect(mock.window.showInformationMessage).not.toHaveBeenCalled();
    m.claude.list = jest.fn(async () => []);
    await m.openRecent(view);
    expect(mock.window.showInformationMessage).toHaveBeenLastCalledWith('No sessions to open.');
  });

  it('lists active sessions even while the archive is shown, and leaves the archive rows cached', async () => {
    const view = provider();
    view.archived = true;
    view.cache = { claude: [] };
    m.codex.list = jest.fn(async () => []);
    mock.window.showQuickPick.mockResolvedValueOnce(undefined);
    await m.openRecent(view);
    expect(m.claude.list).toHaveBeenCalledWith(false, false);
    expect(view.cache.claude).toEqual([]);
  });
});

describe('shown rows', () => {
  const labels = () => mock.window.showQuickPick.mock.calls.at(-1)[0].map((i: any) => i.label);
  const pickShown = async (items: any[]) => items.find((i) => i.label.startsWith('Shown'));

  beforeEach(() => mock.window.showQuickPick.mockReset());

  it('limits Shown to the rows the panel drew, whatever the search says now', async () => {
    const view = provider();
    draw(view, ['fresh', 'week']);
    view.query = 'Title';
    mock.window.showQuickPick.mockImplementationOnce(pickShown);
    await m.deleteAllUnlocked(view);
    expect(labels()[0]).toBe('Shown (2)');
    expect(removed()).toEqual(['fresh', 'week']);
  });

  it('leaves Shown out when the panel shows no rows', async () => {
    mock.setWorkspaceFolders([path.join(home.root, 'repo')]);
    const view = provider();
    view.query = 'Title';
    await m.deleteAllUnlocked(view);
    expect(labels()).toEqual(['All in this repository (4)', 'All repositories (4)']);
    view.query = '';
    listed = [session('blank', NOW - DAY, { empty: true })];
    await m.deleteAllUnlocked(view);
    expect(labels()).toEqual(['All in this repository (1)', 'All repositories (1)', 'Empty (1)']);
    expect(removed()).toEqual([]);
  });

  it('leaves out a session that appears while the age is chosen', async () => {
    const view = provider();
    view.scope = 'all';
    draw(view, ['week']);
    mock.window.showQuickPick.mockImplementationOnce(async (items: any[]) => {
      draw(view, ['week', 'month']);
      return items.find((i) => i.days === 7);
    });
    mock.window.showQuickPick.mockImplementationOnce(pickShown);
    await m.deleteOlderThan(view);
    expect(removed()).toEqual(['week']);
  });

  it('with Missing folder on, deletes only drawn rows whose folder is still missing', async () => {
    const back = path.join(home.root, 'back');
    fs.mkdirSync(back);
    listed = [
      session('gone', NOW - DAY, { folder: path.join(home.root, 'gone') }),
      session('back', NOW - DAY, { folder: back }),
      session('later', NOW - DAY, { folder: path.join(home.root, 'later') }),
    ];
    const view = provider();
    view.scope = 'all';
    view.missingOnly = true;
    draw(view, ['gone', 'back']);
    mock.window.showQuickPick.mockImplementationOnce(pickShown);
    await m.deleteAllUnlocked(view);
    expect(mock.window.showWarningMessage.mock.calls[0][0]).toBe(
      'Delete 1 unlocked Claude Code session(s) in every folder (Missing folder on)? This cannot be undone.',
    );
    expect(removed()).toEqual(['gone']);
  });
});
