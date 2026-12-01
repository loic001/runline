// What a person can do. Each changes the store; nothing here writes outside the page.

import { NO_FILTER, neighbour } from './model/lanes.js';
import { pan, windowOf, zoom, zoomTo } from './model/layout.js';

/** `model()` is what was drawn last. */
export function createActions({ store, detail, model, dom }) {
  const set = store.set;
  const bars = () => model().board?.shown ?? [];
  const barOf = (attemptId) => bars().find((b) => b.id === attemptId);
  const setView = (change) => {
    const { clock, view } = model();
    if (clock) set({ view: change(view, clock) });
    return true;
  };
  const timeAt = (x) => {
    const { win, width } = model();
    return win.from + (x / width) * (win.to - win.from);
  };

  /** Bring a bar into the period. */
  function reveal(bar) {
    const { win, clock } = model();
    if (!bar || !win || (bar.to >= win.from && bar.from <= win.to)) return;
    const size = win.to - win.from;
    const end = Math.max(bar.from + size * 0.2, Math.min(bar.to, bar.from + size) + size * 0.1);
    set({ view: end >= clock.now ? { span: size, end: null } : { span: size, end } });
  }

  function open(agentId, attemptId, { focus = false } = {}) {
    if (!store.get().agent && !store.get().plan) dom.remember();
    set({ agent: agentId, plan: null, hover: null, focusNext: focus ? { drawer: true } : null, logFilter: 'all' });
    detail.open(agentId, attemptId).then(() => dom.showBar(store.get().detail?.attemptId));
    return true;
  }

  const act = {
    filter: (more) => set(({ filter }) => ({ filter: { ...filter, ...more } })),
    clear: () => set({ filter: NO_FILTER }),
    search: () => dom.search(),
    leaveSearch(input) {
      if (input.value) act.filter({ text: '' });
      else input.blur();
    },

    preset: (span) => setView(() => ({ span, end: null })),
    follow: () => setView((view) => ({ ...view, end: null })),
    zoom: (factor, x = null) => setView((view, clock) => {
      const { win } = model();
      return zoom(view, factor, x === null ? (win.follows ? clock.now : (win.from + win.to) / 2) : timeAt(x), clock);
    }),
    panBy: (pixels) => setView((view, clock) => pan(view, (pixels / model().width) * (model().win.to - model().win.from), clock)),
    pick: (pick) => set({ pick }),
    pickEnd(keep) {
      const { pick } = store.get();
      set({ pick: null });
      if (pick && keep) setView((_, clock) => zoomTo(timeAt(pick.a), timeAt(pick.b), clock));
    },
    laneWidth: () => dom.laneWidth(),
    chart: (node) => dom.chart(node),

    hover: (hover) => set({ hover }),
    /** A click made with the keyboard moves the focus into the drawer. */
    select: (agentId, attemptId, event) => open(agentId, attemptId, { focus: event?.detail === 0 }),
    selectPlan(planId, event) {
      if (!store.get().agent && !store.get().plan) dom.remember();
      detail.close();
      set({ plan: planId, agent: null, hover: null, focusNext: event?.detail === 0 ? { drawer: true } : null });
    },
    close() {
      const { agent, plan } = store.get();
      if (!agent && !plan) return false;
      const last = store.get().detail?.attemptId;
      detail.close();
      set({ agent: null, plan: null, focusNext: { bar: last ?? null } });
      return true;
    },
    move(direction) {
      const { lanes } = model();
      const id = neighbour(lanes.map((l) => ({ bars: l.placed })).filter((l) => l.bars.length), dom.focusedBar(), direction);
      if (!id) return false;
      dom.focusBar(id);
      if (store.get().agent) open(barOf(id).agentId, id);
      return true;
    },
    step(by) {
      const { detail: held } = store.get();
      const order = bars().toSorted((a, b) => a.from - b.from);
      const next = order[order.findIndex((b) => b.id === held?.attemptId) + by];
      if (!held || !next) return false;
      reveal(next);
      return open(next.agentId, next.id, { focus: true });
    },
    reveal: (attemptId) => reveal(barOf(attemptId)),

    expand: (key) => set(({ expanded }) => ({ expanded: expanded.has(key) ? new Set([...expanded].filter((k) => k !== key)) : new Set([...expanded, key]) })),
    logFilter: (logFilter) => set({ logFilter }),
    earlier: () => detail.earlier(),
    toggle: (entryId) => detail.toggle(entryId),
  };
  return act;
}
