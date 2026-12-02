// Answers to what waits: the one thing the page sends. The server checks all of it
// again; this only spares a round trip and says what happened.

/** `pick`: the index of a choice, `own`, or null. Gives `{ body }` or `{ problem }`. */
export function readAnswer(need, { pick, words }) {
  const text = (words ?? '').trim();
  const choice = /^\d+$/.test(pick ?? '') ? need.choices[Number(pick)] : undefined;
  // The question too: the server refuses the answer when its words changed since.
  if (choice !== undefined) return { body: { id: need.id, question: need.question, choice } };
  if (text) return { body: { id: need.id, question: need.question, text } };
  if (pick === 'own' || !need.choices.length) return { problem: 'Write your answer in the field.' };
  return { problem: 'Pick an answer, or write one.' };
}

const formOf = (form) => ({ pick: form.querySelector('input[type="radio"]:checked')?.value ?? null, words: form.elements.words?.value ?? '' });

/**
 * Gives `answer(need, form)`. `send(body)` gives `{ status, answer, why }`, status 0 when
 * the server cannot be reached. What happened is kept in `store.sent[need.id]`.
 */
export function createAnswering({ store, send }) {
  const mark = (id, value) => store.set(({ sent }) => ({ sent: { ...sent, [id]: value } }));
  return async function answer(need, form) {
    if (store.get().sent[need.id]?.state === 'sending') return;
    const { body, problem } = readAnswer(need, formOf(form));
    if (problem) return mark(need.id, { state: 'error', why: problem });
    mark(need.id, { state: 'sending' });
    const got = await send(body);
    if (got.status === 200 && got.answer) {
      mark(need.id, { state: 'done', question: need.question, answer: { text: got.answer.text, at: got.answer.at } });
      form.reset();
    } else {
      mark(need.id, { state: 'error', why: got.why || (got.status ? `the server said ${got.status}.` : 'the server cannot be reached. Is runline still running?') });
    }
  };
}
