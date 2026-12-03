// The figures of the top: how far, when, who works, what is stuck, what waits.

import { h } from '../lib/h.js';
import { around } from '../model/estimates.js';
import { howPanel } from './projects.js';

/** `summary`: from summaryOf. */
export function summaryStrip({ summary, now, act, limited = [] }) {
  const { est, done, total, working, stuck, waits } = summary;
  const part = total ? done / total : 0;
  return h('section', { class: 'summary', 'aria-label': 'Summary' },
    h('dl', { class: 'figures' },
      figure('progress', 'Tasks done', h('span', { class: 'value' }, h('b', null, `${done}`), h('span', { class: 'of' }, ` / ${total}`)),
        h('span', {
          class: 'track', role: 'progressbar', 'aria-label': 'Tasks done', 'aria-valuemin': '0', 'aria-valuemax': String(total), 'aria-valuenow': String(done),
        }, h('i', { style: { width: `${Math.round(part * 1000) / 10}%` } })),
        h('span', { class: 'soft' }, total ? `${Math.round(part * 100)} % · tasks done` : 'no task read')),
      finish(est, now, limited ?? []),
      figure('working', 'At work', h('b', null, String(working)), h('span', { class: 'soft' }, working === 1 ? 'agent' : 'agents')),
      figure(stuck ? 'stuck bad' : 'stuck', 'Stuck',
        h('button', { class: 'figure-link', onclick: () => act.showAgents('stuck'), 'aria-label': `${stuck} stuck: show them` }, h('b', null, String(stuck))),
        h('span', { class: 'soft' }, stuck ? 'no sign for 5 min or more, show them' : 'no sign for 5 min or more')),
      figure('waits', 'Waits for you',
        h('button', { class: 'figure-link', onclick: (e) => act.jump('needs', e), 'aria-label': `${waits} wait for you: go there` }, h('b', null, String(waits))),
        h('span', { class: 'soft' }, waits ? (waits === 1 ? 'question, answer below' : 'questions, answer below') : 'nothing to answer'))),
    est ? howPanel() : null);
}

const figure = (key, name, ...value) => h('div', { class: `figure ${key}`, key }, h('dt', null, name), h('dd', null, value));

/** `~18:40` big, its P90 and confidence below; or why there is no time. */
function finish(est, now, limited) {
  // The account, not the work, is what the estimate waits for.
  const slow = limited.length ? h('span', { class: 'soft limited' }, `limited by usage: ${limited.map((l) => l.words).join('; ')}`) : null;
  if (!est?.eta) return figure('finish', 'Finishes', h('b', { class: 'unknown-figure' }, 'not known'), h('span', { class: 'soft' }, est?.says ?? 'no plan read'), slow);
  const { p50At, p90At, basedOn, confidence } = est.eta;
  return figure('finish', 'Finishes', h('b', null, `~${around(p50At, now)}`),
    h('span', { class: 'soft' }, `P90 ${around(p90At, now)} · ${confidence}, ${basedOn} ${basedOn === 1 ? 'task' : 'tasks'}`), slow);
}
