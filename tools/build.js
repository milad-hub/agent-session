const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const vsix = `agent-sessions-${version}.vsix`;
const win = process.platform === 'win32';
const run = (cmd, args) => execFileSync(win ? `${cmd}.cmd` : cmd, args, { cwd: root, stdio: 'inherit', shell: win });

for (const f of fs.readdirSync(root)) if (f.endsWith('.vsix')) fs.rmSync(path.join(root, f));
run('npx', ['--yes', '@vscode/vsce', 'package', '--skip-license', '--allow-missing-repository', '-o', vsix]);
if (process.argv.includes('--install')) run('code', ['--install-extension', vsix, '--force']);
