// The only thing runline writes: an answer, appended to runline.answers.md when a
// person presses Apply. The guard has checked who sends it; this checks what.

import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { ANSWERS_FILE, HEADER, answerBlock, freeTextProblem } from '../adapters/lib/answers.js';
import { readText } from '../adapters/lib/files.js';
import { NEEDS_FILE, toNeeds } from '../adapters/needs.js';

// Never through a link, never blocked by a pipe, created for its owner only.
const FLAGS = constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const MODE = 0o600;

const no = (status, why) => ({ status, why });

/** `take(body)` gives `{ answer }` once written, or `{ status, why }`. Answers are written one at a time. */
export function createAnswers({ root, now = Date.now }) {
  let queue = Promise.resolve();

  async function check(body) {
    let given;
    try {
      given = JSON.parse(body.toString('utf8'));
    } catch {
      return no(400, 'The answer is not JSON.');
    }
    if (typeof given !== 'object' || given === null || Array.isArray(given)) return no(400, 'The answer is not an object.');
    const keys = Object.keys(given).sort().join(' ');
    if (keys !== 'choice id question' && keys !== 'id question text') return no(400, 'Give an id, a question, and a choice or words.');
    if (typeof given.id !== 'string' || typeof given.question !== 'string') return no(400, 'Give an id and a question.');
    // The needs of now, not of the page: the file may have changed since.
    const { needs } = toNeeds('needs', (await readText(join(root, NEEDS_FILE))) ?? '');
    const need = needs.find((x) => x.id === given.id);
    if (!need) return no(404, 'This question is not in runline.needs.md any more.');
    // The id may now be another question's: the words must be the ones the page showed.
    if (need.question !== given.question) return no(409, 'This question changed in runline.needs.md. Read it again.');
    if ('choice' in given) {
      if (typeof given.choice !== 'string' || !need.choices.includes(given.choice)) return no(422, 'This choice is not one of the question.');
      return { need, text: given.choice, choice: true };
    }
    const problem = freeTextProblem(given.text);
    return problem ? no(422, problem) : { need, text: given.text.trim(), choice: false };
  }

  async function write({ need, text, choice }) {
    const at = now();
    const file = await open(join(root, ANSWERS_FILE), FLAGS, MODE);
    try {
      const { size } = await file.stat().then((info) => {
        if (!info.isFile()) throw new Error('not a file');
        return info;
      });
      await file.write((size ? '' : HEADER) + answerBlock({ id: need.id, question: need.question, title: need.title, text, choice, at }));
    } finally {
      await file.close();
    }
    return { answer: { id: need.id, question: need.question, text, at } };
  }

  return {
    take(body) {
      const done = queue.then(async () => {
        const checked = await check(body);
        return checked.status ? checked : write(checked);
      });
      queue = done.catch(() => {});
      return done;
    },
  };
}
