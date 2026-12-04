// Messages of the server -> what the page knows. Pure.

import { SCHEMA, patch } from '../../core/index.js';

export const NOTHING = { state: null, rev: 0, pending: [], title: null, projects: null, update: null, serverAt: null, heardAt: null, resync: false, reload: false };

export function receive(known, event, message, heardAt) {
  if (message.schema !== SCHEMA) return { ...known, reload: true };
  const heard = { ...known, heardAt, resync: false };
  if (event === 'beat') return { ...heard, serverAt: message.now };
  const { rev, pending } = message;
  if (event === 'state') return { ...heard, rev, pending, title: message.title ?? known.title, projects: message.projects ?? known.projects, update: message.update ?? null, state: message.state, serverAt: message.state.now };
  if (!known.state || rev !== known.rev + 1) return { ...known, resync: true };
  return { ...heard, rev, pending, state: patch(known.state, message.change), serverAt: message.change.now };
}

const SILENCE = 25_000;

/** `link`: live, lost or locked, as the connection sees it. */
export function statusOf({ state, heardAt, reload }, link, localNow) {
  if (reload) return 'reload';
  if (link !== 'live') return link;
  if (!state) return 'opening';
  return localNow - heardAt > SILENCE ? 'late' : 'live';
}

export const serverNow = ({ serverAt, heardAt }, localNow) => (serverAt === null ? localNow : serverAt + localNow - heardAt);
