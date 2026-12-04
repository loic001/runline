// The one versioned schema. Reading a value keeps the known fields only, gives
// the optional ones their default, and names what was refused.

import { readMetrics } from './machines.js';

export const SCHEMA = 1;
export const KINDS = ['runs', 'agents', 'attempts', 'plans', 'tasks', 'needs', 'events'];
export const RUN_OUTCOMES = ['completed', 'killed', 'failed'];
export const OUTCOMES = ['done', 'partial', 'blocked'];
export const STATUSES = ['ok', 'absent', 'error'];
export const STATES = ['running', 'quiet', 'done', 'partial', 'blocked', 'cut', 'unknown'];

const BAD = Symbol('bad');
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

// Field types: value -> clean value or BAD.
const text = (max) => (v) => (typeof v !== 'string' ? BAD : v.length > max ? `${v.slice(0, max - 1)}…` : v);
const short = text(300);
const long = text(20_000);
const match = (re) => (v) => (typeof v === 'string' && re.test(v) ? v : BAD);
export const isId = (v) => id(v) !== BAD;
const id = match(/^[a-z][a-z0-9-]{0,39}:(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._:-]{0,149}$/);
export const isAdapterId = (v) => typeof v === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(v);
// A project: a short name, as in `openspec store list`.
export const isProject = (v) => typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,23}$/.test(v);
const project = (v) => (isProject(v) ? v : BAD);
const time = (v) => (Number.isFinite(v) && v >= 0 ? v : BAD);
const count = (v) => (Number.isInteger(v) && v >= 0 ? v : BAD);
const bool = (v) => (typeof v === 'boolean' ? v : BAD);
const oneOf = (list) => (v) => (list.includes(v) ? v : BAD);
const listOf = (type) => (v) => {
  const items = Array.isArray(v) ? v.map(type) : [BAD];
  return items.includes(BAD) ? BAD : items;
};
const object = (shape) => (v) => {
  const { value, problem } = readShape(shape, v, '');
  return problem ? BAD : value;
};

const need = (type) => ({ type });
const maybe = (type, fallback = null) => ({ type, fallback });
// Left out when it is not given: a state of one folder stays as it was before projects.
const optional = (type) => ({ type, omit: true });

const PHASE = { id: need(match(/^[A-Za-z0-9._-]{1,60}$/)), title: need(short) };
const SECTION = { title: need(short), text: need(long) };
const EVIDENCE = {
  result: {
    kind: need(short), at: maybe(time), outcome: maybe(oneOf(OUTCOMES)), proof: maybe(short),
    note: maybe(short), summary: maybe(long), sections: maybe(listOf(object(SECTION)), []),
  },
  stopped: { kind: need(short), at: maybe(time), cause: maybe(short) },
};
const SOURCE = {
  id: need((v) => (isAdapterId(v) ? v : BAD)), label: need(short), status: need(oneOf(STATUSES)),
  error: maybe(short), skipped: maybe(count, 0), readAt: need(time), machine: maybe(short), project: optional(project),
};
const ENTRY = {
  id: need(id), at: maybe(time), tool: maybe(short), title: maybe(short),
  durationMs: maybe(time), ok: maybe(bool), more: maybe(bool, false),
};
const ANSWER = { text: need(long), at: need(time) };
const OPENED = { input: maybe(long), output: maybe(long) };
const SHAPES = {
  runs: { id: need(id), title: need(short), phases: maybe(listOf(object(PHASE)), []), startedAt: maybe(time), endedAt: maybe(time), outcome: maybe(oneOf(RUN_OUTCOMES)), project: optional(project) },
  // `machine`: where the agent runs when that is not the machine that reads it (the work of a fleet).
  agents: { id: need(id), label: need(short), runId: maybe(id), phaseId: maybe(short), taskId: maybe(id), lane: maybe(short), project: optional(project), machine: optional(short) },
  attempts: {
    id: need(id), agentId: need(id), startedAt: maybe(time), lastSignAt: maybe(time), evidence: maybe(listOf((v) => v), []),
    unread: maybe(count, 0), asked: maybe(long), doing: maybe(short), files: maybe(listOf(short), []), project: optional(project),
  },
  plans: { id: need(id), title: need(short), place: maybe(short), project: optional(project) },
  tasks: {
    id: need(id), planId: need(id), title: need(short), done: need(bool), place: maybe(short), project: optional(project),
    // For the estimates: when its tick was committed, when its lane says it began, why its lane says it is blocked.
    tickedAt: optional(time), laneAt: optional(time), blocked: optional(short),
  },
  needs: {
    id: need(id), title: need(short), detail: maybe(long), since: maybe(time), agentId: maybe(id),
    choices: maybe(listOf(short), []), answer: maybe(object(ANSWER)), rank: maybe(count), question: maybe(short), project: optional(project),
  },
  events: { id: need(id), kind: need(short), title: need(short), at: need(time), runId: maybe(id), agentId: maybe(id), project: optional(project) },
};

// The work of a fleet, as `runline work` says it in status.json (docs/contract.md, "The work of a fleet").
const percent = (v) => (Number.isFinite(v) && v >= 0 && v <= 1000 ? v : BAD);
const PACES = {
  free: {}, unread: {},
  half: { percent: need(percent), window: need(short) },
  none: { percent: need(percent), window: need(short), resetAt: maybe(time) },
  paused: { resetAt: maybe(time) },
};
const pace = (v) => {
  const shape = isObject(v) && Object.hasOwn(PACES, v.kind) ? PACES[v.kind] : null;
  if (!shape) return BAD;
  const { value, problem } = readShape({ kind: need(short), ...shape }, v, '');
  return problem ? BAD : value;
};
const WORK = { answering: need(bool), at: maybe(time), coordinator: maybe(short) };
const WORK_LISTS = {
  machines: {
    name: need(short), account: maybe(short), slots: need(count), running: need(count), free: need(count), answering: need(bool),
    // its load as its last sync told the coordinator: the page shows it for a machine ssh does not reach
    lastSyncAt: maybe(time), metrics: maybe((v) => readMetrics(v) ?? BAD),
    away: maybe(short), drained: maybe(object({ by: need(short), why: need(short) })), pace: need(pace),
    items: maybe(listOf(short), []), leases: maybe(listOf(object({ attempt: need(short), item: need(short), expiresAt: need(time) })), []),
  },
  items: { id: need(short), title: need(short), state: need(short), cause: maybe(short), machine: maybe(short), attempt: maybe(short), failures: need(count) },
  merged: { item: need(short), at: need(time), live: maybe(short) },
};

const PARENT = { agents: ['runs', 'runId'], attempts: ['agents', 'agentId'], tasks: ['plans', 'planId'] };

function readShape(shape, raw, where) {
  if (!isObject(raw)) return { problem: `${where} is not an object` };
  const value = {};
  for (const [key, { type, fallback, omit }] of Object.entries(shape)) {
    const given = raw[key] ?? undefined;
    if (given === undefined && omit) continue;
    if (given === undefined && fallback === undefined) return { problem: `${where}.${key} is missing` };
    value[key] = given === undefined ? structuredClone(fallback) : type(given);
    if (value[key] === BAD) return { problem: `${where}.${key} is not valid` };
  }
  return { value };
}

function readAll(shape, list, where, problems, onRefused = () => {}) {
  return list.flatMap((raw, i) => {
    const { value, problem } = readShape(shape, raw, `${where}[${i}]`);
    if (!problem) return [value];
    problems.push(problem);
    onRefused(raw);
    return [];
  });
}

/** Evidence is read apart from its attempt: a bad one must not hide the attempt. */
const listEvidence = (v) => (isObject(v) && v.evidence != null && !Array.isArray(v.evidence) ? { ...v, evidence: [null] } : v);

/** Evidence that cannot be read must leave a trace: it may be the end of the attempt. */
function readEvidence(attempt, problems) {
  const evidence = [];
  for (const raw of attempt.evidence) {
    const shape = isObject(raw) && Object.hasOwn(EVIDENCE, raw.kind) ? EVIDENCE[raw.kind] : null;
    const read = shape ? readShape(shape, raw, '') : { problem: true };
    if (read.problem) {
      attempt.unread += 1;
      problems.push(`${attempt.id} has evidence that is not valid`);
    } else evidence.push(read.value);
  }
  attempt.evidence = evidence;
}

/** Clean one adapter's snapshot. Throws when nothing in it can be trusted. */
export function readSnapshot(raw) {
  if (!isObject(raw)) throw new Error('the snapshot is not an object');
  if (raw.schema !== SCHEMA) throw new Error(`schema ${JSON.stringify(raw.schema)} is not ${SCHEMA}`);
  const { value: source, problem } = readShape(SOURCE, raw.source, 'source');
  if (problem) throw new Error(problem);
  if (source.status === 'error' && !source.error) throw new Error('source.error is missing');

  const problems = [];
  const refused = { runs: [], agents: [], plans: [] }; // what a refused entry belonged to
  const out = { source, problems, refused };
  for (const kind of KINDS) {
    const list = raw[kind] ?? [];
    const onRefused = (entry) => PARENT[kind] && refused[PARENT[kind][0]].push(entry?.[PARENT[kind][1]]);
    if (!Array.isArray(list)) problems.push(`${kind} is not a list`);
    const read = Array.isArray(list) ? readAll(SHAPES[kind], kind === 'attempts' ? list.map(listEvidence) : list, kind, problems, onRefused) : [];
    out[kind] = read.filter((entry) => {
      const own = entry.id.startsWith(`${source.id}:`);
      if (!own) problems.push(`${entry.id} does not belong to source ${source.id}`);
      if (!own) onRefused(entry);
      return own;
    });
  }
  for (const attempt of out.attempts) readEvidence(attempt, problems);
  if (raw.work !== undefined) {
    const work = readWork(raw.work, problems);
    if (work) out.work = work;
  }
  source.skipped += problems.length;
  return out;
}

/** The work of a fleet: what cannot be read is left and counted, and never hides the rest of the snapshot. */
function readWork(raw, problems) {
  const head = readShape(WORK, raw, 'work');
  if (head.problem) {
    problems.push(head.problem);
    return null;
  }
  const work = head.value;
  for (const [kind, shape] of Object.entries(WORK_LISTS)) {
    const list = raw[kind] ?? [];
    if (!Array.isArray(list)) problems.push(`work.${kind} is not a list`);
    work[kind] = readAll(shape, Array.isArray(list) ? list : [], `work.${kind}`, problems);
  }
  return work;
}

/** The list shown by default in an agent's activity. Never commands or outputs. */
export function readEntries(raw) {
  const problems = Array.isArray(raw) ? [] : ['entries is not a list'];
  return { entries: readAll(ENTRY, Array.isArray(raw) ? raw : [], 'entries', problems), problems };
}

/** One entry opened on demand. The server redacts it before it leaves. */
export function readEntry(raw) {
  return readShape(OPENED, raw, 'entry').value ?? null;
}
