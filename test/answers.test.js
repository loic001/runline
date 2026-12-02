import test from 'node:test';
import assert from 'node:assert/strict';
import { readAnswers, answerBlock, freeTextProblem, HEADER } from '../src/adapters/lib/answers.js';

const AT = Date.parse('2026-12-02T10:00:00.000Z');

test('a block holds the id, the question, the title, the choice or the words, and an ISO time', () => {
  assert.equal(answerBlock({ id: 'needs:a-1', question: 'qa', title: 'Lamp', text: 'Green', choice: true, at: AT }),
    '\n## Lamp\n- id: needs:a-1\n- question: qa\n- choice: Green\n- at: 2026-12-02T10:00:00.000Z\n');
  assert.equal(answerBlock({ id: 'needs:a-1', question: 'qa', title: 'Two\nlines', text: 'mine', choice: false, at: AT }),
    '\n## Two lines\n- id: needs:a-1\n- question: qa\n- answer: mine\n- at: 2026-12-02T10:00:00.000Z\n');
});

test('the newest answer of a question wins, older ones stay in the file', () => {
  const text = HEADER + answerBlock({ id: 'needs:a-1', question: 'qa', title: 'Lamp', text: 'Green', choice: true, at: AT })
    + answerBlock({ id: 'needs:b-1', question: 'qb', title: 'Pier', text: 'North pier', choice: false, at: AT + 1 })
    + answerBlock({ id: 'needs:a-1', question: 'qa', title: 'Lamp', text: 'White', choice: true, at: AT + 2 })
    + answerBlock({ id: 'needs:a-1', question: 'qc', title: 'Lamp', text: 'Never', choice: true, at: AT + 3 });
  const { answers, unread } = readAnswers(text);
  assert.deepEqual(Object.fromEntries(answers), {
    qa: { id: 'needs:a-1', text: 'White', at: AT + 2 }, qb: { id: 'needs:b-1', text: 'North pier', at: AT + 1 }, qc: { id: 'needs:a-1', text: 'Never', at: AT + 3 },
  });
  assert.equal(unread, 0);
});

test('a block without id, question, answer or a valid time is counted, not believed', () => {
  const { answers, unread } = readAnswers('## A\n- id: needs:a-1\n- question: q\n- choice: x\n\n## B\n- id: needs:b-1\n- question: q\n- answer: y\n- at: never\n\n## C\n- question: q\n- choice: z\n- at: 2026-12-02T10:00:00.000Z\n\n## D\n- id: needs:d-1\n- choice: z\n- at: 2026-12-02T10:00:00.000Z\n');
  assert.equal(answers.size, 0);
  assert.equal(unread, 4);
  assert.deepEqual(readAnswers(''), { answers: new Map(), unread: 0 });
});

test('free words: one line, not empty, under 2000 characters, no control characters', () => {
  assert.equal(freeTextProblem('Oui, plus tard'), null);
  assert.equal(freeTextProblem('é'.repeat(1999)), null);
  for (const bad of ['', '   ', 'a'.repeat(2000), 'a\nb', 'a\rb', 'a\tb', 'a\u0000', 'a\u001b[31m', 'a\u007f', 'a\u0085', 'a b', 'a‮b', 'a⁦b', 42, null]) {
    assert.ok(freeTextProblem(bad), JSON.stringify(bad));
  }
});
