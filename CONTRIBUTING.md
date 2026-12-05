# Contributing

## Getting set up

Node 22 or newer (the pinned `@vscode/vsce` and `ovsx` need it), VS Code 1.90 or newer, and the `code` command on PATH.

```bash
git clone https://github.com/milad-hub/agent-session.git
cd agent-session
npm install
```

All extension code is in `extension.js`: plain CommonJS, no build step, no runtime dependencies. Open the folder in VS Code and press **F5** to start an Extension Development Host with the code from this folder. Disable the installed copy while debugging; both register the same IDs.

## The commands that matter

```bash
npm run package   # build the .vsix
npm run deploy    # build the .vsix and install it into VS Code
npm run font      # rebuild media/bar.woff and the icon list in package.json
```

## Rules that are easy to break

- **Extension ID and command IDs.** `name`, `publisher` and the `claudeSessionManager.*` IDs are tied to the pins and locks users have saved: VS Code keys that state by extension ID. They change only together with the planned migration that carries pins and locks over. Never rename them on their own.
- **README.md is the specification.** Every change updates its feature table, the data-format sections it touches, and the version history.
- **No comments in code.** Names carry the meaning.
- **No runtime dependencies.** Development tools only.

## Releasing

Raise `version` in `package.json`, merge to `main`, pull, then from a clean, up-to-date `main`:

```bash
npm run release
```

It refuses a dirty tree or a HEAD that is not `origin/main`, claims the `vX.Y.Z` tag on HEAD, runs the checks, packages, and pushes the tag. The tag starts `.github/workflows/release.yml`, which publishes the VSIX to the VS Code Marketplace and Open VSX through trusted publishing; no token is stored in GitHub. A version already on a registry is skipped, so a rerun from the same commit is safe. Both scripts must be started through npm.

`npm run publish-extension` with `VSCE_PAT` and `OVSX_PAT` set publishes from your machine instead.

## What CI requires

Every pull request runs on Ubuntu, macOS and Windows: a syntax check of every script and a full `vsce package`. All of it must be green before a branch can merge.

## Pull requests

Branch from `main`. `main` is protected: no direct pushes, no force pushes, and the checks must pass.

Keep the diff scoped to the change you describe. Use conventional commit prefixes (`feat:`, `fix:`, `ci:`, `docs:`, `chore:`).

## Reporting bugs

Use the bug report form: it asks for the versions and platform that matter. For anything security-related, follow [SECURITY.md](SECURITY.md) instead of opening an issue.
