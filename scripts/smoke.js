const fs = require('fs');
const Module = require('module');
const os = require('os');
const path = require('path');

const bundle = path.resolve(__dirname, '..', 'out', 'extension.js');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-session-smoke-'));
process.env.PATH = '';
process.env.CLAUDE_CONFIG_DIR = path.join(home, 'claude');
process.env.CODEX_HOME = path.join(home, 'codex');
global.fetch = async () => {
  throw new Error('network is disabled in the smoke check');
};
const noop = () => {};
const disposable = () => ({ dispose: noop });
let provider;
const registered = [];

const vscode = {
  Uri: { file: (fsPath) => ({ fsPath }), from: (parts) => parts },
  RelativePattern: class {
    constructor(base, pattern) {
      Object.assign(this, { base, pattern });
    }
  },
  ThemeColor: class {},
  MarkdownString: class {
    appendMarkdown() {
      return this;
    }
  },
  StatusBarAlignment: { Left: 1, Right: 2 },
  workspace: {
    workspaceFolders: undefined,
    getConfiguration: () => ({ get: (_key, fallback) => fallback }),
    createFileSystemWatcher: () => ({ onDidCreate: noop, onDidDelete: noop, onDidChange: noop, dispose: noop }),
    onDidChangeWorkspaceFolders: () => ({ dispose: noop }),
  },
  window: {
    createStatusBarItem: () => ({ show: noop, hide: noop, dispose: noop }),
    registerWebviewViewProvider: (id, p) => {
      provider = p;
      registered.push(id);
      return disposable();
    },
    showErrorMessage: noop,
  },
  commands: {
    registerCommand: (id) => {
      registered.push(id);
      return disposable();
    },
    executeCommand: noop,
  },
  extensions: { getExtension: (id) => (id === 'anthropic.claude-code' ? {} : undefined), onDidChange: disposable },
};

const load = Module._load;
Module._load = function (request, ...rest) {
  return request === 'vscode' ? vscode : load.call(this, request, ...rest);
};

function fail(message) {
  console.error(`Smoke check failed: ${message}`);
  process.exit(1);
}

const extension = require(bundle);
const context = {
  globalState: { get: (_key, fallback) => fallback, update: async () => {} },
  workspaceState: { get: (_key, fallback) => fallback, update: async () => {} },
  globalStorageUri: { fsPath: path.join(home, 'storage') },
  extension: { packageJSON: require('../package.json') },
  subscriptions: [],
};
extension.activate(context);
if (!provider) fail('no webview view provider was registered');
if (registered.length !== 34) fail(`expected 34 registrations, got ${registered.length}`);

const view = {
  visible: false,
  webview: { postMessage: async () => true, onDidReceiveMessage: noop },
  onDidChangeVisibility: noop,
  onDidDispose: noop,
};
provider.resolveWebviewView(view);
const html = view.webview.html;
if (/\{\{\w+\}\}/.test(html)) fail('a template placeholder was left in the panel HTML');
if (!html.includes('acquireVsCodeApi()')) fail('the panel script is missing');
if (!html.includes('.row.selected')) fail('the panel stylesheet is missing');
if (!html.includes('data-tab="claude"')) fail('the initial tab is missing');

context.subscriptions.forEach((s) => s.dispose());
extension.deactivate();
fs.rmSync(home, { recursive: true, force: true });
console.log('Smoke check passed: the bundle activates and renders the panel.');
process.exit(0);
