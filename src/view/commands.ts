import * as path from 'path';
import * as vscode from 'vscode';
import { sources } from '../sources';
import type { Item, Kind, SessionSource } from '../sources/types';
import { report } from '../util/ui';
import type { SessionArg, SessionsView } from './sessionsView';

export async function openSession(session: Item, listed: Item[] = []): Promise<void> {
  try {
    const copies = listed.some((s) => s.id === session.id && s.key !== session.key);
    await sources[session.kind].open(session, copies);
  } catch (e) {
    report(e);
  }
}

function describe(sessions: Item[]): string {
  const names = sessions.slice(0, 5).map((s) => `"${s.label}"`);
  if (sessions.length > 5) names.push(`and ${sessions.length - 5} more`);
  const folders = [...new Set(sessions.map((s) => s.folder).filter(Boolean))];
  if (folders.length) names.push(`${folders.length > 1 ? 'Folders' : 'Folder'}: ${folders.join(', ')}`);
  return names.join('\n');
}

const RESTORE: Record<Kind, string> = {
  claude:
    'You can restore them from the trash: put the .jsonl file and its folder, if any, back in their project folder.',
  codex:
    'Archiving also archives the threads these sessions started, and unarchiving brings those back too. Unarchive them from the next notification or from Codex.',
};

export async function removeSessions(provider: SessionsView, sessions: Item[], what: string): Promise<void> {
  const kind = sessions[0].kind;
  const source = sources[kind];
  const ok = await vscode.window.showWarningMessage(
    `${source.removeLabel}: ${what}?`,
    { modal: true, detail: `${describe(sessions)}\n\n${RESTORE[kind]}` },
    source.removeLabel,
  );
  if (ok !== source.removeLabel) return;
  const removed: Item[] = [];
  let lockedMeanwhile = 0;
  for (const s of sessions) {
    if (provider.flagged('locked').has(s.id)) {
      lockedMeanwhile++;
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
  const gone = removed.filter((s) => {
    try {
      return !source.keepPin(s.id);
    } catch {
      return false;
    }
  });
  if (removed.length) reportRemoved(provider, source, removed);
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

async function reportRemoved(provider: SessionsView, source: SessionSource, removed: Item[]): Promise<void> {
  if (!source.restore) {
    vscode.window.showInformationMessage(`Moved ${removed.length} session(s) to the trash.`);
    return;
  }
  const names = removed.slice(0, 3).map((s) => `"${s.label}"`);
  if (removed.length > 3) names.push(`and ${removed.length - 3} more`);
  const undo = await vscode.window.showInformationMessage(`Archived ${names.join(', ')}.`, 'Unarchive');
  if (undo !== 'Unarchive') return;
  for (const s of removed) {
    try {
      await source.restore(s.id);
    } catch (e) {
      report(e);
    }
  }
  provider.refresh();
}

export async function deleteSessions(provider: SessionsView, arg?: SessionArg): Promise<void> {
  const chosen = await provider.resolve(arg);
  const sessions = chosen.filter((s) => !s.locked);
  if (!sessions.length) {
    if (chosen.length) vscode.window.showInformationMessage('Locked sessions cannot be removed. Unlock them first.');
    return;
  }
  const skipped = chosen.length - sessions.length;
  const what =
    (sessions.length === 1 ? `"${sessions[0].label}"` : `${sessions.length} sessions`) +
    (skipped ? ` (${skipped} locked skipped)` : '');
  await removeSessions(provider, sessions, what);
}

export async function deleteAllUnlocked(provider: SessionsView): Promise<void> {
  const kind = provider.tab;
  const all = await provider.items(kind);
  const sessions = all.filter((s) => !s.locked);
  if (!sessions.length) {
    vscode.window.showInformationMessage('No unlocked sessions to remove.');
    return;
  }
  await removeSessions(
    provider,
    sessions,
    `all ${sessions.length} unlocked ${sources[kind!].name} sessions in every folder of this workspace (${all.length - sessions.length} locked kept), including any session open right now`,
  );
}

export async function deleteOlderThan(provider: SessionsView): Promise<void> {
  const kind = provider.tab;
  if (!kind) return;
  const name = sources[kind].name;
  const presets = [1, 3, 7, 14, 30, 90].map((d) => ({ label: `${d} day${d > 1 ? 's' : ''}`, days: d }));
  const pick = await vscode.window.showQuickPick([...presets, { label: 'Custom…', days: 0 }], {
    placeHolder: `Remove unlocked ${name} sessions not used for more than…`,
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
  const old = (await provider.items(kind)).filter((s) => s.mtimeMs < cutoff);
  const sessions = old.filter((s) => !s.locked);
  if (!sessions.length) {
    vscode.window.showInformationMessage(`No unlocked ${name} sessions older than ${days} day(s).`);
    return;
  }
  const kept = old.length - sessions.length;
  await removeSessions(
    provider,
    sessions,
    `${sessions.length} unlocked ${name} session(s) in every folder of this workspace not used for more than ${days} day(s)${kept ? ` (${kept} locked kept)` : ''}`,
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
  const picked = await vscode.window.showOpenDialog({
    canSelectFolders: true,
    canSelectFiles: false,
    openLabel: 'Export here',
  });
  if (!picked) return;
  const dest = picked[0].fsPath;
  let count = 0;
  for (const s of sessions) {
    try {
      sources[s.kind].exportTo(s, dest);
      count++;
    } catch (e) {
      report(e);
    }
  }
  vscode.window.showInformationMessage(`Exported ${count} session(s) to ${dest}`);
}

export async function importSessions(provider: SessionsView): Promise<void> {
  const source = provider.source;
  if (!source) return;
  const files = await vscode.window.showOpenDialog({
    canSelectMany: true,
    filters: { [`${source.name} session`]: ['jsonl'] },
    openLabel: `Import into ${source.name}`,
  });
  if (!files) return;
  try {
    const count = await source.importFiles(files.map((f) => f.fsPath));
    vscode.window.showInformationMessage(`Imported ${count} ${source.name} session(s)`);
  } catch (e) {
    report(e);
  }
  provider.refresh();
}
