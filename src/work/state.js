// The run state (part B, task 3.1): node:sqlite behind this one module, the only file that
// imports it. Tables and keys are TABLES of core/types.js; the interface is State. Loaded only
// by `runline work` commands that need it, so the page and `check` never load node:sqlite.
// test/work/contracts/state.test.js holds the contract; test/work/fakes/state.js the fake.
import { chmodSync, closeSync, openSync } from 'node:fs';
import { createRequire } from 'node:module';
import { TABLES, attemptId, itemId } from './core/types.js';
import { readTrailers } from './core/evidence.js';

export const SCHEMA = 1;
/** Where the coordinator keeps its state, from the folder of fleet.yaml. */
export const STATE_FILE = '.runline/state.db';
const BUSY_MS = 5_000;
const ATTEMPT_BRANCH = /^run\/([^/]+)\/([^/]+)\/a([1-9][0-9]{0,2})$/;

function tableOf(name) {
  if (!Object.hasOwn(TABLES, name)) throw new Error(`no table ${name}`);
  return TABLES[name];
}

function create(db, name) {
  db.exec(TABLES[name].append
    ? `CREATE TABLE IF NOT EXISTS "${name}" (seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, row TEXT NOT NULL)`
    : `CREATE TABLE IF NOT EXISTS "${name}" (key TEXT PRIMARY KEY, row TEXT NOT NULL) WITHOUT ROWID`);
}

/**
 * Opens (creating) the state file in mode 600, WAL, a busy timeout, schema version checked.
 * ':memory:' opens one in memory, for tests.
 * @param {string} path
 * @returns {import('./core/types.js').State}
 */
export function openState(path) {
  // node:sqlite is loaded here, not at the top, so a command that never opens the state never loads it
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
  if (path !== ':memory:') {
    closeSync(openSync(path, 'a', 0o600));
    chmodSync(path, 0o600);
  }
  const db = new DatabaseSync(path);
  try {
    db.exec(`PRAGMA busy_timeout = ${BUSY_MS}`);
    const version = db.prepare('PRAGMA user_version').get().user_version;
    const empty = db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table'").get().n === 0;
    if (!empty && version !== SCHEMA) throw new Error(`${path} holds a state of schema ${version}, this runline reads schema ${SCHEMA}`);
    if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
    db.exec('BEGIN IMMEDIATE');
    for (const name of Object.keys(TABLES)) create(db, name);
    db.exec(`PRAGMA user_version = ${SCHEMA}`);
    db.exec('COMMIT');
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    db.close();
    throw error;
  }
  return wrap(db);
}

function wrap(db) {
  const statements = new Map();
  const sql = (text) => {
    if (!statements.has(text)) statements.set(text, db.prepare(text));
    return statements.get(text);
  };
  const keyed = (name) => {
    if (tableOf(name).append) throw new Error(`${name} is an append table`);
    return name;
  };
  const appended = (name) => {
    if (!tableOf(name).append) throw new Error(`${name} is not an append table`);
    return name;
  };
  const at = (row) => (Number.isSafeInteger(row?.at) ? row.at : null);
  const withSeq = ({ seq, row }) => ({ ...JSON.parse(row), seq });
  let depth = 0;

  return {
    get(name, key) {
      const found = sql(`SELECT row FROM "${keyed(name)}" WHERE key = ?`).get(key);
      return found ? JSON.parse(found.row) : null;
    },
    list(name, filter = () => true) {
      const rows = tableOf(name).append
        ? sql(`SELECT seq, row FROM "${name}" ORDER BY seq`).all().map(withSeq)
        : sql(`SELECT row FROM "${name}" ORDER BY key`).all().map((r) => JSON.parse(r.row));
      return rows.filter(filter);
    },
    put(name, row) {
      const column = tableOf(keyed(name)).key;
      const key = row?.[column];
      if (typeof key !== 'string' || !key) throw new Error(`a row of ${name} needs its ${column}`);
      sql(`INSERT INTO "${name}" (key, row) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET row = excluded.row`).run(key, JSON.stringify(row));
    },
    remove(name, key) {
      sql(`DELETE FROM "${keyed(name)}" WHERE key = ?`).run(key);
    },
    append(name, row) {
      const { seq, ...rest } = row;
      return Number(sql(`INSERT INTO "${appended(name)}" (at, row) VALUES (?, ?)`).run(at(rest), JSON.stringify(rest)).lastInsertRowid);
    },
    amend(name, seq, row) {
      const { seq: _, ...rest } = row;
      const done = sql(`UPDATE "${appended(name)}" SET at = ?, row = ? WHERE seq = ?`).run(at(rest), JSON.stringify(rest), seq);
      if (done.changes !== 1) throw new Error(`no row ${seq} in ${name}`);
    },
    since(name, after) {
      return sql(`SELECT seq, row FROM "${appended(name)}" WHERE seq > ? ORDER BY seq`).all(after).map(withSeq);
    },
    /** Rows written before `before`; with `upTo`, only those up to that seq (the ones already applied). */
    prune(name, before, upTo = Infinity) {
      return Number(sql(`DELETE FROM "${appended(name)}" WHERE at IS NOT NULL AND at < ? AND seq <= ?`).run(before, upTo === Infinity ? Number.MAX_SAFE_INTEGER : upTo).changes);
    },
    transaction(work) {
      if (depth > 0) return work();
      db.exec('BEGIN IMMEDIATE');
      depth = 1;
      try {
        const value = work();
        db.exec('COMMIT');
        return value;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      } finally {
        depth = 0;
      }
    },
    close() {
      statements.clear();
      db.close();
    },
  };
}

/**
 * The newest attempt branch of each item among the attempt branches `run/<change>/<task>/a<n>`
 * of a remote, by item id.
 * @param {{ project: string, branch: string, head: string }[]} branches
 * @returns {Record<string, { n: number, head: string, branch: string }>}
 */
export function newestBranches(branches) {
  const items = {};
  for (const { project, branch, head } of branches) {
    const [, change, task, n] = branch.match(ATTEMPT_BRANCH) ?? [];
    if (!change) continue;
    let item;
    try {
      item = itemId(project, change, task);
      attemptId(item, Number(n));
    } catch {
      continue;
    }
    if ((items[item]?.n ?? 0) < Number(n)) items[item] = { n: Number(n), head, branch };
  }
  return Object.fromEntries(Object.keys(items).sort().map((item) => [item, items[item]]));
}

/**
 * Rebuilds a lost state from what lasts: the attempt branches `run/<change>/<task>/a<n>` of each
 * project's remote, the merges its integration branch holds, the numbered files the newest
 * attempt branch of each item adds, and the stage branches `env/<stage>`. It writes the meta row
 * `branches`: per item, its newest attempt number and that branch's head. The coordinator numbers
 * new attempts above it, adopts a reported attempt only if it is that newest one, and tells the
 * machine to stop any other. The merges, given oldest first, come back as `merged` rows stamped
 * one millisecond apart just before `now`, so their order holds and every later merge is newer,
 * each with the evidence the `Tested:` trailers of its `message` carry, without the lines.
 * The numbers come back `held` by their item, so an adopted attempt keeps the number it already
 * wrote and no other item is given it. Each stage gets one run of the commit its branch holds,
 * in `checking`: its check runs again, it is not deployed again, and a stage that passed it
 * promotes nothing it had promoted (a stage that names approvers asks them again). History is
 * lost; nothing is run twice. A state that holds attempts or branches already is left as it is.
 * @param {import('./core/types.js').State} state
 * @param {{ branches: { project: string, branch: string, head: string }[], merges?: (import('./core/types.js').Merge & { message?: string })[], reservations?: import('./core/types.js').Reservation[], stages?: { project: string, stage: string, commit: string }[], now: number }} input
 * @returns {void}
 */
export function rebuild(state, { branches, merges = [], reservations = [], stages = [], now }) {
  state.transaction(() => {
    if (state.get('meta', 'branches') || state.list('attempts').length) return;
    merges.forEach(({ message, ...merge }, i) => {
      // the evidence its `Tested:` trailers carry, without the lines (runline-runners 5.2)
      const evidence = message ? readTrailers(message, merge.life.commit) : [];
      if (!state.get('merges', merge.attempt)) state.put('merges', { ...merge, life: { ...merge.life, at: now - (merges.length - i), ...(evidence.length && { evidence }) } });
    });
    for (const one of reservations) {
      const id = `${one.project}/${one.resource}/${one.number}`;
      if (!state.get('reservations', id)) state.put('reservations', { ...one, id, state: 'held', at: now });
    }
    for (const { project, stage, commit } of stages) {
      const id = `${project}/${stage}/1`;
      if (state.list('stageRuns', (run) => run.project === project && run.stage === stage).length) continue;
      state.put('stageRuns', { project, stage, commit, seq: 1, life: { state: 'checking', at: now }, id });
      state.append('events', { at: now, item: null, project, stage, commit, seq: 1, state: 'checking', cause: `rebuilt from env/${stage}: checked again, not deployed again` });
    }
    const items = Object.fromEntries(Object.entries(newestBranches(branches)).map(([item, { n, head }]) => [item, { n, head }]));
    state.put('meta', { name: 'branches', at: now, items });
  });
}
