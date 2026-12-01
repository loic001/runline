// What waits for a person, written by hand in runline.needs.md.

import { join } from 'node:path';
import { fileInfo, readText } from './lib/files.js';
import { parseNotes } from './lib/notes.js';
import { snapshot } from './lib/snapshot.js';
import { clean, opaque } from './lib/text.js';

/** Needs of one file, with ids that follow the titles. */
export function toNeeds(id, text) {
  const { notes, unread } = parseNotes(text);
  const times = new Map();
  const needs = notes.map((n) => {
    const name = opaque(n.title);
    times.set(name, (times.get(name) ?? 0) + 1);
    return { id: `${id}:${name}-${times.get(name)}`, title: clean(n.title) ?? 'No title', detail: clean(n.detail, 4000) };
  });
  return { needs, unread };
}

export function needsAdapter() {
  const self = { id: 'needs', label: 'Needs' };
  const path = ({ root }) => join(root, 'runline.needs.md');
  return {
    ...self,
    detect: async (ctx) => Boolean(await fileInfo(path(ctx))),
    read: async (ctx) => {
      const { needs, unread } = toNeeds(self.id, (await readText(path(ctx))) ?? '');
      return snapshot(self, ctx, unread, { needs });
    },
  };
}
