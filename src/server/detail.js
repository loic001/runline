// What a click asks for. An id from outside is only ever compared with ids the
// board or an earlier answer gave: an adapter never sees another one.

import { SCHEMA, readEntries, readEntry } from '../core/index.js';
import { redact } from '../redact.js';

const PAGE = 50;
const CUT = 120_000; // more than the schema keeps, so that what it cuts is already redacted

export function createDetail(board, adapters, ctx, { timeoutMs = 10_000 } = {}) {
  const offered = new Map(); // attempt id -> entry ids given out
  const byId = new Map(adapters.map((a) => [a.id, a]));

  function find(attemptId) {
    const attempt = board.current().state.attempts.find((t) => t.id === attemptId);
    return attempt ? byId.get(attempt.id.split(':')[0]) : null;
  }
  /** The machine of an attempt read over ssh: its log stays there. */
  function elsewhere(attemptId) {
    const { attempts, sources } = board.current().state;
    if (!attempts.some((t) => t.id === attemptId)) return null;
    const source = sources.find((x) => x.id === attemptId.split(':')[0]);
    return source && !byId.has(source.id) ? source.machine : null;
  }

  async function ask(adapter, method, signal, ...args) {
    const limit = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]);
    limit.throwIfAborted();
    const late = new Promise((_, reject) => limit.addEventListener('abort', () => reject(limit.reason), { once: true }));
    const answer = (async () => adapter[method]({ ...ctx, signal: limit }, ...args))();
    return Promise.race([answer, late]);
  }

  return {
    agent(agentId) {
      const { agents, attempts } = board.current().state;
      const agent = agents.find((a) => a.id === agentId);
      return agent ? { schema: SCHEMA, agent, attempts: attempts.filter((t) => t.agentId === agentId) } : null;
    },

    /** The last entries, or those before one given earlier. */
    async activity(attemptId, { before = null, signal } = {}) {
      const adapter = find(attemptId);
      const given = offered.get(attemptId) ?? new Set();
      const machine = adapter ? null : elsewhere(attemptId);
      if (machine) return { schema: SCHEMA, available: false, machine, entries: [], earlier: null, skipped: 0 };
      if (!adapter || (before !== null && !given.has(before))) return null;
      const raw = adapter.activity ? await ask(adapter, 'activity', signal, attemptId) : null;
      const { entries, problems } = readEntries(raw ?? []);
      const end = before === null ? entries.length : Math.max(0, entries.findIndex((e) => e.id === before));
      const start = Math.max(0, end - PAGE);
      const page = entries.slice(start, end);
      for (const { id } of page) given.add(id);
      offered.set(attemptId, given);
      return { schema: SCHEMA, available: raw !== null, entries: page, earlier: start > 0 ? page[0].id : null, skipped: problems.length };
    },

    async entry(attemptId, entryId, { signal } = {}) {
      const adapter = find(attemptId);
      if (!adapter?.entry || !offered.get(attemptId)?.has(entryId)) return null;
      const raw = await ask(adapter, 'entry', signal, attemptId, entryId);
      const opened = readEntry(typeof raw === 'object' && raw && { input: hide(raw.input), output: hide(raw.output) });
      return opened && { schema: SCHEMA, ...opened };
    },
  };
}

const hide = (text) => (typeof text === 'string' ? redact(text.slice(0, CUT)) : text);
