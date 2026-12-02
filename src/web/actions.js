// What a person can do. Each changes the store; nothing here writes outside the page.

import { NO_FILTER, barsIn, filterBars, neighbour } from './model/lanes.js';
import { pan, windowOf, zoom, zoomTo } from './model/layout.js';

/** `model()` is what was drawn last. */
export function createActions({ store, detail, model, dom }) {
  const set = store.set;
  const bars = () => model().board?.shown ?? [];
  const barOf = (attemptId) => bars().find((b) => b.id === attemptId);
  /** A section of the board opens; `open: false` closes it, nothing given turns it over. */
  const fold = (key, open = !store.get().folds.has(key)) => {
    const { folds } = store.get();
    if (folds.has(key) !== open) set({ folds: open ? new Set([...folds, key]) : new Set([...folds].filter((k) => k !== key)) });
    return true;
  };
  /** What moves the period shows the timeline. */
  const setView = (change) => {
    const { clock, view } = model();
    fold('timeline', true);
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

  /** A filter whose matches are all outside of the period brings the period to them. */
  function widen(filter) {
    const { board, win, clock } = model();
    const found = board && (filter.text || filter.looks.length || filter.run || filter.machine) ? filterBars(board.bars, filter) : [];
    if (!found.length || barsIn(found, win).length) return;
    const [from, to] = [Math.min(...found.map((b) => b.from)), Math.max(...found.map((b) => b.tail ?? b.to))];
    const room = Math.max(5 * 60_000, (to - from) * 0.05);
    set({ view: zoomTo(from - room, to + room, clock) });
  }

  const isOpen = ({ agent, plan, marks, machine }) => Boolean(agent || plan || marks || machine);

  /** On a small screen the drawer covers the page, which is then inert. */
  const goesIn = (focus) => (focus || model().narrow ? { drawer: true } : null);

  /** Only what opens from the timeline moves the page to its bar. */
  function open(agentId, attemptId, { event, focus = event?.detail === 0, show = false } = {}) {
    if (!isOpen(store.get())) dom.remember(event?.currentTarget);
    set({ agent: agentId, plan: null, marks: null, machine: null, hover: null, focusNext: goesIn(focus), logFilter: 'all' });
    detail.open(agentId, attemptId).then(() => show && dom.showBar(store.get().detail?.attemptId));
    return true;
  }

  /** A plan or marks in the drawer. */
  function openOther(what, event) {
    if (!isOpen(store.get())) dom.remember(event?.currentTarget);
    detail.close();
    set({ plan: null, marks: null, agent: null, machine: null, hover: null, focusNext: goesIn(event?.detail === 0), ...what });
  }

  const act = {
    filter(more) {
      set(({ filter }) => ({ filter: { ...filter, ...more } }));
      widen(store.get().filter);
    },
    clear: () => set({ filter: NO_FILTER }),
    /** The search is in the timeline: it opens first. */
    search() {
      if (store.get().folds.has('timeline')) return dom.search();
      fold('timeline', true);
      set({ focusNext: { search: true } });
      return true;
    },
    fold: (key) => fold(key),
    /** 'all' or 'stuck' agents. */
    showAgents(show) {
      set({ agentsShow: show === 'stuck' ? 'stuck' : 'all' });
      if (show === 'stuck') dom.jump('agents');
      return true;
    },
    /** A link to a section: the address keeps what is chosen, not where the page is. */
    jump(id, event) {
      event?.preventDefault?.();
      dom.jump(id);
      return true;
    },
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
    select: (agentId, attemptId, event, { show = false } = {}) => open(agentId, attemptId, { event, show }),
    selectPlan: (planId, event) => openOther({ plan: planId }, event),
    /** Every view shows one project, or all of them (null). What is open elsewhere closes. */
    project(project) {
      const { plan, agent } = store.get();
      const { state } = store.get().known;
      const outside = (list, id) => project && id && list?.find((x) => x.id === id)?.project !== project;
      if (outside(state?.plans, plan) || outside(state?.agents, agent)) act.close();
      set({ project, filter: { ...store.get().filter, run: null } });
      return true;
    },
    selectMarks: (marks, event) => openOther({ marks }, event),
    openMachine: (name, event) => openOther({ machine: name }, event),
    /** All machines, then each one in turn. */
    cycleMachine() {
      const names = model().machines?.many ? model().machines.list.map((m) => m.name) : [];
      if (!names.length) return false;
      const at = names.indexOf(store.get().filter.machine);
      act.filter({ machine: at === names.length - 1 ? null : names[at + 1] });
      return true;
    },
    showInTimeline() {
      fold('timeline', true);
      const id = store.get().detail?.attemptId;
      const bar = model().board?.bars.find((b) => b.id === id);
      if (bar && !barOf(id)) act.clear();
      reveal(bar);
      if (model().narrow) {
        dom.forget();
        detail.close();
        set({ agent: null, plan: null, marks: null, machine: null, focusNext: { bar: id } });
      }
      dom.showBar(id);
    },
    close() {
      if (!isOpen(store.get())) return false;
      const last = store.get().detail?.attemptId;
      detail.close();
      set({ agent: null, plan: null, marks: null, machine: null, focusNext: { bar: last ?? null } });
      dom.restore();
      return true;
    },
    move(direction) {
      const { lanes } = model();
      const id = neighbour(lanes.map((l) => ({ bars: l.placed })).filter((l) => l.bars.length), dom.focusedBar(), direction);
      if (!id) return false;
      dom.focusBar(id);
      if (store.get().agent) open(barOf(id).agentId, id, { show: true });
      return true;
    },
    step(by) {
      const { detail: held } = store.get();
      const order = bars().toSorted((a, b) => a.from - b.from);
      const next = order[order.findIndex((b) => b.id === held?.attemptId) + by];
      if (!held || !next) return false;
      reveal(next);
      return open(next.agentId, next.id, { focus: true, show: true });
    },
    moveMark: (direction) => dom.focusMark(direction),
    reveal: (attemptId) => reveal(barOf(attemptId)),

    expand: (key) => set(({ expanded }) => ({ expanded: expanded.has(key) ? new Set([...expanded].filter((k) => k !== key)) : new Set([...expanded, key]) })),
    logFilter: (logFilter) => set({ logFilter }),
    earlier: () => detail.earlier(),
    openAll: (ids) => detail.openAll(ids),
    closeAll: () => detail.closeAll(),
    toggle: (entryId) => detail.toggle(entryId),
  };
  return act;
}
