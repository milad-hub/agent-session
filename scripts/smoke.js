const Module = require('module');
const os = require('os');
const path = require('path');

const bundle = path.resolve(__dirname, '..', 'out', 'extension.js');
process.env.PATH = '';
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
  MarkdownString: class {
    appendMarkdown() {
      return this;
    }
  },
  StatusBarAlignment: { Left: 1, Right: 2 },
  workspace: {
    workspaceFolders: undefined,
    createFileSystemWatcher: () => ({ onDidCreate: noop, onDidDelete: noop, onDidChange: noop, dispose: noop }),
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
  extensions: { getExtension: (id) => (id === 'anthropic.claude-code' ? {} : undefined) },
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
  globalStorageUri: { fsPath: path.join(os.tmpdir(), 'agent-session-smoke') },
  subscriptions: [],
};
extension.activate(context);
if (!provider) fail('no webview view provider was registered');
if (registered.length !== 14) fail(`expected 14 registrations, got ${registered.length}`);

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
console.log('Smoke check passed: the bundle activates and renders the panel.');
process.exit(0);
