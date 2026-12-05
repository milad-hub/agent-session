import * as vscode from 'vscode';
import { sources } from '../sources';
import type { Item } from '../sources/types';
import { report } from '../util/ui';
import type { SessionArg, SessionsView } from './sessionsView';

export async function openSessions(provider: SessionsView, ids: string[]): Promise<void> {
  try {
    await provider.source.open(ids[0]);
  } catch (e) {
    report(e);
  }
}

export async function removeSessions(provider: SessionsView, sessions: Item[], what: string): Promise<void> {
  const ok = await vscode.window.showWarningMessage(
    `Delete ${what}? This cannot be undone.`,
    { modal: true },
    'Delete',
  );
  if (ok !== 'Delete') return;
  const removed: string[] = [];
  for (const s of sessions) {
    try {
      await sources[s.kind].remove(s);
      removed.push(s.id);
    } catch (e) {
      report(e);
    }
  }
  await provider.setFlag('pinned', removed, false);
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

export async function deleteAllUnlocked(provider: SessionsView): Promise<void> {
  const all = await provider.items();
  const sessions = all.filter((s) => !s.locked);
  if (!sessions.length) {
    vscode.window.showInformationMessage('No unlocked sessions to delete.');
    return;
  }
  await removeSessions(
    provider,
    sessions,
    `all ${sessions.length} unlocked ${provider.source.name} sessions of this repo (${all.length - sessions.length} locked kept), including any session open right now`,
  );
}

export async function deleteOlderThan(provider: SessionsView): Promise<void> {
  if (!provider.source) return;
  const presets = [1, 3, 7, 14, 30, 90].map((d) => ({ label: `${d} day${d > 1 ? 's' : ''}`, days: d }));
  const pick = await vscode.window.showQuickPick([...presets, { label: 'Custom…', days: 0 }], {
    placeHolder: `Delete unlocked ${provider.source.name} sessions not used for more than…`,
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
  const old = (await provider.items()).filter((s) => s.mtimeMs < cutoff);
  const sessions = old.filter((s) => !s.locked);
  if (!sessions.length) {
    vscode.window.showInformationMessage(`No unlocked ${provider.source.name} sessions older than ${days} day(s).`);
    return;
  }
  const kept = old.length - sessions.length;
  await removeSessions(
    provider,
    sessions,
    `${sessions.length} unlocked ${provider.source.name} session(s) not used for more than ${days} day(s)${kept ? ` (${kept} locked kept)` : ''}`,
  );
}

export async function renameSession(provider: SessionsView, arg?: SessionArg): Promise<void> {
  const target = (await provider.resolve(arg))[0];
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
