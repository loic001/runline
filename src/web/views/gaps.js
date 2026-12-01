// What the sources do not let the page say. An empty list is a fact only when every
// source was read.

import { h } from '../lib/h.js';

/** In place of an empty list. `pending`, `failed`: labels of sources. */
export function emptyList({ pending = [], failed = [], nothing }) {
  const says = pending.length ? 'Reading.' : failed.length ? `Not known: ${failed.join(', ')} cannot be read.` : nothing;
  return h('p', { class: 'none' }, says);
}

/** Under a list that may be short. */
export function shortList({ pending = [], failed = [] }) {
  const says = [failed.length && `${failed.join(', ')} cannot be read`, pending.length && `still reading ${pending.join(', ')}`].filter(Boolean);
  return says.length ? h('p', { class: 'gap' }, `${says.join(', ')}: there may be more.`.replace(/^s/, 'S')) : null;
}
