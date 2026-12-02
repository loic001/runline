// What waits for a person, written by hand in runline.needs.md, and the answers
// given on the page, appended by the server to runline.answers.md.

import { join } from 'node:path';
import { fileInfo, readText } from './lib/files.js';
import { ANSWERS_FILE, readAnswers } from './lib/answers.js';
import { parseNotes } from './lib/notes.js';
import { snapshot } from './lib/snapshot.js';
import { clean, opaque } from './lib/text.js';

export const NEEDS_FILE = 'runline.needs.md';
const CHOICE = 200; // characters of one choice

/**
 * Needs of one file, with ids that follow the titles, and the choices of each.
 * `rank` keeps the order of the file, which ids do not.
 * `answers`: id -> `{ text, at }`, the last answer given to each.
 */
export function toNeeds(id, text, answers = new Map()) {
  const { notes, unread } = parseNotes(text);
  const times = new Map();
  const needs = notes.map((n, rank) => {
    const name = opaque(n.title);
    times.set(name, (times.get(name) ?? 0) + 1);
    const needId = `${id}:${name}-${times.get(name)}`;
    const choices = [...new Set((n.choices ?? []).map((c) => clean(c, CHOICE)).filter(Boolean))];
    const answer = answers.get(needId);
    return {
      id: needId, title: clean(n.title) ?? 'No title', detail: clean(n.detail, 4000), choices, rank,
      answer: answer ? { text: clean(answer.text, 2000) ?? '', at: answer.at } : null,
    };
  });
  return { needs, unread };
}

export function needsAdapter() {
  const self = { id: 'needs', label: 'Needs' };
  const path = ({ root }) => join(root, NEEDS_FILE);
  return {
    ...self,
    detect: async (ctx) => Boolean(await fileInfo(path(ctx))),
    read: async (ctx) => {
      const given = readAnswers((await readText(join(ctx.root, ANSWERS_FILE))) ?? '');
      const { needs, unread } = toNeeds(self.id, (await readText(path(ctx))) ?? '', given.answers);
      return snapshot(self, ctx, unread + given.unread, { needs });
    },
  };
}
