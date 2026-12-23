# Contributing

## Getting set up

Node 22 (22.13 or newer) or Node 24 and newer (the pinned `@vscode/vsce`, `ovsx` and ESLint need it), VS Code 1.90 or newer, and the `code` command on PATH.

```bash
git clone https://github.com/milad-hub/agent-session.git
cd agent-session
npm install
```

The source is TypeScript in `src/`; esbuild bundles it into `out/extension.js`. The extension has no runtime dependencies. Open the folder in VS Code and press **F5**: it bundles, then starts an Extension Development Host with the code from this folder. Disable the installed copy while debugging; both register the same IDs.

## The commands that matter

```bash
npm test            # Jest
npm run coverage    # Jest with the coverage gate
npm run typecheck   # tsc --noEmit
npm run lint        # ESLint and Prettier
npm run package     # build artifacts/agent-session-<version>.vsix
npm run deploy      # build the .vsix and install it into VS Code
npm run font        # rebuild media/bar.woff and the icon list in package.json
```

Tests run against a mock of the VS Code API (`tests/fixtures/mocks/vscode.ts`) and, for the Codex client, a fake `codex app-server` (`tests/fixtures/fake-codex.js`). They never touch your real `~/.claude` or `~/.codex`.

## Rules that are easy to break

- **Extension ID and command IDs.** `name` and `publisher` form the extension ID, and VS Code keys the pins and locks users have saved by it, so changing either drops that state: never rename them without a migration. The `agentSession.*` command IDs only affect keybindings, but renaming them breaks those too.
- **README.md is the specification.** Every change updates its feature table and the data-format sections it touches, and CHANGELOG.md gets a line under Unreleased.
- **No comments in code.** Names carry the meaning.
- **No runtime dependencies.** Development tools only.

## Releasing

Raise `version` in `package.json` (and `package-lock.json`, with `npm version X.Y.Z --no-git-tag-version`), move the CHANGELOG's Unreleased notes under the new version, and merge that pull request. Merging is the release: `.github/workflows/release.yml` runs on every push to `main` that changes `package.json`. When no `vX.Y.Z` tag exists yet for that version, one job runs the checks and packages the VSIX, and a second one, the only job with the right to publish, installs no project dependencies and publishes that file to the VS Code Marketplace and Open VSX through trusted publishing (no token is stored in GitHub) and then tags the commit `vX.Y.Z`. A version already on a registry is skipped, so a failed release can be repeated: use **Re-run failed jobs** on the original run, which publishes the same commit. Do not start a new run (Run workflow) on a `main` that has moved on, or the store that failed gets newer code under the same version; once the tag exists the workflow does nothing. Do not raise the version in a pull request you are not ready to publish.

`npm run publish-extension` with `VSCE_PAT` and `OVSX_PAT` set publishes from your machine instead; it refuses a dirty tree or a HEAD that is not `origin/main`, and pushes the tag, so CI then skips that version.

## What CI requires

Every pull request runs on Ubuntu and Windows: typecheck, lint, tests, a full `vsce package` and a smoke check of the built bundle. A separate job enforces the coverage thresholds in `config/jest.config.js`, and dependency review checks new dependencies. All of it must be green before a branch can merge. Coverage thresholds are a ratchet: raise them when coverage rises, never lower them.

## Pull requests

Branch from `main`. `main` is protected: no direct pushes, no force pushes, and the checks must pass.

Keep the diff scoped to the change you describe. Use conventional commit prefixes (`feat:`, `fix:`, `ci:`, `docs:`, `chore:`).

## Reporting bugs

Use the bug report form: it asks for the versions and platform that matter. For anything security-related, follow [SECURITY.md](SECURITY.md) instead of opening an issue.
