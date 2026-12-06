import * as path from 'path';
import * as vscode from 'vscode';
import { disableLiveUsage, enableLiveUsage, installScript, liveDir, liveUsageFile } from './sources/claude/liveUsage';
import { codexClient } from './sources/codex/client';
import type { Kind } from './sources/types';
import { usageStatusBar } from './statusBar/usage';
import { claudeAccountFile, codexSessionsDir, projectsDir } from './util/paths';
import { report } from './util/ui';
import {
  archiveSessions,
  unarchiveSessions,
  deleteAllUnlocked,
  deleteOlderThan,
  deleteSessions,
  exportSessions,
  importSessions,
  openSession,
  renameSession,
} from './view/commands';
import { SessionsView, type SessionArg } from './view/sessionsView';

export function activate(context: vscode.ExtensionContext): void {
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
  let usageTimer: ReturnType<typeof setTimeout> | undefined;
  const account = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(vscode.Uri.file(path.dirname(claudeAccountFile)), path.basename(claudeAccountFile)),
  );
  const usageLater = () => {
    clearTimeout(usageTimer);
    usageTimer = setTimeout(() => provider.refreshUsage('claude', true), 1000);
  };
  const live = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(vscode.Uri.file(liveDir), path.basename(liveUsageFile)),
  );
  for (const w of [account, live]) {
    w.onDidCreate(usageLater);
    w.onDidChange(usageLater);
  }
  live.onDidDelete(usageLater);
  try {
    installScript();
  } catch (e) {
    report(e);
  }
  const liveUsage = (on: boolean) => () => {
    try {
      if (on) enableLiveUsage();
      else disableLiveUsage();
      vscode.window.showInformationMessage(
        on
          ? 'Live Claude usage is on. It updates after every Claude Code reply; your status line still shows as before.'
          : 'Live Claude usage is off. Your status line setting is restored.',
      );
    } catch (e) {
      report(e);
    }
    provider.refreshUsage('claude', true);
  };
  const flagCommands: [string, string, boolean][] = [
    ['pin', 'pinned', true],
    ['unpin', 'pinned', false],
    ['lock', 'locked', true],
    ['unlock', 'locked', false],
  ];
  context.subscriptions.push(
    ...watchers,
    account,
    live,
    { dispose: () => clearTimeout(usageTimer) },
    ...usageStatusBar(provider),
    { dispose: () => codexClient.dispose() },
    vscode.window.registerWebviewViewProvider('agentSession.sessions', provider),
    vscode.commands.registerCommand('agentSession.refresh', () => {
      provider.usageAt = {};
      provider.refresh();
    }),
    vscode.commands.registerCommand('agentSession.showUsage', async (kind: Kind) => {
      if (!provider.kinds.includes(kind)) return;
      const u = provider.usage[kind];
      if (!u || u.error || !u.limits?.length) return provider.retryUsage!(kind);
      await vscode.commands.executeCommand('agentSession.sessions.focus');
      provider.setTab(kind);
      provider.refreshUsage(kind);
    }),
    vscode.commands.registerCommand('agentSession.open', async (arg?: SessionArg) => {
      const item = await provider.target(arg);
      if (item) await openSession(item, provider.cache[item.kind]);
    }),
    vscode.commands.registerCommand('agentSession.rename', (arg?: SessionArg) => renameSession(provider, arg)),
    ...flagCommands.map(([cmd, key, on]) =>
      vscode.commands.registerCommand(`agentSession.${cmd}`, async (arg?: SessionArg) =>
        provider.setFlag(
          key,
          (await provider.resolve(arg)).map((s) => s.id),
          on,
        ),
      ),
    ),
    vscode.commands.registerCommand('agentSession.deleteAllUnlocked', () => deleteAllUnlocked(provider)),
    vscode.commands.registerCommand('agentSession.deleteOlderThan', () => deleteOlderThan(provider)),
    vscode.commands.registerCommand('agentSession.delete', (arg?: SessionArg) => deleteSessions(provider, arg)),
    vscode.commands.registerCommand('agentSession.archive', (arg?: SessionArg) => archiveSessions(provider, arg)),
    vscode.commands.registerCommand('agentSession.unarchive', (arg?: SessionArg) => unarchiveSessions(provider, arg)),
    ...[true, false].map((on) =>
      vscode.commands.registerCommand(`agentSession.${on ? 'showArchived' : 'showActive'}`, () => {
        provider.showArchived(on);
        provider.refresh();
      }),
    ),
    vscode.commands.registerCommand('agentSession.export', (arg?: SessionArg) => exportSessions(provider, arg)),
    vscode.commands.registerCommand('agentSession.import', () => importSessions(provider)),
    vscode.commands.registerCommand('agentSession.enableLiveClaudeUsage', liveUsage(true)),
    vscode.commands.registerCommand('agentSession.disableLiveClaudeUsage', liveUsage(false)),
  );
}

export function deactivate(): void {
  codexClient.dispose();
}
