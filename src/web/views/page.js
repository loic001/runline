// Puts the views on the page.

import { h, render } from '../lib/h.js';
import { holdPlace } from '../lib/place.js';
import { agentView } from './agent.js';
import { drawer } from './drawer.js';
import { header } from './header.js';
import { markTitle, markView } from './marks.js';
import { fold } from './fold.js';
import { liveList } from './live.js';
import { needsList } from './needs.js';
import { planTable, planView } from './plans.js';
import { projectSwitch } from './projects.js';
import { summaryStrip } from './summary.js';
import { runStrips } from './runs.js';
import { foot } from './sources.js';
import { stoppedList } from './stopped.js';
import { timeline } from './timeline.js';
import { tip, tipPlace } from './tip.js';
import { crewWords } from '../model/words.js';
import { machineList, machineView } from './machines.js';
import { workList } from './work.js';

const byId = (id) => document.getElementById(id);

export function draw(m) {
  const { s, narrow } = m;
  const opened = m.board ? openedView(m) : null;
  document.body.classList.toggle('open', Boolean(opened));
  document.body.classList.toggle('stale', m.stale);
  document.title = titleOf(m);

  const keep = holdPlace(document.querySelector('.drawer-scroll'), '.entry');
  const aside = byId('drawer');
  aside.hidden = !opened;
  for (const [name, value] of Object.entries({ role: narrow ? 'dialog' : 'region', 'aria-modal': narrow ? 'true' : null, 'aria-labelledby': 'drawer-title' })) {
    if (value === null) aside.removeAttribute(name);
    else aside.setAttribute(name, value);
  }
  byId('app').inert = Boolean(opened && narrow);
  render(aside, opened ?? []);
  render(byId('app'), page(m));
  keep();

  // For a screen reader; on a small screen the focus goes in instead.
  const said = opened && !narrow ? `Opened: ${byId('drawer-title').textContent}` : '';
  if (byId('said').textContent !== said) byId('said').textContent = said;

  const box = byId('tip');
  box.hidden = !s.hover;
  if (s.hover) {
    render(box, tip(s.hover));
    Object.assign(box.style, tipPlace(s.hover, { width: innerWidth, height: innerHeight }));
  }
}

/**
 * Work first, machines second, logs last: the summary, the plans, what waits beside the
 * machines, the agents at work; what stopped and the timeline open on demand.
 */
function page(m) {
  const { s, board, act, now, status } = m;
  const bad = (m.notes ?? []).filter((n) => n.tone === 'bad').map((n) => n.label);
  const projects = projectSwitch({ choices: m.choices ?? [], chosen: m.project ?? null, act });
  const head = header({ title: s.known.title, status, readAt: m.readAt > 0 ? m.readAt : null, now, bad, projects, update: s.known.update });
  if (!board) return [head];
  const many = m.machines.many;
  const open = (key) => s.folds.has(key);
  const { open: stopped, again, older } = board.stopped;
  return [
    head,
    summaryStrip({ summary: m.summary, now, act, limited: m.work?.answering ? m.work.limited : [] }),
    planTable({ rows: m.rows, now, act, all: open('plans'), project: m.projectLabel }),
    h('div', { class: 'columns', key: 'columns' },
      needsList({ needs: board.needs, now, pending: m.pending, failed: bad, act, many, machineOf: m.machineOf, all: open('needs'), answering: { on: Boolean(s.token), sent: s.sent, stale: m.stale } }),
      machineList({ machines: m.machines, filter: s.filter, now, act })),
    workList({ work: m.work ?? null, now, alone: !m.machines.list.length }),
    liveList({ live: board.live, now, status, pending: m.pending, failed: bad, act, many, machines: m.machines.list, filter: s.filter, show: s.agentsShow, all: open('agents') }),
    stopped.length || again.length || older.length ? fold({
      key: 'stopped', title: 'Stopped', count: stopped.length, note: stopped.length ? 'no later try found in their run' : null, open: open('stopped'), act,
      body: () => stoppedList({ stopped: board.stopped, now, expanded: s.expanded, act, many, bare: true }),
    }) : null,
    fold({
      key: 'timeline', title: 'Timeline', note: timelineNote(board), open: open('timeline'), act,
      body: () => [
        runStrips({ runs: board.runs.filter((r) => r.phases.length), filter: s.filter, now, act }),
        timeline({ ...m, failed: bad, filter: s.filter, selected: s.detail?.attemptId ?? null, kin: s.hover?.agentId ?? s.agent, pick: s.pick, manyRuns: new Set(m.lanes.map((l) => l.runId)).size > 1, many }),
      ],
    }),
    foot({ notes: m.notes, worktrees: m.state.events.filter((e) => e.kind === 'worktree') }),
  ];
}

/** What the timeline holds, said when it is closed. */
function timelineNote({ bars, counts }) {
  if (!bars.length) return 'nothing yet';
  const cut = counts.cut ? `, ${counts.cut} cut` : '';
  return `${bars.length} ${bars.length === 1 ? 'attempt' : 'attempts'}${cut}`;
}

function openedView(m) {
  const { s, board, state, act } = m;
  const machine = s.machine && m.machines.list.find((x) => x.name === s.machine);
  if (machine) {
    const notes = m.notes.filter((n) => m.machineOf(`${n.id}:`) === machine.name);
    return drawer({ title: machine.name, above: 'Machine', id: `machine ${machine.name}`, steps: false, body: machineView({ machine, notes, now: m.now, act, filter: s.filter }), act });
  }
  const marks = s.marks && board.marks.filter((x) => s.marks.includes(x.id));
  if (marks?.length) return drawer({ title: markTitle(marks), above: 'Timeline', id: marks[0].id, steps: false, body: markView({ marks, board, now: m.now, act }), act });
  const plan = s.plan && board.plans.find((p) => p.id === s.plan);
  if (s.plan && plan) return drawer({ title: plan.title, above: 'Plan', id: plan.id, steps: false, body: planView({ plan, state, board, act, est: m.estimates?.plans.get(plan.id) ?? null, now: m.now }), act });
  if (!s.detail) return null;
  const agent = s.detail.agent ?? state.agents.find((a) => a.id === s.agent);
  const run = state.runs.find((r) => r.id === agent?.runId);
  return drawer({
    title: agent?.label ?? 'Agent', above: [run?.title, agent?.lane].filter(Boolean).join(', '), id: s.detail.agentId, steps: true,
    body: agentView({ detail: s.detail, state, board, many: m.machines.many, now: m.now, stale: m.stale, logFilter: s.logFilter, expanded: s.expanded, act }), act,
  });
}

function titleOf({ s, board, status }) {
  const name = s.known.title ?? 'runline';
  if (!board || status !== 'live') return status === 'live' || status === 'opening' ? name : `Reading stopped, ${name}`;
  const says = [crewWords(board.crew), board.needs.length && `${board.needs.length} waiting`].filter(Boolean).join(', ');
  return says ? `${says}, ${name}` : name;
}
