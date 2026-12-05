import * as path from 'path';
import * as vscode from 'vscode';
import { setSharedUsageFile } from './sources/claude/usage';
import { codexClient } from './sources/codex/client';
import type { Kind } from './sources/types';
import { usageStatusBar } from './statusBar/usage';
import { codexSessionsDir, projectsDir } from './util/paths';
import {
  deleteAllUnlocked,
  deleteOlderThan,
  deleteSessions,
  exportSessions,
  importSessions,
  openSessions,
  renameSession,
} from './view/commands';
import { SessionsView, type SessionArg } from './view/sessionsView';

export function activate(context: vscode.ExtensionContext): void {
  setSharedUsageFile(path.join(context.globalStorageUri.fsPath, 'claude-usage.json'));
  const provider = new SessionsView(context);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => provider.refresh(), 1500);
  };
  const watchers = [
    vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(projectsDir), '*/*.jsonl')),
    vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(vscode.Uri.file(codexSessionsDir), '**/*.jsonl'),
    ),
  ];
  for (const w of watchers) {
    w.onDidCreate(later);
    w.onDidDelete(later);
    w.onDidChange(later);
  }
  const flagCommands: [string, string, boolean][] = [
    ['pin', 'pinned', true],
    ['unpin', 'pinned', false],
    ['lock', 'locked', true],
    ['unlock', 'locked', false],
  ];
  context.subscriptions.push(
    ...watchers,
    ...usageStatusBar(provider),
    { dispose: () => codexClient.dispose() },
    vscode.window.registerWebviewViewProvider('claudeSessionManager.sessions', provider),
    vscode.commands.registerCommand('claudeSessionManager.refresh', () => {
      provider.usageAt = {};
      provider.refresh();
    }),
    vscode.commands.registerCommand('claudeSessionManager.showUsage', async (kind: Kind) => {
      if (!provider.kinds.includes(kind)) return;
      const u = provider.usage[kind];
      if (!u || u.error || !u.limits?.length) return provider.retryUsage!(kind);
      await vscode.commands.executeCommand('claudeSessionManager.sessions.focus');
      provider.setTab(kind);
      provider.refreshUsage(kind);
    }),
    vscode.commands.registerCommand('claudeSessionManager.open', async (arg?: SessionArg) => {
      const items = await provider.resolve(arg);
      if (items.length) openSessions(provider, [items[0].id]);
    }),
    vscode.commands.registerCommand('claudeSessionManager.rename', (arg?: SessionArg) => renameSession(provider, arg)),
    ...flagCommands.map(([cmd, key, on]) =>
      vscode.commands.registerCommand(`claudeSessionManager.${cmd}`, async (arg?: SessionArg) =>
        provider.setFlag(
          key,
          (await provider.resolve(arg)).map((s) => s.id),
          on,
        ),
      ),
    ),
    vscode.commands.registerCommand('claudeSessionManager.deleteAllUnlocked', () => deleteAllUnlocked(provider)),
    vscode.commands.registerCommand('claudeSessionManager.deleteOlderThan', () => deleteOlderThan(provider)),
    vscode.commands.registerCommand('claudeSessionManager.delete', (arg?: SessionArg) => deleteSessions(provider, arg)),
    vscode.commands.registerCommand('claudeSessionManager.export', (arg?: SessionArg) => exportSessions(provider, arg)),
    vscode.commands.registerCommand('claudeSessionManager.import', () => importSessions(provider)),
  );
}

export function deactivate(): void {
  codexClient.dispose();
}
