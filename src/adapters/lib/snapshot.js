import { SCHEMA } from '../../core/schema.js';

/** What `read` returns. Told `skipped` when lines could not be understood. */
export const snapshot = ({ id, label }, ctx, skipped, parts) => ({ schema: SCHEMA, source: { id, label, status: 'ok', skipped, readAt: ctx.now() }, ...parts });

/** `work` on every item, a few at a time, in order. */
export async function inTurns(items, work, width = 4) {
  const out = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await work(items[i], i);
    }
  }));
  return out;
}

/** What `work` gives, or `otherwise()` when something cannot be read. An abort goes on. */
export async function orElse(signal, work, otherwise) {
  try {
    return await work();
  } catch {
    signal?.throwIfAborted();
    return otherwise();
  }
}
