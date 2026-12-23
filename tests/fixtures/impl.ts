import * as path from 'path';
import * as vscode from 'vscode';

function insideTestHome(file: string, root: string | undefined): void {
  const rel = root && path.relative(path.resolve(root), path.resolve(file));
  if (rel && (rel.startsWith('..') || path.isAbsolute(rel))) {
    throw new Error(`${file} is outside the test home ${root}; refusing to touch real sessions`);
  }
}

export function load(): any {
  let loaded: any;
  jest.isolateModules(() => {
    jest.doMock('vscode', () => vscode);
    const src = (file: string) => jest.requireActual(`../../src/${file}`);
    const paths = src('util/paths');
    [paths.claudeDir, paths.claudeAccountFile, paths.projectsDir, paths.claudeArchiveDir].forEach((p: string) =>
      insideTestHome(p, process.env.CLAUDE_CONFIG_DIR),
    );
    insideTestHome(paths.codexSessionsDir, process.env.CODEX_HOME);
    const files = src('util/files');
    const time = src('util/time');
    const ui = src('util/ui');
    const titles = src('sources/claude/titles');
    const client = src('sources/codex/client');
    const executable = src('sources/codex/executable');
    const commands = src('view/commands');
    const diag = src('view/diagnostics');
    const handoff = src('view/handoff');
    const statusBar = src('statusBar/usage');
    const usageRefresh = src('sources/claude/usageRefresh');
    const extension = src('extension');
    loaded = {
      claudeDir: paths.claudeDir,
      claudeAccountFile: paths.claudeAccountFile,
      projectsDir: paths.projectsDir,
      claudeArchiveDir: paths.claudeArchiveDir,
      codexSessionsDir: paths.codexSessionsDir,
      encodeProject: paths.encodeProject,
      normalizePath: paths.normalizePath,
      repoPaths: paths.repoPaths,
      forgetWorktrees: paths.forgetWorktrees,
      foldCase: paths.foldCase,
      unverifiedFolder: src('sources/claude').unverifiedFolder,
      readChunk: files.readChunk,
      firstLine: files.firstLine,
      lastRecord: titles.lastRecord,
      claudeTitle: titles.claudeTitle,
      forgetTitle: titles.forgetTitle,
      useTitleStore: titles.useTitleStore,
      saveTitles: titles.saveTitles,
      relativeTime: time.relativeTime,
      formatDate: time.formatDate,
      clock: time.clock,
      windowLabel: src('sources/limits').windowLabel,
      safeId: ui.safeId,
      claude: src('sources/claude').claude,
      refreshClaudeUsage: usageRefresh.refreshClaudeUsage,
      claudeWait: usageRefresh.claudeWait,
      stopClaudeUsage: usageRefresh.stopClaudeUsage,
      codex: src('sources/codex').codex,
      codexClient: client.codexClient,
      CodexClient: client.CodexClient,
      codexDayDir: src('sources/codex').codexDayDir,
      onPath: src('util/executable').onPath,
      bundledCodex: executable.bundledCodex,
      codexExecutable: executable.codexExecutable,
      installedKinds: src('sources').installedKinds,
      SessionsView: src('view/sessionsView').SessionsView,
      openSession: commands.openSession,
      openRecent: commands.openRecent,
      removeSessions: commands.removeSessions,
      archiveSessions: commands.archiveSessions,
      unarchiveSessions: commands.unarchiveSessions,
      deleteSessions: commands.deleteSessions,
      deleteAllUnlocked: commands.deleteAllUnlocked,
      deleteOlderThan: commands.deleteOlderThan,
      renameSession: commands.renameSession,
      exportSessions: commands.exportSessions,
      importSessions: commands.importSessions,
      html: src('webview/html').html,
      meter: statusBar.meter,
      usageTooltip: statusBar.usageTooltip,
      pace: statusBar.pace,
      diagnostics: diag.diagnostics,
      claudeBrief: handoff.claudeBrief,
      codexBrief: handoff.codexBrief,
      renderBrief: handoff.renderBrief,
      continueIn: handoff.continueIn,
      usageStatusBar: statusBar.usageStatusBar,
      activate: extension.activate,
      deactivate: extension.deactivate,
    };
  });
  return loaded;
}
