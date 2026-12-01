/** One state, drawn once per frame however many times it changed. */
export function createStore(first, later = requestAnimationFrame) {
  let state = first;
  let planned = false;
  const listeners = new Set();
  const draw = () => {
    planned = false;
    for (const listener of listeners) listener(state);
  };
  return {
    get: () => state,
    subscribe: (listener) => listeners.add(listener),
    set(more) {
      const given = typeof more === 'function' ? more(state) : more;
      if (Object.keys(given).every((k) => Object.is(given[k], state[k]))) return;
      state = { ...state, ...given };
      if (!planned) {
        planned = true;
        later(draw);
      }
    },
  };
}
