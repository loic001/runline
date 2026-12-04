// The page: what is known, what is chosen, and the drawing of both.

import { createActions } from './actions.js';
import { createAnswering } from './answers.js';
import { connect } from './connection.js';
import { createDetail } from './detail.js';
import { createDom } from './dom.js';
import { attachKeys } from './keys.js';
import { createStore } from './lib/store.js';
import { readAddress, writeAddress } from './model/address.js';
import { NO_FILTER, barsIn, countLooks, firstStart, lastEnd, machineOfSource } from './model/lanes.js';
import { machinesOf } from './model/machines.js';
import { workOf } from './model/work.js';
import { cluster, defaultView, place, windowOf } from './model/layout.js';
import { boardOf, sourceNotes } from './model/board.js';
import { planRows, summaryOf } from './model/overview.js';
import { estimatesOf } from './model/estimates.js';
import { inProject, knownProject, projectChoices } from './model/projects.js';
import { NOTHING, receive, serverNow, statusOf } from './model/live.js';
import { isLive } from './model/words.js';
import { ticks } from './model/time.js';
import { draw } from './views/page.js';

const NARROW = 900;
const chosen = readAddress(location.hash);
const store = createStore({
  known: NOTHING, link: 'live', beat: 0, width: 0, page: innerWidth,
  filter: { ...NO_FILTER, text: chosen.text, looks: chosen.looks, run: chosen.run, machine: chosen.only }, view: chosen.view,
  agent: chosen.agent, plan: chosen.plan, machine: chosen.machine, project: chosen.project, marks: null, detail: null, logFilter: 'all', expanded: new Set(),
  folds: new Set(chosen.open), agentsShow: chosen.agents, // sections opened, and 'stuck' when only those agents show
  token: null, sent: {}, // answers: the token of this page, null when read only; what was sent
  hover: null, pick: null, focusNext: innerWidth < NARROW && (chosen.agent || chosen.plan) ? { drawer: true } : null,
}, (fn) => (document.hidden ? setTimeout(fn, 200) : requestAnimationFrame(fn)));

let drawn = {};
const dom = createDom({ onWidth: (width) => store.set({ width, page: innerWidth }) });
const detail = createDetail({ get, read: () => store.get().detail, write: (d) => store.set({ detail: d }) });
const act = createActions({ store, detail, model: () => drawn, dom });
act.answer = createAnswering({ store, send });
dom.ready(act);

/** Everything the views need, from the store. Pure but for the clock. */
function modelOf(s) {
  const local = Date.now();
  const now = serverNow(s.known, local);
  const status = statusOf(s.known, s.link, local);
  const base = { s, now, status, stale: status !== 'live' && status !== 'opening', narrow: s.page < NARROW, pending: s.known.pending, act };
  const told = s.known.projects;
  const project = knownProject(told, s.project);
  if (!s.known.state) return { ...base, project, choices: projectChoices(told, null) };
  const whole = { ...s.known.state, now };
  const state = inProject(whole, project);
  const estimates = estimatesOf(s.known.state, now, told?.people ?? []);
  const board = boardOf(state, { filter: s.filter, stale: base.stale });
  const clock = { now, first: firstStart(board.bars) };
  const view = s.view ?? defaultView({ ...clock, last: lastEnd(board.bars) });
  const win = windowOf(view, clock);
  const width = Math.max(120, s.width);
  // No bar is placed before the chart has told its width: it would be drawn where it does not stay.
  const all = s.width ? board.lanes.map((lane) => ({ ...lane, ...place(lane.bars, win, width, dom.measure) })) : [];
  const lanes = all.filter((l) => l.placed.length);
  const work = workOf(state);
  const machines = machinesOf(state, board.bars, work);
  const machineOf = machineOfSource(state);
  // With several machines, each source says which one it came from.
  const notes = sourceNotes(state, s.known.pending, now).map((n) => (machines.many ? { ...n, label: `${n.label} on ${machineOf(`${n.id}:`)}` } : n));
  const label = (id) => told?.list.find((p) => p.id === id)?.label ?? id;
  const summary = summaryOf({ est: project ? estimates.projects.get(project) ?? null : estimates.all, board });
  const rows = planRows({ plans: board.plans, estimates: estimates.plans, state, board });
  return {
    ...base, state, board, machines, work, machineOf, clock, project, choices: projectChoices(told, whole), estimates, summary, rows, projectLabel: !project && told?.list.length > 1 ? label : null,
    view, win, width, lanes, here: countLooks(barsIn(board.counted, win)), hiddenLanes: all.length - lanes.length,
    ticks: ticks(win.from, win.to, width), marks: cluster(board.marks, win, width), notes,
    readAt: Math.max(...state.sources.map((x) => x.readAt), -1),
  };
}

store.subscribe((s) => {
  drawn = modelOf(s);
  if (!s.view && drawn.view && !drawn.pending.length && drawn.board.bars.length) store.set({ view: drawn.view });
  draw(drawn, dom);
  // Focus moves once the page shows where it goes.
  if (s.focusNext?.search ? dom.search() : s.focusNext?.drawer ? dom.focusDrawer() : s.focusNext && (dom.focusBack(s.focusNext.bar), true)) store.set({ focusNext: null });
  keepAddress(s);
});

// The address keeps what is chosen. Back closes what was opened.
let written = location.hash;
let wait;
const isOpen = (hash) => /[#&](agent|plan|machine)=/.test(hash);
function keepAddress(s) {
  clearTimeout(wait);
  wait = setTimeout(() => {
    const hash = writeAddress({ ...s.filter, only: s.filter.machine, view: s.view, agent: s.agent, attempt: s.detail?.attemptId ?? null, plan: s.plan, machine: s.machine, project: s.project, open: [...s.folds], agents: s.agentsShow });
    if (hash === written) return;
    const opened = isOpen(hash) && !isOpen(written);
    written = hash;
    history[opened ? 'pushState' : 'replaceState'](null, '', hash || location.pathname);
  }, 250);
}
addEventListener('popstate', () => {
  clearTimeout(wait);
  written = location.hash;
  const { text, looks, run, only, view, agent, attempt, plan, machine, project, open, agents } = readAddress(location.hash);
  if (agent) detail.open(agent, attempt);
  else detail.close();
  store.set({ filter: { text, looks, run, machine: only }, view: view ?? store.get().view, agent, plan, machine, project, marks: null, folds: new Set(open), agentsShow: agents });
});

// What the server says.
const link = connect({
  Source: EventSource, later: (fn) => setTimeout(fn, 5000), onStatus: (l) => store.set({ link: l }),
  probe: async () => (await get('../api/agents/-')).status,
  onMessage(name, message) {
    const before = store.get().known;
    const known = receive(before, name, message, Date.now());
    if (known.resync) return link.again();
    store.set({ known, link: 'live' });
    follow(before.state, known.state);
  },
});

async function get(path) {
  try {
    const res = await fetch(path, { headers: { accept: 'application/json' } });
    return { status: res.status, body: res.ok ? await res.json() : null };
  } catch {
    return { status: 0, body: null };
  }
}

// Answers: only a page that got its token shows the forms.
get('../api/token').then(({ body }) => store.set({ token: typeof body?.token === 'string' ? body.token : null }));

async function send(body) {
  try {
    const res = await fetch('../api/answer', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-runline-token': store.get().token }, body: JSON.stringify(body),
    });
    if (res.ok) return { status: res.status, answer: (await res.json()).answer };
    return { status: res.status, why: (await res.text()).slice(0, 300) };
  } catch {
    return { status: 0 };
  }
}

/** The open agent is read again when the stream says that it changed. */
let first = true;
function follow(before, after) {
  const { agent } = store.get();
  if (!agent) return;
  if (!store.get().detail) {
    // Opened by the address: its source may not be read yet.
    if (!after.agents.some((a) => a.id === agent) && store.get().known.pending.length) return;
    const { attempt, view } = chosen;
    detail.open(agent, attempt).then(() => first && !view && act.reveal(store.get().detail?.attemptId));
    first = false;
    return;
  }
  const of = (state) => JSON.stringify(state?.attempts.filter((t) => t.agentId === agent));
  if (of(before) !== of(after)) detail.refresh();
}

// Times go on between two messages.
setInterval(() => store.set(({ beat }) => ({ beat: beat + 1 })), 1000);
setInterval(() => {
  const { detail: open, known } = store.get();
  const attempt = known.state?.attempts.find((t) => t.id === open?.attemptId);
  const again = open && (isLive(attempt?.state) || open.failing || open.log?.status === 'error' || open.status === 'error');
  if (again && !document.hidden && drawn.status === 'live') detail.refresh();
}, 3000);

addEventListener('resize', () => store.set({ page: innerWidth }));
attachKeys(document, act);
