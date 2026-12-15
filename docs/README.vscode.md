# Agent Session

All your **Claude Code** and **Codex** chat sessions in one panel, with your usage limits always in view.

![The Agent Session panel with the Claude Code and Codex tabs: account and usage limits on top, the sessions of the open repo below](https://raw.githubusercontent.com/milad-hub/agent-session/main/docs/images/panels.png)

## Features

- **One list per tool.** The sessions of the open repo, newest first, with the title on the left and when you last used it on the right. Switch to **All** to see every session, with its folder.
- **Open and start sessions.** A click opens the session in Claude Code or Codex, **New session** starts one. Without the tool's extension, the session resumes in a terminal.
- **Keep the list tidy.** Rename, pin, lock, hide, archive, export, import and delete, one session at a time or a whole selection.
- **Clean up in bulk.** Delete everything that is not locked, or everything older than a number of days. Locked sessions and sessions used in the last 10 minutes are always left alone.
- **See your limits.** Your plan, the 5-hour and weekly limits with reset countdowns, and usage credits, in the panel and as two small bars in the status bar. Claude usage stays current without typing `/usage`.
- **Hand a session over.** **Continue in Codex…** and **Continue in Claude Code…** pass a brief of the session to the other tool.
- **Find a session fast.** Search by title or folder, or press `Ctrl+Alt+Shift+O` (`Cmd+Alt+Shift+O` on macOS) for a quick pick of recent sessions.

![The status bar: an orange Claude Code bar and a blue Codex bar with the 5-hour percent, and the tooltip with both limits, reset times and pace](https://raw.githubusercontent.com/milad-hub/agent-session/main/docs/images/statusbar.png)

## Getting started

1. Install [Claude Code](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code), [Codex](https://marketplace.visualstudio.com/items?itemName=openai.chatgpt), or both. The `claude` or `codex` command line tool on PATH works too.
2. Open **Agent Session** in the Activity Bar.

With neither tool installed, the panel shows where to get them, and switches over by itself once one is installed.

![The install page: one card for Claude Code and one for Codex, each with an Install button](https://raw.githubusercontent.com/milad-hub/agent-session/main/docs/images/install.png)

## Using it

| To | Do |
|---|---|
| Open a session | Click it, or select it and press Enter. |
| Act on a session | Hover for pin, lock, rename, export and delete buttons, or right-click for the full menu. |
| Act on several | Ctrl+click or Shift+click to select, then right-click or press Delete. |
| Rename | F2, or right-click → Rename. |
| Protect a session | Lock it. Agent Session never deletes a locked session. |
| Put a session away | Right-click → Archive. The archive icon in the title bar lists archived sessions. |
| See every repo | Switch from **This repo** to **All**. **Missing folder** then shows sessions whose folder no longer exists. |
| Move a session to another machine | Right-click → Export Claude Code Session... (or Export Codex Session...), then on the other machine use the import icon in the title bar of the same tab. Each tab imports only its own tool's sessions. |
| Resume in a terminal | Right-click → Resume in terminal, or set `agentSession.openIn` to `terminal`. |

Deleting is permanent: nothing goes to the trash. Archive a session to keep it out of the list without losing it.

## The right-click menu

Right-click a session for everything you can do with it. With several sessions selected, pin, lock, export, archive and delete act on all of them.

![The right-click menu of a Claude Code session: Open, Resume in terminal, Continue in Codex…, Pin, Lock, Hide, Rename, Copy session ID, Copy resume command, Reveal session file, Export, Archive and Delete](https://raw.githubusercontent.com/milad-hub/agent-session/main/docs/images/menu.png)

| Entry | What it does |
|---|---|
| Open | Opens the session in Claude Code or Codex. |
| Resume in terminal | Runs `claude --resume <id>` or `codex resume <id>` in a terminal in the session's folder. |
| Continue in Codex… / Continue in Claude Code… | Hands the session over to the other tool (see below). Shown when that tool's extension is installed. |
| Pin, Lock, Hide | Keeps the session at the top, protects it from every delete, or keeps it out of the list without deleting it. |
| Rename… | Renames the session, the same way the tool itself does. |
| Copy session ID, Copy resume command | Puts the id, or the command that resumes the session, on the clipboard. |
| Reveal session file | Shows the session's `.jsonl` file in your file manager. |
| Export Claude Code Session… / Export Codex Session… | Copies the session file to a folder you choose, for a backup or another machine. |
| Archive, Delete… | Puts the session away, or deletes it for good after asking. |

## Continue in the other tool

Ran out of Claude usage halfway through a task, or want a second opinion? **Continue in Codex…** on a Claude Code session, or **Continue in Claude Code…** on a Codex session, hands the work over:

1. You confirm first: the brief is sent to the other tool's vendor like any prompt.
2. Agent Session writes a short brief of the session: your prompts, the last replies, the files it edited, the folder and the Git branch.
3. The other tool starts a new chat in the same folder with that brief. Codex sums up where the work stands and waits for your go-ahead; Claude Code opens with a prompt to read the brief and continue.

The original session stays as it was.

## Settings

| Setting | Default | What it does |
|---|---|---|
| `agentSession.openIn` | `editor` | Where a click opens a session: the tool's chat editor, a terminal, or ask each time. |
| `agentSession.refreshClaudeUsage` | on | Keep Claude usage current by running Claude Code's own `/usage` in the background. No model is called. |

## Privacy

Agent Session reads the session files and account details of Claude Code and Codex on your machine. It sends no network request of its own, has no telemetry, and never reads your sign-in token. Claude Code and the Codex app-server fetch your usage numbers with their own login, as they do when you check usage yourself. A handoff with **Continue in…** sends a brief of the session to the other tool only after you confirm. Details are in the [privacy section](https://github.com/milad-hub/agent-session#privacy).

## Requirements

VS Code 1.90 or later. Used daily on Windows; the tests also run on Linux. macOS is not tested yet.

## Feedback

Found a bug or have an idea? [Open an issue](https://github.com/milad-hub/agent-session/issues). See the [changelog](https://github.com/milad-hub/agent-session/blob/main/CHANGELOG.md) for what changed.
