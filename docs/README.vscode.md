# Agent Session

All your **Claude Code** and **Codex** chat sessions in one panel, with your usage limits always in view.

<img src="https://raw.githubusercontent.com/milad-hub/agent-session/main/docs/images/panels.png" alt="The Agent Session panel with the Claude Code and Codex tabs: account and usage limits on top, the sessions of the open repo below" width="796">

## Why Agent Session

- **Every session in one place.** One tab per tool lists the sessions of the open repo, newest first. Switch to **All** to see every session on your machine, with its folder.
- **Keep the list tidy.** Rename, pin, lock, hide, archive, export, import and delete, one session at a time or a whole selection. Clean up in bulk without touching locked or recent sessions.
- **Know your limits.** Your plan, the 5-hour and weekly limits, reset countdowns and usage credits, in the panel and in the status bar. Claude usage stays current without typing `/usage`.
- **Switch tools mid-task.** **Continue in Codex...** and **Continue in Claude Code...** hand a session over to the other tool with a brief of the work so far.
- **Private by design.** No telemetry and no network requests of its own. Your sign-in tokens are never read.

## Getting started

1. Install [Claude Code](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code), [Codex](https://marketplace.visualstudio.com/items?itemName=openai.chatgpt), or both. The `claude` or `codex` command line tool on PATH works too.
2. Open **Agent Session** in the Activity Bar.
3. Click a session to open it, or **New session** to start one.

With neither tool installed, the panel shows where to get them, and switches over by itself once one is installed.

<img src="https://raw.githubusercontent.com/milad-hub/agent-session/main/docs/images/install.png" alt="The install page: one card for Claude Code and one for Codex, each with an Install button" width="500">

## Working with sessions

| To | Do |
|---|---|
| Open a session | Click it, or select it and press Enter. Without the tool's extension, it resumes in a terminal. |
| Find a session | Type in the search box (it matches titles, and folders in **All**), or press `Ctrl+Alt+Shift+O` (`Cmd+Alt+Shift+O` on macOS) for a quick pick of recent sessions. |
| See every repo | Switch from **This repo** to **All**. **Missing folder** then shows sessions whose folder no longer exists. |
| Act on one session | Hover for the pin, lock, rename, export and delete buttons, or right-click for the full menu. |
| Act on several | Ctrl+click or Shift+click to select, then right-click, or press Delete. |
| Rename | F2, or right-click → Rename. |
| Protect a session | Lock it. Agent Session never deletes a locked session. |
| Put a session away | Right-click → Archive. The archive icon in the title bar lists archived sessions. |
| Clean up | The title bar icons delete every unlocked session, or every one older than a number of days. Locked sessions and sessions used in the last 10 minutes are always left out. |
| Move a session to another machine | Right-click → Export Claude Code Session... (or Export Codex Session...), then use the import icon in the title bar of the same tab on the other machine. Each tab imports only its own tool's sessions. |

Deleting is permanent: nothing goes to the trash. Archive a session to keep it out of the list without losing it.

### The right-click menu

<img src="https://raw.githubusercontent.com/milad-hub/agent-session/main/docs/images/menu.png" alt="The right-click menu of a Claude Code session: Open, Resume in Terminal, Continue in Codex..., Pin, Lock, Hide, Rename, Copy Session ID, Copy Resume Command, Reveal Session File, Export, Archive and Delete" width="410">

| Entry | What it does |
|---|---|
| Open | Opens the session in Claude Code or Codex. |
| Resume in Terminal | Runs `claude --resume <id>` or `codex resume <id>` in a terminal in the session's folder. |
| Continue in Codex... / Continue in Claude Code... | Hands the session over to the other tool. Shown when that tool's extension is installed. |
| Pin, Lock, Hide | Keeps the session at the top, protects it from every delete of Agent Session (Claude Code itself still removes sessions not used for 30 days, unless you change that; archive one to keep it), or keeps it out of the list without deleting it. |
| Rename... | Renames the session, the same way the tool itself does. |
| Copy Session ID, Copy Resume Command | Puts the id, or the command that resumes the session, on the clipboard. |
| Reveal Session File | Shows the session's `.jsonl` file in your file manager. |
| Export Claude Code Session... / Export Codex Session... | Copies the session file to a folder you choose, for a backup or another machine. |
| Archive, Delete... | Puts the session away, or deletes it for good after asking. |

With several sessions selected, pin, lock, hide, export, archive, unarchive and delete act on all of them.

## Continue in the other tool

Ran out of Claude usage halfway through a task, or want a second opinion? **Continue in Codex...** on a Claude Code session, or **Continue in Claude Code...** on a Codex session, hands the work over:

1. You confirm first, because the brief is sent to the other tool's vendor like any prompt.
2. Agent Session writes a short brief of the session: your prompts, the last replies, the files it edited, the folder and the Git branch.
3. The other tool starts a new chat in the same folder with that brief. Codex sums up where the work stands and waits for your go-ahead; Claude Code opens with a prompt to read the brief and continue.

The original session stays as it was.

## Usage limits

The **Account and usage** card at the top of each tab shows your email and plan, the 5-hour and weekly limits with their reset times and a live countdown, and, for Claude, your usage credits. A percent takes the colour of its bar from 80 % and turns red at 100 %. The chevron collapses the card to the 5-hour limit and anything close to its limit.

The status bar shows the same numbers at a glance: an orange bar for Claude Code and a blue one for Codex. Hover for every limit, when it resets and whether you are ahead of pace; click to open that tool's tab.

<img src="https://raw.githubusercontent.com/milad-hub/agent-session/main/docs/images/statusbar.png" alt="The status bar: an orange Claude Code bar and a blue Codex bar with the 5-hour percent, and the tooltip with both limits, reset times and pace" width="670">

Claude Code only saves new usage numbers when you run `/usage`, so Agent Session runs Claude Code's own `/usage` in the background while you work. No model is called and nothing is saved as a session. Turn it off with `agentSession.refreshClaudeUsage`.

## Settings

| Setting | Default | What it does |
|---|---|---|
| `agentSession.openIn` | `editor` | Where a click opens a session: the tool's chat editor, a terminal, or ask each time. |
| `agentSession.refreshClaudeUsage` | on | Keep Claude usage current by running Claude Code's own `/usage` in the background. |

## Privacy

Agent Session reads the session files and account details of Claude Code and Codex on your machine. It sends no network request of its own, has no telemetry, and never reads your sign-in token. Claude Code and the Codex app-server fetch your usage numbers with their own login, as they do when you check usage yourself. **Continue in...** sends a brief of the session to the other tool only after you confirm. Details are in the [privacy section](https://github.com/milad-hub/agent-session#privacy).

## Troubleshooting

| Symptom | What to do |
|---|---|
| A tab is missing | The tool is not detected. Install its VS Code extension, or put `claude` or `codex` on PATH and reload the window. |
| A session of this repo is not listed | **This repo** shows only sessions of the open folders and their git worktrees. Click **Refresh**, or switch to **All**. |
| Claude usage says "Run /usage in Claude Code" | Sign in to Claude Code with a Claude account, then click the status bar item. API-key, Bedrock and Vertex logins have no usage numbers. |
| Codex usage shows a warning | Click the status bar item to restart Codex and ask again. Check that `codex login` works in a terminal. |
| Something else | Run **Agent Session: Show Diagnostics** from the Command Palette and paste the result into a [bug report](https://github.com/milad-hub/agent-session/issues). |

## Requirements

VS Code 1.90 or later. Used daily on Windows; the tests also run on Linux. macOS is not tested yet. Also on [Open VSX](https://open-vsx.org/extension/milad445/agent-session) for VSCodium, Cursor and other VS Code based editors.

## Feedback

Found a bug or have an idea? [Open an issue](https://github.com/milad-hub/agent-session/issues). See the [changelog](https://github.com/milad-hub/agent-session/blob/main/CHANGELOG.md) for what changed.
