import { h } from '../lib/h.js';
import { span, when } from '../model/time.js';
import { emptyList, shortList } from './gaps.js';
import { machineChip } from './machines.js';

const FIRST = 2; // lines read without a click
const SHOWN = 5; // needs shown before a click
const MOST = 1999; // characters of free words, as the server takes them

/** Only what was written in runline.needs.md can be answered from here. */
export const canAnswer = (need) => need.id.startsWith('needs:');

/**
 * `answering`: `{ on, sent, stale }`; `sent` holds, per need, what the page last sent.
 * `stale`: the stream is not live. The form stays, and what is written in it: it is said only.
 */
export function needsList({ needs, now, pending, failed, act, many = false, machineOf = () => null, answering = { on: false, sent: {}, stale: false }, all = false }) {
  const shown = all ? needs : needs.slice(0, SHOWN);
  return h('section', { class: 'needs', id: 'needs', 'aria-labelledby': 'needs-title', tabindex: '-1' },
    h('h2', { id: 'needs-title' }, needs.length ? `Waits for you (${needs.length})` : 'Waits for you'),
    needs.length ? h('ul', { class: 'rows' }, shown.map((n) => {
      const sent = ofThisQuestion(answering.sent[n.id], n);
      const form = answering.on && canAnswer(n);
      return h('li', { class: 'need', key: n.id },
        question(n),
        answered(n, sent, now),
        h('p', { class: 'need-meta' },
          seenOn(n.seen ?? [machineOf(n.id)], many),
          n.agent ? h('button', { class: 'link', onclick: (e) => act.select(n.agent.id, null, e) }, n.agent.label) : null,
          n.since === null ? null : h('span', null, `for ${span(now - n.since)}`)),
        form ? answerForm(n, sent, act, Boolean(answering.stale)) : null);
    }))
      : emptyList({ pending, failed, nothing: 'Nothing.' }),
    needs.length > SHOWN ? h('button', { class: 'link all', 'aria-expanded': String(all), onclick: () => act.fold('needs') }, all ? 'Show less' : `Show ${needs.length - SHOWN} more`) : null,
    needs.length ? shortList({ pending, failed }) : null);
}

/** The machines where the same need was seen. Nothing with one machine. */
function seenOn(machines, many) {
  const names = machines.filter(Boolean);
  if (!many || !names.length) return null;
  return h('span', { class: 'need-seen' }, h('span', { class: 'hide' }, 'Seen on'), names.map((name) => machineChip(name, true)));
}

/** The title on one line, two lines of the detail; all of it when opened. */
function question({ title, detail }) {
  const lines = detail?.split('\n').filter((l) => l.trim()) ?? [];
  const begin = lines.slice(0, FIRST);
 const long = lines.length > FIRST || begin.join('').length > 160 || title.length > 70;
  const said = [h('span', { class: 'need-title' }, title), long ? h('span', { class: 'need-more', 'aria-hidden': 'true' }) : null, begin.length ? h('span', { class: 'need-begin' }, begin.join('\n')) : null];
  return long ? h('details', null, h('summary', null, said), h('p', { class: 'long' }, [title.length > 70 ? `${title}\n\n` : '', lines.join('\n')].join(''))) : h('p', null, said);
}

/** What was sent for this id, unless it was for other words that had the id then. */
const ofThisQuestion = (sent, need) => (!sent || (sent.state === 'done' && sent.question !== need.question) ? null : sent);

/** The newest answer: from the file, or the one just sent when the file was not read again yet. */
function answered(need, sent, now) {
  const mine = sent?.state === 'done' ? sent.answer : null;
  const last = [need.answer, mine].filter(Boolean).sort((a, b) => a.at - b.at).at(-1);
  return last ? h('p', { class: 'need-answer', key: 'answered' }, `answered: ${last.text} at ${when(last.at, now)}`) : null;
}

function answerForm(need, sent, act, stale) {
  const name = `answer-${need.id}`;
  const sending = sent?.state === 'sending';
  const own = need.choices.length > 0;
  const field = h('input', {
    type: 'text', name: 'words', class: 'answer-words', maxlength: MOST, autocomplete: 'off',
    placeholder: 'Write your answer',
    'aria-label': `Your answer in your words to: ${need.title}`,
    // Writing chooses the field.
    oninput: (e) => {
      const mine = e.target.form?.querySelector('input[value="own"]');
      if (mine && e.target.value) mine.checked = true;
    },
  });
  return h('form', { class: 'answer', key: 'form', novalidate: true, onsubmit: (e) => { e.preventDefault(); act.answer(need, e.currentTarget); } },
    h('fieldset', null,
      h('legend', { class: 'hide' }, `Answer: ${need.title}`),
      need.choices.map((choice, i) => h('label', { class: 'answer-choice', key: `c${i}` },
        h('input', { type: 'radio', name, value: String(i) }), h('span', null, choice))),
      own ? h('label', { class: 'answer-choice answer-own', key: 'own' }, h('input', { type: 'radio', name, value: 'own' }), h('span', null, 'In my words'), field) : field),
    h('div', { class: 'answer-go' },
      h('button', { type: 'submit', class: 'apply', 'aria-disabled': sending ? 'true' : null }, 'Apply'),
      h('p', { role: 'status', class: sent?.state === 'error' ? 'answer-said bad' : 'answer-said' }, said(sent, stale))));
}

function said(sent, stale) {
  if (sent?.state === 'sending') return 'Saving…';
  if (sent?.state === 'error') return `Not saved: ${sent.why}`;
  if (stale) return 'Not connected, your answer is kept.';
  if (!sent) return '';
  return `Saved in runline.answers.md: ${sent.answer.text}`;
}
