import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { sources } from '../sources';
import { unverifiedFolder } from '../sources/claude';
import type { Item, Kind } from '../sources/types';
import { workspacePaths } from '../util/paths';
import { relativeTime } from '../util/time';
import { confirmOverwrite, report } from '../util/ui';
import type { SessionArg, SessionsView } from './sessionsView';

export async function openSession(session: Item, listed: Item[] = [], inTerminal?: boolean): Promise<void> {
  try {
    const copies = listed.some((s) => s.id === session.id && s.key !== session.key);
    let terminal =
      inTerminal ?? vscode.workspace.getConfiguration('agentSession').get<string>('openIn', 'editor') === 'terminal';
    if (
      inTerminal === undefined &&
      vscode.workspace.getConfiguration('agentSession').get<string>('openIn', 'editor') === 'ask'
    ) {
      const pick = await vscode.window.showQuickPick(['Editor', 'Terminal'], {
        placeHolder: `Open "${session.label}" in…`,
      });
      if (!pick) return;
      terminal = pick === 'Terminal';
    }
    await sources[session.kind].open(session, copies || terminal);
  } catch (e) {
    report(e);
  }
}

export async function openRecent(provider: SessionsView): Promise<void> {
  const failed: string[] = [];
  const lists = await Promise.all(
    provider.kinds.map((kind) =>
      provider.items(kind, provider.scope, false, false).catch((e) => {
        failed.push(`${sources[kind].name}: ${(e as Error).message || e}`);
        return [] as Item[];
      }),
    ),
  );
  if (failed.length) vscode.window.showWarningMessage(`Could not list sessions. ${failed.join('; ')}`);
  const items = lists.flat().sort((a, b) => b.mtimeMs - a.mtimeMs);
  if (!items.length) {
    if (!failed.length) vscode.window.showInformationMessage('No sessions to open.');
    return;
  }
  const pick = await vscode.window.showQuickPick(
    items.map((s) => ({
      label: s.label,
      description: [sources[s.kind].name, relativeTime(s.mtimeMs), provider.place(s)].filter(Boolean).join(' · '),
      session: s,
    })),
    { placeHolder: 'Open a recent session', matchOnDescription: true },
  );
  if (pick) await openSession(pick.session, items);
}

function describe(sessions: Item[]): string {
  const names = sessions.slice(0, 5).map((s) => `"${s.label}"`);
  if (sessions.length > 5) names.push(`and ${sessions.length - 5} more`);
  const folders = [...new Set(sessions.map((s) => s.folder).filter(Boolean))];
  if (folders.length) names.push(`${folders.length > 1 ? 'Folders' : 'Folder'}: ${folders.join(', ')}`);
  return names.join('\n');
}

const RECENT_MS = 10 * 60 * 1000;

function fileTime(file: string): number {
  try {
    return fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs || 0;
  } catch {
    return Date.now();
  }
}

function lastModified(s: Item): number {
  return Math.max(s.mtimeMs || 0, s.file ? fileTime(s.file) : 0);
}

function recent(s: Item): boolean {
  const at = lastModified(s);
  return !at || at > Date.now() - RECENT_MS;
}

export async function removeSessions(
  provider: SessionsView,
  sessions: Item[],
  what: string,
  skipRecent = false,
): Promise<void> {
  const source = sources[sessions[0].kind];
  const ok = await vscode.window.showWarningMessage(
    `Delete ${what}? This cannot be undone.`,
    {
      modal: true,
      detail:
        describe(sessions) +
        (sessions[0].kind === 'codex' ? '\n\nThis also deletes the threads these sessions started.' : ''),
    },
    'Delete',
  );
  if (ok !== 'Delete') return;
  const removed: Item[] = [];
  let lockedMeanwhile = 0;
  let usedMeanwhile = 0;
  let elsewhere = 0;
  for (const s of sessions) {
    if (provider.flagged('locked').has(s.id)) {
      lockedMeanwhile++;
      continue;
    }
    if (skipRecent && recent(s)) {
      usedMeanwhile++;
      continue;
    }
    if (skipRecent && s.kind === 'claude' && unverifiedFolder(s)) {
      elsewhere++;
      continue;
    }
    try {
      await sources[s.kind].remove(s);
      removed.push(s);
    } catch (e) {
      report(e);
    }
  }
  if (lockedMeanwhile) {
    vscode.window.showInformationMessage(`Kept ${lockedMeanwhile} session(s) locked after the confirmation.`);
  }
  if (usedMeanwhile) {
    vscode.window.showInformationMessage(`Kept ${usedMeanwhile} session(s) modified since they were listed.`);
  }
  if (elsewhere) {
    vscode.window.showInformationMessage(
      `Kept ${elsewhere} session(s) whose recorded working folder is another folder or could not be read.`,
    );
  }
  const pinned = provider.flagged('pinned');
  const gone = removed.filter((s) => {
    try {
      return pinned.has(s.id) && !source.keepPin(s.id);
    } catch {
      return false;
    }
  });
  if (!gone.length) {
    provider.refresh();
    return;
  }
  await provider.setFlag(
    'pinned',
    gone.map((s) => s.id),
    false,
  );
}

export async function deleteSessions(provider: SessionsView, arg?: SessionArg): Promise<void> {
  const chosen = await provider.resolve(arg);
  const sessions = chosen.filter((s) => !s.locked);
  if (!sessions.length) {
    if (chosen.length) vscode.window.showInformationMessage('Locked sessions cannot be deleted. Unlock them first.');
    return;
  }
  const skipped = chosen.length - sessions.length;
  const what =
    (sessions.length === 1 ? `"${sessions[0].label}"` : `${sessions.length} sessions`) +
    (skipped ? ` (${skipped} locked skipped)` : '');
  await removeSessions(provider, sessions, what);
}

export async function archiveSessions(provider: SessionsView, arg?: SessionArg): Promise<void> {
  const sessions = (await provider.resolve(arg)).filter((s) => !s.locked && sources[s.kind].archive);
  const archived: Item[] = [];
  for (const s of sessions) {
    if (provider.flagged('locked').has(s.id)) continue;
    try {
      await sources[s.kind].archive!(s);
      archived.push(s);
    } catch (e) {
      report(e);
    }
  }
  provider.refresh();
  if (!archived.length) return;
  const names = archived.slice(0, 3).map((s) => `"${s.label}"`);
  if (archived.length > 3) names.push(`and ${archived.length - 3} more`);
  const undo = await vscode.window.showInformationMessage(`Archived ${names.join(', ')}.`, 'Unarchive');
  if (undo !== 'Unarchive') return;
  for (const s of archived) {
    try {
      await sources[s.kind].unarchive!(s);
    } catch (e) {
      report(e);
    }
  }
  provider.refresh();
}

function inArchive(provider: SessionsView): boolean {
  if (provider.archived) vscode.window.showInformationMessage('Go back to the active sessions first.');
  return provider.archived;
}

export async function unarchiveSessions(provider: SessionsView, arg?: SessionArg): Promise<void> {
  let count = 0;
  for (const s of await provider.resolve(arg)) {
    try {
      await sources[s.kind].unarchive!(s);
      count++;
    } catch (e) {
      report(e);
    }
  }
  provider.refresh();
  if (count) vscode.window.showInformationMessage(`Unarchived ${count} session(s).`);
}

async function pickTarget(
  provider: SessionsView,
  kind: Kind | undefined,
  count: (items: Item[]) => number,
): Promise<{ items: Item[]; where: string } | undefined> {
  const { scope, query, missingOnly } = provider;
  const rendered = kind && provider.cache[kind];
  const visible = rendered && new Set(rendered.map((s) => s.key));
  const listed = await provider.items(kind, scope, false, false);
  const empty = listed.filter((s) => s.empty);
  if (!query && scope === 'repo' && !empty.length) return { items: listed, where: 'in every folder of this workspace' };
  const shown = provider.shown(listed, scope, query, missingOnly).filter((s) => !visible || visible.has(s.key));
  const choices: { label: string; items: Item[]; where: string }[] = [
    {
      label: `Shown (${count(shown)})`,
      items: shown,
      where: query ? `shown for "${query}"` : scope === 'all' ? 'in every folder' : 'in every folder of this workspace',
    },
  ];
  if (workspacePaths().length && (query || scope === 'all')) {
    const repo = scope === 'repo' ? listed : await provider.items(kind, 'repo', false, false);
    choices.push({
      label: `All in this repository (${count(repo)})`,
      items: repo,
      where: 'in every folder of this workspace',
    });
  }
  const everything = scope === 'all' ? listed : await provider.items(kind, 'all', false, false);
  choices.push({ label: `All repositories (${count(everything)})`, items: everything, where: 'in every repository' });
  if (empty.length) choices.push({ label: `Empty (${count(empty)})`, items: empty, where: 'with no prompt' });
  const pick = await vscode.window.showQuickPick(choices, { placeHolder: 'Which sessions?' });
  return pick && { items: pick.items, where: pick.where };
}

function kept(locked: number, recent: number): string {
  const parts = [locked ? `${locked} locked kept` : '', recent ? `${recent} recently modified skipped` : ''].filter(
    Boolean,
  );
  return parts.length ? ` (${parts.join(', ')})` : '';
}

export async function deleteAllUnlocked(provider: SessionsView): Promise<void> {
  if (inArchive(provider)) return;
  const kind = provider.tab;
  const target = await pickTarget(provider, kind, (items) => items.filter((s) => !s.locked).length);
  if (!target || inArchive(provider)) return;
  const all = target.items;
  const unlocked = all.filter((s) => !s.locked);
  const sessions = unlocked.filter((s) => !recent(s));
  if (!sessions.length) {
    vscode.window.showInformationMessage(
      unlocked.length
        ? `All ${unlocked.length} unlocked session(s) were modified in the last 10 minutes or have no known time, so none were deleted.`
        : 'No unlocked sessions to delete.',
    );
    return;
  }
  await removeSessions(
    provider,
    sessions,
    `${sessions.length} unlocked ${sources[kind!].name} session(s) ${target.where}${kept(all.length - unlocked.length, unlocked.length - sessions.length)}`,
    true,
  );
}

export async function deleteOlderThan(provider: SessionsView): Promise<void> {
  if (inArchive(provider)) return;
  const kind = provider.tab;
  if (!kind) return;
  const name = sources[kind].name;
  const presets = [1, 3, 7, 14, 30, 90].map((d) => ({ label: `${d} day${d > 1 ? 's' : ''}`, days: d }));
  const pick = await vscode.window.showQuickPick([...presets, { label: 'Custom…', days: 0 }], {
    placeHolder: `Delete unlocked ${name} sessions not used for more than…`,
  });
  if (!pick) return;
  let days = pick.days;
  if (!days) {
    const input = await vscode.window.showInputBox({
      prompt: 'Days since last use',
      validateInput: (v) => (/^\d+(\.\d+)?$/.test(v.trim()) && Number(v) > 0 ? undefined : 'Enter a positive number'),
    });
    if (!input) return;
    days = Number(input);
  }
  const cutoff = Date.now() - days * 86400 * 1000;
  const target = await pickTarget(
    provider,
    kind,
    (items) => items.filter((s) => !s.locked && lastModified(s) < cutoff).length,
  );
  if (!target || inArchive(provider)) return;
  const all = target.items;
  const old = all.filter((s) => lastModified(s) < cutoff);
  const unlocked = old.filter((s) => !s.locked);
  const sessions = unlocked.filter((s) => !recent(s));
  if (!sessions.length) {
    vscode.window.showInformationMessage(
      unlocked.length
        ? `All ${unlocked.length} unlocked ${name} session(s) older than ${days} day(s) were modified in the last 10 minutes or have no known time, so none were deleted.`
        : `No unlocked ${name} sessions older than ${days} day(s).`,
    );
    return;
  }
  await removeSessions(
    provider,
    sessions,
    `${sessions.length} unlocked ${name} session(s) ${target.where} not used for more than ${days} day(s)${kept(old.length - unlocked.length, unlocked.length - sessions.length)}`,
    true,
  );
}

export async function renameSession(provider: SessionsView, arg?: SessionArg): Promise<void> {
  const target = await provider.target(arg);
  if (!target) return;
  const name = await vscode.window.showInputBox({
    prompt: 'New session name',
    value: target.label,
    valueSelection: [0, target.label.length],
  });
  if (!name || !name.trim() || name.trim() === target.label) return;
  try {
    await sources[target.kind].rename(target, name.trim());
    if (target.kind === 'claude' && recent(target)) {
      vscode.window.showWarningMessage(
        'Renamed. If this session is open in Claude Code, Claude Code may write its old title back; rename it there with /rename instead.',
      );
    }
  } catch (e) {
    report(e);
  }
  provider.refresh();
}

export async function exportSessions(provider: SessionsView, arg?: SessionArg): Promise<void> {
  const sessions = await provider.resolve(arg);
  if (!sessions.length) return;
  const names = sessions.map((s) => path.basename(s.file ?? s.id));
  const clash = names.find((n, i) => names.indexOf(n) !== i);
  if (clash) {
    vscode.window.showErrorMessage(`Two selected sessions would both be saved as ${clash}. Export them one at a time.`);
    return;
  }
  const name = sources[sessions[0].kind].name;
  const picked = await vscode.window.showOpenDialog({
    canSelectFolders: true,
    canSelectFiles: false,
    title: `Export ${name} ${sessions.length > 1 ? 'sessions' : 'session'}`,
    openLabel: 'Export here',
  });
  if (!picked) return;
  const dest = picked[0].fsPath;
  let count = 0;
  for (const s of sessions) {
    try {
      const copy = s.file && path.join(dest, path.basename(s.file));
      if (copy && !(await confirmOverwrite(copy, ...(s.kind === 'claude' ? [copy.slice(0, -'.jsonl'.length)] : []))))
        continue;
      sources[s.kind].exportTo(s, dest);
      count++;
    } catch (e) {
      report(e);
    }
  }
  vscode.window.showInformationMessage(`Exported ${count} ${name} session(s) to ${dest}`);
}

export async function importSessions(provider: SessionsView): Promise<void> {
  const source = provider.source;
  if (!source || inArchive(provider)) return;
  const files = await vscode.window.showOpenDialog({
    canSelectMany: true,
    filters: { [`${source.name} session`]: ['jsonl'] },
    title: `Import ${source.name} sessions`,
    openLabel: `Import into ${source.name}`,
  });
  if (!files) return;
  try {
    const count = await source.importFiles(
      files.map((f) => f.fsPath),
      provider.flagged('locked'),
    );
    vscode.window.showInformationMessage(`Imported ${count} ${source.name} session(s)`);
  } catch (e) {
    report(e);
  }
  provider.refresh();
}
