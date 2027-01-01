# Changelog

All notable changes to Agent Session. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

The tools that test, package and publish the extension use patched versions of `glob`, `minimatch` and `jsdom`. The extension itself does not contain them.

## [1.0.3]

The tools that package and publish the extension, `vsce` and `ovsx`, are installed from a lock file with all their dependencies, without running install scripts.

The extension remembers, only on your computer, the first version that ran, so a later version can tell a new install from an update.

## [1.0.2]

Exporting a Claude Code session over an earlier export replaces it only once the new copy is complete; before, a failed copy destroyed the earlier one. Deleting a Claude Code session also removes its title, folder and last prompt from the extension's title cache, and entries of files that no longer exist are dropped. Importing a Codex session that is archived is skipped with a hint to unarchive it, instead of making a second copy. Archiving or unarchiving a Claude Code session whose file another program holds open leaves it where it was, instead of in both lists.

Continue in Claude Code starts in the session's own folder, in a terminal when that folder is not open. Briefs keep prompts that start with `<`, such as HTML, and leave out only the messages the tools write themselves; a Codex session without a name is titled with one line of at most 200 characters, so a very long first prompt no longer fills the brief. Continue in Codex opens the chat even if a status check fails. Other weekly Claude limits have their own bar, and stay visible in the collapsed card at 80 % or more. An error of one tab, scope or list no longer shows while another one loads, Show Hidden Sessions also clears the highlighted rows, and retrying a Codex error from the status bar reloads the Codex list. The archive icon appears when the first tool is installed while VS Code runs, and importing a Codex session of a git worktree of an open folder no longer says it is not listed.

The Codex card links to the usage page on chatgpt.com. Refresh, Import Sessions and the two bulk deletes carry the "Agent Session:" prefix in the Command Palette. Links in the collapsed usage card can no longer be reached with Tab, and the tool tabs tell screen readers which one is active. Switching from All to This repo no longer shows the rows of All for a moment, Refresh finds new git worktrees at once, and Claude usage refreshes again after the computer's clock was ahead.

Releases are checked and packaged in a job without the right to publish. The panel script is linted and measured by the tests, which also compare the commands with `package.json`. Both READMEs, SECURITY.md and the bug report form are brought up to date.

## [1.0.1]

Safer bulk deletes. "Shown" is now exactly the rows the panel listed when the delete started: a folder that goes missing or a session that appears meanwhile is not added, and the target is left out when the panel is closed or lists nothing. Claude Code sessions whose recorded folder is unknown are kept for every target, not only for the open folders, and the confirmation counts the sessions kept for their folder. A session used while the confirmation is open is kept however long the answer takes; before, one used right after the question opened could be deleted if the answer came more than 10 minutes later.

A Claude Code session imported from another folder is shown, opened and handed over in the folder it was imported into; before, *All* (and *This repo* when the original's folder was open too) used the original's folder, so opening it resumed the original and it could be listed under Missing folder. When the folder it was imported into is not open and the copy was never continued there, the row still shows the original's folder, and the bulk deletes keep the session. A large transcript no longer gets a folder the session moved to later when its own folder is recorded too. The title cache is rebuilt once (`claude-titles-3.json`).

## [1.0.0]

First stable release, with no changes in behavior since 0.28.3. From this version on, the setting keys, the IDs of the commands listed in the Command Palette and keyboard shortcuts, the Claude Code archive folder (`agent-session-archive` in the Claude Code config folder, `~/.claude` by default) and the stored pins, locks and hidden sessions stay compatible until the next major version.

## [0.28.3]

Releases publish from GitHub: merging a new version to main publishes it to the Marketplace and Open VSX and then tags it; `npm run release` is gone. Values read from JSON files and from the Codex app-server are typed instead of `any`, and a settings or account file that holds something other than a JSON object is treated as empty. Codex usage accepts null fields from the app-server (a null `rateLimits` no longer fails) and leaves out a limit window with no duration instead of showing it as a 0-day window. The Open VSX publisher tool is pinned to `ovsx` 1.5.0. Command titles are consistent: Title Case throughout (Resume in Terminal, Copy Session ID, Copy Resume Command, Reveal Session File, Lock (Protect from Delete)) and three dots for every title that asks for more input. The README support table records two checks done by hand on Windows: clicking a Codex session opens it in the Codex editor, and sessions open in a terminal when the tool's extension is missing. Linux is marked as tested by hand in a WSL window instead of CI tests only.

## [0.28.2]

Fixes for the remaining review findings. Claude Code import keeps the existing session and its folder until the new ones are both in place and puts them back if a step fails; import and export ask before replacing when either the file or the session's folder exists, naming both, and export no longer leaves an old folder next to a session that has none. Imports write unique temporary files created exclusively, so two at once cannot clobber each other or write through a link. Codex import checks that an existing rollout of the same id really holds that session before replacing it, indexes the rollouts once per import and writes two files of the same id to one rollout; Codex export copies only a plain rollout file, through a temporary file, and refuses the rollout's own folder. The Codex list includes threads of every model provider, not only the configured one. Deleting a Claude Code session refuses when its file was replaced since the list was loaded. The bulk deletes' "Shown" target includes only rows that were on screen, and their listings ask for active sessions even if the archive is opened meanwhile. Open Recent lists active sessions while the archive is shown and names a tool whose list failed. Terminals started by the extension set `NoDefaultCurrentDirectoryInExePath`, so `cmd.exe` does not run a same-named program from the session folder. Continue in… reads the Claude Code transcript as a stream and keeps the brief under 30 KB even when one prompt is larger.

## [0.28.1]

The GitHub README links the VS Code Marketplace and Open VSX listings with badges and an install command, and both READMEs show the screenshots at their natural size.

## [0.28.0]

The READMEs are reorganised. The Marketplace page leads with what Agent Session is for, then getting started, working with sessions, the right-click menu, the handoff, usage limits, settings, privacy and troubleshooting. The GitHub README puts using the extension first and development, layout and internals after.

Both READMEs cover the right-click menu, with a screenshot built from the menu entries in package.json, and how Continue in Codex… and Continue in Claude Code… hand a session over.

Import and export name the tool: Import Claude Code Sessions or Import Codex Sessions in the title bar, Export Claude Code Session... or Export Codex Session... in the right-click menu and on the row button, and the dialogs and messages say which tool. The Claude Code tab no longer imports a Codex rollout renamed to `<uuid>.jsonl`, and each tab points a file of the other tool to its tab.

New extension description: "All your Claude Code and Codex sessions in one panel, with your usage limits in view."

Both READMEs show the status bar bars with their usage tooltip.

The Marketplace and Open VSX page gets its own README (`docs/README.vscode.md`) with screenshots of the panel and the install page; the GitHub README keeps the full reference and shows the same panel screenshot. `npm run screenshots` renders them from the real panel with demo data.

## [0.27.0]

Fixes from a full code review. The panel no longer stays on Loading after switching tabs and hiding the sidebar, and the reset countdown shows whole seconds (30 s left reads "in 30s"). Selecting rows no longer rebuilds the list, a burst of Claude Code writes scans the project folders once, and All mode checks each folder once per refresh. The list follows added or removed workspace folders. A failed open from the panel is reported. Claude sessions recorded in another folder whose path encodes the same are left out; a session counts as empty only when no record has the type user; titles and prompts must be text, and prompts are cached clipped to 200 characters. Import reads a first record of up to 16 MB, compares locks in any letter case, and a Codex rollout whose file name does not end with its own id gets a canonical name instead of overwriting another file. Export refuses the session's own folder. The Codex app-server connection ignores non-object lines, restarts after a failed initialize, and answers requests it does not support. Continue in Codex warns when the Codex turn fails, is interrupted or is still running, and each handoff writes its own brief. The background usage refresh setting is now per user, not per workspace. Releases install from the committed lockfile and publish only commits on main; the test tools pin patched `glob` and `minimatch` versions. Project layout: the build scripts moved from `tools/` into `scripts/` (`scripts/package.js`, `scripts/make-bar-font.js`), the icons into `media/`, and the PATH lookup into `src/util/executable.ts`.

Session rows show their icon in the tool's colour (orange for Claude Code, blue for Codex, from the theme's chart colours), and the extension icon has a rounder tile.

## [0.26.0]

With neither Claude Code nor Codex installed, the panel shows an install page: one card per tool, with its logo, what it adds and an Install button that opens it in the Extensions view. Continue in Codex… and Continue in Claude Code… show only when the target tool's extension is installed. The terminal fallback runs the binary bundled with the tool's extension when the CLI is not on PATH, and says to install the CLI when there is neither; a failed New session is now reported.

## [0.25.0]

The Account and usage card can be collapsed with the chevron before its title (animated, remembered, shared by both tools): collapsed, it keeps the 5-hour limit, any limit at 80 % or more, and the usage credits once the 5-hour limit reaches 80 %. Codex usage no longer shows "Credits: null" when the account has no credit balance (for example a ChatGPT Team plan).

## [0.24.2]

Version history moved from the README to this file. The panel can run only its own row actions (pin, unpin, lock, unlock, rename, export, delete); any other command name from the webview is ignored, and the webview may load no local files.

## [0.24.1]

Filter button renamed to Missing folder. CI runs on Windows and Linux only; macOS is no longer tested.

## [0.24.0]

Right-click menu titles in sentence case (Resume in terminal, Copy session ID, Copy resume command, Reveal session file). Usage panel: the reset line of a window of a day or less (the 5-hour limit) shows only the time, without the date. New session menu item Continue in Codex… (on Claude Code rows) or Continue in Claude Code… (on Codex rows): after a confirmation that names the vendor the brief goes to, writes a Markdown handoff (prompts, last five replies, edited files, folder, git branch; at most 30 KB, oldest replies dropped first) to the extension storage and opens the other tool's VS Code extension: Claude Code gets the prompt to read it first in a new chat; Codex gets a new thread named "↪ <title>" through the app-server, whose first turn reads the brief and summarises the plan without changing anything, then the thread opens in the Codex extension. Claude Code sessions are read from their .jsonl, Codex threads through thread/turns/list. "This repository" now includes sessions started in git worktrees of the open folders (from git worktree list, cached for a minute), for both Claude Code and Codex. Session tooltip shows the prompt (Claude Code: the last prompt; Codex: the thread preview) on one line, cut at 200 characters, when it differs from the title. New command Agent Session: Show Diagnostics copies OS, VS Code, extension and tool versions, executables found, config folders, session counts and Codex app-server state to the clipboard, with the home folder shown as ~; it changes nothing. Status bar tooltip shows the pace of each limit: the share of the window already gone, and whether usage is ahead of, on or under that pace (within 5 points counts as on pace). Open Recent Session… across both tools from the Command Palette, with the keybinding Ctrl+Alt+Shift+O. Resume in Terminal, Copy Resume Command and Reveal Session File in the right-click menu; setting `agentSession.openIn` (editor, terminal or ask). Bulk deletes offer "Empty (N)": sessions with no prompt (Claude Code: no `user` record in a file small enough to read whole; Codex: a thread with no preview and no name). Hide and Unhide sessions, with a Show Hidden Sessions toggle in the title bar. "Missing folder" filter in All: only sessions of deleted or moved repositories, ready to clean up with a bulk delete of the shown rows. This repo / All switch: list every Claude Code or Codex session on the machine, with folder names, searchable by folder; sessions of closed folders resume in a terminal in their folder. When the list is searched or shows all repositories, the bulk deletes ask first whether to act on the shown sessions, this repository or all repositories, with counts. Claude Code titles are read without blocking the extension host, eight files at a time, and kept across reloads in the extension's global storage (`claude-titles.json`), so a reopened window lists sessions without reading them again. Dates and times in the list, the panel and the status bar follow the VS Code display language instead of mixing `en-GB` and `en-US`. Status bar: usage older than 15 minutes is dimmed with a history icon, a window whose reset time has passed shows "reset" instead of 0 %. Keyboard: the arrow keys scroll the selected row into view, the selected row's buttons show while the list has focus and Tab reaches them, `/` focuses the search box and Escape clears it; the selected row is marked `aria-current` for screen readers. Installing or removing the Claude Code or Codex extension updates the tabs and status bar items without a window reload. Row ages ("5m", "2h") are updated by the panel itself every second instead of the extension re-reading every session each minute. The list is not refreshed while the panel is hidden (it refreshes once when shown), and Claude Code file changes in other repositories no longer trigger a refresh. Codex refresh asks the app-server only for threads of the open folders (`thread/list` with `cwd`) instead of paging through every thread. Multi-root workspaces: each row's tooltip names its folder, and the folder name is shown before the time when several folders are open. Import checks that each file is a session of that tool, skips locked sessions, and replaces a session only once the new copy is complete; Codex import replaces the existing rollout of the same id and names other folders it belongs to; Export asks before overwriting. Claude rename: the new title shows at once, the modified time is restored only when nobody else wrote, and renaming a recently active session warns that Claude Code may undo it. The title cache holds one entry per file. Codex: the CLI bundled with the Codex extension for this platform and CPU is preferred over PATH, a `codex` on PATH must be a runnable file, and it is started without a shell except for Windows `.cmd` shims. Open and New for Claude Code follow the location chosen in Claude Code (the new look's sidebar or an editor tab) instead of always opening an editor tab and resetting that choice. Right-click menu: Copy Session ID, and groups and "..." titles like Claude Code's own session menu. Account and usage is redrawn as a card with a title and no collapse arrow, like Claude's own usage dialog, for both tools: bold email and plan, "5-hour limit" and "Weekly limit" with "Resets … · in 1h 43m", orange bars at every level, Claude Code usage credits, and the extra usage lines; the status bar bars are thinner, in the same orange, with the percent closer; a "Manage usage" link opens claude.ai or chatgpt.com. Claude Code sessions of repositories whose encoded path is longer than 200 characters are listed and can be imported into. Claude Code folders are matched with case on Linux, `\\?\UNC\` paths are read correctly, and bulk deletes skip Claude Code sessions whose recorded folder is another one or cannot be read. README sections Privacy, Support and Troubleshooting; Marketplace icon, categories and keywords. `npm run package` and `npm run deploy` build into `artifacts/` with the pinned `vsce`, replace a VSIX of the same version only once the new one is complete, and pass no checkout path through a shell. Claude usage stays current without typing `/usage`: the extension runs Claude Code's own `/usage` in the background while Claude sessions change and hourly otherwise (no model call, nothing saved, one window at a time; setting `agentSession.refreshClaudeUsage`), and Codex usage is read again 3 s after each Codex turn. A locked Claude Code row's tooltip says the lock protects only against this extension's deletes, and how long Claude Code keeps sessions (`cleanupPeriodDays`, 30 days unless set). One Claude Code session file or folder that vanishes, or whose details cannot be read, no longer turns the whole Claude tab into an error; it is left out of the list. The Codex app-server is restarted after a timeout instead of staying stuck, an old process can no longer fail or answer the new one's calls, and a write to a closed process no longer throws. Bulk deletes skip sessions modified in the last 10 minutes, say so in the confirmation, and check again right before each delete. Claude usage updates by itself in every window right after `/usage` in Claude Code (the extension watches `~/.claude.json`). Claude Code sessions can be archived too: they move to `~/.claude/agent-session-archive/`, are listed under the archive icon, and can be unarchived or deleted from there. The extension is now `milad445.agent-session` with the `agentSession.*` prefix (was `milad.claude-session-manager` / `claudeSessionManager.*`): re-pin and re-lock, uninstall the old extension, rebind keybindings. Claude usage older than an hour is shown with its age and a hint to run `/usage`, instead of an error, because Claude Code saves it only from that dialog. Delete stays permanent for both tools, and Codex rows get a separate Archive entry in the right-click menu with an Unarchive button, plus an archived list (title bar archive icon) to unarchive or delete them later; a session folder replaced while its file is being deleted is left alone, and pin storage is not written when no pin changes. Display name is now Agent Session. Actions act on exactly the rows you chose: row buttons on their own row, Open and Rename on the clicked row, keys and selections only on rows the search shows; a session locked during a delete confirmation is kept; delete confirmations name the sessions and folders. Claude usage no longer calls Anthropic with Claude Code's login token: it is read only from Claude Code's own cache in `~/.claude.json`, under the same account check Claude Code applies, so it also works with a macOS Keychain login. Usage errors are shown again instead of old numbers. Only `<uuid>.jsonl` Claude session files are listed, renamed, deleted, exported or imported, and a linked session folder is refused, so a stray file can no longer make delete remove a repository's whole session folder. The terminal fallback of Open accepts only a UUID session id. Ported to TypeScript with no change in behaviour: `src/` modules, esbuild bundle, Jest tests that first recorded 0.23.0's behaviour, ESLint and Prettier, CI on three platforms with a coverage gate.

## [0.23.0]

Usage errors are hidden whenever there are numbers to show.

## [0.22.0]

Fix for the Claude usage warning in new windows (HTTP 429 from too many requests): read Claude Code's own cached usage, share one request across windows, back off after 429; click on a failed bar retries.

## [0.21.0]

Terminal fallback for opening and creating sessions when the tool's VS Code extension is missing.

## [0.20.0]

Rounded bars from a custom icon font; seconds on the 5-hour countdown; tools that are not installed are hidden; the Codex extension's bundled CLI is used as a fallback.

## [0.19.0]

Bulk delete actions as title bar icons.

## [0.18.0]

Solid block bars, brighter colours.

## [0.17.0]

Status bar tooltip refreshed once a minute instead of every second.

## [0.16.0]

Usage bars and tooltip in the status bar.

## [0.13.0]

New session button.

## [0.12.0]

Account & Usage section.

## [0.11.0]

Renamed to Agent Sessions (display name only).

## [0.10.0]

Codex tab through `codex app-server`.

## [0.9.0]

Delete unlocked sessions older than N days.

## [0.8.0]

Rebuilt as a webview: title left, time right; hover buttons, multi-select, keys.

## [0.7.0]

Click opens the session in Claude Code.

## [0.6.0]

Lock against delete; delete all unlocked.

## [0.5.0]

Pin.

## [0.4.0]

Rename (F2).

## [0.3.0]

Search by name.

## [0.2.0]

Only the open repo's sessions; last-used date.

## [0.1.0]

Tree view of all projects with delete, export, import.
