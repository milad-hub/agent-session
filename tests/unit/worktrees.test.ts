import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { jsonl, tempHome, uuid } from '../fixtures/env';
import { load } from '../fixtures/impl';

const mock = vscode as unknown as typeof import('../fixtures/mocks/vscode');
const home = tempHome();
const m = load();

function git(cwd: string, ...args: string[]) {
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'ignore' });
}

describe('repoPaths', () => {
  it('adds the git worktrees of each open folder once, and caches them', () => {
    const root = fs.realpathSync.native(home.root);
    const repo = path.join(root, 'repo');
    const tree = path.join(root, 'repo-wt');
    const plain = path.join(root, 'plain');
    fs.mkdirSync(repo);
    fs.mkdirSync(plain);
    git(repo, 'init', '-q');
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'x');
    git(repo, 'worktree', 'add', '-q', tree);
    mock.setWorkspaceFolders([repo, tree, plain]);
    const paths = m.repoPaths();
    expect(paths).toHaveLength(3);
    expect(paths[2]).toBe(plain);
    fs.rmSync(tree, { recursive: true, force: true });
    expect(m.repoPaths()).toEqual(paths);
    m.forgetWorktrees();
    git(repo, 'worktree', 'prune');
    expect(m.repoPaths()).toEqual([repo, tree, plain]);
    git(repo, 'worktree', 'add', '-q', '-f', `${tree}2`);
    m.forgetWorktrees();
    expect(m.repoPaths()).toContain(`${tree}2`);
  });

  it('lists the sessions of the other worktrees', async () => {
    const root = fs.realpathSync.native(home.root);
    const repo = path.join(root, 'listed');
    const tree = path.join(root, 'listed-wt');
    fs.mkdirSync(repo);
    git(repo, 'init', '-q');
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'x');
    git(repo, 'worktree', 'add', '-q', tree);
    mock.setWorkspaceFolders([repo]);
    const file = path.join(m.projectsDir, m.encodeProject(tree), `${uuid('wt')}.jsonl`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, jsonl({ type: 'user', cwd: tree }));
    expect((await m.claude.list()).map((s: any) => s.folder)).toEqual([tree]);
    m.codexClient.call = jest.fn(async () => ({ data: [{ id: 'a', cwd: tree }], nextCursor: null }));
    expect(await m.codex.list()).toHaveLength(1);
  });
});
