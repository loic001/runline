// The live stream: the whole state, then each change.

import { SCHEMA } from '../core/index.js';
import { light, safe } from './safe.js';

const MOST = 16;
const BEHIND = 8 * 1024 * 1024; // a page that does not read is let go; it will ask for the state again

/** `projects`: `{ list: [{ id, label }], people }` when several projects are read, else null. */
/** `update`: gives `{ current, latest }` when main moved past this install, else null. */
export function createStream(board, { now, title = null, projects = null, update = () => null, beat = 10_000 }) {
  let open = 0;
  return {
    full: () => open >= MOST,
    add(res) {
      const send = (event, data) => {
        if (res.writableLength > BEHIND) res.destroy();
        else res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };
      open += 1;
      const leave = board.subscribe(({ state, change, ...more }) => {
        if (state) send('state', safe({ ...more, title, ...(projects && { projects }), update: update(), state: light(state) }));
        else send('change', safe({ ...more, change: { ...change, set: light(change.set) } }));
      });
      const timer = setInterval(() => send('beat', { schema: SCHEMA, now: now() }), beat);
      res.on('close', () => {
        open -= 1;
        clearInterval(timer);
        leave();
      });
    },
  };
}
