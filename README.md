# Agent Session

[![VS Code Marketplace](https://img.shields.io/badge/VS%20Code%20Marketplace-milad445.agent--session-007ACC)](https://marketplace.visualstudio.com/items?itemName=milad445.agent-session) [![Open VSX](https://img.shields.io/open-vsx/v/milad445/agent-session?label=open%20vsx)](https://open-vsx.org/extension/milad445/agent-session) [![Open VSX downloads](https://img.shields.io/open-vsx/dt/milad445/agent-session?label=downloads)](https://open-vsx.org/extension/milad445/agent-session) [![CI](https://img.shields.io/github/actions/workflow/status/milad-hub/agent-session/ci.yml?branch=main&label=CI)](https://github.com/milad-hub/agent-session/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/github/license/milad-hub/agent-session)](LICENSE)

A VS Code extension that brings the chat sessions of **Claude Code** and **Codex** into one panel, and keeps their usage limits in view.

<img src="docs/images/panels.png" alt="The panel with the Claude Code and Codex tabs: account and usage limits on top, the sessions of the open repo below" width="796">

- **Sessions:** lists the sessions of the open repo, or of every repo, newest first. Opens, starts, renames, pins, locks, hides, archives, exports, imports and deletes them, one at a time or in bulk.
- **Usage:** shows the 5-hour and weekly limits, reset countdowns and credits in the panel and as two bars in the status bar, kept current without typing `/usage`.
- **Handoff:** Continue in Codex... and Continue in Claude Code... pass a session's work to the other tool.
- **Private:** no telemetry, no network requests of its own, no sign-in tokens read.

Install it from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=milad445.agent-session) or [Open VSX](https://open-vsx.org/extension/milad445/agent-session) (VSCodium, Cursor and other VS Code based editors), or run `code --install-extension milad445.agent-session`.

The Marketplace and Open VSX page is [docs/README.vscode.md](docs/README.vscode.md), a short user guide. This README is the full reference: how each feature behaves, the data formats of Claude Code and Codex it relies on, and how to build and release it.

---

## Using it

The panel is in the Activity Bar as **Agent Session**.

| Part | What it does |
|---|---|
| Tabs | **Claude Code** and **Codex**. Hidden when only one tool is installed. The chosen tab is remembered. |
| New session | Starts a new session of the selected tool. |
| Row | Click opens the session. The tooltip shows the full title, the last prompt, when it was last used, the file size, the id and the folder. Hover shows pin, lock, rename, export and delete buttons; a button acts on its own row only, even when several rows are selected. Locked rows show a lock icon and have no delete button. |
| Search | Filters by session name as you type; in *All* it matches folder names too. |
| This repo / All | A switch above the search box. *This repo* lists the sessions of the open folders; *All* lists every session of the tool, each with its folder name (Claude Code: the `cwd` recorded in the session, if it is the folder the session is stored under; otherwise, as for a session imported from another folder, the open folder it is stored under, or the recorded `cwd` when that folder is not open; Codex: the thread's `cwd`), and the search box matches folder names too. The choice is kept per window; an empty window starts in *All*. A session of a folder that is not open is resumed in a terminal in that folder. In *All*, **Missing folder** shows only sessions whose recorded folder no longer exists, and the bulk deletes' "Shown" target then means exactly those. "Shown" only ever includes rows that were in the panel's list when the bulk delete started (scrolled out of sight or not), so a session that appears while the list is reloaded or while you choose the age is not swept in. When the panel is closed or lists nothing, "Shown" is not offered. |
| Open Recent Session... | Command Palette (`Agent Session: Open Recent Session...`) or `Ctrl+Alt+Shift+O` (`Cmd+Alt+Shift+O` on macOS): one Quick Pick of the active sessions of every installed tool in the current scope (also while the archive is shown), newest first, with the tool and age, and the folder in *All* or with several folders open; the pick opens like a click. A tool whose list fails is named in a warning. |
| Keys | Ctrl/Shift + click selects several. Arrows move, Enter opens, Delete deletes the selection, F2 renames (not in the archived list), `/` focuses the search box and Escape clears it. Rows hidden by the search leave the selection, and the keys act only on a selected row you can see. |
| Right-click menu | Grouped like Claude Code's own session menu: Open, Resume in Terminal, Continue in Codex... (Claude Code rows) or Continue in Claude Code... (Codex rows) · Pin/Unpin, Lock/Unlock, Hide/Unhide · Rename..., Copy Session ID, Copy Resume Command, Reveal Session File · Export Claude Code Session... or Export Codex Session... · Archive (unlocked rows), Delete.... Continue in... shows only when the other tool's VS Code extension is installed. In the archived list: Open, Copy Session ID, Reveal Session File, Unarchive, Delete...; Copy Session ID copies every selected id, one per line; rows show only the delete button, and Import and the bulk deletes are hidden. Pin, lock, hide, export, archive, unarchive and delete act on the whole selection when the clicked row is part of it; Open and Rename act on the clicked row only. |
| Continue in Codex... / Continue in Claude Code... | Hands the session over to the other tool. After you confirm, a Markdown brief (the session's prompts, its last replies, the files it edited, its folder and Git branch; the messages Claude Code and Codex add themselves are left out) is written to the extension's storage. The Claude Code transcript is read as a stream, and the brief is kept under 30 KB: in a long Claude Code session the oldest prompts after the first are dropped while reading, once the prompts alone pass 30 KB; then the oldest replies go first, then prompts after the first, and a brief still too long is cut and marked `[Truncated]`. Claude Code to Codex: a new Codex thread named "↪ <title>" starts in the same folder, reads the brief, sums up where the work stands and waits for your go-ahead before changing anything. Codex to Claude Code: a new Claude Code chat opens with a prompt to read the brief and continue, in a terminal in the session's folder when that folder is not open. The original session is left as it was. |
| Hide | Right-click → Hide keeps a session out of the list without deleting it; the ids are kept in VS Code's global state, like pins and locks. The title bar eye icon (Show Hidden Sessions) lists them again, dimmed, with Unhide in the right-click menu. Hidden sessions are left out of the bulk deletes while they are not shown. |
| Resume in Terminal, Copy Resume Command, Reveal Session File | Right-click entries. Resume in Terminal runs `claude --resume <id>` or `codex resume <id>` in a terminal in the session's folder (the terminal gets `NoDefaultCurrentDirectoryInExePath=1`, so on Windows `cmd.exe` does not run a same-named program from that folder instead); Copy Resume Command puts that command on the clipboard; Reveal Session File shows the `.jsonl` in the OS file manager. The `agentSession.openIn` setting (`editor`, `terminal` or `ask`) decides where a click opens a session. |
| Title bar icons | Show Archived Sessions / Show Active Sessions, Import Claude Code Sessions or Import Codex Sessions (named after the tab), Refresh, Delete Unlocked Sessions Older Than..., Delete All Unlocked Sessions. They act on the selected tab. The two deletes cover every folder of the workspace; with a search, with empty sessions or in *All*, they first ask which sessions (Shown, All in this repository, All repositories, Empty). The age is 1, 3, 7, 14, 30 or 90 days, or a number you type. The confirmation says what they cover. |
| Account and usage | Card titled "Account and usage", the same for Claude Code and Codex. The chevron before the title collapses the card, for both tools at once and remembered across reloads: it then shows only the 5-hour limit, any other limit at 80 % or more, the usage credits when the 5-hour limit is at 80 % or more, and an error if there is one. Email in bold and the plan (`Claude Pro`, `ChatGPT Plus`; Claude Team and Enterprise add the organization name, `Claude Team · Acme`; Codex does not report a workspace name), a divider, then a 5-hour limit, a Weekly limit and, for Claude Code, any other weekly limit (such as one for a single model), each with its percent, "Resets at … · in 1h 43m 12s" (`in 2d 4h` over a day) and an orange bar. For Claude Code, "Usage credits" follows with its percent, "£0.07 / £15.00 spent" and a bar (from `extra_usage` in the same cache, in its own currency); the row is left out when the account is out of credits. For Codex, a limit reached because workspace credits ran out (`…credits_depleted`) is not shown; other reasons read "Limit reached: Primary". Bars are orange on the Claude Code tab and blue on the Codex tab. The percent takes the colour of the bars from 80 %, and the percent and bar turn red at 100 %. A link at the bottom opens the account's usage page: "Manage usage on claude.ai" when the Usage credits row is shown, "Manage usage on chatgpt.com" when Codex has limits to show. Further lines (Codex credits and free limit resets) and notes follow in small grey text. |
| Status bar | One rounded bar per tool (orange Claude, blue Codex) with the 5-hour percent. A window that has reset since the numbers were taken reads "reset". Tooltip shows plan, all limits, reset times, credits (Codex only), email and when the numbers were taken. Click focuses the panel on that tool. When usage has an error, click checks again at once instead (Claude has Claude Code fetch new numbers when its cache is over a minute old, as under Claude Code data → Usage, then re-reads it; Codex restarts its app-server and the Codex list is loaded again) and shows a spinner meanwhile. |
| Settings | `agentSession.openIn` (`editor`, `terminal` or `ask`): where a click opens a session. `agentSession.refreshClaudeUsage` (on by default): keep Claude usage current by running Claude Code's own `/usage` in the background, as under Claude Code data → Usage. Off, Claude usage changes only when you run `/usage` yourself. |

<img src="docs/images/menu.png" alt="The right-click menu of a Claude Code session: Open, Resume in Terminal, Continue in Codex..., Pin, Lock, Hide, Rename, Copy Session ID, Copy Resume Command, Reveal Session File, Export, Archive and Delete" width="410">

<img src="docs/images/statusbar.png" alt="The status bar: an orange Claude Code bar and a blue Codex bar with the 5-hour percent, and the tooltip with both limits, reset times and pace" width="670">

### Locks, deletes and the archive

Locked sessions are never deleted by any action of this extension. A lock does not stop Claude Code itself: at startup it deletes transcripts under `~/.claude/projects/` not used for `cleanupPeriodDays` (30 days unless set; project or managed settings can change it), locked or not. A locked Claude Code row says so in its tooltip, with the value from `~/.claude/settings.json` when set; the extension never changes that setting. Archived Claude Code sessions are outside `projects/`, so that cleanup does not reach them: to keep a locked session, unlock it, then archive it. Both bulk deletes leave out sessions modified in the last 10 minutes and say how many they skipped, and leave out Claude Code sessions whose recorded working folder (the first `cwd` in the first megabyte of the file) is not the folder shown on its row or the one it is stored under, such as `proj.v2` stored under the same name as the open `proj-v2` or the original folder of an imported session, or is unknown or cannot be read, whichever target you choose; the confirmation says how many. So a session in use right now is usually spared. Each session is checked again right before it is deleted: one written to at any time since 10 minutes before the bulk delete started is kept, however long the confirmation stayed open. This is a guess from the last-modified time (the session file, and for Codex also the thread's update time; an unknown time counts as recent), not a check of what is open: lock a session to be sure. Deleting cannot be undone: the confirmation says so, and nothing goes to the trash. To put a session away without losing it, use **Archive** in the right-click menu: it asks nothing and keeps the pin, and the notification that follows has an **Unarchive** button; later, open the archived list with the archive icon in the title bar and choose Unarchive on the row. An archived Claude Code session cannot be opened until it is unarchived. Close a Claude Code session before archiving it: if Claude Code writes to it afterwards, it starts a new file and Unarchive then refuses to overwrite it. Codex also tries to archive and unarchive the threads the session started (subagent threads, which the panel does not list, so they cannot be locked); one can stay behind without an error.

---

## Privacy

What the extension reads, all on this machine:

- Claude Code session files under `~/.claude/projects/` and its own archive `~/.claude/agent-session-archive/`.
- `~/.claude.json`: only `oauthAccount` (email, plan, account id and, for Team and Enterprise plans, the organization name) and `cachedUsageUtilization` (usage numbers).
- `~/.claude/settings.json`: only `cleanupPeriodDays`.
- Codex threads and account details through the local `codex app-server`, and rollout files under `~/.codex/sessions/` for export and file watching.

What leaves the machine:

- **Nothing from the extension itself.** It sends no network request, has no telemetry, and never reads, stores or sends a sign-in token.
- **Claude usage refresh:** the extension runs Claude Code's own `/usage` in the background (see Claude Code data → Usage). Claude Code then asks Anthropic for your usage numbers with its own login, exactly as when you type `/usage`. No model is called and no prompt or session content is sent. Turn it off with the `agentSession.refreshClaudeUsage` setting.
- **Codex usage:** the `codex app-server` asks OpenAI for your rate limits with its own login, as the Codex extension does.
- **Continue in Codex... / Continue in Claude Code...:** only when you confirm it, a brief of the session (prompts, last replies, edited files) is written to disk and handed to the other tool, which sends it to its vendor (OpenAI or Anthropic) like any prompt. Prompts may contain secrets.

What is kept on this machine, in VS Code's extension storage and not in the session files:

- Pins, locks, hidden sessions and the chosen tab.
- `claude-titles-3.json`: per Claude session file, its title, working folder and last prompt (clipped to 200 characters), so the list opens fast. The entry of a deleted session is removed with it, and entries of files that no longer exist are dropped when the cache is loaded or saved. Delete it to clear the cache.
- `handoff/`: the briefs written by Continue in..., one file per handoff. Delete them when done.

Repo scope covers the open workspace folders and every Git worktree of their repositories (`git worktree list`).

## Support

| Feature | Windows | macOS | Linux |
|---|---|---|---|
| Claude session list, open, rename, pin, lock, delete, archive, export, import | Used daily | Not tested | Tested in WSL |
| Repositories whose encoded path is longer than 200 characters | Supported when one shortened folder matches (CI tests) | Not tested | Same as Windows |
| Codex list, open, rename, delete, archive | Used daily | Not tested | Tested in WSL |
| Terminal fallback (tool extension missing) | Tested by hand | Not tested | Tested in WSL |
| Claude usage, including the background `/usage` | Used daily | Not tested; should work with a Keychain login because no token is read | Tested in WSL |
| Codex usage | Used daily | Not tested | Tested in WSL |
| File watchers | Used daily | Not tested | Tested in WSL; very large `~/.codex/sessions` histories can hit the inotify watch limit |
| Status bar bars (icon font) | Used daily | Not tested | Tested in WSL |

CI runs the tests on Windows and Ubuntu. macOS uses the same code paths as Linux, except for the bundled-binary folder name and for ignoring upper and lower case in paths, as Windows does, but nothing runs there.

Linux was tested by hand in a VS Code WSL window (Ubuntu), with the extension, Claude Code and Codex running on the Linux side; CI also runs the tests on Ubuntu. Remote windows (WSL, SSH, containers) see the sessions of the machine the extension runs on.

Tested with: VS Code 1.149, Claude Code extension 2.1.337, Codex CLI 0.174.0, Codex extension 26.1201, Windows 11.

## Troubleshooting

| Symptom | What to do |
|---|---|
| A tab is missing | The tool is not detected. Claude Code: install the Claude Code extension, or put `claude` on PATH. Codex: install the Codex extension, or put `codex` on PATH. An extension is picked up at once; a CLI added to PATH needs a window reload. |
| A session of this repository is not listed | *This repo* shows only sessions of the open workspace folders and their git worktrees; switch to **All** to see every session, or use **Refresh** in the title bar. For a repository path longer than 200 encoded characters, a warning says when two shortened Claude Code folders could match; its sessions are then not listed. |
| Claude usage says "Run /usage in Claude Code to load usage." | No usable numbers yet: sign in to Claude Code with a Claude account. With `agentSession.refreshClaudeUsage` on, click the status bar item to fetch them now; otherwise type `/usage` in Claude Code once. API-key, Bedrock and Vertex logins have no usage numbers. |
| Claude usage shows a clock icon ("As of 2h ago") | The numbers are more than 15 minutes old. That is normal while Claude Code is idle: the background `/usage` then runs once an hour. If they stay old, it failed (it then waits up to an hour) or is off. Use **Refresh** in the title bar to try at once. |
| Codex usage shows a warning | Click the status bar item: it restarts the `codex app-server` and asks again. Check that `codex login` works in a terminal. |
| Open does nothing | The tool's VS Code extension did not accept the command. Update it, or uninstall it to use the terminal fallback. |
| Something else | Run **Agent Session: Show Diagnostics** from the Command Palette: it copies the versions, the folders found and the session counts to the clipboard, and changes nothing. Then open **Help → Toggle Developer Tools**, copy errors that mention `agent-session`, and file a bug report with both. |

## Known limits and untested parts

- Claude usage depends on Claude Code keeping `cachedUsageUtilization` in `~/.claude.json`, which it updates only from `/usage`, and on `claude -p /usage` running without a model call (checked with Claude Code 2.1.337); with the background run off or failing, numbers older than 15 minutes are marked with a clock icon in the status bar, and older than an hour also with a hint in the tooltip and panel.
- Everything that depends on the internals of Claude Code or Codex (file formats, command IDs, app-server methods) can break when those tools update. They were read from Claude Code extension 2.1.334, Codex CLI 0.172.0 and Codex extension 26.1123.

---

## Development

TypeScript in `src/`, bundled by esbuild into one `out/extension.js`. No runtime dependencies.

### Build and test

Requirements: Node.js 22 (22.13 or later) or 24 and later, VS Code 1.90 or later, the `code` command on PATH.

```powershell
npm install        # development tools only; the extension has no runtime dependencies
npm run deploy     # package artifacts/agent-session-<version>.vsix and install it into VS Code
npm run package    # only build artifacts/agent-session-<version>.vsix (vsce runs the bundle first)
npm run bundle     # development bundle with source maps into out/
npm test           # Jest
npm run coverage   # Jest with the coverage gate
npm run typecheck  # tsc --noEmit
npm run lint       # ESLint and Prettier
npm run font       # rebuild media/bar.woff and the icon list in package.json
npm run screenshots  # render docs/images/*.png from the real panel with demo data (needs Edge or Chrome)
```

After installing, run **Developer: Reload Window** in VS Code.

### Debug

To debug, open this folder in VS Code and press **F5** (`.vscode/launch.json`, "Run Extension"). It runs `npm run bundle` first, then starts an Extension Development Host window with the code from this folder. Uninstall or disable the installed copy while debugging; both register the same IDs.

### Release

Raise `version` in `package.json` and merge it to `main`: the Release workflow then runs the checks and packages the VSIX in one job, publishes it to the Marketplace and Open VSX with trusted publishing, and tags the commit `v<version>`. A push to `main` whose version is already tagged publishes nothing. Details in CONTRIBUTING.md. `npm run publish-extension` with `VSCE_PAT` and `OVSX_PAT` set publishes from this machine instead.

### Packaging

`npm run package` installs `vsce` and `ovsx` into `scripts/publish-tools/node_modules` on first use and whenever their lock file changes. `scripts/publish-tools/package-lock.json` locks both and all their dependencies, and their install scripts are not run; to update one, change its version in the `package.json` there and run `npm install --package-lock-only --ignore-scripts` in that folder. The VSIX holds only the allowlist in `.vscodeignore`: the bundle, icon, font, `package.json`, README, CHANGELOG.md, LICENSE and SECURITY.md. Its README is `docs/README.vscode.md`, the Marketplace and Open VSX page: `scripts/pre-package.js` copies it over `README.md` while packaging and puts this one back; after an interrupted run, the next one restores it first, or stops if README.md was edited since. Its images load from `main` on GitHub, so commit new screenshots before releasing. The VSIX is first written to a `.partial` file, so one of the same version in `artifacts/` is replaced only once the new one is complete; other files there are left alone, and a release empties the folder itself. `npm run font` installs `svg2ttf` and `ttf2woff` into `scripts/.deps/` on first use. Nothing else needs installing.

---

## Project layout

```
src/                      extension source (TypeScript), see the code map below
src/webview/assets/       the panel's HTML template, stylesheet and script, inlined into the bundle at build time
tests/unit/               Jest tests; they first recorded how 0.23.0 behaved and now guard the port
tests/fixtures/           vscode API mock, test helpers, a fake codex app-server
config/                   Jest and ESLint configuration
scripts/bundle.js         esbuild: src/extension.ts -> out/extension.js
scripts/smoke.js          loads the built bundle with a stub VS Code API and renders the panel
scripts/package.js        packages the .vsix into artifacts/, and installs it with --install
scripts/make-bar-font.js  generates media/bar.woff and contributes.icons in package.json
scripts/screenshots.js    renders the panel, install page, status bar and right-click menu (built from package.json) with demo data into docs/images/ (headless Edge or Chrome; BROWSER overrides)
scripts/pre-package.js    swaps docs/README.vscode.md in as README.md while packaging, then restores it
docs/README.vscode.md     the Marketplace and Open VSX page
docs/images/              screenshots used by both READMEs
package.json              manifest: views, commands, menus, icon contributions, npm scripts
media/icon.svg            Activity Bar icon
media/icon.png            Marketplace icon (128×128)
media/bar.woff            icon font with 51 rounded bar glyphs (generated)
scripts/publish-tools/    locked versions of vsce and ovsx, with all their dependencies
scripts/release.js        shared release checks, tag claim and packaging
scripts/publish-extension.js  publishes to the Marketplace and Open VSX (CI, or locally with tokens)
.github/workflows/release.yml  publishes a new package.json version merged to main, then tags it
.github/workflows/ci.yml   typecheck, lint, tests, package and smoke check on Windows and Linux; coverage gate; dependency review
.github/                  issue forms, pull request template, CODEOWNERS, Dependabot for Actions
CONTRIBUTING.md           setup, rules that are easy to break, releasing
SECURITY.md               private vulnerability reporting and scope
CODE_OF_CONDUCT.md        Contributor Covenant
.vscode/launch.json       F5 debug configuration
.vscodeignore             lists the only files that go into the package
LICENSE                   MIT
```

### Code map (`src/`)

| File | What is there |
|---|---|
| `util/paths.ts` | `claudeDir`, `claudeAccountFile`, `projectsDir`, `codexSessionsDir` (respect `CLAUDE_CONFIG_DIR` and `CODEX_HOME`), path encoding, open folders. |
| `util/files.ts`, `util/time.ts`, `util/ui.ts` | Chunked and first-line reads, JSON reads, time formatting, overwrite prompt, id check, terminal fallback, error report. |
| `util/executable.ts` | Finds `claude` and `codex` on PATH, for both tools. |
| `sources/types.ts` | `Session`, `Item`, `Usage`, `Limit` and the `SessionSource` interface. |
| `sources/claude/` | Source object for Claude Code (`list`, `open`, `create`, `usage`, `rename`, `remove`, `exportTo`, `importFiles`), title parsing; usage read from Claude Code's local cache, which `usageRefresh.ts` keeps current by running Claude Code's `/usage` in the background. |
| `sources/codex/` | `CodexClient` (JSON-RPC over `codex app-server`), the executable bundled with the Codex extension, the source object for Codex. |
| `sources/index.ts` | `sources` and `installedKinds`. |
| `view/sessionsView.ts` | Webview view provider: state, selection, refresh, tab switching, usage cache. |
| `sources/limits.ts` | Names of the limit windows. |
| `view/handoff.ts` | Continue in...: reads a session, writes the brief and starts the other tool. |
| `view/diagnostics.ts` | The text of Show Diagnostics. |
| `view/commands.ts` | `openSession`, `removeSessions`, `deleteSessions`, `deleteAllUnlocked`, `deleteOlderThan`, `renameSession`, `exportSessions`, `importSessions`. |
| `webview/html.ts` | Fills `assets/main.html` with a fresh nonce, the stylesheet, the script, the tab buttons and the initial tab (`data-tab` on `<body>`). |
| `statusBar/usage.ts` | The two status bar items and their tooltips. |
| `extension.ts` | File watchers, commands, registration. |

Adding another tool means writing one more source object that implements `SessionSource`, adding its name to the `Kind` type in `sources/types.ts`, and adding it to `sources` in `sources/index.ts`, `EXTENSION_ID` and `VENDOR` in `view/handoff.ts`, `MANAGE_USAGE` in `view/sessionsView.ts`, and `BRAND` and `TOOL` in `webview/assets/main.js`.

---

## How it works

### Which sessions are shown

*This repo* lists the sessions whose working folder is one of the open workspace folders or a git worktree of their repositories; *All* lists every session. The rules below are those of *This repo*.

- **Claude Code**: the folder `~/.claude/projects/<encoded path>/`. The encoded path is the workspace path with every character that is not a letter or digit replaced by `-` (`c:\Users\Milad\Desktop\work` → `c--Users-Milad-Desktop-work`). When the encoded path is longer than 200 characters, Claude Code keeps its first 200 characters and adds `-` and a hash; the extension uses a folder with the exact encoded name if one exists, otherwise the one folder that starts with those 200 characters and `-` (it does not copy Claude Code's internal hash). If two such folders, or two open workspace folders, could match, it lists nothing for that workspace folder and warns once. Import into such a folder needs it to exist already, so start one Claude Code session there first. Matched case-insensitively on Windows and macOS, whose file systems ignore case by default; on Linux the case must match, so `~/proj` and `~/Proj` stay apart. A session file or folder that vanishes, or whose details cannot be read, while the list is built is left out; the rest are still shown.
- **Codex**: `thread/list` from the app-server, filtered by each thread's `cwd`. Paths are compared after turning `\\?\UNC\server\share` into `\\server\share`, removing the `\\?\` prefix, resolving, and (except on Linux) lowercasing.

### Claude Code data

| Thing | Where |
|---|---|
| Session | `~/.claude/projects/<encoded>/<sessionId>.jsonl`, one JSON record per line. Only regular files whose name is a UUID (the session id format Claude Code itself checks) followed by `.jsonl` are listed or touched; anything else in the folder is ignored. |
| Session extras | Folder with the same name as the session, next to it (subagent transcripts, tool results). Deleted, exported and imported together with the `.jsonl`. If it is a symbolic link or junction instead of a plain folder, the action is refused before anything is changed. |
| Title | Last `{"type":"custom-title","customTitle":…}` record, else last `ai-title` (`aiTitle`), else last `last-prompt` (`lastPrompt`), else the id. Read from the last 512 KB and first 256 KB of the file, cached by path and modified time. |
| Last used | The file's modified time. |
| Rename | Appends `{"type":"custom-title","sessionId":…,"customTitle":…}`, the same record Claude Code writes, then restores the file's modified time so the order does not change, but only when the file grew by exactly that record (a write by Claude Code in between keeps its newer time). The cached title of the file is dropped, so the new name shows at once. Titles are cached per file with its modified time and size, one entry per file. A session modified in the last 10 minutes gets a warning: if it is open, Claude Code may write its old title back, so rename it there with `/rename`. |
| Archive | Claude Code has no archive, so the extension keeps its own: the `.jsonl` and its folder are moved to `~/.claude/agent-session-archive/<project folder>/` (next to `projects`; Claude Code reads `projects`, so it should not list them, which has not been confirmed in every client), and Unarchive moves them back. It refuses to overwrite a file that exists at the destination, and puts the file back if its folder cannot be moved. Files are moved with a link and unlink, so one that appears at the destination meanwhile is never replaced; if the original cannot be removed (on Windows, when another program holds it open), the new name is removed again and the session stays where it was. A restored session keeps its old modified time, so it can fall under Claude Code's `cleanupPeriodDays` clean-up straight away. The archive folder must be a plain folder, not a link. The archived list reads that folder for the open repo. |
| Delete | Deletes the `.jsonl`, then its folder, permanently. Refuses when the file was replaced since the list was loaded (its file ID changed), so refresh and try again. If the file cannot be deleted, the folder is kept; if the folder fails after the file, the error names it. The folder is first renamed to `<id>.deleting` and checked to be the same folder, so one replaced or created while the file was deleted is left alone; if it cannot be deleted, it gets its name back. The session's entry in the title cache is removed too. |
| Import | Copies the `.jsonl` (and a same-named folder next to it, if present) into the open repo's project folder (with several folders open, it asks which one). The first line may be up to 16 MB. Asks before overwriting. Files not named `<uuid>.jsonl`, files whose first line is not a JSON record, Codex rollouts (first record `session_meta`) and locked sessions are skipped, with a count; a Codex file is pointed to the Codex tab. Asks before replacing when either the file or its folder exists, naming both. The copy is written next to the target under a unique temporary name first; the existing file and folder are then moved aside, the new ones moved in, and the old ones deleted only when both are in place. If a step fails, the old ones are put back; if that fails too, the error names the paths to move back by hand. |
| Open | `claude-vscode.editor.open` with the session id and `{ programmatic: 'honor-preferred-location' }` as the sixth argument, as Claude Code's own session list calls it: the chat opens where you chose in Claude Code (sidebar in the new look, or an editor tab), and your choice is not reset to the editor. Without the Claude Code extension: a terminal running `claude --resume <id>`. |
| New | The same call without an id. Without the extension: a terminal running `claude`. |
| Usage | Read only from Claude Code's own copy in `~/.claude.json` → `cachedUsageUtilization` (`fetchedAtMs`, `accountUuid`, `utilization.five_hour` / `seven_day`). The extension itself sends no network request and reads no credential. Claude Code writes this entry only when its usage dialog (`/usage`) fetches the numbers; ordinary chats keep them in memory. So that nobody has to type `/usage`, the extension runs that command of Claude Code in the background: `<claude> -p /usage --model agent-session-no-model --no-session-persistence --strict-mcp-config --setting-sources user --settings {"disableAllHooks":true,"autoMemoryEnabled":false}`, in the extension's global storage folder, with `DISABLE_AUTOUPDATER=1` and no window. `/usage` is a local command, so no model is called (the made-up model name makes any prompt fail before it costs anything), no transcript or memory folder is saved, hooks and MCP servers stay off, and only user settings are loaded, so no project settings from the folder it runs in; Claude Code fetches the numbers from Anthropic with its own login, as the dialog does, and rewrites the entry. `<claude>` is `resources/native-binary/claude(.exe)` in the Claude Code extension, else `claude(.exe)` in an absolute PATH folder (an npm `claude.cmd` shim is not run). It runs only for a Claude sign-in (`oauthAccount.accountUuid`) and only when the entry is at least a minute old (Claude Code skips newer ones itself): after a Claude session file changes (5 s later, or when the numbers turn a minute old), from the minute poll when they are over an hour old, and on Refresh or a click on a failed bar. A lock folder in the extension's global storage lets one window run it at a time (a lock older than 2 minutes is taken over), a run is killed after a minute or when the extension stops, and a run that leaves the entry unchanged makes the next one, in any window, wait 2, 4, 8 … up to 60 minutes (Refresh and clicks do not wait). The setting `agentSession.refreshClaudeUsage` turns it off. The extension watches `~/.claude.json` and re-reads usage one second after it changes, so the panel and status bar of every VS Code window update right after `/usage`, with no Refresh. The entry is used only when its `accountUuid` equals `oauthAccount.accountUuid` (or both are missing) and its time is not in the future. Otherwise, or when it holds no usable numbers, the panel says "Run /usage in Claude Code to load usage." Uses `utilization` and `resets_at`; a window whose reset time has passed counts as 0 %, extra weekly windows included. Other `seven_day_*` entries are shown as further weekly limits. Plan from `oauthAccount.organizationType` without its `claude_` prefix, email from `oauthAccount.emailAddress`. The panel shows "As of N min ago" when the numbers are older than a minute, and "As of 17h ago. Run /usage in Claude Code to refresh." past an hour (the age Claude Code itself stops trusting them); the tooltip then repeats the hint. The status bar adds a clock icon from 15 minutes on. An entry without a numeric time is not used. |

### Codex data

Everything except export and import goes through `codex app-server`, Codex's own local JSON-RPC server, so Codex's database stays consistent.

| Thing | How |
|---|---|
| Server | `codex app-server` is started once and kept running; stdio, one JSON message per line. Handshake: request `initialize` with `{ clientInfo: { name, version } }`, then notification `initialized`. Every call times out after 30 s; a timeout closes that process (stdin ended, then killed), the error says a change may still have happened, the list is refreshed, on Windows the whole process tree is killed, and the next call starts a new process. If the process exits, it starts again on the next call. Each process has its own pending requests and ids, so an old process can neither fail nor answer a new one's calls. |
| Executable | The copy bundled with the Codex VS Code extension (`openai.chatgpt`) for this platform and CPU, `<extension>/bin/<windows|macos|linux>-<x86_64|aarch64>/codex(.exe)` (the Codex extension's own rule; it is often newer). Otherwise the first `codex` on PATH that is a file and, outside Windows, executable (`.exe`, `.cmd`, `.bat` on Windows). The resolved path is started directly; only a Windows `.cmd`/`.bat` shim goes through the shell. When the app-server exits, the error names the executable it ran. |
| List | `thread/list` `{ limit: 200, cursor, modelProviders: [] }`, in *This repo* also with `cwd` (the open folders and their git worktrees), paged with `nextCursor`; the empty `modelProviders` includes threads of every model provider, not only the configured one. Fields used: `id`, `name`, `preview` (the title of a thread without a name, as one line of at most 200 characters), `cwd`, `updatedAt` (seconds), `path` (rollout file). The default filters return the same threads Codex's own list shows. The archived list adds `archived: true`. |
| Rename | `thread/name/set` `{ threadId, name }`. |
| Delete | `thread/delete` `{ threadId }`. Removes the rollout file and the database entry permanently, together with the threads it started (the confirmation says so), and drops the pin. |
| Archive | `thread/archive` `{ threadId }`. Moves the rollout file to `~/.codex/archived_sessions/`, and Codex tries to do the same for the threads it started; `thread/list` then leaves it out. Unarchive is `thread/unarchive` `{ threadId }`, which brings them back. |
| Continue in... | From Codex: `thread/turns/list` pages through the prompts, replies and edited files. To Codex: `thread/start` (with the session's `cwd`), `thread/name/set`, `turn/start` with the prompt to read the brief, then `thread/turns/list` once a second, for up to 2 minutes, until that turn ends. |
| Session file | `~/.codex/sessions/YYYY/MM/DD/rollout-<timestamp>-<id>.jsonl`. |
| Export | Copies the rollout file, only when it is a plain file named like a rollout, through a temporary file moved into place, never through a link at the target, and refuses the rollout's own folder. Asks before overwriting a file of the same name in the target folder (both tools); for Claude Code also when the session's folder is there, naming both, and the target folder is replaced (or removed when the session has none); the new copy is made under temporary names first, so a failed export leaves an earlier one as it was. |
| Import | Accepts only a rollout whose first record is `session_meta` with a UUID id; a Claude Code session file (`<uuid>.jsonl`) is skipped and pointed to the Claude Code tab. Replaces the existing rollout of that id where it is, after checking that its own first record has that id (otherwise it is skipped as holding another session), otherwise copies into `~/.codex/sessions/YYYY/MM/DD/`, keeping its name when that name ends with its own id, else naming it `rollout-<now>-<id>.jsonl`, in the folder of the date in its name (today if there is none); written to a uniquely named temporary file first, then moved in. The rollouts are indexed once per import, so two files of the same id in one import end up in one rollout. Locked sessions are skipped (ids compared in any letter case), and so is a session that is in `~/.codex/archived_sessions/`: unarchive it first. Codex lists it on the next `thread/list`. The thread appears under the repo recorded inside the file; when that is neither an open folder nor a git worktree of one, a message names it. |
| Open | `vscode.openWith` on `openai-codex://route/local/<id>` with the editor `chatgpt.conversationEditor` (the Codex extension's own chat editor). Without the extension: a terminal running `codex resume <id>`. |
| New | `chatgpt.newCodexPanel`. Without the extension: a terminal running `codex`. |
| Usage | `account/rateLimits/read` (`rateLimits.primary` and `secondary` with `usedPercent`, `windowDurationMins`, `resetsAt` in seconds; `planType`, `credits`, `rateLimitReachedType`, `rateLimitResetCredits.availableCount`) and `account/read` (`account.email`, `account.planType`). |

To get the full protocol schema of the installed Codex version:

```powershell
codex app-server generate-json-schema --out <folder>
```

### Install detection

Checked at startup and whenever VS Code's extensions change, so a newly installed tool extension is picked up at once; a CLI added to PATH needs Reload Window.

- Claude Code: the `anthropic.claude-code` extension, or `claude` on PATH.
- Codex: `codex` on PATH, or the `openai.chatgpt` extension with its bundled `codex` executable.

A tool that is not detected has no tab and no status bar item. With neither, the panel shows a page with one card per tool and an Install button that opens its page in the Extensions view; the panel switches over by itself once one is installed. A tool found only as a CLI on PATH keeps its tab. Continue in Codex... and Continue in Claude Code... show only when the target tool's VS Code extension is installed.

Terminal fallback: `claude` or `codex` on PATH runs in the terminal's shell. Without it, the binary bundled with the tool's VS Code extension runs as the terminal's process (Claude Code: `<extension>/resources/native-binary/claude(.exe)`; Codex: the bundled executable above), so the CLI is not needed once the extension is installed. With neither, the action says to install the CLI or the extension.

### State kept by the extension

In VS Code's `globalState` for this extension, not in the session files, so Claude Code and Codex do not see it:

| Key | Content |
|---|---|
| `pinned` | Session ids that are pinned. Pinned sessions sort first. |
| `locked` | Session ids that are locked. |
| `hidden` | Session ids that are hidden. |
| `tab` | Last selected tab. |
| `firstVersion` | The first version that ran since this key exists (1.0.2 and older did not write it). It is written once, so a later version can tell a new install from an update. |

The choice between *This repo* and *All* (`scope`) is kept per window in `workspaceState`. The webview also keeps the search text and whether the usage card is collapsed with `vscode.setState`. While Claude Code's `/usage` runs in the background, the folder `claude-usage.lock` exists in the extension's global storage folder; it is removed when the run ends. After a run that left the numbers unchanged, `claude-usage-backoff.json` there holds the failure count and the time of the next try, for every window; a run that updates them removes it.

### Refresh

- File watchers on `~/.claude/projects/*/*.jsonl` and `~/.codex/sessions/**/*.jsonl` refresh the list 1.5 s after the last change. A burst of Claude writes checks once, at the end (a burst longer than 5 s about every 6.5 s), whether any changed folder belongs to the open folders.
- The list also refreshes when the panel becomes visible and when workspace folders are added or removed. Relative times in the rows update every second in the webview without a relist.
- Usage is checked from the start of VS Code, even if the panel is never opened, at most once a minute per tool, and at once on Refresh or when an error is clicked. Refresh also looks for new git worktrees at once; otherwise they are looked up at most once a minute. Codex usage is also read 3 s after a Codex session file stops changing (each file on its own timer), so it follows each turn; Claude usage follows Claude session files through the background `/usage` (see Claude Code data → Usage). Each answer replaces the previous one, so an error or an expired cache is shown as it is.
- The panel countdown ticks every second in the webview. The status bar tooltip is rebuilt once a minute.

### Webview and menus

The panel is a webview view, because a tree view cannot right-align text. Right-click entries come from `contributes.menus["webview/context"]`. Each row has a `data-vscode-context` with `webviewSection: "session"`, `key`, `agentSessionPinned`, `agentSessionLocked`, `agentSessionHidden`, `agentSessionKind` and `agentSessionArchived`, and the menu `when` clauses use those keys. A row's `key` is `claude:<transcript path>` or `codex:<thread id>`, so two copies of one Claude session in different folders stay separate rows; pins and locks stay stored by session id. Such a copy opens in a terminal in the folder it was imported into (in the folder shown on its row when that one is not open and the copy has not been continued there yet) (the Claude Code editor opens by id only), two copies cannot be exported together, and deleting one keeps the pin while any `<id>.jsonl` remains in a Claude project folder. Commands receive that object as their argument; `SessionsView.resolve` turns it into the selected sessions (the whole selection when the clicked row is part of it), and row buttons add `single: true` to act on their own row. Delete confirmations name up to five sessions and the folders affected, and locks are checked again just before each delete.

The Content Security Policy allows only inline style and script with a per-load nonce. Session titles are inserted with `textContent`; `innerHTML` is used only for the fixed SVG icons.

### Status bar bars

A status bar item can only show text and icons in one colour, so the bars come from a custom icon font. `scripts/make-bar-font.js` draws 51 glyphs (0 %, 2 %, … 100 %: a thin rounded outline with a solid fill from the left, and a small gap after it so the percent follows closely; one item draws in one colour and separate items cannot touch, so the empty part is the outline rather than grey), writes them as an SVG font, converts it to TTF and WOFF, saves `media/bar.woff`, and writes `contributes.icons` (`agent-bar-0` … `agent-bar-50`, code points U+E000 … U+E032) into `package.json`. The status bar text is `$(agent-bar-N)P%` with `N = round(P / 2)`.

### Extension ID

The extension ID is `milad445.agent-session` and the command and view prefix is `agentSession.*` (context keys start with `agentSession`). The first version used `milad.claude-session-manager` and `claudeSessionManager.*`; VS Code treats the new ID as a different extension, so pins and locks saved under the old one are not carried over (re-pin and re-lock after installing, and uninstall the old extension), and keybindings bound to old command IDs must be rebound. Changing the ID again would drop saved pins and locks the same way.

---

## Code conventions

- No comments in code; names carry the meaning.
- TypeScript (`strict`), one esbuild bundle, no runtime dependencies. Development tools are pinned to exact versions, and `package-lock.json` is committed; `overrides` pins patched versions of transitive test dependencies.
- Every change keeps `npm run typecheck`, `npm run lint` and `npm run coverage` green; the coverage thresholds only go up.
- User-visible text in English.
- Keep everything that touches a tool's internals inside its source object.

---

## Version history

See [CHANGELOG.md](CHANGELOG.md).
