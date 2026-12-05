import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

const NAMES = [
  'claudeDir',
  'claudeAccountFile',
  'projectsDir',
  'codexSessionsDir',
  'encodeProject',
  'normalizePath',
  'readChunk',
  'lastRecord',
  'claudeTitle',
  'relativeTime',
  'formatDate',
  'windowLabel',
  'safeId',
  'fetchClaudeUsage',
  'claude',
  'codex',
  'codexClient',
  'CodexClient',
  'codexDayDir',
  'onPath',
  'bundledCodex',
  'installedKinds',
  'SessionsView',
  'removeSessions',
  'deleteSessions',
  'deleteAllUnlocked',
  'deleteOlderThan',
  'renameSession',
  'exportSessions',
  'importSessions',
  'html',
  'meter',
  'clock',
  'usageTooltip',
  'usageStatusBar',
  'activate',
];

export function load(): any {
  const file = path.join(__dirname, '..', '..', 'extension.js');
  const source = fs.readFileSync(file, 'utf8');
  const wrapped = `${source}\nmodule.exports.__internals = { ${NAMES.join(', ')}, setSharedUsageFile: v => { sharedUsageFile = v; } };`;
  const mod = { exports: {} as any };
  const localRequire = (id: string) => (id === 'vscode' ? vscode : jest.requireActual(id));
  new Function('require', 'module', 'exports', '__filename', '__dirname', wrapped)(
    localRequire,
    mod,
    mod.exports,
    file,
    path.dirname(file),
  );
  return { ...mod.exports.__internals, deactivate: mod.exports.deactivate };
}
