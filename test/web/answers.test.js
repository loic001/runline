import test from 'node:test';
import assert from 'node:assert/strict';
import { createAnswering, readAnswer } from '../../src/web/answers.js';

const lamp = { id: 'needs:aaaa-1', question: 'qa', title: 'Lamp', choices: ['Green', 'White'] };
const pier = { id: 'needs:bbbb-1', question: 'qb', title: 'Pier', choices: [] };

test('what the form says becomes a choice, words, or a reason to write more', () => {
  assert.deepEqual(readAnswer(lamp, { pick: '1', words: 'ignored' }), { body: { id: lamp.id, question: 'qa', choice: 'White' } });
  assert.deepEqual(readAnswer(lamp, { pick: 'own', words: ' Blue ' }), { body: { id: lamp.id, question: 'qa', text: 'Blue' } });
  assert.deepEqual(readAnswer(lamp, { pick: null, words: 'Blue' }), { body: { id: lamp.id, question: 'qa', text: 'Blue' } });
  assert.deepEqual(readAnswer(pier, { pick: null, words: 'North' }), { body: { id: pier.id, question: 'qb', text: 'North' } });
  assert.match(readAnswer(lamp, { pick: null, words: '' }).problem, /Pick an answer/);
  assert.match(readAnswer(lamp, { pick: 'own', words: '  ' }).problem, /Write your answer/);
  assert.match(readAnswer(pier, { pick: null, words: '' }).problem, /Write your answer/);
  assert.match(readAnswer(lamp, { pick: '7', words: '' }).problem, /Pick an answer/);
});

function fakeForm(pick, words) {
  const form = { reset: () => { form.wasReset = true; }, wasReset: false };
  form.querySelector = () => (pick === null ? null : { value: pick });
  form.elements = { words: { value: words } };
  return form;
}
function fakeStore() {
  let s = { sent: {} };
  return { get: () => s, set: (more) => { s = { ...s, ...(typeof more === 'function' ? more(s) : more) }; } };
}

test('Apply sends once, says it is saving, then saved, and empties the form', async () => {
  const store = fakeStore();
  const bodies = [];
  let finish;
  const answer = createAnswering({ store, send: (body) => { bodies.push(body); return new Promise((r) => { finish = r; }); } });
  const form = fakeForm('0', '');
  const going = answer(lamp, form);
  assert.equal(store.get().sent[lamp.id].state, 'sending');
  await answer(lamp, form); // a second press while it is sent does nothing
  assert.equal(bodies.length, 1);
  finish({ status: 200, answer: { id: lamp.id, text: 'Green', at: 5 } });
  await going;
  assert.deepEqual(store.get().sent[lamp.id], { state: 'done', question: 'qa', answer: { text: 'Green', at: 5 } });
  assert.equal(form.wasReset, true);
});

test('a refusal, a lost server or an empty form is said, and nothing is sent for the last', async () => {
  const store = fakeStore();
  const replies = [{ status: 422, why: 'This choice is not one of the question.' }, { status: 0, why: null }];
  const sent = [];
  const answer = createAnswering({ store, send: async (body) => { sent.push(body); return replies.shift(); } });
  await answer(lamp, fakeForm('0', ''));
  assert.deepEqual(store.get().sent[lamp.id], { state: 'error', why: 'This choice is not one of the question.' });
  await answer(lamp, fakeForm('0', ''));
  assert.match(store.get().sent[lamp.id].why, /cannot be reached/);
  await answer(pier, fakeForm(null, ''));
  assert.match(store.get().sent[pier.id].why, /Write your answer/);
  assert.equal(sent.length, 2);
});
