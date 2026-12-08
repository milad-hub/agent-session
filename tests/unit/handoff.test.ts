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

  it('reads prompts, replies and edited files from a Claude session', () => {
    const file = path.join(home.root, 'c.jsonl');
    fs.writeFileSync(file, claudeLines.join('\n'));
    expect(m.claudeBrief(file)).toEqual({
      prompts: ['Fix the login bug'],
      replies: ['Done, fixed auth.ts'],
      files: ['/r/auth.ts', '/r/n.ipynb'],
    });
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
  });
});

describe('continueIn', () => {
  afterEach(() => jest.restoreAllMocks());

  it('refuses when the other tool is missing', async () => {
    jest.spyOn(m.codex, 'installed').mockReturnValue(false);
    await expect(m.continueIn(item(), home.root)).rejects.toThrow('is not installed');
  });

  it('does nothing when the user cancels', async () => {
    jest.spyOn(m.codex, 'installed').mockReturnValue(true);
    mock.window.showWarningMessage.mockResolvedValueOnce(undefined);
    const terminals = mock.window.createTerminal.mock.calls.length;
    await m.continueIn(item(), home.root);
    expect(mock.window.createTerminal.mock.calls.length).toBe(terminals);
  });

  it('writes the brief and starts the other tool in the session folder', async () => {
    const file = path.join(home.root, 'c2.jsonl');
    fs.writeFileSync(file, claudeLines.join('\n'));
    jest.spyOn(m.codex, 'installed').mockReturnValue(true);
    jest.spyOn(m.claude, 'installed').mockReturnValue(true);
    mock.window.showWarningMessage.mockResolvedValue('Continue');
    await m.continueIn(item({ file, folder: home.root }), path.join(home.root, 'storage'));
    const brief = path.join(home.root, 'storage', 'handoff', `claude-${ID}.md`);
    expect(fs.readFileSync(brief, 'utf8')).toContain('Fix the login bug');
    expect(mock.window.createTerminal).toHaveBeenLastCalledWith({ name: 'Codex', cwd: home.root });
    m.codexClient.call = jest.fn(async () => ({ data: [], nextCursor: null }));
    await m.continueIn(item({ kind: 'codex' }), path.join(home.root, 'storage'));
    expect(mock.window.createTerminal).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Claude Code' }));
  });
});
