import { opaque } from './text.js';

const LINE = /^\s*(?:[-*+]|\d+[.)])\s+\[(.)\]\s*(\S.*)$/;

/** The tasks of a checklist, in order: `{ id, title, done }`. The id is the number when there is one. */
export function parseTasks(text) {
  const seen = new Map();
  return text.split(/\r?\n/).flatMap((line) => {
    const [, tick, title] = line.match(LINE) ?? [];
    if (!title) return [];
    const base = title.match(/^(\d+(?:\.\d+){0,5})\.?\s/)?.[1] ?? `t-${opaque(title.trim())}`;
    const times = (seen.get(base) ?? 0) + 1;
    seen.set(base, times);
    return [{ id: times > 1 ? `${base}-${times}` : base, title: title.trim(), done: /x/i.test(tick) }];
  });
}
