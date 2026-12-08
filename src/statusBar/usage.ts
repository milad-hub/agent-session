import * as vscode from 'vscode';
import type { Kind, Usage } from '../sources/types';
import { clock, relativeTime } from '../util/time';
import type { SessionsView } from '../view/sessionsView';

const HOUR = 60 * 60 * 1000;
const FULL = '#F14C4C';

const STATUS: Record<Kind, { name: string; color: string; priority: number }> = {
  claude: { name: 'Claude Code', color: '#FF8A00', priority: 102 },
  codex: { name: 'Codex', color: '#33B5FF', priority: 101 },
};

export function meter(percent: number): string {
  return `$(agent-bar-${Math.round(Math.max(0, Math.min(100, percent)) / 2)})`;
}

export function usageTooltip(kind: Kind, u: Usage): vscode.MarkdownString {
  const md = new vscode.MarkdownString();
  md.appendMarkdown(`**${STATUS[kind].name}**${u.plan ? ` · ${u.plan}` : ''}\n\n`);
  for (const l of u.limits || []) {
    const when = l.resetsAt
      ? ` · resets in **${clock(l.resetsAt - Date.now())}** (${new Date(l.resetsAt).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })})`
      : '';
    md.appendMarkdown(`${l.label}: **${l.percent}%** used${when}\n\n`);
  }
  for (const line of u.extra || []) md.appendMarkdown(`${line}\n\n`);
  if (u.stale && u.note) md.appendMarkdown(`$(history) ${u.note}\n\n`);
  if (u.error) md.appendMarkdown(`$(warning) ${u.error}\n\n`);
  if (u.email) md.appendMarkdown(`${u.email}\n\n`);
  const updated = u.at ? `Updated ${relativeTime(u.at) === 'now' ? 'just now' : `${relativeTime(u.at)} ago`} · ` : '';
  const retry = kind === 'claude' ? '**Click to recheck local usage**' : '**Click to retry**';
  md.appendMarkdown(updated + (u.error || !u.limits?.length ? retry : 'click to open sessions'));
  md.supportThemeIcons = true;
  return md;
}

export function usageStatusBar(provider: SessionsView): vscode.Disposable[] {
  const items: Partial<Record<Kind, vscode.StatusBarItem>> = {};
  for (const kind of provider.kinds) {
    const s = STATUS[kind];
    const item = vscode.window.createStatusBarItem(
      `agentSession.usage.${kind}`,
      vscode.StatusBarAlignment.Right,
      s.priority,
    );
    item.name = `${s.name} usage`;
    item.color = s.color;
    item.command = { command: 'agentSession.showUsage', title: 'Show usage', arguments: [kind] };
    items[kind] = item;
  }
  const paint = (kind: Kind) => {
    const item = items[kind];
    const u = provider.usage[kind];
    if (!item) return;
    if (!u) return item.hide();
    const session = (u.limits || []).find((l) => l.label === 'Session (5hr)') || (u.limits || [])[0];
    item.color = session && session.percent >= 100 ? FULL : STATUS[kind].color;
    item.text = session
      ? `${meter(session.percent)}${session.percent}%${u.stale ? ' $(history)' : ''}`
      : `${meter(0)}$(warning)`;
    item.tooltip = usageTooltip(kind, u);
    item.show();
  };
  provider.onUsage = paint;
  provider.retryUsage = async (kind) => {
    if (items[kind]) items[kind].text = `${meter(0)}$(sync~spin)`;
    await provider.recheckUsage(kind);
  };
  const poll = () => {
    provider.freshenClaude(HOUR);
    provider.kinds.forEach((kind) => provider.refreshUsage(kind));
  };
  poll();
  const timer = setInterval(() => {
    poll();
    provider.kinds.forEach(paint);
  }, 60 * 1000);
  return [...(Object.values(items) as vscode.StatusBarItem[]), { dispose: () => clearInterval(timer) }];
}
