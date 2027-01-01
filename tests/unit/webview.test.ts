import * as fs from 'fs';
import type { JSDOM as Dom } from 'jsdom';
import { tempHome } from '../fixtures/env';
import { load } from '../fixtures/impl';

const { JSDOM }: typeof import('jsdom') = (globalThis as any).nodeRequire('jsdom');
const coveredPanel: (html: string, coverage: unknown) => string = jest.requireActual('../fixtures/coveredPanel');

tempHome();
const m = load();
const open: Dom[] = [];

const row = (key: string, title: string) => ({
  key,
  title,
  pinned: false,
  locked: false,
  place: '',
  when: Date.now(),
  date: '1 Jan, 10:00',
  tooltip: '',
});
const rows = [row('k1', 'Alpha'), row('k2', 'Beta'), row('k3', 'Gamma')];

function panel(state?: Record<string, unknown>) {
  const posted: any[] = [];
  const dom = new JSDOM(coveredPanel(m.html('claude', ['claude', 'codex']), (globalThis as any).__coverage__), {
    runScripts: 'dangerously',
    beforeParse(window) {
      Object.assign(window, {
        __coverage__: (globalThis as any).__coverage__,
        acquireVsCodeApi: () => ({
          postMessage: (msg: unknown) => posted.push(msg),
          getState: () => state,
          setState: () => {},
        }),
      });
    },
  });
  open.push(dom);
  const { window } = dom;
  const doc = window.document;
  const list = doc.getElementById('list')!;
  const search = doc.getElementById('search') as HTMLInputElement;
  const find = (title: string) =>
    [...doc.querySelectorAll<HTMLElement>('.row')].find((r) => r.querySelector('.title')!.textContent === title)!;
  return {
    posted,
    send: (data: unknown) => window.dispatchEvent(new window.MessageEvent('message', { data })),
    click: (title: string, init: MouseEventInit = {}, type = 'click') =>
      find(title).dispatchEvent(new window.MouseEvent(type, { bubbles: true, ...init })),
    button: (title: string, name: string) => find(title).querySelector<HTMLElement>(`button[title="${name}"]`)!.click(),
    type: (text: string) => {
      search.value = text;
      search.dispatchEvent(new window.Event('input'));
    },
    key: (key: string, from: Element = list) =>
      from.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true })),
    buttonOf: (title: string, name: string) => find(title).querySelector(`button[title="${name}"]`)!,
    context: (title: string) => JSON.parse(find(title).dataset.vscodeContext!),
    last: () => posted.filter((msg) => msg.type !== 'rows').at(-1),
    drawn: () => posted.filter((msg) => msg.type === 'rows').at(-1),
    buttons: (title: string) => [...find(title).querySelectorAll('button')].map((b) => b.title),
    placeholder: () => search.placeholder,
    text: () => list.textContent,
  };
}

afterEach(() => open.splice(0).forEach((dom) => dom.window.close()));

describe('panel script', () => {
  it('tells the host which rows it drew, after the search and Missing folder', () => {
    const p = panel();
    const drawn = (keys: string[], extra = {}) => ({
      type: 'rows',
      kind: 'claude',
      scope: 'repo',
      archived: false,
      keys,
      ...extra,
    });
    expect(p.drawn()).toEqual(drawn([]));
    p.send({ type: 'data', kind: 'claude', sessions: rows, scope: 'repo' });
    expect(p.drawn()).toEqual(drawn(['k1', 'k2', 'k3']));
    p.type('bet');
    expect(p.drawn()).toEqual(drawn(['k2']));
    p.type('nothing like it');
    expect(p.drawn()).toEqual(drawn([]));
    p.type('');
    p.send({ type: 'data', kind: 'claude', sessions: [rows[0], { ...rows[1], missing: true }], scope: 'all' });
    open[0].window.document.getElementById('missing')!.click();
    expect(p.drawn()).toEqual(drawn(['k2'], { scope: 'all' }));
    p.send({ type: 'data', kind: 'claude', sessions: rows, scope: 'all', error: 'broken' });
    expect(p.drawn()).toEqual(drawn([], { scope: 'all' }));
    p.send({ type: 'data', kind: 'claude', sessions: rows, scope: 'repo' });
    p.send({ type: 'setTab', kind: 'codex' });
    expect(p.drawn()).toEqual(drawn([], { kind: 'codex' }));
  });

  it('collapses the usage card to the 5-hour limit, high limits and credits, and remembers it', () => {
    const p = panel();
    const doc = open[0].window.document;
    const box = doc.getElementById('usage')!;
    const toggle = doc.getElementById('usage-toggle')!;
    const kept = () =>
      [...doc.querySelectorAll('#usage-body > :not(.u-fold)')].map(
        (el) => el.querySelector('.u-label')?.textContent ?? el.textContent,
      );
    const limits = (session: number) => ({
      type: 'usage',
      kind: 'claude',
      usage: {
        email: 'a@b',
        limits: [
          { label: 'Session (5hr)', percent: session },
          { label: 'Opus', percent: 37 },
          { label: 'Weekly (Opus)', percent: 80 },
        ],
        credits: { percent: 10, spent: '$1' },
        extra: ['x'],
        error: 'boom',
      },
    });
    p.send(limits(10));
    expect(kept()).toEqual(['5-hour limit', 'Weekly limit', 'boom']);
    p.send(limits(85));
    expect(kept()).toEqual(['5-hour limit', 'Weekly limit', 'Usage credits', 'boom']);
    p.send({
      type: 'usage',
      kind: 'claude',
      usage: { limits: [{ label: '2h window', percent: 1, windowMs: 7200000 }] },
    });
    expect(kept()).toEqual(['2h window']);
    toggle.click();
    expect(box.classList.contains('collapsed')).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.title).toBe('Expand');
    toggle.click();
    expect(box.classList.contains('collapsed')).toBe(false);
    expect(toggle.title).toBe('Collapse');
  });

  it('drops the error of a list when another one loads', () => {
    const failed = () => {
      const p = panel();
      p.send({ type: 'data', kind: 'claude', sessions: [], scope: 'repo', error: 'broken' });
      expect(p.text()).toBe('broken');
      return { ...p, doc: open.at(-1)!.window.document };
    };
    const byTab = failed();
    byTab.doc.querySelector<HTMLElement>('.tabs [data-kind="codex"]')!.click();
    expect(byTab.posted.at(-1)).toEqual({ type: 'tab', kind: 'codex' });
    const byScope = failed();
    byScope.doc.querySelector<HTMLElement>('.scope [data-scope="all"]')!.click();
    const byArchive = failed();
    byArchive.send({ type: 'setArchived', archived: true });
    const byHost = failed();
    byHost.send({ type: 'setTab', kind: 'codex' });
    expect([byTab, byScope, byArchive, byHost].map((p) => p.text())).toEqual(Array(4).fill('Loading…'));
  });

  it('clears the highlighted rows when the host clears the selection', () => {
    const p = panel();
    p.send({ type: 'data', kind: 'claude', sessions: rows, scope: 'repo' });
    p.click('Alpha', { ctrlKey: true });
    const marked = () => open[0].window.document.querySelectorAll('.row.selected').length;
    expect(marked()).toBe(1);
    p.send({ type: 'deselect' });
    expect(marked()).toBe(0);
  });

  it('selects a range with Shift, and the clicked row with a right-click outside the selection', () => {
    const p = panel();
    p.send({ type: 'data', kind: 'claude', sessions: rows, scope: 'repo' });
    p.click('Alpha', { ctrlKey: true });
    p.click('Gamma', { shiftKey: true });
    expect(p.last()).toEqual({ type: 'select', keys: ['k1', 'k2', 'k3'] });
    p.click('Beta', { ctrlKey: true });
    const right = (title: string) => p.click(title, {}, 'contextmenu');
    const sent = p.posted.length;
    right('Alpha');
    expect(p.posted).toHaveLength(sent);
    right('Beta');
    expect(p.last()).toEqual({ type: 'select', keys: ['k2'] });
  });

  it('marks the active tab for screen readers and colours a percent from 80 %', () => {
    const p = panel();
    const doc = open[0].window.document;
    const pressed = () => [...doc.querySelectorAll('.tabs button')].map((b) => b.getAttribute('aria-pressed'));
    expect(pressed()).toEqual(['true', 'false']);
    p.send({ type: 'setTab', kind: 'codex' });
    expect(pressed()).toEqual(['false', 'true']);
    const limits = [79, 80, 100].map((percent) => ({ label: `${percent}`, percent }));
    p.send({ type: 'usage', kind: 'codex', usage: { limits } });
    expect([...doc.querySelectorAll('.u-pct')].map((el) => el.className)).toEqual([
      'u-pct',
      'u-pct high',
      'u-pct full',
    ]);
  });

  it('links to the usage page for Codex with limits, and for Claude with credits', () => {
    const p = panel();
    const doc = open[0].window.document;
    const link = () => doc.querySelector<HTMLElement>('.u-link');
    p.send({ type: 'usage', kind: 'claude', usage: { limits: [{ label: 'x', percent: 1 }] } });
    expect(link()).toBeNull();
    p.send({ type: 'usage', kind: 'claude', usage: { credits: { percent: 1, spent: '$1' } } });
    expect(link()!.textContent).toBe('Manage usage on claude.ai');
    p.send({ type: 'setTab', kind: 'codex' });
    p.send({ type: 'usage', kind: 'codex', usage: { error: 'x' } });
    expect(link()).toBeNull();
    p.send({ type: 'usage', kind: 'codex', usage: { limits: [{ label: 'x', percent: 1 }] } });
    expect(link()!.textContent).toBe('Manage usage on chatgpt.com');
    link()!.click();
    expect(p.last()).toEqual({ type: 'manage' });
  });

  it('passes a restored search on to the host', () => {
    const p = panel({ q: 'login' });
    expect(p.posted).toContainEqual({ type: 'query', q: 'login' });
  });

  it('counts down to a reset in whole seconds', () => {
    const p = panel();
    const doc = open[0].window.document;
    const count = (ms: number) => {
      p.send({
        type: 'usage',
        kind: 'claude',
        usage: { limits: [{ label: 'Session (5hr)', percent: 5, resetsAt: Date.now() + ms }] },
      });
      return doc.querySelector('.u-count')!.textContent;
    };
    expect(count(30_000)).toBe('in 30s');
    expect(count(59 * 60_000 + 59_000)).toBe('in 59m 59s');
    expect(count(2 * 3600_000 + 5 * 60_000)).toBe('in 2h 5m 0s');
    expect(count(26 * 3600_000)).toBe('in 1d 2h');
  });

  it('changes the selection on the rows it has, without rebuilding the list', () => {
    const p = panel();
    p.send({ type: 'data', kind: 'claude', sessions: rows, scope: 'repo' });
    const doc = open[0].window.document;
    const before = [...doc.querySelectorAll('.row')];
    p.click('Beta');
    p.click('Gamma', { ctrlKey: true });
    const after = [...doc.querySelectorAll('.row')];
    expect(after).toEqual(before);
    expect(after.map((r) => r.classList.contains('selected'))).toEqual([false, true, true]);
    p.click('Gamma', { ctrlKey: true });
    expect(after[2].hasAttribute('aria-current')).toBe(false);
  });

  it('switches scope, says so to the host, and searches folder names too', () => {
    const p = panel();
    const doc = open[0].window.document;
    const [repo, all] = [...doc.querySelectorAll<HTMLButtonElement>('.scope button')];
    expect(repo.getAttribute('aria-pressed')).toBe('true');
    repo.click();
    expect(p.posted.filter((m) => m.type === 'scope')).toEqual([]);
    all.click();
    expect(p.last()).toEqual({ type: 'scope', scope: 'all' });
    expect(all.getAttribute('aria-pressed')).toBe('true');
    expect(p.text()).toContain('Loading');
    p.send({ type: 'data', kind: 'claude', scope: 'repo', sessions: [] });
    expect(repo.getAttribute('aria-pressed')).toBe('true');
    expect(p.text()).toBe('No sessions for this repo.');
    p.send({
      type: 'data',
      kind: 'claude',
      scope: 'all',
      sessions: [{ ...row('k1', 'Alpha'), place: 'api' }, row('k2', 'Beta')],
    });
    p.type('API');
    expect(p.text()).toContain('Alpha');
    expect(p.text()).not.toContain('Beta');
    expect(p.last()).toEqual({ type: 'query', q: 'API' });
    p.type('');
    const missing = doc.getElementById('missing') as HTMLButtonElement;
    expect(missing.hidden).toBe(false);
    p.send({
      type: 'data',
      kind: 'claude',
      scope: 'all',
      sessions: [{ ...row('k1', 'Alpha'), missing: true }, row('k2', 'Beta')],
    });
    missing.click();
    expect(p.last()).toEqual({ type: 'missing', on: true });
    expect(missing.getAttribute('aria-pressed')).toBe('true');
    expect(p.text()).not.toContain('Beta');
    missing.click();
    expect(p.text()).toContain('Beta');
    p.type('zzz');
    p.send({ type: 'data', kind: 'claude', scope: 'all', sessions: [] });
    expect(p.text()).toBe('No sessions.');
  });

  it('moves with the arrow keys, scrolls the row into view and marks it for screen readers', () => {
    const p = panel();
    const { window } = open[0];
    const scrolled: string[] = [];
    window.HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      scrolled.push(this.dataset.key!);
    };
    p.send({ type: 'data', kind: 'claude', sessions: rows });
    p.key('ArrowDown');
    p.key('ArrowDown');
    const doc = window.document;
    expect([...doc.querySelectorAll('[aria-current="true"]')].map((r) => (r as HTMLElement).dataset.key)).toEqual([
      'k2',
    ]);
    expect(scrolled.at(-1)).toBe('k2');
  });

  it('focuses the search box on / and clears it on Escape', () => {
    const p = panel();
    const doc = open[0].window.document;
    const search = doc.getElementById('search') as HTMLInputElement;
    p.send({ type: 'data', kind: 'claude', sessions: rows });
    p.key('/');
    expect(doc.activeElement).toBe(search);
    p.type('Al');
    expect(p.text()).not.toContain('Beta');
    p.key('/', search);
    p.key('Escape', search);
    expect(search.value).toBe('');
    expect(p.text()).toContain('Beta');
    p.key('Escape', search);
    expect(search.value).toBe('');
  });

  it('shows the age of each row, with the folder name when given', () => {
    const p = panel();
    const at = (title: string, ago: number, place = '') => ({ ...row(title, title), when: Date.now() - ago, place });
    p.send({
      type: 'data',
      kind: 'claude',
      sessions: [
        at('A', 59e3),
        at('B', 60e3),
        at('C', 3599e3),
        at('D', 3600e3, 'repo'),
        at('E', 86399e3),
        at('F', 3 * 86400e3),
      ],
    });
    const doc = open[0].window.document;
    expect([...doc.querySelectorAll('.time')].map((t) => t.textContent)).toEqual([
      'now · 1 Jan, 10:00',
      '1m · 1 Jan, 10:00',
      '59m · 1 Jan, 10:00',
      'repo · 1h · 1 Jan, 10:00',
      '23h · 1 Jan, 10:00',
      '3d · 1 Jan, 10:00',
    ]);
  });

  it('opens a clicked row by its key and puts the key in the context menu data', () => {
    const p = panel();
    p.send({ type: 'data', kind: 'claude', sessions: rows });
    p.click('Alpha');
    expect(p.posted.slice(-2)).toEqual([
      { type: 'select', keys: ['k1'] },
      { type: 'open', key: 'k1' },
    ]);
    expect(p.context('Beta')).toMatchObject({ webviewSection: 'session', key: 'k2', agentSessionKind: 'claude' });
    expect(p.context('Beta')).not.toHaveProperty('single');
  });

  it('shows archived rows with only a delete button and says when there are none', () => {
    const p = panel();
    p.send({ type: 'setTab', kind: 'codex' });
    p.send({ type: 'data', kind: 'codex', archived: true, sessions: [rows[0]] });
    expect(p.context('Alpha')).toMatchObject({ agentSessionArchived: true });
    expect(p.buttons('Alpha')).toEqual(['Delete']);
    expect(p.placeholder()).toBe('Search archived sessions');
    p.send({ type: 'data', kind: 'codex', archived: true, sessions: [] });
    expect(p.text()).toBe('No archived sessions for this repo.');
    p.send({ type: 'data', kind: 'codex', archived: true, sessions: [rows[0]] });
    p.click('Alpha');
    const count = p.posted.length;
    p.key('F2');
    expect(p.posted).toHaveLength(count);
    p.send({ type: 'setArchived', archived: false });
    expect(p.text()).toBe('Loading…');
    expect(p.placeholder()).toBe('Search sessions');
    p.send({ type: 'data', kind: 'codex', sessions: [rows[0]] });
    expect(p.context('Alpha')).toMatchObject({ agentSessionArchived: false });
    expect(p.buttons('Alpha')).toEqual(['Pin', 'Lock', 'Rename', 'Export Codex session', 'Delete']);
    expect(p.placeholder()).toBe('Search sessions');
  });

  it('marks Codex rows and locked rows for the Archive menu entry', () => {
    const p = panel();
    p.send({ type: 'setTab', kind: 'codex' });
    p.send({ type: 'data', kind: 'codex', sessions: [rows[0], { ...rows[1], locked: true }] });
    expect(p.context('Alpha')).toMatchObject({ agentSessionKind: 'codex', agentSessionLocked: false });
    expect(p.context('Beta')).toMatchObject({ agentSessionKind: 'codex', agentSessionLocked: true });
    const menu = JSON.parse(fs.readFileSync('package.json', 'utf8')).contributes.menus['webview/context'];
    expect(menu.find((e: any) => e.command === 'agentSession.archive').when).toBe(
      "webviewId == 'agentSession.sessions' && webviewSection == 'session' && !agentSessionLocked && !agentSessionArchived",
    );
  });

  it('sends a row button for its own row only, even inside a selection', () => {
    const p = panel();
    p.send({ type: 'data', kind: 'claude', sessions: rows });
    p.click('Alpha');
    p.click('Beta', { ctrlKey: true });
    expect(p.last()).toEqual({ type: 'select', keys: ['k1', 'k2'] });
    p.button('Alpha', 'Rename');
    expect(p.last()).toEqual({ type: 'cmd', cmd: 'rename', key: 'k1', single: true });
    p.button('Beta', 'Delete');
    expect(p.last()).toEqual({ type: 'cmd', cmd: 'delete', key: 'k2', single: true });
  });

  it('drops rows hidden by the search from the selection and tells the host', () => {
    const p = panel();
    p.send({ type: 'data', kind: 'claude', sessions: rows });
    p.click('Alpha');
    p.click('Beta', { ctrlKey: true });
    p.type('bet');
    expect(p.last()).toEqual({ type: 'select', keys: ['k2'] });
  });

  it('drops a selected row that a refresh hides', () => {
    const p = panel();
    p.type('a');
    p.send({ type: 'data', kind: 'claude', sessions: rows });
    p.click('Alpha');
    p.click('Beta', { ctrlKey: true });
    p.send({ type: 'data', kind: 'claude', sessions: [rows[0], row('k2', 'Bxx'), rows[2]] });
    expect(p.last()).toEqual({ type: 'select', keys: ['k1'] });
  });

  it('acts with the keyboard only on a selected, visible row', () => {
    const p = panel();
    p.send({ type: 'data', kind: 'claude', sessions: rows });
    p.click('Alpha');
    p.click('Beta', { ctrlKey: true });
    p.key('Delete');
    expect(p.last()).toEqual({ type: 'cmd', cmd: 'delete', key: 'k2' });
    p.key('F2');
    expect(p.last()).toEqual({ type: 'cmd', cmd: 'rename', key: 'k2', single: true });
    p.key('Enter');
    expect(p.last()).toEqual({ type: 'open', key: 'k2' });
    p.type('alp');
    const count = p.posted.length;
    p.key('Delete');
    p.key('F2');
    p.key('Enter');
    expect(p.posted).toHaveLength(count);
  });

  it('ignores keys pressed on a row button', () => {
    const p = panel();
    p.send({ type: 'data', kind: 'claude', sessions: rows });
    p.click('Alpha');
    const count = p.posted.length;
    p.key('Delete', p.buttonOf('Beta', 'Rename'));
    p.key('Enter', p.buttonOf('Beta', 'Rename'));
    expect(p.posted).toHaveLength(count);
  });

  it('does not act on a row deselected with Ctrl-click', () => {
    const p = panel();
    p.send({ type: 'data', kind: 'claude', sessions: rows });
    p.click('Alpha');
    p.click('Beta', { ctrlKey: true });
    p.click('Beta', { ctrlKey: true });
    const count = p.posted.length;
    p.key('Delete');
    expect(p.posted).toHaveLength(count);
  });
});
