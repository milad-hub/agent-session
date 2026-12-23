# Security Policy

## Supported versions

Fixes land on the latest released version only. There are no maintenance branches.

## Reporting a vulnerability

Report privately through GitHub, not in a public issue:

1. Go to the [Security tab](https://github.com/milad-hub/agent-session/security)
2. Choose **Report a vulnerability**

That opens a private advisory visible only to you and the maintainer. Please include the extension version, the platform, and the smallest reproduction you can manage.

Expect an acknowledgement within a week. If a report is confirmed, the fix and the advisory are published together.

## Scope

The extension reads and changes files that belong to other tools: Claude Code's session files under `~/.claude`, Codex's threads through `codex app-server`, and, for export and import, Codex's session files under `~/.codex/sessions` directly. Its mistakes can destroy a user's history, so data-loss bugs are treated as security bugs.

In scope:

- Deleting, renaming or overwriting a session the user did not select, or a locked one
- Reading or writing files outside the tools' session folders, through crafted session ids, titles or imported files
- Cross-site scripting in the panel webview, which renders session titles and folder names
- Running a different executable than the intended `codex`, or passing it attacker-controlled arguments
- Leaking credentials or session content to anywhere other than the tool they belong to

Out of scope:

- Vulnerabilities in Claude Code or Codex themselves; report those to their vendors
- Development tooling that never ships in the `.vsix`
