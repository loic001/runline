import { h } from '../lib/h.js';
import { when } from '../model/time.js';

const SAYS = {
  opening: () => 'Opening',
  live: (t) => `Updated${t && ` ${t}`}`,
  late: (t) => `Reading stopped${t && ` at ${t}`}`,
  lost: (t) => `Reading stopped${t && ` at ${t}`}. Trying again: is runline still running in your terminal?`,
  locked: () => 'This page is no longer allowed. Open the address printed in the terminal.',
  reload: () => 'runline was updated. Reload this page.',
};

/** `bad`: labels of the sources that cannot be read. `projects`: the switcher, or null. */
export function header({ title, status, readAt, now, bad, projects = null, update = null }) {
  const fine = status === 'live' || status === 'opening';
  return h('header', { class: 'head' },
    h('h1', null, h('span', { class: 'brand' }, 'runline'), title ? h('span', { class: 'folder' }, title) : null),
    projects,
    h('p', { class: fine ? 'clock' : 'clock late', role: fine ? null : 'alert' },
      status === 'live' && readAt === null ? 'Reading' : SAYS[status](readAt === null ? '' : when(readAt, now)),
      bad.length ? h('a', { class: 'bad', href: '#sources', onclick: jump }, `${bad.join(', ')} cannot be read`) : null,
      update ? h('span', { class: 'news' }, `runline ${update.latest} is on main (this is ${update.current}): restart runline to run it, it is installed`) : null));
}

/** The address keeps what is chosen: the link must not replace it. */
function jump(event) {
  event.preventDefault();
  document.getElementById('sources')?.scrollIntoView({ block: 'center' });
}
