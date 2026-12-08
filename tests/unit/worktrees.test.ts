import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { tempHome } from '../fixtures/env';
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
  });
});
