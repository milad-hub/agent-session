const fs = require('fs');
const path = require('path');
const { execFileSync, execSync } = require('child_process');
const { VSCE } = require('../scripts/release');

const root = path.join(__dirname, '..');
const artifacts = path.join(root, 'artifacts');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const name = `agent-session-${version}.vsix`;
const vsix = path.join(artifacts, name);

fs.mkdirSync(artifacts, { recursive: true });
if (!process.env.npm_execpath) throw new Error('Run this through npm run package or npm run deploy.');
execFileSync(process.execPath, [process.env.npm_execpath, 'exec', '--yes', '--', VSCE, 'package', '-o', vsix], {
  cwd: root,
  stdio: 'inherit',
});
for (const f of fs.readdirSync(artifacts)) if (f.endsWith('.vsix') && f !== name) fs.rmSync(path.join(artifacts, f));
if (process.argv.includes('--install'))
  execSync(`code --install-extension "${vsix}" --force`, { cwd: root, stdio: 'inherit' });
