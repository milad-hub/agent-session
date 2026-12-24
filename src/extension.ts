import * as path from 'path';
import * as vscode from 'vscode';
import { sources } from './sources';
import { isOpenProjectDir } from './sources/claude';
import { claudeWait, MINUTE, stopClaudeUsage } from './sources/claude/usageRefresh';
import { codexClient } from './sources/codex/client';
import type { Kind } from './sources/types';
import { usageStatusBar } from './statusBar/usage';
import { claudeAccountFile, codexSessionsDir, forgetWorktrees, projectsDir } from './util/paths';
import { report } from './util/ui';
import {
  archiveSessions,
  unarchiveSessions,
  deleteAllUnlocked,
  deleteOlderThan,
  deleteSessions,
  exportSessions,
  importSessions,
  openRecent,
  openSession,
  renameSession,
} from './view/commands';
import { diagnostics } from './view/diagnostics';
import { continueIn } from './view/handoff';
import { SessionsView, type SessionArg } from './view/sessionsView';

export function activate(context: vscode.ExtensionContext): void {
  if (!context.globalState.get('firstVersion'))
    context.globalState.update('firstVersion', context.extension.packageJSON.version);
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
  let usageTimer: ReturnType<typeof setTimeout> | undefined;
  let claudeTimer: ReturnType<typeof setTimeout> | undefined;
  const codexTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const claudeActive = () => {
    if (claudeTimer) return;
    claudeTimer = setTimeout(() => {
      claudeTimer = undefined;
      provider.freshenClaude(MINUTE);
    }, claudeWait());
  };
  const codexActive = (uri: vscode.Uri) => {
    clearTimeout(codexTimers.get(uri.fsPath));
    codexTimers.set(
      uri.fsPath,
      setTimeout(() => {
        codexTimers.delete(uri.fsPath);
        if (provider.kinds.includes('codex')) provider.refreshUsage('codex', true);
      }, 3000),
    );
  };
  const changedDirs = new Set<string>();
  let claudeChangeTimer: ReturnType<typeof setTimeout> | undefined;
  let burstStart = 0;
  const claudeLater = (uri: vscode.Uri) => {
    changedDirs.add(path.dirname(uri.fsPath));
    if (!claudeChangeTimer) burstStart = Date.now();
    else if (Date.now() - burstStart >= 5000) return;
    clearTimeout(claudeChangeTimer);
    claudeChangeTimer = setTimeout(() => {
      claudeChangeTimer = undefined;
      const dirs = [...changedDirs];
      changedDirs.clear();
      if (provider.scope === 'all' || dirs.some(isOpenProjectDir)) provider.refresh();
    }, 1500);
  };
  watchers.forEach((w, i) => {
    const changed = i ? later : claudeLater;
    w.onDidCreate(changed);
    w.onDidDelete(changed);
    w.onDidChange(changed);
    w.onDidCreate(i ? codexActive : claudeActive);
    w.onDidChange(i ? codexActive : claudeActive);
  });
  const account = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(vscode.Uri.file(path.dirname(claudeAccountFile)), path.basename(claudeAccountFile)),
  );
  const usageLater = () => {
    clearTimeout(usageTimer);
    usageTimer = setTimeout(() => provider.refreshUsage('claude', true), 1000);
  };
  account.onDidCreate(usageLater);
  account.onDidChange(usageLater);
  const flagCommands: [string, string, boolean][] = [
    ['pin', 'pinned', true],
    ['unpin', 'pinned', false],
    ['lock', 'locked', true],
    ['unlock', 'locked', false],
    ['hide', 'hidden', true],
    ['unhide', 'hidden', false],
  ];
  context.subscriptions.push(
    ...watchers,
    account,
    {
      dispose: () => {
        [timer, claudeChangeTimer, usageTimer, claudeTimer, ...codexTimers.values()].forEach(clearTimeout);
        stopClaudeUsage();
      },
    },
    ...usageStatusBar(provider),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      provider.cache = {};
      provider.refresh();
    }),
    vscode.extensions.onDidChange(() => {
      if (provider.redetect()) provider.kinds.forEach((kind) => provider.refreshUsage(kind, true));
    }),
    { dispose: () => codexClient.dispose() },
    vscode.window.registerWebviewViewProvider('agentSession.sessions', provider),
    vscode.commands.registerCommand('agentSession.refresh', () => {
      provider.usageAt = {};
      forgetWorktrees();
      provider.refresh();
      provider.freshenClaude(MINUTE, true);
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
    ...[true, false].map((on) =>
      vscode.commands.registerCommand(`agentSession.${on ? 'showHidden' : 'hideHidden'}`, () =>
        provider.setShowHidden(on),
      ),
    ),
    vscode.commands.registerCommand('agentSession.export', (arg?: SessionArg) => exportSessions(provider, arg)),
    vscode.commands.registerCommand('agentSession.import', () => importSessions(provider)),
    ...['Claude', 'Codex'].flatMap((tool) => [
      vscode.commands.registerCommand(`agentSession.export${tool}`, (arg?: SessionArg) =>
        exportSessions(provider, arg),
      ),
      vscode.commands.registerCommand(`agentSession.import${tool}`, () => importSessions(provider)),
    ]),
    vscode.commands.registerCommand('agentSession.openRecent', () => openRecent(provider)),
    vscode.commands.registerCommand('agentSession.resumeInTerminal', async (arg?: SessionArg) => {
      const item = await provider.target(arg);
      if (item) await openSession(item, provider.cache[item.kind], true);
    }),
    ...(['continueInCodex', 'continueInClaude'] as const).map((id) =>
      vscode.commands.registerCommand(`agentSession.${id}`, async (arg?: SessionArg) => {
        const item = await provider.target(arg);
        if (item) await continueIn(item, context.globalStorageUri.fsPath).catch(report);
      }),
    ),
    vscode.commands.registerCommand('agentSession.copyResumeCommand', async (arg?: SessionArg) => {
      const item = await provider.target(arg);
      if (!item) return;
      try {
        await vscode.env.clipboard.writeText(sources[item.kind].resumeCommand(item));
      } catch (e) {
        report(e);
      }
    }),
    vscode.commands.registerCommand('agentSession.diagnostics', async () => {
      await vscode.env.clipboard.writeText(await diagnostics(provider, context.extension.packageJSON.version));
      vscode.window.showInformationMessage('Agent Session diagnostics copied to the clipboard.');
    }),
    vscode.commands.registerCommand('agentSession.revealFile', async (arg?: SessionArg) => {
      const item = await provider.target(arg);
      if (item?.file) await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(item.file));
    }),
    vscode.commands.registerCommand('agentSession.copyId', async (arg?: SessionArg) => {
      const items = await provider.resolve(arg);
      if (items.length) await vscode.env.clipboard.writeText(items.map((s) => s.id).join('\n'));
    }),
  );
}

export function deactivate(): void {
  codexClient.dispose();
}
