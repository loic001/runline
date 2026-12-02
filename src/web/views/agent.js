// One agent in the drawer.

import { h } from '../lib/h.js';
import { attemptLook, isLive, why, word } from '../model/words.js';
import { span, when } from '../model/time.js';
import { laterWords } from '../model/stopped.js';
import { barLink } from './marks.js';
import { activity } from './activity.js';

const SAID = {
  loading: 'Reading.', gone: 'This agent is no longer in what the sources keep.',
  error: 'This agent could not be read.', locked: 'This page is no longer allowed. Open the address printed in the terminal.',
};

export function agentView({ detail, state, board, now, stale, logFilter, expanded = new Set(), act, many = false }) {
  if (detail.status !== 'ok') return h('div', { class: 'drawer-body' }, h('p', { class: 'none' }, SAID[detail.status]));
  const { attempts, attemptId, agent } = detail;
  const attempt = attempts.find((t) => t.id === attemptId);
  if (!attempt) return h('div', { class: 'drawer-body' }, h('p', { class: 'none' }, 'It has not started.'));
  const look = attemptLook(attempt, stale);
  const result = attempt.evidence.filter((e) => e.kind === 'result').at(-1);
  const needs = state.needs.filter((n) => n.agentId === agent.id);
  const text = (title, body) => longText({ title, body, open: expanded.has(`${attemptId} ${title}`), toggle: () => act.expand(`${attemptId} ${title}`) });

  return h('div', { class: 'drawer-body' },
    detail.failing ? h('p', { class: 'note bad' }, 'The last reading failed. This is what was known before.') : null,
    attempts.length > 1 ? tries(attempts, attemptId, { now, stale, act }) : null,
    h('p', { class: 'why' }, h('b', { class: `state ${look}` }, word(look)), ` ${why(attempt, stale)}`),
    facts(attempt, agent, state, { look, now, later: laterWords(board.bars.find((b) => b.id === attemptId) ?? {}), machine: many ? board.bars.find((b) => b.agentId === agent.id)?.machine : null, act }),
    h('button', { class: 'link', onclick: () => act.showInTimeline() }, 'Show in timeline'),
    needs.map((n) => h('section', { key: n.id, class: 'ask' }, h('h3', null, 'Waits for you'), h('p', null, n.title), n.detail && n.detail !== result?.summary ? h('p', { class: 'long soft' }, n.detail) : null)),
    cutWith(attempt, state, board, act),
    isLive(look) ? h('section', { class: 'doing' }, h('h3', null, 'Doing now'), h('p', { class: 'long' }, attempt.doing ?? 'Not said.')) : null,
    result ? text('Result', result.summary ?? 'It left no text.') : null,
    (result?.sections ?? []).map((s) => text(s.title, s.text)),
    result?.proof ? h('p', { class: 'soft proof' }, `Proof: ${result.proof}`) : null,
    attempt.asked ? text('Asked', attempt.asked) : null,
    attempt.files.length ? files(attempt.files) : h('p', { class: 'soft' }, 'Files not recorded.'),
    activity({ log: detail.log, opened: detail.opened, live: isLive(look), logFilter, now, act }));
}

/** Every try of the agent, with what interrupted it. */
function tries(attempts, chosen, { now, stale, act }) {
  return h('section', { class: 'tries' }, h('h3', null, `Attempts (${attempts.length})`),
    h('ul', { class: 'rows' }, attempts.map((t) => {
      const look = attemptLook(t, stale);
      return h('li', { key: t.id }, h('button', { class: 'try', 'aria-pressed': String(t.id === chosen), onclick: (e) => act.select(t.agentId, t.id, e) },
        h('i', { class: `dot ${look}` }), h('span', null, `${t.number}`), h('span', null, look === 'cut' ? `cut, ${t.cause ?? 'cause unknown'}` : word(look)), h('span', { class: 'soft' }, when(t.startedAt, now))));
    })));
}

/** The others of the same interruption. */
function cutWith(attempt, state, board, act) {
  const ids = state.interruptions.find((i) => i.attemptIds.includes(attempt.id))?.attemptIds ?? [];
  const others = board.bars.filter((b) => b.id !== attempt.id && ids.includes(b.id));
  return others.length ? h('section', null, h('h3', null, 'Cut at the same time as'), h('ul', null, others.map((b) => h('li', { key: b.id }, barLink(b, act))))) : null;
}

function facts(attempt, agent, state, { look, now, later, machine = null, act }) {
  const run = state.runs.find((r) => r.id === agent.runId);
  const task = state.tasks.find((t) => t.id === agent.taskId);
  const phase = run?.phases.find((p) => p.id === agent.phaseId);
  const end = attempt.endedAt ?? attempt.lastSignAt;
  const list = [
    ['Started', when(attempt.startedAt, now)],
    attempt.endedAt !== null ? ['Ended', when(end, now)] : ['Last sign', end === null ? 'none' : isLive(look) ? `${when(end, now)}, ${span(now - end)} ago` : when(end, now)],
    attempt.startedAt === null || (end === null && look !== 'running') ? null : ['Time', span((look === 'running' ? now : end) - attempt.startedAt)],
    run ? ['Run', [run.title, phase?.title, run.outcome && run.outcome !== 'completed' ? `the run was ${run.outcome}` : null].filter(Boolean).join(', ')] : null,
    task ? ['Task', task.title] : null,
    later ? ['Later', later] : null,
    machine ? ['Machine', h('button', { class: 'link', onclick: (e) => act.openMachine(machine, e) }, machine)] : null,
  ].filter(Boolean);
  return h('dl', { class: 'facts' }, list.map(([name, value]) => h('div', { key: name }, h('dt', null, name), h('dd', null, value))));
}

function longText({ title, body, open, toggle }) {
  const isLong = body.length > 420 || body.split('\n').length > 7;
  return h('section', { class: 'text', key: title }, h('h3', null, title),
    h('p', { class: isLong && !open ? 'long clamp' : 'long' }, body),
    isLong ? h('button', { class: 'link', 'aria-expanded': String(open), onclick: toggle }, open ? 'Show less' : 'Show all') : null);
}

const files = (list) => h('section', null, h('details', { open: list.length <= 4 },
  h('summary', null, h('h3', null, `Files touched (${list.length})`)), h('ul', { class: 'files' }, list.map((f) => h('li', { key: f }, f)))));
