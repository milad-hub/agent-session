const fs = require('fs');
const path = require('path');
const { execFileSync, execSync } = require('child_process');
const { VSCE, withMarketplaceReadme } = require('./release');

const root = path.join(__dirname, '..');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Unexpected version in package.json: ${version}`);
if (!process.env.npm_execpath) throw new Error('Run this through npm run package or npm run deploy.');
const vsix = path.join('artifacts', `agent-session-${version}.vsix`);
const partial = `${vsix}.partial`;

fs.mkdirSync(path.join(root, 'artifacts'), { recursive: true });
try {
  withMarketplaceReadme(() =>
    execFileSync(process.execPath, [process.env.npm_execpath, 'exec', '--yes', '--', VSCE, 'package', '-o', partial], {
      cwd: root,
      stdio: 'inherit',
    }),
  );
  fs.renameSync(path.join(root, partial), path.join(root, vsix));
} finally {
  fs.rmSync(path.join(root, partial), { force: true });
}
if (process.argv.includes('--install'))
  execSync(`code --install-extension "${vsix}" --force`, { cwd: root, stdio: 'inherit' });
