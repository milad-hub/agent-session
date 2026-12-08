import * as vscode from 'vscode';
import { sources } from '../sources';
import type { Kind, Limit, Usage } from '../sources/types';
import { clock, locale, relativeTime } from '../util/time';
import type { SessionsView } from '../view/sessionsView';

const HOUR = 60 * 60 * 1000;
const STALE = 15 * 60 * 1000;

export function meter(percent: number): string {
  return `$(agent-bar-${Math.round(Math.max(0, Math.min(100, percent)) / 2)})`;
}

export function pace(l: Limit): string {
  if (!l.windowMs || !l.resetsAt || l.resetsAt <= Date.now()) return '';
  const gone = Math.max(0, Math.min(100, Math.round(100 - ((l.resetsAt - Date.now()) / l.windowMs) * 100)));
  const verdict = l.percent > gone + 5 ? 'ahead of pace' : l.percent < gone - 5 ? 'under pace' : 'on pace';
  return `, ${gone}% of the window gone: ${verdict}`;
}

export function usageTooltip(kind: Kind, u: Usage): vscode.MarkdownString {
  const md = new vscode.MarkdownString();
  md.appendMarkdown(`**${sources[kind].name}**${u.plan ? ` · ${u.plan}` : ''}\n\n`);
  for (const l of u.limits || []) {
    if (l.resetsAt && l.resetsAt <= Date.now()) {
      md.appendMarkdown(`${l.label}: reset, not measured since\n\n`);
      continue;
    }
    const when = l.resetsAt
      ? ` · resets in **${clock(l.resetsAt - Date.now())}** (${new Date(l.resetsAt).toLocaleString(locale(), { weekday: 'short', hour: 'numeric', minute: '2-digit' })})`
      : '';
    md.appendMarkdown(`${l.label}: **${l.percent}%** used${when}${pace(l)}\n\n`);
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
  for (const kind of Object.keys(sources) as Kind[]) {
    const s = sources[kind];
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
    if (!u || !provider.kinds.includes(kind)) return item.hide();
    const session = (u.limits || []).find((l) => l.label === 'Session (5hr)') || (u.limits || [])[0];
    const reset = !!session?.resetsAt && session.resetsAt <= Date.now();
    const old = u.stale || (!!u.at && Date.now() - u.at > STALE);
    item.text = !session
      ? `${meter(0)}$(warning)`
      : reset
        ? `${meter(0)}reset`
        : `${meter(session.percent)}${session.percent}%${old ? ' $(history)' : ''}`;
    item.color = old && !reset ? new vscode.ThemeColor('disabledForeground') : sources[kind].color;
    item.backgroundColor =
      session && !reset && session.percent > 90 ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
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
    (Object.keys(items) as Kind[]).forEach(paint);
  }, 60 * 1000);
  return [...(Object.values(items) as vscode.StatusBarItem[]), { dispose: () => clearInterval(timer) }];
}
