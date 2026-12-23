import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { jsonl, NO_CWD, onlyOnPath, tempHome, uuid } from '../fixtures/env';
import { load } from '../fixtures/impl';

const mock = vscode as unknown as typeof import('../fixtures/mocks/vscode');
const realFs = jest.requireActual<typeof fs>('fs');
const home = tempHome();
const m = load();
const workspace = path.join(home.root, 'Work Repo');
const projectDir = path.join(m.projectsDir, m.encodeProject(workspace));

function session(name: string, ...records: unknown[]): string {
  const file = path.join(projectDir, `${uuid(name)}.jsonl`);
  fs.writeFileSync(file, jsonl(...records));
  return file;
}

function link(target: string, at: string): void {
  fs.symlinkSync(target, at, 'junction');
}

beforeEach(() => {
  jest.clearAllMocks();
  fs.rmSync(m.projectsDir, { recursive: true, force: true });
  fs.rmSync(m.claudeArchiveDir, { recursive: true, force: true });
  fs.mkdirSync(projectDir, { recursive: true });
  mock.setWorkspaceFolders([workspace]);
});

describe('titles', () => {
  it('prefers custom-title, then ai-title, then last-prompt, then the file name', async () => {
    session('a', { type: 'user' }, { type: 'last-prompt', lastPrompt: 'prompt' }, { type: 'ai-title', aiTitle: 'ai' });
    session('b', { type: 'ai-title', aiTitle: 'ai' }, { type: 'custom-title', customTitle: 'mine' });
    session('c', { type: 'last-prompt', lastPrompt: 'only prompt' });
    session('d', { type: 'user' });
    const byId = Object.fromEntries((await m.claude.list()).map((s: any) => [s.id, s.label]));
    expect(byId).toEqual({
      [uuid('a')]: 'ai',
      [uuid('b')]: 'mine',
      [uuid('c')]: 'only prompt',
      [uuid('d')]: uuid('d'),
    });
  });

  it('takes the last valid record of a type and skips broken lines', () => {
    const lines = [
      JSON.stringify({ type: 'custom-title', customTitle: 'first' }),
      JSON.stringify({ type: 'custom-title', customTitle: 'second' }),
      '{"type":"custom-title", broken',
    ];
    expect(m.lastRecord(lines, 'custom-title').customTitle).toBe('second');
    expect(m.lastRecord(lines, 'ai-title')).toBeUndefined();
    expect(m.lastRecord(['{"type":"x","v":1}', '[{"type":"x"}]', 'null "type":"x"'], 'x')).toEqual({ type: 'x', v: 1 });
  });

  it('reads the head and the last 512 KB of a large file', async () => {
    const filler = { type: 'user', text: 'x'.repeat(1000) };
    const middle = Array.from({ length: 900 }, () => filler);
    session('big', { type: 'ai-title', aiTitle: 'from head' }, ...middle, { type: 'user' });
    expect((await m.claude.list())[0].label).toBe('from head');
    session('big2', { type: 'ai-title', aiTitle: 'old' }, ...middle, {
      type: 'custom-title',
      customTitle: 'from tail',
    });
    const big2 = (await m.claude.list()).find((s: any) => s.id === uuid('big2'));
    expect(big2.label).toBe('from tail');
  });

  it('caches a title by file and modification time', async () => {
    const file = session('cached', { type: 'ai-title', aiTitle: 'one' });
    fs.utimesSync(file, 1_700_000_000, 1_700_000_000);
    expect(await m.claudeTitle(file, fs.statSync(file))).toBe('one');
    fs.writeFileSync(file, jsonl({ type: 'ai-title', aiTitle: 'two' }));
    fs.utimesSync(file, 1_700_000_000, 1_700_000_000);
    expect(await m.claudeTitle(file, fs.statSync(file))).toBe('one');
    fs.utimesSync(file, 1_700_000_001, 1_700_000_001);
    expect(await m.claudeTitle(file, fs.statSync(file))).toBe('two');
  });

  it('never calls a session too large to read whole empty', async () => {
    session('big', { type: 'ai-title', aiTitle: 'x'.repeat(600 * 1024) });
    const all = await m.claude.list();
    expect(all.find((s: any) => s.id === uuid('big')).empty).toBe(false);
  });

  it('keeps titles across reloads in the storage file', async () => {
    const store = path.join(home.root, 'store', 'claude-titles.json');
    const file = session('stored', { type: 'ai-title', aiTitle: 'saved' });
    const stat = fs.statSync(file);
    m.saveTitles();
    m.useTitleStore(store);
    await m.claudeTitle(file, stat);
    m.saveTitles();
    m.saveTitles();
    const saved = JSON.parse(fs.readFileSync(store, 'utf8'));
    expect(saved[file]).toEqual({ mtimeMs: stat.mtimeMs, size: stat.size, title: 'saved', empty: true });
    m.forgetTitle(file);
    fs.writeFileSync(store, JSON.stringify({ ...saved, bad: null }));
    m.useTitleStore(store);
    fs.writeFileSync(file, jsonl({ type: 'ai-title', aiTitle: 'changed on disk' }));
    fs.utimesSync(file, stat.atime, stat.mtime);
    expect(await m.claudeTitle(file, { ...stat, size: stat.size } as fs.Stats)).toBe('saved');
    m.useTitleStore(path.join(home.root, 'missing.json'));
    m.forgetTitle(file);
    m.useTitleStore(path.join(file, 'not-a-dir', 'x.json'));
    await m.claudeTitle(file, fs.statSync(file));
    m.saveTitles();
    m.useTitleStore(store);
    fs.rmSync(file);
  });

  it('checks record types and title fields by value, and keeps only 200 characters of the prompt', async () => {
    const spaced = path.join(projectDir, `${uuid('spaced')}.jsonl`);
    fs.writeFileSync(spaced, '{"user"\n"user"\n{"type":"x","note":"user"}\n{"type": "user", "message": "hi"}\n');
    session(
      'typed',
      { type: 'x', cwd: 5 },
      { type: 'custom-title', customTitle: 7 },
      { type: 'ai-title', aiTitle: '' },
      {
        type: 'last-prompt',
        lastPrompt: 'p'.repeat(300),
      },
    );
    const list = await m.claude.list();
    const byId = Object.fromEntries(list.map((s: any) => [s.id, s]));
    expect(byId[uuid('spaced')].empty).toBe(false);
    expect(byId[uuid('typed')].label).toBe('p'.repeat(300));
    expect(byId[uuid('typed')].prompt).toBe('p'.repeat(200));
    expect(byId[uuid('typed')].empty).toBe(true);
  });

  it('reads the first line of a file across chunks and stops at a limit', () => {
    const file = path.join(home.root, 'lines.txt');
    fs.writeFileSync(file, 'a'.repeat(150 * 1024) + '\nsecond');
    expect(m.firstLine(file)).toBe('a'.repeat(150 * 1024));
    expect(m.firstLine(file, 10)).toBe('a'.repeat(10));
    fs.writeFileSync(file, 'no newline');
    expect(m.firstLine(file)).toBe('no newline');
  });

  it('reads a byte range', () => {
    const file = path.join(home.root, 'chunk.txt');
    fs.writeFileSync(file, 'abcdef');
    expect(m.readChunk(file, 2, 3)).toBe('cde');
    expect(m.readChunk(file, 4, 10)).toBe('ef');
  });
});

describe('listing', () => {
  it('lists only the open folders, matching the encoded name case-insensitively except on Linux', async () => {
    session('mine', { type: 'ai-title', aiTitle: 't' });
    fs.writeFileSync(path.join(projectDir, 'notes.txt'), 'x');
    const other = path.join(m.projectsDir, 'other-repo');
    fs.mkdirSync(other, { recursive: true });
    fs.writeFileSync(path.join(other, `${uuid('theirs')}.jsonl`), jsonl({ type: 'user' }));
    const upper = path.join(m.projectsDir, m.encodeProject(path.join(home.root, 'Second')).toUpperCase());
    fs.mkdirSync(upper, { recursive: true });
    fs.writeFileSync(path.join(upper, `${uuid('second')}.jsonl`), jsonl({ type: 'user' }));
    mock.setWorkspaceFolders([workspace, path.join(home.root, 'second')]);
    const list = await m.claude.list();
    if (process.platform === 'linux') {
      expect(list.map((s: any) => s.id)).toEqual([uuid('mine')]);
      return;
    }
    expect(list.map((s: any) => s.id).sort()).toEqual([uuid('mine'), uuid('second')].sort());
    const mine = list.find((s: any) => s.id === uuid('mine'));
    const stat = fs.statSync(mine.file);
    expect(mine).toEqual({
      id: uuid('mine'),
      file: mine.file,
      folder: workspace,
      label: 't',
      empty: true,
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      ino: stat.ino,
    });
    expect(list.find((s: any) => s.id === uuid('second')).folder).toBe(path.join(home.root, 'second'));
  });

  it('leaves out a session recorded in another folder whose name encodes the same, unless that folder is open too', async () => {
    const twin = path.join(home.root, 'Work-Repo');
    session('own', { cwd: workspace, type: 'user' });
    session('clash', { cwd: twin, type: 'user' });
    session('moved', { cwd: path.join(home.root, 'elsewhere'), type: 'user' });
    expect((await m.claude.list()).map((s: any) => s.id).sort()).toEqual([uuid('own'), uuid('moved')].sort());
    mock.setWorkspaceFolders([workspace, twin]);
    const both = await m.claude.list();
    expect(both.find((s: any) => s.id === uuid('clash')).folder).toBe(twin);
  });

  it('gives an imported session the folder it was imported into, in both scopes', async () => {
    const original = path.join(home.root, 'original');
    const originalDir = path.join(m.projectsDir, m.encodeProject(original));
    fs.mkdirSync(originalDir);
    const text = jsonl({ cwd: original, type: 'user' });
    fs.writeFileSync(path.join(originalDir, `${uuid('copied')}.jsonl`), text);
    const copy = session('copied', { cwd: original, type: 'user' });
    const folders = async (all: boolean) =>
      Object.fromEntries(
        (await m.claude.list(false, all)).map((s: any) => [s.file === copy ? 'copy' : 'original', s.folder]),
      );
    expect(await folders(false)).toEqual({ copy: workspace });
    expect(await folders(true)).toEqual({ copy: workspace, original });
    mock.setWorkspaceFolders([workspace, original]);
    expect(await folders(false)).toEqual({ copy: workspace, original });
    expect(await folders(true)).toEqual({ copy: workspace, original });
    mock.setWorkspaceFolders([]);
    expect(await folders(true)).toEqual({ copy: original, original });
    expect(m.unverifiedFolder({ file: copy, folder: original })).toBe(true);
    expect(m.unverifiedFolder({ file: copy, folder: workspace })).toBe(true);
    fs.appendFileSync(copy, jsonl({ cwd: workspace, type: 'user' }));
    expect(await folders(true)).toEqual({ copy: workspace, original });
  });

  it('takes the recorded path of the project, not one the session moved to later', async () => {
    session('large', { type: 'user', cwd: path.join(home.root, 'later') }, { type: 'user', cwd: workspace });
    mock.setWorkspaceFolders([]);
    expect((await m.claude.list(false, true)).map((s: any) => s.folder)).toEqual([workspace]);
  });

  it('keeps the recorded path when two open folders share the project folder', async () => {
    const elsewhere = path.join(home.root, 'elsewhere');
    session('moved', { cwd: elsewhere, type: 'user' });
    mock.setWorkspaceFolders([workspace, path.join(home.root, 'Work-Repo')]);
    expect((await m.claude.list(false, true)).map((s: any) => s.folder)).toEqual([elsewhere]);
  });

  it('skips a file that vanishes or cannot be read, and a folder that vanishes', async () => {
    session('good', { type: 'ai-title', aiTitle: 'ok' });
    const gone = session('gone', { type: 'user' });
    const second = path.join(home.root, 'Second');
    const secondDir = path.join(m.projectsDir, m.encodeProject(second));
    fs.mkdirSync(secondDir);
    mock.setWorkspaceFolders([workspace, second]);
    const realLstat = realFs.lstatSync;
    const realReaddir = realFs.readdirSync;
    const stat = jest.spyOn(realFs, 'lstatSync').mockImplementation(((p: fs.PathLike, o?: any) => {
      if (String(p) === gone) throw Object.assign(new Error('gone'), { code: 'ENOENT' });
      return realLstat(p, o);
    }) as typeof fs.lstatSync);
    const readdir = jest.spyOn(realFs, 'readdirSync').mockImplementation(((p: fs.PathLike, o?: any) => {
      if (String(p) === secondDir) throw Object.assign(new Error('gone'), { code: 'ENOENT' });
      return realReaddir(p, o);
    }) as typeof fs.readdirSync);
    try {
      expect((await m.claude.list()).map((s: any) => s.label)).toEqual(['ok']);
    } finally {
      stat.mockRestore();
      readdir.mockRestore();
    }
  });

  it('returns nothing without a projects folder or an open folder', async () => {
    mock.setWorkspaceFolders([]);
    expect(await m.claude.list()).toEqual([]);
    fs.rmSync(m.projectsDir, { recursive: true, force: true });
    mock.setWorkspaceFolders([workspace]);
    expect(await m.claude.list()).toEqual([]);
  });

  it('ignores files that are not named <uuid>.jsonl, folders and links', async () => {
    session('kept', { type: 'user' });
    for (const name of ['.jsonl', '..jsonl', '--flag.jsonl', 'notes.jsonl', `${uuid('x')}.jsonl.bak`]) {
      fs.writeFileSync(path.join(projectDir, name), jsonl({ type: 'user' }));
    }
    fs.mkdirSync(path.join(projectDir, `${uuid('folder')}.jsonl`));
    link(path.join(home.root), path.join(projectDir, `${uuid('linked')}.jsonl`));
    expect((await m.claude.list()).map((s: any) => s.id)).toEqual([uuid('kept')]);
  });

  it('keeps the original case of an upper-case session id', async () => {
    const id = uuid('upper').toUpperCase();
    const file = path.join(projectDir, `${id}.jsonl`);
    fs.writeFileSync(file, jsonl({ type: 'user' }));
    fs.mkdirSync(path.join(projectDir, id));
    expect((await m.claude.list()).map((s: any) => s.id)).toEqual([id]);
    await m.claude.remove({ id, file });
    expect(fs.readdirSync(projectDir)).toEqual([]);
  });
});

describe('changes', () => {
  it('renames by appending a custom-title record and keeps the modification time', async () => {
    const file = session('r', { type: 'user' });
    const before = fs.statSync(file);
    await m.claude.rename({ id: uuid('r'), file }, 'New name');
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    expect(JSON.parse(lines[lines.length - 2])).toEqual({
      type: 'custom-title',
      sessionId: uuid('r'),
      customTitle: 'New name',
    });
    expect(Math.abs(fs.statSync(file).mtimeMs - before.mtimeMs)).toBeLessThan(1);
  });

  it('shows the new title at once and keeps a newer write by someone else', async () => {
    mock.setWorkspaceFolders([workspace]);
    const file = session('busy', { type: 'user' });
    const old = new Date(Date.now() - 3600 * 1000);
    fs.utimesSync(file, old, old);
    expect((await m.claude.list()).find((s: any) => s.id === uuid('busy')).label).not.toBe('Fresh');
    const real = realFs.appendFileSync;
    const append = jest.spyOn(realFs, 'appendFileSync').mockImplementation((f, data) => {
      real(f, data);
      real(f, JSON.stringify({ type: 'assistant' }) + '\n');
    });
    try {
      await m.claude.rename({ id: uuid('busy'), file }, 'Fresh');
    } finally {
      append.mockRestore();
    }
    expect(fs.statSync(file).mtimeMs).toBeGreaterThan(old.getTime() + 1000);
    await m.claude.rename({ id: uuid('busy'), file }, 'Fresh');
    expect((await m.claude.list()).find((s: any) => s.id === uuid('busy')).label).toBe('Fresh');
  });

  it('adds a newline first when the file does not end with one', async () => {
    const id = uuid('nonl');
    const file = path.join(projectDir, `${id}.jsonl`);
    fs.writeFileSync(file, JSON.stringify({ type: 'user' }));
    await m.claude.rename({ id, file }, 'x');
    expect(fs.readFileSync(file, 'utf8')).toBe(
      `${JSON.stringify({ type: 'user' })}\n${JSON.stringify({ type: 'custom-title', sessionId: id, customTitle: 'x' })}\n`,
    );
    const emptyId = uuid('empty');
    const empty = path.join(projectDir, `${emptyId}.jsonl`);
    fs.writeFileSync(empty, '');
    await m.claude.rename({ id: emptyId, file: empty }, 'y');
    expect(fs.readFileSync(empty, 'utf8')).toBe(
      `${JSON.stringify({ type: 'custom-title', sessionId: emptyId, customTitle: 'y' })}\n`,
    );
  });

  describe('archive', () => {
    const archiveDir = path.join(m.claudeArchiveDir, path.basename(projectDir));

    it('moves the file and its folder out of the project, lists them as archived, and moves them back', async () => {
      const file = session('arc', { type: 'user' });
      fs.mkdirSync(path.join(projectDir, uuid('arc'), 'tool-results'), { recursive: true });
      const item = { id: uuid('arc'), file };
      await m.claude.archive(item);
      expect(fs.readdirSync(projectDir)).toEqual([]);
      expect(fs.existsSync(path.join(archiveDir, uuid('arc'), 'tool-results'))).toBe(true);
      const archived = await m.claude.list(true);
      expect(archived.map((s: any) => s.id)).toEqual([uuid('arc')]);
      expect(archived[0].file).toBe(path.join(archiveDir, `${uuid('arc')}.jsonl`));
      expect(await m.claude.list()).toEqual([]);
      await m.claude.unarchive(archived[0]);
      expect(fs.existsSync(file)).toBe(true);
      expect(fs.existsSync(path.join(projectDir, uuid('arc'), 'tool-results'))).toBe(true);
      expect(await m.claude.list(true)).toEqual([]);
    });

    it('can unarchive with the original path, as the notification does', async () => {
      const file = session('orig', { type: 'user' });
      await m.claude.archive({ id: uuid('orig'), file });
      await m.claude.unarchive({ id: uuid('orig'), file });
      expect(fs.existsSync(file)).toBe(true);
    });

    it('refuses to overwrite and keeps both copies', async () => {
      const file = session('twice', { type: 'user' });
      await m.claude.archive({ id: uuid('twice'), file });
      session('twice', { type: 'user' }, { type: 'last-prompt', lastPrompt: 'newer' });
      await expect(m.claude.archive({ id: uuid('twice'), file })).rejects.toThrow(/already exists/);
      expect(fs.existsSync(file)).toBe(true);
      expect(fs.existsSync(path.join(archiveDir, `${uuid('twice')}.jsonl`))).toBe(true);
    });

    it('puts the file back when its folder cannot be moved', async () => {
      const file = session('half', { type: 'user' });
      const dir = path.join(projectDir, uuid('half'));
      fs.mkdirSync(dir);
      const real = realFs.renameSync;
      const rename = jest.spyOn(realFs, 'renameSync').mockImplementation((from, to) => {
        if (String(from) === dir) throw new Error('busy');
        real(from, to);
      });
      await expect(m.claude.archive({ id: uuid('half'), file })).rejects.toThrow('busy');
      rename.mockRestore();
      expect(fs.existsSync(file)).toBe(true);
      expect(fs.existsSync(path.join(archiveDir, `${uuid('half')}.jsonl`))).toBe(false);
    });

    it('refuses a non-session file and cannot open an archived session', async () => {
      await expect(m.claude.archive({ id: 'x', file: path.join(projectDir, 'notes.jsonl') })).rejects.toThrow(
        /Not a session file/,
      );
      expect(() => m.claude.open({ id: uuid('o'), file: path.join(archiveDir, `${uuid('o')}.jsonl`) })).toThrow(
        'Unarchive this session to open it.',
      );
    });

    it('keeps the pin while a copy exists in the archive or in a project folder', async () => {
      const file = session('pin', { type: 'user' });
      await m.claude.archive({ id: uuid('pin'), file });
      expect(m.claude.keepPin(uuid('pin'))).toBe(true);
      session('pin', { type: 'user' });
      const [archived] = await m.claude.list(true);
      await m.claude.remove(archived);
      expect(m.claude.keepPin(uuid('pin'))).toBe(true);
      fs.rmSync(file);
      expect(m.claude.keepPin(uuid('pin'))).toBe(false);
    });

    it('does not replace a file that appeared at the destination or at the source', async () => {
      const file = session('race', { type: 'user' });
      const dir = path.join(projectDir, uuid('race'));
      fs.mkdirSync(dir);
      const real = realFs.renameSync;
      const rename = jest.spyOn(realFs, 'renameSync').mockImplementation((from, to) => {
        if (String(from) === dir) {
          fs.writeFileSync(file, 'newer');
          throw new Error('busy');
        }
        real(from, to);
      });
      await expect(m.claude.archive({ id: uuid('race'), file })).rejects.toThrow(/Move it back by hand/);
      rename.mockRestore();
      expect(fs.readFileSync(file, 'utf8')).toBe('newer');
      expect(fs.existsSync(path.join(archiveDir, `${uuid('race')}.jsonl`))).toBe(true);
    });

    it.each([true, false])('leaves one copy when the original cannot be removed (still there: %s)', async (stays) => {
      const file = session('held', { type: 'user' });
      const copy = path.join(archiveDir, `${uuid('held')}.jsonl`);
      const real = realFs.unlinkSync;
      const unlink = jest.spyOn(realFs, 'unlinkSync').mockImplementation((p) => {
        if (String(p) !== file) return real(p);
        if (!stays) real(p);
        throw new Error('EBUSY');
      });
      await expect(m.claude.archive({ id: uuid('held'), file })).rejects.toThrow('EBUSY');
      unlink.mockRestore();
      expect([fs.existsSync(file), fs.existsSync(copy)]).toEqual([stays, !stays]);
    });

    it('refuses a linked archive folder and a session outside the known folders', async () => {
      const outside = fs.mkdtempSync(path.join(home.root, 'outside-'));
      link(outside, m.claudeArchiveDir);
      await expect(m.claude.list(true)).rejects.toThrow(/Not a plain folder/);
      await expect(
        m.claude.remove({ id: uuid('x'), file: path.join(m.claudeArchiveDir, 'p', `${uuid('x')}.jsonl`) }),
      ).rejects.toThrow(/Not a plain folder/);
      const file = session('stay', { type: 'user' });
      await expect(m.claude.archive({ id: uuid('stay'), file })).rejects.toThrow(/Not a plain folder/);
      expect(fs.existsSync(file)).toBe(true);
      expect(fs.readdirSync(outside)).toEqual([]);
      fs.rmSync(m.claudeArchiveDir, { recursive: true, force: true });
      await expect(
        m.claude.archive({ id: uuid('y'), file: path.join(home.root, 'p', `${uuid('y')}.jsonl`) }),
      ).rejects.toThrow(/Not a session of this tool/);
    });

    it('deletes an archived session for good', async () => {
      const file = session('gone2', { type: 'user' });
      await m.claude.archive({ id: uuid('gone2'), file });
      const [archived] = await m.claude.list(true);
      await m.claude.remove(archived);
      expect(await m.claude.list(true)).toEqual([]);
    });
  });

  it('deletes the session file and its sidecar folder', async () => {
    const file = session('gone', { type: 'user' });
    fs.mkdirSync(path.join(projectDir, uuid('gone'), 'tool-results'), { recursive: true });
    const bare = session('bare', { type: 'user' });
    await m.claude.remove({ id: uuid('gone'), file });
    await m.claude.remove({ id: uuid('bare'), file: bare });
    expect(fs.readdirSync(projectDir)).toEqual([]);
  });

  it('keeps the folder when the file cannot be deleted', async () => {
    const file = session('stuck', { type: 'user' });
    const dir = path.join(projectDir, uuid('stuck'));
    fs.mkdirSync(dir);
    const rm = jest.spyOn(realFs, 'rmSync').mockImplementationOnce(() => {
      throw new Error('busy');
    });
    await expect(m.claude.remove({ id: uuid('stuck'), file })).rejects.toThrow(`Could not delete ${file}: busy`);
    rm.mockRestore();
    expect(fs.existsSync(file)).toBe(true);
    expect(fs.existsSync(dir)).toBe(true);
  });

  it('leaves a folder that was replaced or created while the file was deleted', async () => {
    const real = realFs.rmSync;
    const file = session('swap', { type: 'user' });
    const dir = path.join(projectDir, uuid('swap'));
    fs.mkdirSync(dir);
    const rm = jest.spyOn(realFs, 'rmSync').mockImplementationOnce((p) => {
      real(p);
      fs.renameSync(dir, `${dir}-old`);
      fs.mkdirSync(dir);
    });
    await expect(m.claude.remove({ id: uuid('swap'), file })).rejects.toThrow(
      /was not deleted: it was replaced meanwhile/,
    );
    expect(fs.existsSync(dir)).toBe(true);
    expect(fs.existsSync(`${dir}.deleting`)).toBe(false);
    const late = session('late', { type: 'user' });
    const lateDir = path.join(projectDir, uuid('late'));
    rm.mockImplementationOnce((p) => {
      real(p);
      fs.mkdirSync(lateDir);
    });
    await m.claude.remove({ id: uuid('late'), file: late });
    rm.mockRestore();
    expect(fs.existsSync(lateDir)).toBe(true);
  });

  it('says so when the file was deleted but its folder was not', async () => {
    const real = realFs.rmSync;
    const file = session('half', { type: 'user' });
    const dir = path.join(projectDir, uuid('half'));
    fs.mkdirSync(dir);
    const rm = jest
      .spyOn(realFs, 'rmSync')
      .mockImplementationOnce((p) => real(p))
      .mockImplementationOnce(() => {
        throw new Error('busy');
      });
    await expect(m.claude.remove({ id: uuid('half'), file })).rejects.toThrow(
      `Deleted ${uuid('half')}.jsonl, but its folder ${dir} was not deleted: busy`,
    );
    rm.mockRestore();
    expect(fs.existsSync(file)).toBe(false);
    expect(fs.existsSync(dir)).toBe(true);
  });

  it('refuses to delete a session replaced since it was listed', async () => {
    const file = session('swap', { type: 'user' });
    await expect(m.claude.remove({ id: uuid('swap'), file, ino: -1 })).rejects.toThrow(
      `${uuid('swap')}.jsonl was replaced since it was listed. Refresh and try again.`,
    );
    expect(fs.existsSync(file)).toBe(true);
  });

  it('forgets the title of a deleted session, and of files that are gone when the cache loads', async () => {
    const store = path.join(home.root, 'forget', 'titles.json');
    m.useTitleStore(store);
    const file = session('secret', { type: 'last-prompt', lastPrompt: 'private words' });
    const kept = session('kept', { type: 'last-prompt', lastPrompt: 'kept words' });
    await m.claude.list();
    expect(fs.readFileSync(store, 'utf8')).toContain('private words');
    await m.claude.remove({ id: uuid('secret'), file });
    expect(fs.readFileSync(store, 'utf8')).not.toContain('private words');
    expect(fs.readFileSync(store, 'utf8')).toContain('kept words');
    fs.rmSync(kept);
    m.useTitleStore(store);
    m.saveTitles();
    expect(fs.readFileSync(store, 'utf8')).not.toContain('kept words');
  });

  it('keeps an earlier export when the new one fails', () => {
    const file = session('again', { type: 'user', v: 1 });
    const side = path.join(projectDir, uuid('again'));
    fs.mkdirSync(side);
    fs.writeFileSync(path.join(side, 'note.txt'), 'old');
    const dest = fs.mkdtempSync(path.join(home.root, 'export-'));
    m.claude.exportTo({ id: uuid('again'), file }, dest);
    fs.writeFileSync(file, jsonl({ type: 'user', v: 2 }));
    const copy = jest.spyOn(realFs, 'cpSync').mockImplementation(() => {
      throw new Error('ENOSPC');
    });
    expect(() => m.claude.exportTo({ id: uuid('again'), file }, dest)).toThrow('ENOSPC');
    copy.mockRestore();
    expect(fs.readdirSync(dest).sort()).toEqual([uuid('again'), `${uuid('again')}.jsonl`]);
    expect(fs.readFileSync(path.join(dest, `${uuid('again')}.jsonl`), 'utf8')).toContain('"v":1');
    expect(fs.readFileSync(path.join(dest, uuid('again'), 'note.txt'), 'utf8')).toBe('old');
  });

  it('exports the file and the sidecar folder', () => {
    const file = session('ex', { type: 'user' });
    fs.mkdirSync(path.join(projectDir, uuid('ex')), { recursive: true });
    fs.writeFileSync(path.join(projectDir, uuid('ex'), 'note.txt'), 'n');
    const dest = fs.mkdtempSync(path.join(home.root, 'export-'));
    m.claude.exportTo({ id: uuid('ex'), file }, dest);
    expect(fs.existsSync(path.join(dest, `${uuid('ex')}.jsonl`))).toBe(true);
    expect(fs.readFileSync(path.join(dest, uuid('ex'), 'note.txt'), 'utf8')).toBe('n');
    const bare = session('bare', { type: 'user' });
    fs.mkdirSync(path.join(dest, uuid('bare')));
    m.claude.exportTo({ id: uuid('bare'), file: bare }, dest);
    expect(fs.existsSync(path.join(dest, uuid('bare')))).toBe(false);
    expect(() => m.claude.exportTo({ id: uuid('ex'), file }, projectDir)).toThrow(
      "Choose a folder outside the session's own folder.",
    );
    expect(fs.readFileSync(path.join(projectDir, uuid('ex'), 'note.txt'), 'utf8')).toBe('n');
    const alias = path.join(home.root, 'alias-of-project');
    link(projectDir, alias);
    expect(() => m.claude.exportTo({ id: uuid('ex'), file }, alias)).toThrow('Choose a folder outside');
    expect(() => m.claude.exportTo({ id: uuid('ex'), file }, path.join(home.root, 'missing-dest'))).toThrow();
  });

  it.each(['.jsonl', '..jsonl', '--flag.jsonl', 'notes.jsonl'])(
    'refuses to rename, remove or export %s and touches nothing',
    async (name) => {
      const kept = session('kept', { type: 'user' });
      const file = path.join(projectDir, name);
      fs.writeFileSync(file, 'x');
      const dest = fs.mkdtempSync(path.join(home.root, 'export-'));
      await expect(m.claude.rename({ id: 'x', file }, 'n')).rejects.toThrow(`Not a session file: ${name}`);
      await expect(m.claude.remove({ id: 'x', file })).rejects.toThrow(`Not a session file: ${name}`);
      expect(() => m.claude.exportTo({ id: 'x', file }, dest)).toThrow(`Not a session file: ${name}`);
      expect(fs.readFileSync(file, 'utf8')).toBe('x');
      expect(fs.existsSync(kept)).toBe(true);
      expect(fs.readdirSync(dest)).toEqual([]);
    },
  );

  it('refuses a session file that is a link, or one in a linked project folder', async () => {
    const id = uuid('fake');
    const fake = path.join(projectDir, `${id}.jsonl`);
    link(fs.mkdtempSync(path.join(home.root, 'outside-')), fake);
    const dest = fs.mkdtempSync(path.join(home.root, 'export-'));
    await expect(m.claude.rename({ id, file: fake }, 'n')).rejects.toThrow(`Not a session file: ${id}.jsonl`);
    await expect(m.claude.remove({ id, file: fake })).rejects.toThrow(`Not a session file: ${id}.jsonl`);
    expect(() => m.claude.exportTo({ id, file: fake }, dest)).toThrow(`Not a session file: ${id}.jsonl`);
    const real = session('real', { type: 'user' });
    link(fs.mkdtempSync(path.join(home.root, 'outside-')), path.join(dest, path.basename(real)));
    expect(() => m.claude.exportTo({ id: uuid('real'), file: real }, dest)).toThrow('Not a session file');
    const elsewhere = fs.mkdtempSync(path.join(home.root, 'elsewhere-'));
    fs.writeFileSync(path.join(elsewhere, `${uuid('x')}.jsonl`), 'x');
    fs.mkdirSync(path.join(elsewhere, uuid('x')));
    const via = path.join(m.projectsDir, 'via-link');
    link(elsewhere, via);
    await expect(m.claude.remove({ id: uuid('x'), file: path.join(via, `${uuid('x')}.jsonl`) })).rejects.toThrow(
      'Not a plain folder',
    );
    expect(fs.readdirSync(elsewhere).sort()).toEqual([uuid('x'), `${uuid('x')}.jsonl`].sort());
  });

  it('refuses a sidecar that is a link and touches nothing', async () => {
    const outside = fs.mkdtempSync(path.join(home.root, 'outside-'));
    fs.writeFileSync(path.join(outside, 'keep.txt'), 'k');
    const file = session('linked', { type: 'user' });
    link(outside, path.join(projectDir, uuid('linked')));
    await expect(m.claude.remove({ id: uuid('linked'), file })).rejects.toThrow('Not a plain folder');
    const dest = fs.mkdtempSync(path.join(home.root, 'export-'));
    expect(() => m.claude.exportTo({ id: uuid('linked'), file }, dest)).toThrow('Not a plain folder');
    expect(fs.existsSync(file)).toBe(true);
    expect(fs.readFileSync(path.join(outside, 'keep.txt'), 'utf8')).toBe('k');
    expect(fs.readdirSync(dest)).toEqual([]);
  });
});

describe('long repository paths', () => {
  const base = process.platform === 'win32' ? 'C:\\' : '/';
  const long = base + 'x'.repeat(220);
  const twin = base + 'x'.repeat(205) + 'y'.repeat(15);
  const prefix = m.encodeProject(long).slice(0, 200) + '-';
  function store(dirName: string, id: string): string {
    const dir = path.join(m.projectsDir, dirName);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${uuid(id)}.jsonl`), jsonl({ type: 'user' }));
    return dir;
  }
  function exported(id: string): string {
    const src = fs.mkdtempSync(path.join(home.root, 'in-'));
    const file = path.join(src, `${uuid(id)}.jsonl`);
    fs.writeFileSync(file, jsonl({ type: 'user' }));
    return file;
  }
  afterEach(() => {
    for (const d of fs.readdirSync(m.projectsDir)) {
      if (d.startsWith(prefix.slice(0, 20))) fs.rmSync(path.join(m.projectsDir, d), { recursive: true, force: true });
    }
  });

  it('finds the folder Claude Code shortened with a hash, and prefers an exact name', async () => {
    mock.setWorkspaceFolders([long]);
    store(prefix + 'abc123', 'hashed');
    expect((await m.claude.list()).map((x: any) => x.id)).toEqual([uuid('hashed')]);
    store(m.encodeProject(long), 'exact');
    store(prefix + 'def456', 'other');
    expect((await m.claude.list()).map((x: any) => x.id)).toEqual([uuid('exact')]);
    expect(mock.window.showWarningMessage).not.toHaveBeenCalled();
  });

  it('lists nothing and warns once when two shortened folders, or two open folders, could match', async () => {
    mock.setWorkspaceFolders([long]);
    store(prefix + 'aaa', 'one');
    store(prefix + 'bbb', 'two');
    expect(await m.claude.list()).toEqual([]);
    await m.claude.list();
    expect(mock.window.showWarningMessage).toHaveBeenCalledTimes(1);
    expect(mock.window.showWarningMessage.mock.calls[0][0]).toMatch(/several Claude Code folders could belong to/);
    await expect(m.claude.importFiles([exported('amb')])).rejects.toThrow('Import is not possible');
    fs.rmSync(path.join(m.projectsDir, prefix + 'bbb'), { recursive: true });
    mock.setWorkspaceFolders([long, twin]);
    expect(await m.claude.list()).toEqual([]);
  });

  it('knows the folder of a session in a shortened project folder', async () => {
    mock.setWorkspaceFolders([]);
    const file = path.join(store(prefix + 'abc123', 'hashed'), `${uuid('hashed')}.jsonl`);
    fs.writeFileSync(file, jsonl({ type: 'user', cwd: long }));
    expect((await m.claude.list(false, true)).map((x: any) => x.folder)).toEqual([long]);
    expect(m.unverifiedFolder({ file, folder: long })).toBe(false);
  });

  it('imports into the shortened folder, and refuses when there is none yet', async () => {
    mock.setWorkspaceFolders([long]);
    const file = exported('imp');
    await expect(m.claude.importFiles([file])).rejects.toThrow('too long to import into');
    const dir = store(prefix + 'abc123', 'hashed');
    expect(await m.claude.importFiles([file])).toBe(1);
    expect(fs.existsSync(path.join(dir, `${uuid('imp')}.jsonl`))).toBe(true);
  });
});

describe('import', () => {
  function exported(name: string, withSidecar: boolean, id = uuid(name)): string {
    const dir = fs.mkdtempSync(path.join(home.root, 'in-'));
    const file = path.join(dir, `${id}.jsonl`);
    fs.writeFileSync(file, jsonl({ type: 'user' }));
    if (withSidecar) {
      fs.mkdirSync(path.join(dir, id));
      fs.writeFileSync(path.join(dir, id, 'side.txt'), 's');
    }
    return file;
  }

  it('needs an open folder', async () => {
    mock.setWorkspaceFolders([]);
    expect(await m.claude.importFiles([exported('i', false)])).toBe(0);
    expect(mock.window.showErrorMessage).toHaveBeenCalledWith(
      'Open a folder first: sessions are imported into the current repo.',
    );
  });

  it('copies files and sidecars into the open folder and creates the project folder', async () => {
    fs.rmSync(projectDir, { recursive: true, force: true });
    expect(await m.claude.importFiles([exported('i1', true), exported('i2', false)])).toBe(2);
    expect(fs.existsSync(path.join(projectDir, `${uuid('i1')}.jsonl`))).toBe(true);
    expect(fs.readFileSync(path.join(projectDir, uuid('i1'), 'side.txt'), 'utf8')).toBe('s');
    expect(fs.existsSync(path.join(projectDir, `${uuid('i2')}.jsonl`))).toBe(true);
    expect(mock.window.showWarningMessage).not.toHaveBeenCalled();
  });

  it('skips files not named <uuid>.jsonl and says how many', async () => {
    const files = [exported('ok', true), exported('', false, '..'), exported('', false, '--flag')];
    expect(await m.claude.importFiles(files)).toBe(1);
    expect(mock.window.showWarningMessage).toHaveBeenCalledWith(
      'Skipped 2 file(s) not named like a Claude Code session (<uuid>.jsonl).',
    );
    expect(fs.readdirSync(projectDir).sort()).toEqual([uuid('ok'), `${uuid('ok')}.jsonl`].sort());
  });

  it('points Codex files to the Codex tab', async () => {
    const rollout = exported('', false, `rollout-2026-01-01T00-00-00-${uuid('cx')}`);
    const renamed = exported('cx2', false);
    fs.writeFileSync(renamed, jsonl({ type: 'session_meta', payload: { id: uuid('cx2') } }));
    const list = exported('arr', false);
    fs.writeFileSync(list, '[1]\n');
    expect(await m.claude.importFiles([rollout, renamed, list])).toBe(0);
    expect(mock.window.showWarningMessage).toHaveBeenCalledWith(
      'Skipped 1 file(s) not named like a Claude Code session (<uuid>.jsonl). Import Codex sessions on the Codex tab.',
    );
    expect(mock.window.showWarningMessage).toHaveBeenLastCalledWith(
      `Skipped: ${uuid('cx2')}.jsonl (a Codex session: import it on the Codex tab), ${uuid('arr')}.jsonl (not a Claude Code session).`,
    );
  });

  it('checks the whole batch before creating or copying anything', async () => {
    fs.rmSync(projectDir, { recursive: true, force: true });
    const good = exported('good', true);
    const file = exported('src', false);
    link(fs.mkdtempSync(path.join(home.root, 'outside-')), path.join(path.dirname(file), uuid('src')));
    await expect(m.claude.importFiles([good, file])).rejects.toThrow('Not a plain folder');
    expect(fs.existsSync(projectDir)).toBe(false);
    expect(await m.claude.importFiles([exported('', false, 'bad')])).toBe(0);
    expect(fs.existsSync(projectDir)).toBe(false);
  });

  it('refuses to copy onto a linked destination file', async () => {
    link(fs.mkdtempSync(path.join(home.root, 'outside-')), path.join(projectDir, `${uuid('onto')}.jsonl`));
    await expect(m.claude.importFiles([exported('onto', false)])).rejects.toThrow('Not a session file');
  });

  it('asks before overwriting and skips when declined', async () => {
    session('dup', { type: 'ai-title', aiTitle: 'keep' });
    mock.window.showWarningMessage.mockResolvedValueOnce(undefined);
    expect(await m.claude.importFiles([exported('dup', false)])).toBe(0);
    expect(mock.window.showWarningMessage).toHaveBeenCalledWith(
      `${uuid('dup')}.jsonl already exists. Overwrite?`,
      { modal: true },
      'Overwrite',
    );
    mock.window.showWarningMessage.mockResolvedValueOnce('Overwrite');
    expect(await m.claude.importFiles([exported('dup', false)])).toBe(1);
  });

  it('skips locked sessions and files that are not sessions, and replaces the sidecar folder', async () => {
    const side = path.join(projectDir, uuid('rep'));
    session('rep', { type: 'user' });
    fs.mkdirSync(side, { recursive: true });
    fs.writeFileSync(path.join(side, 'old.txt'), 'o');
    const junk = exported('junk', false);
    fs.writeFileSync(junk, 'not json\n');
    mock.window.showWarningMessage.mockResolvedValueOnce('Overwrite');
    const count = await m.claude.importFiles(
      [exported('lck', false), junk, exported('rep', true)],
      new Set([uuid('lck').toUpperCase()]),
    );
    expect(count).toBe(1);
    expect(fs.readdirSync(side)).toEqual(['side.txt']);
    expect(fs.existsSync(path.join(projectDir, `${uuid('lck')}.jsonl`))).toBe(false);
    expect(mock.window.showWarningMessage).toHaveBeenLastCalledWith(
      `Skipped: ${uuid('lck')}.jsonl (locked), ${uuid('junk')}.jsonl (not a Claude Code session).`,
    );
    mock.window.showWarningMessage.mockResolvedValueOnce('Overwrite');
    expect(await m.claude.importFiles([exported('rep', false)])).toBe(1);
    expect(fs.existsSync(side)).toBe(false);
  });

  it('leaves the existing session alone when a copy fails', async () => {
    session('half', { type: 'ai-title', aiTitle: 'keep' });
    const src = exported('half', true);
    const cp = jest.spyOn(realFs, 'cpSync').mockImplementation(() => {
      throw new Error('disk full');
    });
    mock.window.showWarningMessage.mockResolvedValueOnce('Overwrite');
    try {
      await expect(m.claude.importFiles([src])).rejects.toThrow('disk full');
    } finally {
      cp.mockRestore();
    }
    expect(fs.readFileSync(path.join(projectDir, `${uuid('half')}.jsonl`), 'utf8')).toContain('keep');
    expect(fs.readdirSync(projectDir).filter((n) => n.endsWith('.importing'))).toEqual([]);
  });

  it('puts the session and its folder back when the final rename fails', async () => {
    const file = session('back', { type: 'ai-title', aiTitle: 'keep' });
    const side = path.join(projectDir, uuid('back'));
    fs.mkdirSync(side);
    fs.writeFileSync(path.join(side, 'old.txt'), 'o');
    const src = exported('back', true);
    const rename = realFs.renameSync;
    let recreate = false;
    const spy = jest.spyOn(realFs, 'renameSync').mockImplementation((from, to) => {
      const into = path.basename(String(to)) === path.basename(file);
      if (into && String(from).endsWith('.importing')) {
        if (recreate) realFs.writeFileSync(file, 'recreated');
        throw new Error('locked');
      }
      if (recreate && String(from).endsWith('.old')) throw new Error('busy');
      return rename(from, to);
    });
    const leftovers = () => fs.readdirSync(projectDir).filter((n) => /\.(importing|old)$/.test(n));
    try {
      mock.window.showWarningMessage.mockResolvedValueOnce('Overwrite');
      await expect(m.claude.importFiles([src])).rejects.toThrow('locked');
      expect(fs.readFileSync(file, 'utf8')).toContain('keep');
      expect(fs.readdirSync(side)).toEqual(['old.txt']);
      expect(leftovers()).toEqual([]);
      recreate = true;
      mock.window.showWarningMessage.mockResolvedValueOnce('Overwrite');
      await expect(m.claude.importFiles([src])).rejects.toThrow(/could not be undone; move .*\.old back to /);
    } finally {
      spy.mockRestore();
    }
    expect(fs.readFileSync(file, 'utf8')).toBe('recreated');
    expect(leftovers()).toHaveLength(2);
  });

  it('counts an import whose old copy could not be cleaned up', async () => {
    session('stale', { type: 'user' });
    const rm = realFs.rmSync;
    const spy = jest.spyOn(realFs, 'rmSync').mockImplementation((p, o) => {
      if (String(p).endsWith('.old')) throw new Error('busy');
      return rm(p, o);
    });
    try {
      mock.window.showWarningMessage.mockResolvedValueOnce('Overwrite');
      expect(await m.claude.importFiles([exported('stale', false)])).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('names both the file and the folder when asking to overwrite', async () => {
    session('both', { type: 'user' });
    fs.mkdirSync(path.join(projectDir, uuid('both')));
    mock.window.showWarningMessage.mockResolvedValueOnce(undefined);
    expect(await m.claude.importFiles([exported('both', false)])).toBe(0);
    expect(mock.window.showWarningMessage).toHaveBeenCalledWith(
      `${uuid('both')}.jsonl and ${uuid('both')} already exist. Overwrite?`,
      { modal: true },
      'Overwrite',
    );
  });

  it('asks which folder when several are open', async () => {
    const second = path.join(home.root, 'Other');
    mock.setWorkspaceFolders([workspace, second]);
    mock.window.showWorkspaceFolderPick.mockResolvedValueOnce(undefined);
    expect(await m.claude.importFiles([exported('p', false)])).toBe(0);
    mock.window.showWorkspaceFolderPick.mockResolvedValueOnce(mock.workspace.workspaceFolders![1]);
    expect(await m.claude.importFiles([exported('p', false)])).toBe(1);
    expect(fs.existsSync(path.join(m.projectsDir, m.encodeProject(second), `${uuid('p')}.jsonl`))).toBe(true);
  });
});

describe('open and create', () => {
  const id = uuid('open');

  it('uses the Claude Code editor when the extension is installed', async () => {
    mock.extensions.getExtension.mockReturnValue({});
    await m.claude.open({ id });
    expect(mock.commands.executeCommand).toHaveBeenCalledWith(
      'claude-vscode.editor.open',
      id,
      undefined,
      undefined,
      undefined,
      undefined,
      { programmatic: 'honor-preferred-location' },
    );
    await m.claude.create();
    expect(mock.commands.executeCommand).toHaveBeenLastCalledWith(
      'claude-vscode.editor.open',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { programmatic: 'honor-preferred-location' },
    );
  });

  it('opens in a terminal when asked to, even with the extension installed', () => {
    const restore = onlyOnPath(home.root, 'claude');
    mock.extensions.getExtension.mockReturnValue({});
    m.claude.open({ id, folder: '/copy' }, true);
    expect(mock.window.createTerminal).toHaveBeenCalledWith({ name: 'Claude Code', cwd: '/copy', env: NO_CWD });
    expect(mock.commands.executeCommand).not.toHaveBeenCalled();
    restore();
  });

  it('resumes a session of a folder that is not open in a terminal there', () => {
    const restore = onlyOnPath(home.root, 'claude');
    mock.extensions.getExtension.mockReturnValue({});
    m.claude.open({ id, folder: path.join(home.root, 'closed') });
    expect(mock.window.createTerminal).toHaveBeenCalledWith({
      name: 'Claude Code',
      cwd: path.join(home.root, 'closed'),
      env: NO_CWD,
    });
    m.claude.open({ id, folder: workspace });
    expect(mock.window.createTerminal).toHaveBeenCalledTimes(1);
    restore();
  });

  it('lists every project folder in all mode, with the folder recorded in each session', async () => {
    session('here', { type: 'user', cwd: workspace });
    const other = path.join(m.projectsDir, 'C--elsewhere');
    fs.mkdirSync(other, { recursive: true });
    fs.writeFileSync(
      path.join(other, `${uuid('there')}.jsonl`),
      jsonl('not json "cwd"', { type: 'user', cwd: 'C:\\elsewhere' }),
    );
    fs.writeFileSync(path.join(other, `${uuid('nocwd')}.jsonl`), jsonl({ type: 'user' }));
    fs.writeFileSync(path.join(m.projectsDir, 'stray.txt'), 'x');
    const all = await m.claude.list(false, true);
    const byId = Object.fromEntries(all.map((s: any) => [s.id, s.folder]));
    expect(byId).toEqual({ [uuid('here')]: workspace, [uuid('there')]: 'C:\\elsewhere', [uuid('nocwd')]: undefined });
    fs.rmSync(m.projectsDir, { recursive: true, force: true });
    expect(await m.claude.list(false, true)).toEqual([]);
  });

  it('knows whether a session id still has a file in any project folder', () => {
    session('here', { type: 'user' });
    expect(m.claude.keepPin(uuid('here'))).toBe(true);
    expect(m.claude.keepPin(uuid('nowhere'))).toBe(false);
    fs.rmSync(m.projectsDir, { recursive: true, force: true });
    expect(() => m.claude.keepPin(uuid('here'))).toThrow();
  });

  it('falls back to a terminal in the session folder, else the first folder', () => {
    const restore = onlyOnPath(home.root, 'claude');
    mock.extensions.getExtension.mockReturnValue(undefined);
    m.claude.open({ id, folder: '/other/root' });
    expect(mock.window.createTerminal).toHaveBeenLastCalledWith({
      name: 'Claude Code',
      cwd: '/other/root',
      env: NO_CWD,
    });
    mock.window.createTerminal.mockClear();
    m.claude.open({ id });
    expect(mock.window.createTerminal).toHaveBeenCalledWith({ name: 'Claude Code', cwd: workspace, env: NO_CWD });
    const terminal = mock.window.createTerminal.mock.results[0].value;
    expect(terminal.sendText).toHaveBeenCalledWith(`claude --resume ${id}`);
    expect(terminal.show).toHaveBeenCalled();
    m.claude.create();
    expect(mock.window.createTerminal.mock.results[1].value.sendText).toHaveBeenCalledWith('claude');
    expect(() => m.claude.open({ id: 'a b' })).toThrow('Unexpected session id: a b');
    expect(() => m.claude.open({ id: '--flag' })).toThrow('Unexpected session id: --flag');
    restore();
  });

  it('runs the Claude binary bundled with the extension when claude is not on PATH, else says to install it', () => {
    const restore = onlyOnPath(home.root);
    const ext = path.join(home.root, 'claude-ext');
    const bin = path.join(ext, 'resources', 'native-binary', process.platform === 'win32' ? 'claude.exe' : 'claude');
    fs.mkdirSync(path.dirname(bin), { recursive: true });
    fs.writeFileSync(bin, '');
    mock.extensions.getExtension.mockReturnValue({ extensionPath: ext });
    m.claude.open({ id, folder: '/other/root' }, true);
    expect(mock.window.createTerminal).toHaveBeenLastCalledWith({
      name: 'Claude Code',
      cwd: '/other/root',
      shellPath: bin,
      shellArgs: ['--resume', id],
    });
    mock.extensions.getExtension.mockReturnValue(undefined);
    expect(() => m.claude.create()).toThrow('The Claude Code CLI (claude) is not installed.');
    restore();
  });
});
