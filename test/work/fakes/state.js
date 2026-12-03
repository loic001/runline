// The run state in memory, with the State interface of core/types.js and the TABLES there.
// `openFakeState(path)` twice on one path gives the same data, as a file would.
import { TABLES } from '../../../src/work/core/types.js';

const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const disks = new Map();

function table(name) {
  if (!Object.hasOwn(TABLES, name)) throw new Error(`no table ${name}`);
  return TABLES[name];
}

/** @returns {import('../../../src/work/core/types.js').State} */
export function openFakeState(path = ':memory:') {
  const disk = path !== ':memory:' && disks.has(path) ? disks.get(path) : { rows: {}, seqs: {} };
  if (path !== ':memory:') disks.set(path, disk);
  for (const name of Object.keys(TABLES)) {
    disk.rows[name] ??= TABLES[name].append ? [] : {};
    disk.seqs[name] ??= 0;
  }
  let open = true;
  const live = () => {
    if (!open) throw new Error('the state is closed');
    return disk;
  };
  const keyed = (name) => {
    if (table(name).append) throw new Error(`${name} is an append table`);
    return live().rows[name];
  };
  const appended = (name) => {
    if (!table(name).append) throw new Error(`${name} is not an append table`);
    return live().rows[name];
  };
  return {
    get: (name, key) => copy(keyed(name)[key]) ?? null,
    list(name, filter = () => true) {
      const rows = table(name).append ? appended(name) : Object.keys(keyed(name)).sort().map((key) => keyed(name)[key]);
      return rows.map(copy).filter(filter);
    },
    put(name, row) {
      const key = row?.[table(name).key];
      if (typeof key !== 'string' || !key) throw new Error(`a row of ${name} needs its ${table(name).key}`);
      keyed(name)[key] = copy(row);
    },
    remove: (name, key) => {
      delete keyed(name)[key];
    },
    append(name, row) {
      const rows = appended(name);
      live().seqs[name] += 1;
      const seq = live().seqs[name];
      rows.push({ ...copy(row), seq });
      return seq;
    },
    amend(name, seq, row) {
      const rows = appended(name);
      const at = rows.findIndex((r) => r.seq === seq);
      if (at < 0) throw new Error(`no row ${seq} in ${name}`);
      rows[at] = { ...copy(row), seq };
    },
    since: (name, after) => appended(name).filter((r) => r.seq > after).map(copy),
    prune(name, before) {
      const rows = appended(name);
      const kept = rows.filter((r) => !(typeof r.at === 'number' && r.at < before));
      live().rows[name] = kept;
      return rows.length - kept.length;
    },
    transaction(work) {
      const saved = copy(live());
      try {
        return work();
      } catch (error) {
        disk.rows = saved.rows;
        disk.seqs = saved.seqs;
        throw error;
      }
    },
    close: () => {
      open = false;
    },
  };
}
