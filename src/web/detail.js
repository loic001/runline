// The agent that is open: its facts, its log, the entries opened by the person.

import { joinEntries } from './model/entries.js';

const FAILED = { 404: 'gone', 401: 'locked' };
const failed = (status) => FAILED[status] ?? 'error';
const part = encodeURIComponent;

/** `get(path)` gives `{ status, body }` and never throws; `read` and `write` hold the detail. */
export function createDetail({ get, read, write }) {
  let turn = 0; // answers asked before the last opening are dropped
  let refreshing = null;

  const logOf = (attemptId) => `../api/attempts/${part(attemptId)}/activity`;
  const change = (mine, more) => {
    if (mine === turn) write({ ...read(), ...more });
    return mine === turn;
  };

  async function loadAgent(mine) {
    const { agentId } = read();
    const { status, body } = await get(`../api/agents/${part(agentId)}`);
    if (mine !== turn) return false;
    if (status !== 200) {
      change(mine, read().agent && status !== 404 ? { failing: true } : { status: failed(status) });
      return false;
    }
    const wanted = read().attemptId;
    const attemptId = body.attempts.some((t) => t.id === wanted) ? wanted : body.attempts.at(-1)?.id ?? null;
    return change(mine, { status: 'ok', failing: false, agent: body.agent, attempts: body.attempts, attemptId });
  }

  async function loadLog(mine) {
    const { attemptId, log: before } = read();
    if (!attemptId) return;
    const { status, body } = await get(logOf(attemptId));
    if (mine !== turn) return;
    const log = read().log ?? before;
    if (status !== 200) return void change(mine, { log: { ...(log ?? { available: true, entries: [], earlier: null, skipped: 0 }), status: failed(status) } });
    const entries = joinEntries(log?.entries ?? [], body.entries, { whole: body.earlier === null });
    const grown = log && entries[0]?.id === log.entries[0]?.id; // the pages met: what comes before did not change
    change(mine, { log: { ...body, status: 'ok', entries, earlier: grown ? log.earlier : body.earlier } });
    await Promise.all(entries.filter((e) => ended(log, e) && read()?.opened[e.id]).map((e) => loadEntry(mine, e.id)));
  }
  const ended = (log, entry) => entry.ok !== null && log?.entries.some((e) => e.id === entry.id && e.ok === null);

  async function loadEntry(mine, entryId) {
    const { status, body } = await get(`../api/attempts/${part(read().attemptId)}/entries/${part(entryId)}`);
    if (mine !== turn || !read().opened[entryId]) return;
    const entry = status === 200 ? { status: 'ok', input: body.input, output: body.output } : { status: failed(status) };
    change(mine, { opened: { ...read().opened, [entryId]: entry } });
  }

  return {
    async open(agentId, attemptId) {
      const mine = ++turn;
      const same = read()?.agentId === agentId ? read() : { status: 'loading', agent: null, attempts: [] };
      write({ ...same, agentId, attemptId, log: null, opened: {} });
      if (await loadAgent(mine)) await loadLog(mine);
    },
    close() {
      turn += 1;
      write(null);
    },
    refresh() {
      const mine = turn;
      if (!read() || refreshing === mine) return Promise.resolve();
      refreshing = mine;
      return loadAgent(mine).then((fine) => fine && loadLog(mine)).finally(() => { if (refreshing === mine) refreshing = null; });
    },
    async earlier() {
      const mine = turn;
      const { attemptId, log } = read();
      const { status, body } = await get(`${logOf(attemptId)}?before=${part(log.earlier)}`);
      if (mine !== turn) return;
      const now = read().log;
      if (status !== 200) return void change(mine, { log: { ...now, status: failed(status) } });
      change(mine, { log: { ...now, entries: joinEntries(body.entries, now.entries), earlier: body.earlier } });
    },
    /** A few at a time: each is looked for in the whole log. */
    async openAll(ids) {
      const mine = turn;
      const closed = ids.filter((id) => !read().opened[id]);
      write({ ...read(), opened: { ...read().opened, ...Object.fromEntries(closed.map((id) => [id, { status: 'loading' }])) } });
      await Promise.all([0, 1, 2, 3].map(async (first) => {
        for (let i = first; i < closed.length && mine === turn; i += 4) await loadEntry(mine, closed[i]);
      }));
    },
    closeAll: () => write({ ...read(), opened: {} }),
    async toggle(entryId) {
      const { [entryId]: open, ...others } = read().opened;
      if (open) return write({ ...read(), opened: others });
      write({ ...read(), opened: { ...others, [entryId]: { status: 'loading' } } });
      await loadEntry(turn, entryId);
    },
  };
}
