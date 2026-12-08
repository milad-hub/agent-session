# Agent Session

A VS Code extension that manages the chat sessions of **Claude Code** and **Codex** for the repo that is open, and shows their usage limits.

- Lists the sessions of the open repo, newest first, with the title on the left and the last-used time on the right.
- Opens a session on click, starts a new one, renames, pins, locks, exports, imports and deletes. Deleting is permanent.
- Deletes in bulk: everything that is not locked, or everything not used for more than N days, leaving out sessions modified in the last 10 minutes.
- Shows account and usage (5-hour and weekly limits, reset countdowns) in the panel and as two thin bars in the status bar, kept current while you work without typing `/usage`.
- Hides a tool that is not installed.

TypeScript in `src/`, bundled by esbuild into one `out/extension.js`. No runtime dependencies.

---

## Quick start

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
```

After installing, run **Developer: Reload Window** in VS Code.

To debug, open this folder in VS Code and press **F5** (`.vscode/launch.json`, "Run Extension"). It runs `npm run bundle` first, then starts an Extension Development Host window with the code from this folder. Uninstall or disable the installed copy while debugging; both register the same IDs.

Release steps: raise `version` in `package.json`, merge to `main` and pull, then `npm run release`. It refuses a dirty tree or a HEAD that is not `origin/main`, claims the `v<version>` tag, runs the checks, packages and pushes the tag. The tag starts `.github/workflows/release.yml`, which publishes the VSIX to the VS Code Marketplace and Open VSX with trusted publishing (no stored token). `npm run publish-extension` with `VSCE_PAT` and `OVSX_PAT` set publishes from this machine instead.

`npm run package` fetches `@vscode/vsce` 4.1.1 (the version pinned in `scripts/release.js`) with `npm exec` on first use. The VSIX holds only the allowlist in `.vscodeignore`: the bundle, icon, font, `package.json`, README, LICENSE and SECURITY.md. The VSIX is first written to a `.partial` file, so one of the same version in `artifacts/` is replaced only once the new one is complete; other files there are left alone, and `npm run release` empties the folder itself. `npm run font` installs `svg2ttf` and `ttf2woff` into `tools/.deps/` on first use. Nothing else needs installing.

---

## Using it

The panel is in the Activity Bar as **Agent Session**.

| Part | What it does |
|---|---|
| Tabs | **Claude Code** and **Codex**. Hidden when only one tool is installed. The chosen tab is remembered. |
| Account and usage | Card titled "Account and usage", the same for Claude Code and Codex. Email in bold and the plan (`Claude Pro`, `ChatGPT Plus`; Claude Team and Enterprise add the organization name, `Claude Team · Acme`; Codex does not report a workspace name), a divider, then a 5-hour limit and a Weekly limit, each with its percent, "Resets at … · in 1h 43m 12s" (`in 2d 4h` over a day) and an orange bar. For Claude Code, "Usage credits" follows with its percent, "£0.07 / £15.00 spent" and a bar (from `extra_usage` in the same cache, in its own currency); the row is left out when the account is out of credits. For Codex, a limit reached because workspace credits ran out (`…credits_depleted`) is not shown; other reasons read "Limit reached: Primary". Bars are orange on the Claude Code tab and blue on the Codex tab. The percent turns orange from 80 %, and the percent and bar turn red at 100 %. When the Usage credits row is shown, a "Manage usage on claude.ai" (or "chatgpt.com") link at the bottom opens the account's usage page. Further lines (other weekly limits, credits) and notes follow in small grey text. |
| New session | Starts a new session of the selected tool. |
| Search | Filters by session name as you type. |
| Row | Click opens the session. Hover shows pin, lock, rename, export and delete buttons; a button acts on its own row only, even when several rows are selected. Locked rows show a lock icon and have no delete button. |
| Open Recent Session… | Command Palette (`Agent Session: Open Recent Session…`) or `Ctrl+Alt+Shift+O` (`Cmd+Alt+Shift+O` on macOS): one Quick Pick of the sessions of every installed tool in the current scope, newest first, with the tool, age and folder; the pick opens like a click. |
| This repo / All | A switch above the search box. *This repo* lists the sessions of the open folders; *All* lists every session of the tool, each with its folder name (Claude Code: the `cwd` recorded in the session; Codex: the thread's `cwd`), and the search box matches folder names too. The choice is kept per window; an empty window starts in *All*. A session of a folder that is not open is resumed in a terminal in that folder. In *All*, **Missing folder** shows only sessions whose recorded folder no longer exists, and the bulk deletes' "Shown" target then means exactly those. |
| Hide | Right-click → Hide keeps a session out of the list without deleting it; the ids are kept in VS Code's global state, like pins and locks. The title bar eye icon (Show Hidden Sessions) lists them again, dimmed, with Unhide in the right-click menu. Hidden sessions are left out of the bulk deletes while they are not shown. |
| Resume in Terminal, Copy Resume Command, Reveal Session File | Right-click entries. Resume in Terminal runs `claude --resume <id>` or `codex resume <id>` in a terminal in the session's folder; Copy Resume Command puts that command on the clipboard; Reveal Session File shows the `.jsonl` in the OS file manager. The `agentSession.openIn` setting (`editor`, `terminal` or `ask`) decides where a click opens a session. |
| Title bar icons | Show Archived Sessions / Show Active Sessions, Import, Refresh, Delete Unlocked Sessions Older Than…, Delete All Unlocked Sessions. They act on the selected tab. The two deletes cover every folder of the workspace, whatever the search shows, and their confirmation says so. |
| Right-click menu | Grouped like Claude Code's own session menu: Open · Pin/Unpin, Lock/Unlock · Rename..., Copy Session ID · Export... · Archive (unlocked rows), Delete.... In the archived list: Open, Copy Session ID, Unarchive, Delete...; Copy Session ID copies every selected id, one per line; rows show only the delete button, and Import and the bulk deletes are hidden. Pin, lock, export, archive and delete act on the whole selection when the clicked row is part of it; Open and Rename act on the clicked row only. |
| Keys | Ctrl/Shift + click selects several. Arrows move, Enter opens, Delete deletes the selection, F2 renames (not in the archived list). Rows hidden by the search leave the selection, and the keys act only on a selected row you can see. |
| Setting | `agentSession.refreshClaudeUsage` (on by default): keep Claude usage current by running Claude Code's own `/usage` in the background, as under Claude Code data → Usage. Off, Claude usage changes only when you run `/usage` yourself. |
| Status bar | One rounded bar per tool (orange Claude, blue Codex) with the 5-hour percent. Tooltip shows plan, all limits, reset times, credits, email and when the numbers were taken. Click focuses the panel on that tool. When usage has an error, click checks again at once instead (Claude has Claude Code fetch new numbers when its cache is over a minute old, as under Claude Code data → Usage, then re-reads it; Codex restarts its app-server) and shows a spinner meanwhile. |

Locked sessions are never deleted by any action of this extension. A lock does not stop Claude Code itself: at startup it deletes transcripts under `~/.claude/projects/` not used for `cleanupPeriodDays` (30 days unless set; project or managed settings can change it), locked or not. A locked Claude Code row says so in its tooltip, with the value from `~/.claude/settings.json` when set; the extension never changes that setting. Archived Claude Code sessions are outside `projects/`, so that cleanup does not reach them: to keep a locked session, unlock it, then archive it. Both bulk deletes leave out sessions modified in the last 10 minutes and say how many they skipped, and leave out Claude Code sessions whose recorded working folder (the first `cwd` in the first megabyte of the file) is another folder, such as `proj.v2` stored under the same name as `proj-v2`, or cannot be read; so a session in use right now is usually spared. Each session is checked again right before it is deleted, so one written to while the confirmation was open is kept too. This is a guess from the last-modified time (the session file, and for Codex also the thread's update time; an unknown time counts as recent), not a check of what is open: lock a session to be sure. Deleting cannot be undone: the confirmation says so, and nothing goes to the trash. To put a session away without losing it, use **Archive** in the right-click menu: it asks nothing and keeps the pin, and the notification that follows has an **Unarchive** button; later, open the archived list with the archive icon in the title bar and choose Unarchive on the row. An archived Claude Code session cannot be opened until it is unarchived. Close a Claude Code session before archiving it: if Claude Code writes to it afterwards, it starts a new file and Unarchive then refuses to overwrite it. Codex also tries to archive and unarchive the threads the session started (subagent threads, which the panel does not list, so they cannot be locked); one can stay behind without an error.

## Privacy

What the extension reads, all on this machine:

- Claude Code session files under `~/.claude/projects/` and its own archive `~/.claude/agent-session-archive/`.
- `~/.claude.json`: only `oauthAccount` (email, plan, account id) and `cachedUsageUtilization` (usage numbers).
- `~/.claude/settings.json`: only `cleanupPeriodDays`.
- Codex threads and account details through the local `codex app-server`, and rollout files under `~/.codex/sessions/` for export and file watching.

What leaves the machine:

- **Nothing from the extension itself.** It sends no network request, has no telemetry, and never reads, stores or sends a sign-in token.
- **Claude usage refresh:** the extension runs Claude Code's own `/usage` in the background (see Claude Code data → Usage). Claude Code then asks Anthropic for your usage numbers with its own login, exactly as when you type `/usage`. No model is called and no prompt or session content is sent. Turn it off with the `agentSession.refreshClaudeUsage` setting.
- **Codex usage:** the `codex app-server` asks OpenAI for your rate limits with its own login, as the Codex extension does.

Pins, locks and the chosen tab are kept in VS Code's extension storage, not in the session files.

## Support

| Feature | Windows | macOS | Linux |
|---|---|---|---|
| Claude session list, open, rename, pin, lock, delete, archive, export, import | Used daily | CI tests only | CI tests only |
| Repositories whose encoded path is longer than 200 characters | Supported when one shortened folder matches (CI tests) | Same | Same |
| Codex list, open, rename, delete, archive | Used daily; opening in the Codex editor not confirmed by click | CI tests only | CI tests only |
| Terminal fallback (tool extension missing) | Tested with a stand-in for VS Code | CI tests only | CI tests only |
| Claude usage, including the background `/usage` | Used daily | CI tests only; works with a Keychain login because no token is read | CI tests only |
| Codex usage | Used daily | CI tests only | CI tests only |
| File watchers | Used daily | CI tests only | CI tests only; very large `~/.codex/sessions` histories can hit the inotify watch limit |
| Status bar bars (icon font) | Used daily | CI tests only | CI tests only |

"CI tests only" means the unit tests and the bundle check pass on that system in CI; nobody has clicked through it there yet. Remote windows (WSL, SSH, containers) see the sessions of the machine the extension runs on.

Tested with: VS Code 1.149, Claude Code extension 2.1.337, Codex CLI 0.174.0, Codex extension 26.1201, Windows 11.

## Troubleshooting

| Symptom | What to do |
|---|---|
| A tab is missing | The tool is not detected. Claude Code: install the Claude Code extension, or put `claude` on PATH. Codex: install the Codex extension, or put `codex` on PATH. Reload the window. |
| A session of this repository is not listed | Only sessions started in one of the open workspace folders are shown. Use **Refresh** in the title bar. For a repository path longer than 200 encoded characters, a warning says when two shortened Claude Code folders could match; its sessions are then not listed. |
| Claude usage says "Run /usage in Claude Code to load usage." | No usable numbers yet: sign in to Claude Code with a Claude account. With `agentSession.refreshClaudeUsage` on, click the status bar item to fetch them now; otherwise type `/usage` in Claude Code once. API-key, Bedrock and Vertex logins have no usage numbers. |
| Claude usage shows a clock icon ("As of 2h ago") | The background `/usage` failed or is off; after a failure it waits up to an hour. Click the status bar item to try at once. |
| Codex usage shows a warning | Click the status bar item: it restarts the `codex app-server` and asks again. Check that `codex login` works in a terminal. |
| Open does nothing | The tool's VS Code extension did not accept the command. Update it, or uninstall it to use the terminal fallback. |
| Something else | Open **Help → Toggle Developer Tools**, copy errors that mention `agent-session`, and file a bug report with your OS and the versions of VS Code, Claude Code and Codex. |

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
package.json              manifest: views, commands, menus, icon contributions, npm scripts
icon.svg                  Activity Bar icon
icon.png                  Marketplace icon (128×128)
media/bar.woff            icon font with 51 rounded bar glyphs (generated)
tools/make-bar-font.js    generates media/bar.woff and contributes.icons in package.json
tools/build.js            packages the .vsix into artifacts/, and installs it with --install
scripts/release.js        shared release checks, tag claim and packaging
scripts/publish.js        npm run release: local checks, then pushes the version tag
scripts/publish-extension.js  publishes to the Marketplace and Open VSX (CI, or locally with tokens)
.github/workflows/release.yml  runs on a v* tag and publishes with trusted publishing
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
| `util/files.ts`, `util/time.ts`, `util/ui.ts` | Chunked reads, JSON reads, time formatting, overwrite prompt, id check, terminal fallback, error report. |
| `sources/types.ts` | `Session`, `Item`, `Usage`, `Limit` and the `SessionSource` interface. |
| `sources/claude/` | Source object for Claude Code (`list`, `open`, `create`, `usage`, `rename`, `remove`, `exportTo`, `importFiles`), title parsing; usage read from Claude Code's local cache, which `usageRefresh.ts` keeps current by running Claude Code's `/usage` in the background. |
| `sources/codex/` | `CodexClient` (JSON-RPC over `codex app-server`), executable lookup, the source object for Codex. |
| `sources/index.ts` | `sources` and `installedKinds`. |
| `view/sessionsView.ts` | Webview view provider: state, selection, refresh, tab switching, usage cache. |
| `view/commands.ts` | `openSession`, `removeSessions`, `deleteSessions`, `deleteAllUnlocked`, `deleteOlderThan`, `renameSession`, `exportSessions`, `importSessions`. |
| `webview/html.ts` | Fills `assets/main.html` with a fresh nonce, the stylesheet, the script, the tab buttons and the initial tab (`data-tab` on `<body>`). |
| `statusBar/usage.ts` | The two status bar items and their tooltips. |
| `extension.ts` | File watchers, commands, registration. |

Adding another tool means writing one more source object that implements `SessionSource`, adding its name to the `Kind` type in `sources/types.ts`, and adding it to `sources`, `installedKinds` and `STATUS`.

---

## How it works

### Which sessions are shown

Only the sessions whose working folder is one of the open workspace folders, like Claude Code's own list.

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
| Archive | Claude Code has no archive, so the extension keeps its own: the `.jsonl` and its folder are moved to `~/.claude/agent-session-archive/<project folder>/` (next to `projects`; Claude Code reads `projects`, so it should not list them, which has not been confirmed in every client), and Unarchive moves them back. It refuses to overwrite a file that exists at the destination, and puts the file back if its folder cannot be moved. Files are moved with a link and unlink, so one that appears at the destination meanwhile is never replaced. A restored session keeps its old modified time, so it can fall under Claude Code's `cleanupPeriodDays` clean-up straight away. The archive folder must be a plain folder, not a link. The archived list reads that folder for the open repo. |
| Delete | Deletes the `.jsonl`, then its folder, permanently. If the file cannot be deleted, the folder is kept; if the folder fails after the file, the error names it. The folder is first renamed to `<id>.deleting` and checked to be the same folder, so one replaced or created while the file was deleted is left alone; if it cannot be deleted, it gets its name back. |
| Import | Copies the `.jsonl` (and a same-named folder next to it, if present) into the open repo's project folder. Asks before overwriting. Files not named `<uuid>.jsonl`, files whose first line is not a JSON record, and locked sessions are skipped, with a count. The copy is written next to the target first and moved in only when complete, so a failed copy leaves the existing session as it was. |
| Open | `claude-vscode.editor.open` with the session id and `{ programmatic: 'honor-preferred-location' }` as the sixth argument, as Claude Code's own session list calls it: the chat opens where you chose in Claude Code (sidebar in the new look, or an editor tab), and your choice is not reset to the editor. Without the Claude Code extension: a terminal running `claude --resume <id>`. |
| New | The same call without an id. Without the extension: a terminal running `claude`. |
| Usage | Read only from Claude Code's own copy in `~/.claude.json` → `cachedUsageUtilization` (`fetchedAtMs`, `accountUuid`, `utilization.five_hour` / `seven_day`). The extension itself sends no network request and reads no credential. Claude Code writes this entry only when its usage dialog (`/usage`) fetches the numbers; ordinary chats keep them in memory. So that nobody has to type `/usage`, the extension runs that command of Claude Code in the background: `<claude> -p /usage --model agent-session-no-model --no-session-persistence --strict-mcp-config --setting-sources user --settings {"disableAllHooks":true,"autoMemoryEnabled":false}`, in the extension's global storage folder, with `DISABLE_AUTOUPDATER=1` and no window. `/usage` is a local command, so no model is called (the made-up model name makes any prompt fail before it costs anything), no transcript or memory folder is saved, hooks and MCP servers stay off, and only user settings are loaded, so no project settings from the folder it runs in; Claude Code fetches the numbers from Anthropic with its own login, as the dialog does, and rewrites the entry. `<claude>` is `resources/native-binary/claude(.exe)` in the Claude Code extension, else `claude(.exe)` in an absolute PATH folder (an npm `claude.cmd` shim is not run). It runs only for a Claude sign-in (`oauthAccount.accountUuid`) and only when the entry is at least a minute old (Claude Code skips newer ones itself): after a Claude session file changes (5 s later, or when the numbers turn a minute old), from the minute poll when they are over an hour old, and on Refresh or a click on a failed bar. A lock folder in the extension's global storage lets one window run it at a time (a lock older than 2 minutes is taken over), a run is killed after a minute or when the extension stops, and a run that leaves the entry unchanged makes the next one, in any window, wait 2, 4, 8 … up to 60 minutes (Refresh and clicks do not wait). The setting `agentSession.refreshClaudeUsage` turns it off. The extension watches `~/.claude.json` and re-reads usage one second after it changes, so the panel and status bar of every VS Code window update right after `/usage`, with no Refresh. The entry is used only when its `accountUuid` equals `oauthAccount.accountUuid` (or both are missing) and its time is not in the future. Otherwise, or when it holds no usable numbers, the panel says "Run /usage in Claude Code to load usage." Uses `utilization` and `resets_at`; a window whose reset time has passed counts as 0 %, extra weekly windows included. Other `seven_day_*` entries are listed as extra weekly limits. Plan from `oauthAccount.organizationType` without its `claude_` prefix, email from `oauthAccount.emailAddress`. The panel shows "As of N min ago" when the numbers are older than a minute, and "As of 17h ago. Run /usage in Claude Code to refresh." past an hour (the age Claude Code itself stops trusting them); the status bar then adds a clock icon and the tooltip repeats the hint. An entry without a numeric time is not used. |

### Codex data

Everything except export and import goes through `codex app-server`, Codex's own local JSON-RPC server, so Codex's database stays consistent.

| Thing | How |
|---|---|
| Server | `codex app-server` is started once and kept running; stdio, one JSON message per line. Handshake: request `initialize` with `{ clientInfo: { name, version } }`, then notification `initialized`. Every call times out after 30 s; a timeout closes that process (stdin ended, then killed), the error says a change may still have happened, the list is refreshed, on Windows the whole process tree is killed, and the next call starts a new process. If the process exits, it starts again on the next call. Each process has its own pending requests and ids, so an old process can neither fail nor answer a new one's calls. |
| Executable | The copy bundled with the Codex VS Code extension (`openai.chatgpt`) for this platform and CPU, `<extension>/bin/<windows|macos|linux>-<x86_64|aarch64>/codex(.exe)` (the Codex extension's own rule; it is often newer). Otherwise the first `codex` on PATH that is a file and, outside Windows, executable (`.exe`, `.cmd`, `.bat` on Windows). The resolved path is started directly; only a Windows `.cmd`/`.bat` shim goes through the shell. When the app-server exits, the error names the executable it ran. |
| List | `thread/list` `{ limit: 200, cursor }`, paged with `nextCursor`. Fields used: `id`, `name`, `preview`, `cwd`, `updatedAt` (seconds), `path` (rollout file). The default filters return the same threads Codex's own list shows. The archived list adds `archived: true`. |
| Rename | `thread/name/set` `{ threadId, name }`. |
| Delete | `thread/delete` `{ threadId }`. Removes the rollout file and the database entry permanently, together with the threads it started (the confirmation says so), and drops the pin. |
| Archive | `thread/archive` `{ threadId }`. Moves the rollout file to `~/.codex/archived_sessions/`, and Codex tries to do the same for the threads it started; `thread/list` then leaves it out. Unarchive is `thread/unarchive` `{ threadId }`, which brings them back. |
| Session file | `~/.codex/sessions/YYYY/MM/DD/rollout-<timestamp>-<id>.jsonl`. |
| Export | Copies the rollout file. Asks before overwriting a file of the same name in the target folder (both tools). |
| Import | Accepts only a rollout whose first record is `session_meta` with a UUID id. Replaces the existing rollout of that id where it is, otherwise copies into `~/.codex/sessions/YYYY/MM/DD/`, using the date in its name (today if there is none); written to a temporary file first, then moved in. Locked sessions are skipped. Codex lists it on the next `thread/list`. The thread appears under the repo recorded inside the file; when that is another folder, a message names it. |
| Open | `vscode.openWith` on `openai-codex://route/local/<id>` with the editor `chatgpt.conversationEditor` (the Codex extension's own chat editor). Without the extension: a terminal running `codex resume <id>`. |
| New | `chatgpt.newCodexPanel`. Without the extension: a terminal running `codex`. |
| Usage | `account/rateLimits/read` (`rateLimits.primary` and `secondary` with `usedPercent`, `windowDurationMins`, `resetsAt` in seconds; `planType`, `credits`, `rateLimitReachedType`, `rateLimitResetCredits.availableCount`) and `account/read` (`account.email`, `account.planType`). |

To get the full protocol schema of the installed Codex version:

```powershell
codex app-server generate-json-schema --out <folder>
```

### Install detection

Checked once at startup, so a newly installed tool needs Reload Window.

- Claude Code: the `anthropic.claude-code` extension, or `claude` on PATH.
- Codex: `codex` on PATH, or the `openai.chatgpt` extension with its bundled `codex` executable.

A tool that is not detected has no tab and no status bar item. With neither, the panel shows a short message.

### State kept by the extension

In VS Code's `globalState` for this extension, not in the session files, so Claude Code and Codex do not see it:

| Key | Content |
|---|---|
| `pinned` | Session ids that are pinned. Pinned sessions sort first. |
| `locked` | Session ids that are locked. |
| `tab` | Last selected tab. |

The webview also keeps the search text with `vscode.setState`. While Claude Code's `/usage` runs in the background, the folder `claude-usage.lock` exists in the extension's global storage folder; it is removed when the run ends. After a run that left the numbers unchanged, `claude-usage-backoff.json` there holds the failure count and the time of the next try, for every window; a run that updates them removes it.

### Refresh

- File watchers on `~/.claude/projects/*/*.jsonl` and `~/.codex/sessions/**/*.jsonl` refresh the list 1.5 s after the last change.
- The list refreshes every 60 s while the panel is visible, so relative times stay current.
- Usage is checked at most once a minute per tool, and at once when an error is clicked. Codex usage is also read 3 s after a Codex session file stops changing (each file on its own timer), so it follows each turn; Claude usage follows Claude session files through the background `/usage` (see Claude Code data → Usage). Each answer replaces the previous one, so an error or an expired cache is shown as it is.
- The panel countdown ticks every second in the webview. The status bar tooltip is rebuilt once a minute.

### Webview and menus

The panel is a webview view, because a tree view cannot right-align text. Right-click entries come from `contributes.menus["webview/context"]`. Each row has a `data-vscode-context` with `webviewSection: "session"`, `key`, `agentSessionPinned`, `agentSessionLocked`, `agentSessionKind` and `agentSessionArchived`, and the menu `when` clauses use those keys. A row's `key` is `claude:<transcript path>` or `codex:<thread id>`, so two copies of one Claude session in different folders stay separate rows; pins and locks stay stored by session id. Such a copy opens in a terminal in its own folder (the Claude Code editor opens by id only), two copies cannot be exported together, and deleting one keeps the pin while any `<id>.jsonl` remains in a Claude project folder. Commands receive that object as their argument; `SessionsView.resolve` turns it into the selected sessions (the whole selection when the clicked row is part of it), and row buttons add `single: true` to act on their own row. Delete confirmations name up to five sessions and the folders affected, and locks are checked again just before each delete.

The Content Security Policy allows only inline style and script with a per-load nonce. Session titles are inserted with `textContent`; `innerHTML` is used only for the fixed SVG icons.

### Status bar bars

A status bar item can only show text and icons in one colour, so the bars come from a custom icon font. `tools/make-bar-font.js` draws 51 glyphs (0 %, 2 %, … 100 %: a thin rounded outline with a solid fill from the left, and a small gap after it so the percent follows closely; one item draws in one colour and separate items cannot touch, so the empty part is the outline rather than grey), writes them as an SVG font, converts it to TTF and WOFF, saves `media/bar.woff`, and writes `contributes.icons` (`agent-bar-0` … `agent-bar-50`, code points U+E000 … U+E032) into `package.json`. The status bar text is `$(agent-bar-N)P%` with `N = round(P / 2)`.

### Extension ID

The extension ID is `milad445.agent-session` and the command and view prefix is `agentSession.*` (context keys start with `agentSession`). The first version used `milad.claude-session-manager` and `claudeSessionManager.*`; VS Code treats the new ID as a different extension, so pins and locks saved under the old one are not carried over (re-pin and re-lock after installing, and uninstall the old extension), and keybindings bound to old command IDs must be rebound. Changing the ID again would drop saved pins and locks the same way.

---

## Known limits and untested parts

- Opening and creating sessions through the terminal fallback was tested with a stand-in for VS Code, not in a real terminal.
- Opening a Codex session in the Codex editor (`openai-codex://` link) follows the Codex extension's code; it has not been confirmed by clicking.
- Claude usage depends on Claude Code keeping `cachedUsageUtilization` in `~/.claude.json`, which it updates only from `/usage`, and on `claude -p /usage` running without a model call (checked with Claude Code 2.1.337); with the background run off or failing, numbers older than an hour are marked with a clock icon in the status bar and a hint in the tooltip and panel.
- Everything that depends on the internals of Claude Code or Codex (file formats, command IDs, app-server methods) can break when those tools update. They were read from Claude Code extension 2.1.334, Codex CLI 0.172.0 and Codex extension 26.1123.

---

## Code conventions

- No comments in code; names carry the meaning.
- TypeScript (`strict`), one esbuild bundle, no runtime dependencies. Development tools are pinned to exact versions because `package-lock.json` is not committed.
- Every change keeps `npm run typecheck`, `npm run lint` and `npm run coverage` green; the coverage thresholds only go up.
- User-visible text in English.
- Keep everything that touches a tool's internals inside its source object.

---

## Version history

| Version | Change |
|---|---|
| 0.1.0 | Tree view of all projects with delete, export, import. |
| 0.2.0 | Only the open repo's sessions; last-used date. |
| 0.3.0 | Search by name. |
| 0.4.0 | Rename (F2). |
| 0.5.0 | Pin. |
| 0.6.0 | Lock against delete; delete all unlocked. |
| 0.7.0 | Click opens the session in Claude Code. |
| 0.8.0 | Rebuilt as a webview: title left, time right; hover buttons, multi-select, keys. |
| 0.9.0 | Delete unlocked sessions older than N days. |
| 0.10.0 | Codex tab through `codex app-server`. |
| 0.11.0 | Renamed to Agent Sessions (display name only). |
| 0.12.0 | Account & Usage section. |
| 0.13.0 | New session button. |
| 0.14.0 – 0.15.0 | Reset countdowns. |
| 0.16.0 | Usage bars and tooltip in the status bar. |
| 0.17.0 | Status bar tooltip refreshed once a minute instead of every second. |
| 0.18.0 | Solid block bars, brighter colours. |
| 0.19.0 | Bulk delete actions as title bar icons. |
| 0.20.0 | Rounded bars from a custom icon font; seconds on the 5-hour countdown; tools that are not installed are hidden; the Codex extension's bundled CLI is used as a fallback. |
| 0.21.0 | Terminal fallback for opening and creating sessions when the tool's VS Code extension is missing. |
| 0.22.0 | Fix for the Claude usage warning in new windows (HTTP 429 from too many requests): read Claude Code's own cached usage, share one request across windows, back off after 429; click on a failed bar retries. |
| 0.23.0 | Usage errors are hidden whenever there are numbers to show. |
| 0.24.0 | Right-click menu titles in sentence case (Resume in terminal, Copy session ID, Copy resume command, Reveal session file). Usage panel: the reset line of a window of a day or less (the 5-hour limit) shows only the time, without the date. New session menu item Continue in Codex… (on Claude Code rows) or Continue in Claude Code… (on Codex rows): after a confirmation that names the vendor the brief goes to, writes a Markdown handoff (prompts, last five replies, edited files, folder, git branch; at most 30 KB, oldest replies dropped first) to the extension storage and opens the other tool's VS Code extension: Claude Code gets the prompt to read it first in a new chat; Codex gets a new thread named "↪ <title>" through the app-server, whose first turn reads the brief and summarises the plan without changing anything, then the thread opens in the Codex extension. Claude Code sessions are read from their .jsonl, Codex threads through thread/turns/list. "This repository" now includes sessions started in git worktrees of the open folders (from git worktree list, cached for a minute), for both Claude Code and Codex. Session tooltip shows the prompt (Claude Code: the last prompt; Codex: the thread preview) on one line, cut at 200 characters, when it differs from the title. New command Agent Session: Show Diagnostics copies OS, VS Code, extension and tool versions, executables found, config folders, session counts and Codex app-server state to the clipboard, with the home folder shown as ~; it changes nothing. Status bar tooltip shows the pace of each limit: the share of the window already gone, and whether usage is ahead of, on or under that pace (within 5 points counts as on pace). Open Recent Session… across both tools from the Command Palette, with the keybinding Ctrl+Alt+Shift+O. Resume in Terminal, Copy Resume Command and Reveal Session File in the right-click menu; setting `agentSession.openIn` (editor, terminal or ask). Bulk deletes offer "Empty (N)": sessions with no prompt (Claude Code: no `user` record in a file small enough to read whole; Codex: a thread with no preview and no name). Hide and Unhide sessions, with a Show Hidden Sessions toggle in the title bar. "Missing folder" filter in All: only sessions of deleted or moved repositories, ready to clean up with a bulk delete of the shown rows. This repo / All switch: list every Claude Code or Codex session on the machine, with folder names, searchable by folder; sessions of closed folders resume in a terminal in their folder. When the list is searched or shows all repositories, the bulk deletes ask first whether to act on the shown sessions, this repository or all repositories, with counts. Claude Code titles are read without blocking the extension host, eight files at a time, and kept across reloads in the extension's global storage (`claude-titles.json`), so a reopened window lists sessions without reading them again. Dates and times in the list, the panel and the status bar follow the VS Code display language instead of mixing `en-GB` and `en-US`. Status bar: usage older than 15 minutes is dimmed with a history icon, a window whose reset time has passed shows "reset" instead of 0 %. Keyboard: the arrow keys scroll the selected row into view, the selected row's buttons show while the list has focus and Tab reaches them, `/` focuses the search box and Escape clears it; the selected row is marked `aria-current` for screen readers. Installing or removing the Claude Code or Codex extension updates the tabs and status bar items without a window reload. Row ages ("5m", "2h") are updated by the panel itself every second instead of the extension re-reading every session each minute. The list is not refreshed while the panel is hidden (it refreshes once when shown), and Claude Code file changes in other repositories no longer trigger a refresh. Codex refresh asks the app-server only for threads of the open folders (`thread/list` with `cwd`) instead of paging through every thread. Multi-root workspaces: each row's tooltip names its folder, and the folder name is shown before the time when several folders are open. Import checks that each file is a session of that tool, skips locked sessions, and replaces a session only once the new copy is complete; Codex import replaces the existing rollout of the same id and names other folders it belongs to; Export asks before overwriting. Claude rename: the new title shows at once, the modified time is restored only when nobody else wrote, and renaming a recently active session warns that Claude Code may undo it. The title cache holds one entry per file. Codex: the CLI bundled with the Codex extension for this platform and CPU is preferred over PATH, a `codex` on PATH must be a runnable file, and it is started without a shell except for Windows `.cmd` shims. Open and New for Claude Code follow the location chosen in Claude Code (the new look's sidebar or an editor tab) instead of always opening an editor tab and resetting that choice. Right-click menu: Copy Session ID, and groups and "..." titles like Claude Code's own session menu. Account and usage is redrawn as a card with a title and no collapse arrow, like Claude's own usage dialog, for both tools: bold email and plan, "5-hour limit" and "Weekly limit" with "Resets … · in 1h 43m", orange bars at every level, Claude Code usage credits, and the extra usage lines; the status bar bars are thinner, in the same orange, with the percent closer; a "Manage usage" link opens claude.ai or chatgpt.com. Claude Code sessions of repositories whose encoded path is longer than 200 characters are listed and can be imported into. Claude Code folders are matched with case on Linux, `\\?\UNC\` paths are read correctly, and bulk deletes skip Claude Code sessions whose recorded folder is another one or cannot be read. README sections Privacy, Support and Troubleshooting; Marketplace icon, categories and keywords. `npm run package` and `npm run deploy` build into `artifacts/` with the pinned `vsce`, replace a VSIX of the same version only once the new one is complete, and pass no checkout path through a shell. Claude usage stays current without typing `/usage`: the extension runs Claude Code's own `/usage` in the background while Claude sessions change and hourly otherwise (no model call, nothing saved, one window at a time; setting `agentSession.refreshClaudeUsage`), and Codex usage is read again 3 s after each Codex turn. A locked Claude Code row's tooltip says the lock protects only against this extension's deletes, and how long Claude Code keeps sessions (`cleanupPeriodDays`, 30 days unless set). One Claude Code session file or folder that vanishes, or whose details cannot be read, no longer turns the whole Claude tab into an error; it is left out of the list. The Codex app-server is restarted after a timeout instead of staying stuck, an old process can no longer fail or answer the new one's calls, and a write to a closed process no longer throws. Bulk deletes skip sessions modified in the last 10 minutes, say so in the confirmation, and check again right before each delete. Claude usage updates by itself in every window right after `/usage` in Claude Code (the extension watches `~/.claude.json`). Claude Code sessions can be archived too: they move to `~/.claude/agent-session-archive/`, are listed under the archive icon, and can be unarchived or deleted from there. The extension is now `milad445.agent-session` with the `agentSession.*` prefix (was `milad.claude-session-manager` / `claudeSessionManager.*`): re-pin and re-lock, uninstall the old extension, rebind keybindings. Claude usage older than an hour is shown with its age and a hint to run `/usage`, instead of an error, because Claude Code saves it only from that dialog. Delete stays permanent for both tools, and Codex rows get a separate Archive entry in the right-click menu with an Unarchive button, plus an archived list (title bar archive icon) to unarchive or delete them later; a session folder replaced while its file is being deleted is left alone, and pin storage is not written when no pin changes. Display name is now Agent Session. Actions act on exactly the rows you chose: row buttons on their own row, Open and Rename on the clicked row, keys and selections only on rows the search shows; a session locked during a delete confirmation is kept; delete confirmations name the sessions and folders. Claude usage no longer calls Anthropic with Claude Code's login token: it is read only from Claude Code's own cache in `~/.claude.json`, under the same account check Claude Code applies, so it also works with a macOS Keychain login. Usage errors are shown again instead of old numbers. Only `<uuid>.jsonl` Claude session files are listed, renamed, deleted, exported or imported, and a linked session folder is refused, so a stray file can no longer make delete remove a repository's whole session folder. The terminal fallback of Open accepts only a UUID session id. Ported to TypeScript with no change in behaviour: `src/` modules, esbuild bundle, Jest tests that first recorded 0.23.0's behaviour, ESLint and Prettier, CI on three platforms with a coverage gate. |
| 0.24.1 | Filter button renamed to Missing folder. CI runs on Windows and Linux only; macOS is no longer tested. |
| Unreleased | The panel can run only its own row actions (pin, unpin, lock, unlock, rename, export, delete); any other command name from the webview is ignored, and the webview may load no local files. |
