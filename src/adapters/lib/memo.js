/** Keeps the value of a file until its size or time changes. Forgets files no longer asked for. */
export function memo() {
  let old = new Map();
  let now = new Map();
  return {
    async get(info, work) {
      const mark = `${info.ino}.${info.size}.${info.mtimeMs}`;
      const known = now.get(info.path) ?? old.get(info.path);
      const held = known?.mark === mark ? known : { mark, value: await work(info) };
      now.set(info.path, held);
      return held.value;
    },
    /** Call at the end of a whole read. */
    turn() {
      [old, now] = [now, new Map()];
    },
  };
}
