import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as readline from 'readline';
import * as vscode from 'vscode';
import { sources } from '../sources';
import { claudeBinary } from '../sources/claude/usageRefresh';
import { codexClient } from '../sources/codex/client';
import type { Item, Kind } from '../sources/types';
import { folderMissing, isOpenFolder } from '../util/paths';
import { safeId } from '../util/ui';

export interface Brief {
  prompts: string[];
  replies: string[];
  files: string[];
}

const CAP = 30 * 1024;
const REPLIES = 5;
interface TurnItem {
  type?: string;
  content?: unknown;
  text?: unknown;
  changes?: { path: string }[];
}

interface Turns {
  data: { status?: string; items?: TurnItem[] }[];
  nextCursor: string | null;
}

const WAIT_STEPS = 120;
const WAIT_MS = 1000;
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
export const EXTENSION_ID: Record<Kind, string> = { claude: 'anthropic.claude-code', codex: 'openai.chatgpt' };
const VENDOR: Record<Kind, string> = { claude: 'Anthropic', codex: 'OpenAI' };

function texts(content: unknown): string[] {
  if (typeof content === 'string') return [content];
  if (!Array.isArray(content)) return [];
  return content.filter((c) => c?.type === 'text' && typeof c.text === 'string').map((c) => c.text);
}

const TOOL_TAG =
  /^<(command-(name|message|args|contents)|local-command-\w+|bash-(input|stdout|stderr)|system-reminder|task-notification|user-prompt-submit-hook|ide_\w+|environment_context|user_instructions|user_shell_command|turn_aborted|subagent_notification|send_user_message_question_reply|permissions instructions|collaboration_mode|skill|INSTRUCTIONS)[\s>]/;

function wanted(text: string): boolean {
  const t = text.trim();
  return !!t && !TOOL_TAG.test(t);
}

export async function claudeBrief(file: string): Promise<Brief> {
  const brief: Brief = { prompts: [], replies: [], files: [] };
  const files = new Set<string>();
  let promptBytes = 0;
  const lines = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
  for await (const line of lines) {
    let r;
    try {
      r = JSON.parse(line);
    } catch {
      continue;
    }
    if (r.isSidechain || r.isMeta) continue;
    if (r.type === 'user') {
      for (const p of texts(r.message?.content).filter(wanted)) {
        brief.prompts.push(p);
        promptBytes += Buffer.byteLength(p.trim());
        while (promptBytes > CAP && brief.prompts.length > 2)
          promptBytes -= Buffer.byteLength(brief.prompts.splice(1, 1)[0].trim());
      }
    }
    if (r.type !== 'assistant' || !Array.isArray(r.message?.content)) continue;
    const reply = texts(r.message.content).filter(wanted).join('\n\n');
    if (reply) brief.replies = [...brief.replies, reply].slice(-REPLIES);
    for (const c of r.message.content) {
      if (c?.type === 'tool_use' && EDIT_TOOLS.has(c.name)) {
        const f = c.input?.file_path ?? c.input?.notebook_path;
        if (typeof f === 'string') files.add(f);
      }
    }
  }
  brief.files = [...files];
  return brief;
}

export async function codexBrief(threadId: string): Promise<Brief> {
  const brief: Brief = { prompts: [], replies: [], files: [] };
  let cursor: string | null = null;
  do {
    const page: Turns = await codexClient.call('thread/turns/list', {
      threadId,
      cursor,
      itemsView: 'full',
      sortDirection: 'asc',
      limit: 100,
    });
    for (const turn of page.data) {
      for (const it of turn.items || []) {
        if (it.type === 'userMessage') brief.prompts.push(...texts(it.content).filter(wanted));
        if (it.type === 'agentMessage' && typeof it.text === 'string' && wanted(it.text)) brief.replies.push(it.text);
        if (it.type === 'fileChange')
          for (const c of it.changes || []) if (!brief.files.includes(c.path)) brief.files.push(c.path);
      }
    }
    cursor = page.nextCursor;
  } while (cursor);
  return brief;
}

function branch(folder: string | undefined): string | undefined {
  if (!folder) return undefined;
  try {
    return execFileSync('git', ['-C', folder, 'rev-parse', '--abbrev-ref', 'HEAD'], {
      encoding: 'utf8',
      timeout: 3000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return undefined;
  }
}

export function renderBrief(item: Item, brief: Brief, gitBranch?: string): string {
  const prompts = [...brief.prompts];
  let replies = brief.replies.slice(-REPLIES);
  const render = () =>
    [
      `# Handoff: ${item.label}`,
      '',
      `From a ${sources[item.kind].name} session (${item.id}).`,
      item.folder ? `Folder: ${item.folder}` : '',
      gitBranch ? `Git branch: ${gitBranch}` : '',
      '',
      'The code is already on disk. Read this, check the current state of the files, then continue the task.',
      '',
      '## User prompts, oldest first',
      '',
      ...prompts.map((p, i) => `### ${i + 1}\n\n${p.trim()}\n`),
      '## Last replies of the previous agent',
      '',
      ...replies.map((r) => `${r.trim()}\n\n---\n`),
      '## Files edited',
      '',
      ...(brief.files.length ? brief.files.map((f) => `- ${f}`) : ['None recorded.']),
      '',
    ]
      .filter((l, i, a) => l !== '' || a[i - 1] !== '')
      .join('\n');
  let text = render();
  while (Buffer.byteLength(text) > CAP && (replies.length || prompts.length > 1)) {
    if (replies.length) replies = replies.slice(1);
    else prompts.splice(1, 1);
    text = render();
  }
  if (Buffer.byteLength(text) <= CAP) return text;
  const mark = '\n\n[Truncated]\n';
  return new TextDecoder().decode(Buffer.from(text).subarray(0, CAP - mark.length), { stream: true }) + mark;
}

export async function continueIn(item: Item, storage: string): Promise<void> {
  const target: Kind = item.kind === 'claude' ? 'codex' : 'claude';
  const to = sources[target];
  if (!vscode.extensions.getExtension(EXTENSION_ID[target]))
    throw new Error(`The ${to.name} extension is not installed.`);
  const ok = await vscode.window.showWarningMessage(
    `Continue "${item.label}" in ${to.name}?`,
    {
      modal: true,
      detail: `A brief with this session's prompts, last replies and edited files is written to disk and given to ${to.name}, so it is sent to ${VENDOR[target]}. Prompts may contain secrets.`,
    },
    'Continue',
  );
  if (ok !== 'Continue') return;
  const brief = item.kind === 'claude' ? await claudeBrief(item.file!) : await codexBrief(item.id);
  const dir = path.join(storage, 'handoff');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${item.kind}-${safeId(item.id)}-${Date.now()}.md`);
  fs.writeFileSync(file, renderBrief(item, brief, branch(item.folder)));
  const prompt = `Continue the work described in ${file}. Read it first.`;
  if (target === 'claude') {
    if (item.folder && !isOpenFolder(item.folder) && !folderMissing(item.folder)) {
      const shellPath = claudeBinary();
      if (!shellPath) throw new Error(`Claude Code was not found. Open ${item.folder} in VS Code and try again.`);
      vscode.window.createTerminal({ name: to.name, cwd: item.folder, shellPath, shellArgs: [prompt] }).show();
      return;
    }
    await vscode.commands.executeCommand(
      'claude-vscode.editor.open',
      undefined,
      prompt,
      undefined,
      undefined,
      undefined,
      {
        programmatic: 'honor-preferred-location',
      },
    );
    return;
  }
  const threadId = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'Starting the Codex chat…' },
    () => startCodex(item, file),
  );
  const uri = vscode.Uri.from({ scheme: 'openai-codex', authority: 'route', path: `/local/${threadId}` });
  await vscode.commands.executeCommand('vscode.openWith', uri, 'chatgpt.conversationEditor');
}

async function startCodex(item: Item, file: string): Promise<string> {
  const { thread } = await codexClient.call<{ thread: { id: string } }>(
    'thread/start',
    item.folder ? { cwd: item.folder } : {},
  );
  await codexClient.call('thread/name/set', { threadId: thread.id, name: `↪ ${item.label}` });
  const text = `Read ${file}: a handoff from a Claude Code session. Summarise where the work stands and what you will do next, then wait for my go-ahead before changing anything.`;
  await codexClient.call('turn/start', { threadId: thread.id, input: [{ type: 'text', text }] });
  let status: string | undefined;
  for (let i = 0; i < WAIT_STEPS; i++) {
    try {
      const turns = await codexClient.call<Turns>('thread/turns/list', { threadId: thread.id, limit: 1 });
      status = turns.data[0]?.status;
    } catch {
      break;
    }
    if (status && status !== 'inProgress') break;
    await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
  }
  if (status === 'failed' || status === 'interrupted')
    vscode.window.showWarningMessage(`The Codex turn ${status}. Ask Codex to read the brief again.`);
  else if (status !== 'completed')
    vscode.window.showWarningMessage('Codex is still reading the brief. Its reply will appear in the chat.');
  return thread.id;
}
