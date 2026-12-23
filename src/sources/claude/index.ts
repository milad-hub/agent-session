import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { onPath } from '../../util/executable';
import {
  checkSessionFile,
  firstLine,
  isSessionFile,
  plainDir,
  readChunk,
  readJson,
  sidecarDir,
} from '../../util/files';
import {
  foldCase,
  normalizePath,
  claudeAccountFile,
  claudeArchiveDir,
  claudeSettingsFile,
  encodeProject,
  isOpenFolder,
  MAX_NAME,
  projectsDir,
  repoPaths,
  storedIn,
} from '../../util/paths';
import { relativeTime } from '../../util/time';
import { confirmOverwrite, runInTerminal, safeId } from '../../util/ui';
import { windowLabel } from '../limits';
import type { Credits, Limit, Session, SessionSource, Usage } from '../types';
import { claudeMeta, forgetTitle, saveTitles } from './titles';
import { bundledClaude, type ClaudeAccount } from './usageRefresh';

const MAX_CACHE_AGE = 60 * 60 * 1000;

interface UsageWindow {
  utilization?: number | null;
  resets_at?: string | null;
}

function usageWindow(mins: number, w: UsageWindow | null | undefined): Limit | undefined {
  if (typeof w?.utilization !== 'number' || !Number.isFinite(w.utilization)) return undefined;
  const resetsAt = w.resets_at ? Date.parse(w.resets_at) : null;
  const expired = resetsAt !== null && resetsAt < Date.now();
  return {
    label: windowLabel(mins),
    percent: expired ? 0 : Math.round(w.utilization),
    resetsAt: expired ? null : resetsAt,
    windowMs: mins * 60 * 1000,
  };
}

function openInClaude(sessionId: string | undefined) {
  return vscode.commands.executeCommand(
    'claude-vscode.editor.open',
    sessionId,
    undefined,
    undefined,
    undefined,
    undefined,
    { programmatic: 'honor-preferred-location' },
  );
}

function recordKind(file: string): 'claude' | 'codex' | undefined {
  try {
    const record = JSON.parse(firstLine(file));
    if (typeof record !== 'object' || record === null || Array.isArray(record)) return undefined;
    return record.type === 'session_meta' ? 'codex' : 'claude';
  } catch {
    return undefined;
  }
}

function swapIn(source: string, dest: string, dir: string | undefined): void {
  const destDir = sidecarDir(dest);
  const tag = `.${randomUUID()}`;
  const tempFile = `${dest}${tag}.importing`;
  const tempDir = `${destDir}${tag}.importing`;
  const cleanUp = () => {
    fs.rmSync(tempFile, { force: true });
    fs.rmSync(tempDir, { recursive: true, force: true });
  };
  try {
    fs.copyFileSync(source, tempFile, fs.constants.COPYFILE_EXCL);
    if (dir) fs.cpSync(dir, tempDir, { recursive: true, force: false, errorOnExist: true });
  } catch (e) {
    cleanUp();
    throw e;
  }
  const oldFile = `${dest}${tag}.old`;
  const oldDir = `${destDir}${tag}.old`;
  const moved: [string, string][] = [];
  const move = (from: string, to: string) => {
    fs.renameSync(from, to);
    moved.push([from, to]);
  };
  try {
    if (fs.existsSync(dest)) move(dest, oldFile);
    if (plainDir(destDir)) move(destDir, oldDir);
    if (dir) move(tempDir, destDir);
    move(tempFile, dest);
  } catch (e) {
    const stuck = moved.reverse().filter(([from, to]) => {
      try {
        if (fs.lstatSync(from, { throwIfNoEntry: false })) return true;
        fs.renameSync(to, from);
        return false;
      } catch {
        return true;
      }
    });
    cleanUp();
    if (stuck.length)
      throw new Error(
        `Copying failed and could not be undone; move ${stuck.map(([from, to]) => `${to} back to ${from}`).join(', ')} by hand.`,
        { cause: e },
      );
    throw e;
  }
  try {
    fs.rmSync(oldFile, { force: true });
    fs.rmSync(oldDir, { recursive: true, force: true });
  } catch {}
}

interface ExtraUsage {
  monthly_limit?: number | null;
  used_credits?: number | null;
  utilization?: number | null;
  currency?: string | null;
  decimal_places?: number | null;
  disabled_reason?: string | null;
}

function usageCredits(raw: unknown): Credits | undefined {
  const e = raw as ExtraUsage | null | undefined;
  if (!e || typeof e.monthly_limit !== 'number' || !Number.isFinite(e.monthly_limit)) return undefined;
  if (e.disabled_reason === 'out_of_credits') return undefined;
  const places = typeof e.decimal_places === 'number' ? e.decimal_places : 2;
  const money = (minor: number) => {
    const value = minor / 10 ** places;
    try {
      if (!e.currency) return value.toFixed(places);
      return value.toLocaleString('en-US', { style: 'currency', currency: e.currency });
    } catch {
      return value.toFixed(places);
    }
  };
  const used = typeof e.used_credits === 'number' && Number.isFinite(e.used_credits) ? e.used_credits : 0;
  const percent = typeof e.utilization === 'number' && Number.isFinite(e.utilization) ? Math.round(e.utilization) : 0;
  return {
    percent,
    spent: `${money(used)} / ${money(e.monthly_limit)} spent`,
  };
}

const warned = new Set<string>();

function scanProjects(root = projectsDir): { found: { dir: string; folder: string }[]; ambiguous: Set<string> } {
  const ambiguous = new Set<string>();
  if (!fs.existsSync(root)) return { found: [], ambiguous };
  const names = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  const folded = names.map(foldCase);
  const folders = repoPaths();
  const encoded = folders.map((p) => foldCase(encodeProject(p)));
  const prefix = encoded.map((e) => (e.length > MAX_NAME && !folded.includes(e) ? e.slice(0, MAX_NAME) + '-' : ''));
  const found = names.flatMap((name, k) => {
    const exact = encoded.indexOf(folded[k]);
    if (exact >= 0) return [{ dir: path.join(root, name), folder: folders[exact] }];
    const owners = folders.filter((_, i) => prefix[i] && folded[k].startsWith(prefix[i]));
    if (!owners.length) return [];
    const clear =
      owners.length === 1 && folded.filter((n) => n.startsWith(prefix[folders.indexOf(owners[0])])).length === 1;
    if (clear) return [{ dir: path.join(root, name), folder: owners[0] }];
    owners.forEach((o) => ambiguous.add(o));
    return [];
  });
  for (const folder of ambiguous) {
    if (warned.has(folder)) continue;
    warned.add(folder);
    vscode.window.showWarningMessage(
      `Agent Session: several Claude Code folders could belong to ${folder}, whose path is too long for an exact match, so its Claude sessions are not listed.`,
    );
  }
  return { found, ambiguous };
}

function claudeProjectDirs(root = projectsDir): { dir: string; folder: string }[] {
  return scanProjects(root).found;
}

function sameDir(a: string, b: string): boolean {
  try {
    return normalizePath(fs.realpathSync.native(a)) === normalizePath(fs.realpathSync.native(b));
  } catch {
    return normalizePath(a) === normalizePath(b);
  }
}

function openFolderOf(dir: string, folders: string[]): string | undefined {
  const own = folders.filter((folder) => storedIn(folder, dir));
  return own.length === 1 ? own[0] : undefined;
}

function clash(cwd: string, dir: string, open: Set<string>): boolean {
  return !open.has(normalizePath(cwd)) && foldCase(encodeProject(cwd)) === foldCase(path.basename(dir));
}

function allProjectDirs(root: string): { dir: string; folder?: string }[] {
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => ({ dir: path.join(root, d.name) }));
}

function skipFailing<T>(read: () => T[]): T[] {
  try {
    return read();
  } catch {
    return [];
  }
}

const HEAD = 1024 * 1024;

export function isOpenProjectDir(dir: string): boolean {
  return claudeProjectDirs().some((p) => normalizePath(p.dir) === normalizePath(dir));
}

export function unverifiedFolder(session: { file?: string; folder?: string }): boolean {
  if (!session.file || !session.folder) return true;
  let lines: string[];
  try {
    const head = readChunk(session.file, 0, HEAD);
    lines = head.split('\n');
    if (Buffer.byteLength(head) >= HEAD) lines.pop();
  } catch {
    return true;
  }
  for (const line of lines) {
    let cwd: unknown;
    try {
      cwd = JSON.parse(line).cwd;
    } catch {
      continue;
    }
    if (typeof cwd === 'string' && cwd)
      return !storedIn(cwd, path.dirname(session.file)) || normalizePath(cwd) !== normalizePath(session.folder);
  }
  return true;
}

export function lockNote(): string {
  const days = readJson<{ cleanupPeriodDays: unknown }>(claudeSettingsFile).cleanupPeriodDays;
  const period =
    typeof days === 'number' && Number.isInteger(days) && days >= 1
      ? `${days} day(s) (cleanupPeriodDays in your user settings; project or managed settings can override it)`
      : 'cleanupPeriodDays, 30 days unless set';
  return `Locked against this extension's deletes only. Claude Code itself deletes sessions not used for ${period}. To keep it, unlock it, then archive it.`;
}

function inArchive(file: string): boolean {
  return path.dirname(path.dirname(file)) === claudeArchiveDir;
}

function sessionPaths(file: string): { active: string; archived: string; isArchived: boolean } {
  const checked = checkSessionFile(file);
  const project = path.basename(path.dirname(checked));
  const name = path.basename(checked);
  const isArchived = inArchive(checked);
  if (!isArchived && path.dirname(path.dirname(checked)) !== projectsDir) {
    throw new Error(`Not a session of this tool: ${checked}`);
  }
  return {
    active: path.join(projectsDir, project, name),
    archived: path.join(claudeArchiveDir, project, name),
    isArchived,
  };
}

function moveSession(from: string, to: string): void {
  plainDir(path.dirname(from));
  plainDir(claudeArchiveDir);
  plainDir(path.dirname(to));
  const dir = sidecarDir(from);
  const target = sidecarDir(to);
  const hasDir = plainDir(dir);
  if (fs.existsSync(to) || plainDir(target))
    throw new Error(`${path.basename(to)} already exists in ${path.dirname(to)}.`);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  moveFile(from, to);
  if (!hasDir) return;
  try {
    fs.renameSync(dir, target);
  } catch (e) {
    try {
      moveFile(to, from);
    } catch (back) {
      throw new Error(
        `Moved ${path.basename(to)} to ${path.dirname(to)}, but its folder could not be moved (${(e as Error).message}) and the file could not be put back (${(back as Error).message}). Move it back by hand.`,
        { cause: back },
      );
    }
    throw e;
  }
}

function moveFile(from: string, to: string): void {
  fs.linkSync(from, to);
  try {
    fs.unlinkSync(from);
  } catch (e) {
    if (sameFile(from, to)) fs.unlinkSync(to);
    throw e;
  }
}

function sameFile(a: string, b: string): boolean {
  const [x, y] = [a, b].map((p) => fs.lstatSync(p, { bigint: true, throwIfNoEntry: false }));
  return !!x && !!y && x.ino === y.ino && x.dev === y.dev;
}

export const claude: SessionSource = {
  kind: 'claude',
  name: 'Claude Code',
  color: '#FF8A00',
  priority: 102,
  installed: () => !!vscode.extensions.getExtension('anthropic.claude-code') || onPath('claude'),
  async list(archived, all) {
    if (archived) plainDir(claudeArchiveDir);
    const root = archived ? claudeArchiveDir : projectsDir;
    const dirs: { dir: string; folder?: string }[] = all ? allProjectDirs(root) : claudeProjectDirs(root);
    const repo = repoPaths();
    const open = new Set(repo.map(normalizePath));
    const found = dirs.flatMap(({ dir, folder }) =>
      skipFailing(() => fs.readdirSync(dir))
        .filter(isSessionFile)
        .flatMap((n) =>
          skipFailing(() => {
            const file = path.join(dir, n);
            const stat = fs.lstatSync(file);
            return stat.isFile() ? [{ n, file, folder, stat }] : [];
          }),
        ),
    );
    const sessions: (Session | undefined)[] = new Array(found.length);
    let next = 0;
    const worker = async () => {
      while (next < found.length) {
        const i = next++;
        const { n, file, folder, stat } = found[i];
        try {
          const { cwd, ...meta } = await claudeMeta(file, stat);
          const dir = path.dirname(file);
          if (folder && cwd && clash(cwd, dir, open)) continue;
          const own = cwd && storedIn(cwd, dir) && (!folder || open.has(normalizePath(cwd)));
          sessions[i] = {
            id: path.basename(n, '.jsonl'),
            file,
            folder: own ? cwd : (folder ?? openFolderOf(dir, repo) ?? cwd),
            label: meta.title,
            empty: meta.empty === true,
            prompt: meta.prompt,
            mtimeMs: stat.mtimeMs,
            size: stat.size,
            ino: stat.ino,
          };
        } catch {}
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
    saveTitles();
    return sessions.filter((s): s is Session => !!s);
  },

  resumeCommand: (session) => `claude --resume ${safeId(session.id)}`,

  open(session, inTerminal) {
    if (session.file && inArchive(session.file)) throw new Error('Unarchive this session to open it.');
    if (
      inTerminal ||
      !vscode.extensions.getExtension('anthropic.claude-code') ||
      (session.folder && !isOpenFolder(session.folder))
    )
      return runInTerminal('Claude Code', 'claude', ['--resume', safeId(session.id)], session.folder, bundledClaude());
    return openInClaude(session.id);
  },

  keepPin(id) {
    return [projectsDir, claudeArchiveDir].some(
      (root) =>
        (root === projectsDir || fs.existsSync(root)) &&
        fs
          .readdirSync(root, { withFileTypes: true })
          .some((d) => d.isDirectory() && fs.existsSync(path.join(root, d.name, `${id}.jsonl`))),
    );
  },

  create() {
    if (!vscode.extensions.getExtension('anthropic.claude-code'))
      return runInTerminal('Claude Code', 'claude', [], undefined, bundledClaude());
    return openInClaude(undefined);
  },

  async usage(): Promise<Usage> {
    const account = readJson<ClaudeAccount>(claudeAccountFile);
    const oauth: ClaudeAccount['oauthAccount'] = account.oauthAccount ?? {};
    const email = oauth.emailAddress;
    const plan =
      typeof oauth.organizationType === 'string' ? oauth.organizationType.replace(/^claude_/, '') : undefined;
    const org =
      /^(team|enterprise)$/.test(plan || '') && typeof oauth.organizationName === 'string'
        ? oauth.organizationName
        : undefined;
    const unavailable = { email, plan, ...(org && { org }), error: 'Run /usage in Claude Code to load usage.' };
    const cached = account.cachedUsageUtilization;
    const at = cached?.fetchedAtMs ?? NaN;
    const age = Date.now() - at;
    if (!cached?.utilization || cached.accountUuid !== oauth.accountUuid || !Number.isFinite(at) || !(age >= 0)) {
      return unavailable;
    }
    const data = cached.utilization as Record<string, UsageWindow | null | undefined>;
    const limits = [usageWindow(300, data.five_hour), usageWindow(10080, data.seven_day)].filter((l): l is Limit =>
      Boolean(l),
    );
    if (!limits.length) return unavailable;
    const extra = Object.entries(data)
      .filter(([key]) => /^seven_day_./.test(key))
      .flatMap(([key, w]) => {
        const l = usageWindow(10080, w);
        return l ? [`Weekly ${key.slice(10).replace(/_/g, ' ')}: ${l.percent}%`] : [];
      });
    const credits = usageCredits(cached.utilization.extra_usage);
    const minutes = Math.floor(age / 60000);
    const stale = age > MAX_CACHE_AGE;
    return {
      email,
      plan,
      ...(org && { org }),
      extra,
      credits,
      at,
      stale,
      note: stale
        ? `As of ${relativeTime(at)} ago. Run /usage in Claude Code to refresh.`
        : minutes
          ? `As of ${minutes} min ago`
          : undefined,
      limits,
    };
  },

  async rename(item, name) {
    const file = checkSessionFile(item.file!);
    const stat = fs.statSync(file);
    const tail = stat.size ? readChunk(file, stat.size - 1, 1) : '\n';
    const record = JSON.stringify({ type: 'custom-title', sessionId: item.id, customTitle: name });
    const text = (tail === '\n' ? '' : '\n') + record + '\n';
    fs.appendFileSync(file, text);
    forgetTitle(file);
    if (fs.statSync(file).size === stat.size + Buffer.byteLength(text)) fs.utimesSync(file, stat.atime, stat.mtime);
  },

  async archive(item) {
    const { active, archived } = sessionPaths(item.file!);
    moveSession(active, archived);
  },

  async unarchive(item) {
    const { active, archived } = sessionPaths(item.file!);
    moveSession(archived, active);
  },

  async remove(item) {
    const file = checkSessionFile(item.file!);
    if (item.ino !== undefined && fs.lstatSync(file).ino !== item.ino)
      throw new Error(`${path.basename(file)} was replaced since it was listed. Refresh and try again.`);
    if (inArchive(file)) plainDir(claudeArchiveDir);
    plainDir(path.dirname(file));
    const dir = sidecarDir(file);
    const folder = plainDir(dir) ? fs.lstatSync(dir).ino : undefined;
    try {
      fs.rmSync(file);
    } catch (e) {
      throw new Error(`Could not delete ${file}: ${(e as Error).message}`, { cause: e });
    }
    forgetTitle(file);
    saveTitles();
    try {
      if (folder !== undefined && plainDir(dir)) {
        const doomed = `${dir}.deleting`;
        fs.renameSync(dir, doomed);
        if (fs.lstatSync(doomed).ino !== folder) {
          fs.renameSync(doomed, dir);
          throw new Error('it was replaced meanwhile');
        }
        try {
          fs.rmSync(doomed, { recursive: true });
        } catch (e) {
          fs.renameSync(doomed, dir);
          throw e;
        }
      }
    } catch (e) {
      throw new Error(
        `Deleted ${path.basename(file)}, but its folder ${dir} was not deleted: ${(e as Error).message}`,
        { cause: e },
      );
    }
  },

  exportTo(item, dest) {
    const file = checkSessionFile(item.file!);
    if (sameDir(dest, path.dirname(file))) throw new Error("Choose a folder outside the session's own folder.");
    const copy = checkSessionFile(path.join(dest, path.basename(file)));
    const dir = sidecarDir(file);
    const target = path.join(dest, path.basename(dir));
    plainDir(target);
    swapIn(file, copy, plainDir(dir) ? dir : undefined);
  },

  async importFiles(files, locked = new Set()) {
    const folders = vscode.workspace.workspaceFolders || [];
    if (!folders.length) {
      vscode.window.showErrorMessage('Open a folder first: sessions are imported into the current repo.');
      return 0;
    }
    const folder =
      folders.length === 1
        ? folders[0]
        : await vscode.window.showWorkspaceFolderPick({ placeHolder: 'Import into which folder?' });
    if (!folder) return 0;
    const encoded = encodeProject(folder.uri.fsPath);
    const scan = scanProjects();
    if (scan.ambiguous.has(folder.uri.fsPath)) {
      throw new Error(
        'Several Claude Code folders could belong to this folder, whose path is too long for an exact match. Import is not possible.',
      );
    }
    const found = scan.found.find((p) => p.folder === folder.uri.fsPath)?.dir;
    if (!found && encoded.length > MAX_NAME) {
      throw new Error(
        'This folder path is too long to import into. Start a Claude Code session in it once, then import again.',
      );
    }
    const target = found || path.join(projectsDir, encoded);
    plainDir(target);
    const valid = files.filter((f) => isSessionFile(path.basename(f)));
    if (valid.length < files.length) {
      const codex = files.some((f) => /^rollout-.*\.jsonl$/i.test(path.basename(f)));
      vscode.window.showWarningMessage(
        `Skipped ${files.length - valid.length} file(s) not named like a Claude Code session (<uuid>.jsonl).` +
          (codex ? ' Import Codex sessions on the Codex tab.' : ''),
      );
    }
    const plan = valid.map((f) => {
      const dest = checkSessionFile(path.join(target, path.basename(checkSessionFile(f))));
      plainDir(sidecarDir(dest));
      return { f, dest, dir: plainDir(sidecarDir(f)) ? sidecarDir(f) : undefined };
    });
    if (!plan.length) return 0;
    fs.mkdirSync(target, { recursive: true });
    const lockedIds = new Set([...locked].map((id) => id.toLowerCase()));
    const skipped: string[] = [];
    let count = 0;
    for (const { f, dest, dir } of plan) {
      if (lockedIds.has(path.basename(f, '.jsonl').toLowerCase())) {
        skipped.push(`${path.basename(f)} (locked)`);
        continue;
      }
      const kind = recordKind(f);
      if (kind !== 'claude') {
        skipped.push(
          `${path.basename(f)} (${kind === 'codex' ? 'a Codex session: import it on the Codex tab' : 'not a Claude Code session'})`,
        );
        continue;
      }
      if (!(await confirmOverwrite(dest, sidecarDir(dest)))) continue;
      swapIn(f, dest, dir);
      count++;
    }
    if (skipped.length) vscode.window.showWarningMessage(`Skipped: ${skipped.join(', ')}.`);
    return count;
  },
};
