import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { tempHome } from '../fixtures/env';
import { load } from '../fixtures/impl';

const mock = vscode as unknown as typeof import('../fixtures/mocks/vscode');
const home = tempHome();
const m = load();
const ID = '11111111-2222-3333-4444-555555555555';

const rec = (o: unknown) => JSON.stringify(o);
const claudeLines = [
  rec({ type: 'user', message: { content: 'Fix the login bug' } }),
  rec({ type: 'user', isMeta: true, message: { content: 'meta' } }),
  rec({ type: 'user', message: { content: '<command-name>/clear</command-name>' } }),
  rec({ type: 'user', message: { content: [{ type: 'tool_result', content: 'x' }] } }),
  rec({ type: 'user', isSidechain: true, message: { content: 'side' } }),
  rec({
    type: 'assistant',
    message: {
      content: [
        { type: 'text', text: 'Done, fixed auth.ts' },
        { type: 'tool_use', name: 'Edit', input: { file_path: '/r/auth.ts' } },
        { type: 'tool_use', name: 'Write', input: { file_path: '/r/auth.ts' } },
        { type: 'tool_use', name: 'NotebookEdit', input: { notebook_path: '/r/n.ipynb' } },
        { type: 'tool_use', name: 'Edit', input: {} },
        { type: 'tool_use', name: 'Read', input: { file_path: '/r/x.ts' } },
      ],
    },
  }),
  rec({ type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'hmm' }] } }),
  rec({ type: 'assistant', message: { content: 'plain' } }),
  rec({ type: 'user', message: { content: 42 } }),
  'not json',
];

function item(extra: Record<string, unknown> = {}) {
  return { kind: 'claude', key: 'k', id: ID, label: 'Login', mtimeMs: 1, pinned: false, locked: false, ...extra };
}

describe('handoff brief', () => {
  const realCall = m.codexClient.call;
  afterEach(() => {
    m.codexClient.call = realCall;
    jest.restoreAllMocks();
  });

  it('reads prompts, replies and edited files from a Claude session', async () => {
    const file = path.join(home.root, 'c.jsonl');
    fs.writeFileSync(file, claudeLines.join('\n'));
    expect(await m.claudeBrief(file)).toEqual({
      prompts: ['Fix the login bug'],
      replies: ['Done, fixed auth.ts'],
      files: ['/r/auth.ts', '/r/n.ipynb'],
    });
  });

  it('keeps prompts that start with a tag of their own, and drops those the tools write', async () => {
    const file = path.join(home.root, 'tags.jsonl');
    const own = [
      '<button>Save</button> make this accessible',
      '<skills> list',
      '<pasted_content id="1">log</pasted_content>',
    ];
    const tools = ['<command-name>/x', '<local-command-stdout>x', '<ide_opened_file>x', '<environment_context>\nx'];
    fs.writeFileSync(file, [...own, ...tools].map((content) => rec({ type: 'user', message: { content } })).join('\n'));
    expect((await m.claudeBrief(file)).prompts).toEqual(own);
  });

  it('pages through Codex turns', async () => {
    const pages: Record<string, unknown> = {
      first: {
        data: [
          {
            items: [
              { type: 'userMessage', content: [{ type: 'text', text: 'Add tests' }] },
              { type: 'agentMessage', text: 'Added' },
              { type: 'agentMessage', text: '  ' },
              { type: 'fileChange', changes: [{ path: '/r/a.ts' }, { path: '/r/a.ts' }] },
              { type: 'fileChange' },
              { type: 'reasoning' },
            ],
          },
        ],
        nextCursor: 'c2',
      },
      c2: { data: [{}], nextCursor: null },
    };
    m.codexClient.call = jest.fn(async (_m: string, p: { cursor: string | null }) => pages[p.cursor ?? 'first']);
    expect(await m.codexBrief('t')).toEqual({ prompts: ['Add tests'], replies: ['Added'], files: ['/r/a.ts'] });
  });

  it('renders the brief and drops the oldest replies, then prompts, past 30 KB', () => {
    const small = m.renderBrief(item({ folder: '/r' }), { prompts: ['p1'], replies: ['r1'], files: [] }, 'main');
    expect(small).toContain('# Handoff: Login');
    expect(small).toContain('Folder: /r');
    expect(small).toContain('Git branch: main');
    expect(small).toContain('None recorded.');
    expect(small).not.toMatch(/\n\n\n/);
    const big = 'x'.repeat(9000);
    const text = m.renderBrief(item({ kind: 'codex' }), {
      prompts: ['first', big, big, big, big],
      replies: ['stale-reply', big, big, big, big, 'new'],
      files: ['/r/a.ts'],
    });
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(30 * 1024);
    expect(text).not.toContain('stale-reply');
    expect(text).toContain('- /r/a.ts');
    expect(text).toContain('### 1\n\nfirst');
    const huge = m.renderBrief(item(), { prompts: ['é'.repeat(20000)], replies: [], files: [] });
    expect(Buffer.byteLength(huge)).toBeLessThanOrEqual(30 * 1024);
    expect(huge).toMatch(/é\n\n\[Truncated\]\n$/);
  });

  it('keeps the first prompt, the latest prompts within the cap and the last five replies of a long session', async () => {
    const file = path.join(home.root, 'long.jsonl');
    const big = 'y'.repeat(12000);
    const user = (text: string) => rec({ type: 'user', message: { content: text } });
    const reply = (text: string) => rec({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
    const lines = [user('first'), user(big + 'a'), user(big + 'b'), user(big + 'c'), user('last')];
    for (let i = 0; i < 7; i++) lines.push(reply(`r${i}`));
    fs.writeFileSync(file, lines.join('\n'));
    const brief = await m.claudeBrief(file);
    expect(brief.prompts.map((p: string) => p.slice(-1))).toEqual(['t', 'b', 'c', 't']);
    expect(brief.replies).toEqual(['r2', 'r3', 'r4', 'r5', 'r6']);
  });
});

describe('continueIn', () => {
  afterEach(() => {
    mock.extensions.getExtension.mockReset();
    jest.restoreAllMocks();
  });

  it('refuses when the other extension is missing', async () => {
    mock.extensions.getExtension.mockReturnValue(undefined);
    await expect(m.continueIn(item(), home.root)).rejects.toThrow('The Codex extension is not installed');
  });

  it('starts a Codex chat without a folder', async () => {
    mock.extensions.getExtension.mockReturnValue({});
    mock.window.showWarningMessage.mockResolvedValue('Continue');
    const file = path.join(home.root, 'c3.jsonl');
    fs.writeFileSync(file, '');
    m.codexClient.call = jest.fn(async (method: string) =>
      method === 'thread/start'
        ? { thread: { id: 'n2' } }
        : method === 'thread/turns/list'
          ? { data: [{ status: 'completed' }] }
          : {},
    );
    await m.continueIn(item({ file }), path.join(home.root, 'storage'));
    expect((m.codexClient.call as jest.Mock).mock.calls[0][1]).toEqual({});
  });

  it('opens the Codex chat even when a status check fails', async () => {
    mock.extensions.getExtension.mockReturnValue({});
    mock.window.showWarningMessage.mockResolvedValue('Continue');
    const file = path.join(home.root, 'c4.jsonl');
    fs.writeFileSync(file, '');
    m.codexClient.call = jest.fn(async (method: string) => {
      if (method === 'thread/turns/list') throw new Error('timed out');
      return { thread: { id: 'n3' } };
    });
    await m.continueIn(item({ file }), path.join(home.root, 'storage'));
    expect(mock.commands.executeCommand.mock.calls.at(-1)[1].path).toBe('/local/n3');
  });

  it('continues in Claude Code in the folder of the session when it is not open', async () => {
    const ext = path.join(home.root, 'claude-ext');
    const bin = path.join(ext, 'resources', 'native-binary', process.platform === 'win32' ? 'claude.exe' : 'claude');
    mock.extensions.getExtension.mockReturnValue({ extensionPath: ext });
    mock.window.showWarningMessage.mockResolvedValue('Continue');
    m.codexClient.call = jest.fn(async () => ({ data: [], nextCursor: null }));
    const storage = path.join(home.root, 'storage');
    const run = (folder: string) => m.continueIn(item({ kind: 'codex', folder }), storage);
    const savedPath = process.env.PATH;
    process.env.PATH = '';
    await expect(run(home.root)).rejects.toThrow(`Open ${home.root} in VS Code and try again.`);
    process.env.PATH = savedPath;
    fs.mkdirSync(path.dirname(bin), { recursive: true });
    fs.writeFileSync(bin, '');
    mock.commands.executeCommand.mockClear();
    await run(home.root);
    expect(mock.window.createTerminal).toHaveBeenLastCalledWith({
      name: 'Claude Code',
      cwd: home.root,
      shellPath: bin,
      shellArgs: [expect.stringMatching(/^Continue the work described in .*\.md\. Read it first\.$/)],
    });
    expect(mock.commands.executeCommand).not.toHaveBeenCalled();
    await run(path.join(home.root, 'gone'));
    mock.setWorkspaceFolders([home.root]);
    await run(home.root);
    mock.setWorkspaceFolders([]);
    expect(mock.commands.executeCommand).toHaveBeenCalledTimes(2);
  });

  it('does nothing when the user cancels', async () => {
    mock.extensions.getExtension.mockReturnValue({});
    mock.window.showWarningMessage.mockResolvedValueOnce(undefined);
    const calls = mock.commands.executeCommand.mock.calls.length;
    await m.continueIn(item(), home.root);
    expect(mock.commands.executeCommand.mock.calls.length).toBe(calls);
  });

  it('writes the brief and opens the other extension with the prompt', async () => {
    const file = path.join(home.root, 'c2.jsonl');
    fs.writeFileSync(file, claudeLines.join('\n'));
    mock.extensions.getExtension.mockReturnValue({});
    mock.window.showWarningMessage.mockResolvedValue('Continue');
    let polls = 0;
    m.codexClient.call = jest.fn(async (method: string) =>
      method === 'thread/start'
        ? { thread: { id: 'new' } }
        : method === 'thread/turns/list'
          ? { data: [{ status: polls++ ? 'completed' : 'inProgress' }] }
          : {},
    );
    const storage = path.join(home.root, 'storage');
    const now = jest.spyOn(Date, 'now').mockReturnValue(1000);
    await m.continueIn(item({ file, folder: home.root }), storage);
    const brief = path.join(storage, 'handoff', `claude-${ID}-1000.md`);
    expect(fs.readFileSync(brief, 'utf8')).toContain('Fix the login bug');
    const calls = (m.codexClient.call as jest.Mock).mock.calls;
    expect(calls.map(([method]: string[]) => method)).toEqual([
      'thread/start',
      'thread/name/set',
      'turn/start',
      'thread/turns/list',
      'thread/turns/list',
    ]);
    expect(calls[0][1]).toEqual({ cwd: home.root });
    expect(calls[1][1]).toEqual({ threadId: 'new', name: '↪ Login' });
    expect(calls[2][1].input[0].text).toContain(brief);
    const uri = mock.commands.executeCommand.mock.calls.at(-1);
    expect(uri[0]).toBe('vscode.openWith');
    expect(uri[1].path).toBe('/local/new');
    expect(uri[2]).toBe('chatgpt.conversationEditor');
    m.codexClient.call = jest.fn(async () => ({ data: [], nextCursor: null }));
    await m.continueIn(item({ kind: 'codex' }), storage);
    expect(mock.commands.executeCommand).toHaveBeenLastCalledWith(
      'claude-vscode.editor.open',
      undefined,
      `Continue the work described in ${path.join(storage, 'handoff', `codex-${ID}-1000.md`)}. Read it first.`,
      undefined,
      undefined,
      undefined,
      { programmatic: 'honor-preferred-location' },
    );
    now.mockRestore();
  });

  it('warns when the Codex turn fails, is interrupted or is still running', async () => {
    const file = path.join(home.root, 'c3.jsonl');
    fs.writeFileSync(file, claudeLines.join('\n'));
    mock.extensions.getExtension.mockReturnValue({});
    mock.window.showWarningMessage.mockResolvedValue('Continue');
    const storage = path.join(home.root, 'storage');
    for (const [status, text] of [
      ['failed', 'The Codex turn failed. Ask Codex to read the brief again.'],
      ['interrupted', 'The Codex turn interrupted. Ask Codex to read the brief again.'],
    ]) {
      m.codexClient.call = jest.fn(async (method: string) =>
        method === 'thread/start'
          ? { thread: { id: 'new' } }
          : method === 'thread/turns/list'
            ? { data: [{ status }] }
            : {},
      );
      await m.continueIn(item({ file }), storage);
      expect(mock.window.showWarningMessage).toHaveBeenLastCalledWith(text);
    }
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    m.codexClient.call = jest.fn(async (method: string) =>
      method === 'thread/start'
        ? { thread: { id: 'new' } }
        : method === 'thread/turns/list'
          ? { data: [{ status: 'inProgress' }] }
          : {},
    );
    let settled = false;
    const done = m.continueIn(item({ file }), storage).finally(() => (settled = true));
    while (!settled) {
      await new Promise((resolve) => setImmediate(resolve));
      await jest.advanceTimersByTimeAsync(1000);
    }
    await done;
    jest.useRealTimers();
    expect(mock.window.showWarningMessage).toHaveBeenLastCalledWith(
      'Codex is still reading the brief. Its reply will appear in the chat.',
    );
  });
});
