const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const artifactsDir = path.join(rootDir, 'artifacts');
const npmCli = process.env.npm_execpath;
const inCi = process.env.CI === 'true';
const toolsDir = path.join(__dirname, 'publish-tools');
const TOOLS = { vsce: '@vscode/vsce/vsce', ovsx: 'ovsx/bin/ovsx' };
const PUBLISHER = 'milad445';
const EXTENSION = 'agent-session';
const { name, publisher, version } = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const tag = `v${version}`;

function fail(message) {
  console.error(`ERROR: ${message}`);
  process.exit(1);
}

function node(args) {
  execFileSync(process.execPath, args, { cwd: rootDir, stdio: 'inherit' });
}

function npm(args) {
  node([npmCli, ...args]);
}

function tool(command, args) {
  if (!npmCli) {
    fail('run this through npm.');
  }
  const lock = fs.readFileSync(path.join(toolsDir, 'package-lock.json'), 'utf8');
  const stamp = path.join(toolsDir, 'node_modules', '.installed-lock');
  if (!fs.existsSync(stamp) || fs.readFileSync(stamp, 'utf8') !== lock) {
    npm(['ci', '--prefix', toolsDir, '--ignore-scripts', '--no-audit', '--no-fund']);
    fs.writeFileSync(stamp, lock);
  }
  node([path.join(toolsDir, 'node_modules', TOOLS[command]), ...args]);
}

function git(args) {
  return execFileSync('git', args, { cwd: rootDir, encoding: 'utf8' }).trim();
}

function step(title) {
  console.log(`\n== ${title}`);
}

function checkIdentity() {
  if (publisher !== PUBLISHER || name !== EXTENSION) {
    fail(`package.json is ${publisher}.${name}; releases are only made as ${PUBLISHER}.${EXTENSION}.`);
  }
}

function checkRepository() {
  if (!npmCli) {
    fail('run this through npm (npm run publish-extension).');
  }
  if (inCi) {
    const ref = process.env.GITHUB_REF_NAME;
    if (ref !== 'main') {
      fail(`releases run only on main, not on ${ref}.`);
    }
    git(['fetch', '--quiet', 'origin', 'main']);
    try {
      git(['merge-base', '--is-ancestor', 'HEAD', 'origin/main']);
    } catch {
      fail(`${tag} is not on main. Release only commits that are on main.`);
    }
    checkIdentity();
    return;
  }
  if (git(['status', '--porcelain'])) {
    fail('the working tree has uncommitted changes. Commit or stash them first.');
  }
  git(['fetch', '--quiet', 'origin', 'main']);
  if (git(['rev-parse', 'HEAD']) !== git(['rev-parse', 'origin/main'])) {
    fail('HEAD is not origin/main. Release from an up-to-date main.');
  }
  checkIdentity();
  checkTag();
}

function localTag() {
  try {
    return git(['rev-parse', '--verify', '--quiet', `${tag}^{commit}`]);
  } catch {
    return '';
  }
}

function checkTag() {
  const head = git(['rev-parse', 'HEAD']);
  const remote = git(['ls-remote', '--tags', 'origin', `refs/tags/${tag}^{}`]).split(/\s+/)[0];
  if (remote && remote !== head) {
    fail(`${tag} on origin points at ${remote.slice(0, 7)}, not HEAD ${head.slice(0, 7)}. Bump the version.`);
  }
  const local = localTag();
  if (local && local !== head) {
    fail(`${tag} already exists locally at ${local.slice(0, 7)}, not HEAD ${head.slice(0, 7)}. Bump the version.`);
  }
}

function prepare() {
  checkRepository();
  step(`Releasing ${publisher}.${name} ${version}`);
  step('Install');
  npm(['ci', '--no-audit', '--no-fund']);
  step('Checks');
  npm(['run', 'typecheck']);
  npm(['run', 'lint']);
  npm(['run', 'coverage']);
  step('Package');
  fs.rmSync(artifactsDir, { recursive: true, force: true });
  fs.mkdirSync(artifactsDir, { recursive: true });
  withMarketplaceReadme(() => tool('vsce', ['package', '--out', artifactsDir]));
  node([path.join(__dirname, 'smoke.js')]);
  return { vsix: artifact('.vsix') };
}

function withMarketplaceReadme(run) {
  const swap = path.join(__dirname, 'pre-package.js');
  node([swap, 'pre', 'docs/README.vscode.md']);
  try {
    run();
  } finally {
    node([swap, 'post']);
  }
}

function artifact(extension) {
  const file = fs.readdirSync(artifactsDir).find((entry) => entry.endsWith(extension));
  if (!file) {
    fail(`no ${extension} was produced in ${artifactsDir}.`);
  }
  return path.join(artifactsDir, file);
}

function built() {
  checkIdentity();
  const vsix = path.join(artifactsDir, `${name}-${version}.vsix`);
  if (!fs.existsSync(vsix)) {
    fail(`${vsix} does not exist. Run the build step first.`);
  }
  return { vsix };
}

function tagRelease() {
  if (inCi) {
    return;
  }
  step(`Tag ${tag}`);
  if (git(['ls-remote', '--tags', 'origin', `refs/tags/${tag}`])) {
    console.log(`${tag} is already on origin.`);
    return;
  }
  if (!localTag()) {
    git(['tag', '-a', tag, '-m', `${name} ${version}`]);
  }
  git(['push', 'origin', tag]);
  console.log(`Pushed ${tag}. The Release workflow skips this version from now on.`);
}

module.exports = { fail, tool, step, prepare, built, tagRelease, withMarketplaceReadme, name, version, inCi };
