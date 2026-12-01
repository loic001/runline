// Conformance kit. Give it your adapter and folders you made for the test:
//
//   import { testAdapter } from 'runline/testing';
//   testAdapter(test, myAdapter, { root, emptyRoot, home, brokenRoot, forbidden });
//
// root: something to read. emptyRoot: nothing to detect. home: replaces the home
// folder. brokenRoot (optional): damaged input. forbidden (optional): texts in
// your fixtures that must never reach a snapshot or an activity list.

import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import { isAdapterId, readEntries, readEntry, readSnapshot, KINDS } from './core/schema.js';
import { readSource } from './adapter.js';

const NOW = 1_800_000_000_000;
const RULES = ['shape', 'detect', 'read', 'schema', 'links', 'proof', 'stable', 'private', 'damaged', 'watch', 'activity', 'entry', 'read-only'];
const STRANGE_IDS = ['', 'nothing', '../../etc/passwd', '/etc/passwd', '__proto__', 'x:%2e%2e'];

/** Every rule with `{ rule, ok, detail }`. Never throws because of the adapter. */
export async function checkAdapter(adapter, { root, emptyRoot, home, brokenRoot, forbidden = [] }) {
  const ctx = (where) => ({ root: where, home, now: () => NOW });
  const attemptsOf = async () => readSnapshot(await adapter.read(ctx(root))).attempts;
  const before = [root, emptyRoot, home, brokenRoot].filter(Boolean).map(fingerprint);

  const rules = {
    shape: () => {
      must(isAdapterId(adapter.id), 'id must be lower case letters, digits and dashes');
      must(typeof adapter.label === 'string' && adapter.label, 'label is missing');
      for (const name of ['detect', 'read']) must(typeof adapter[name] === 'function', `${name} must be a function`);
      for (const name of ['watch', 'activity', 'entry']) must(['function', 'undefined'].includes(typeof adapter[name]), `${name} must be a function`);
    },
    detect: async () => {
      must((await adapter.detect(ctx(root))) === true, 'detect(root) must be true');
      must((await adapter.detect(ctx(emptyRoot))) === false, 'detect(emptyRoot) must be false');
    },
    read: async () => {
      const { source } = readSnapshot(await adapter.read(ctx(root)));
      must(source.id === adapter.id, `source.id is ${source.id}`);
      must(source.status === 'ok', `source.status is ${source.status}`);
    },
    schema: async () => {
      const { problems } = readSnapshot(await adapter.read(ctx(root)));
      must(!problems.length, problems.join(', '));
    },
    links: async () => checkLinks(readSnapshot(await adapter.read(ctx(root)))),
    proof: async () => {
      for (const t of await attemptsOf()) {
        for (const e of t.evidence) must(e.outcome !== 'done' || e.proof?.trim(), `${t.id} is done without proof`);
      }
    },
    stable: async () => {
      const [one, two] = [await adapter.read(ctx(root)), await adapter.read(ctx(root))].map((s) => {
        const { problems, refused, ...clean } = readSnapshot(s);
        return JSON.stringify(clean);
      });
      must(one === two, 'two reads of the same folder differ');
    },
    private: async () => {
      const seen = [await adapter.read(ctx(root))];
      if (adapter.activity) for (const t of await attemptsOf()) seen.push(await adapter.activity(ctx(root), t.id));
      const all = JSON.stringify(seen);
      for (const [i, word] of forbidden.entries()) must(!all.includes(JSON.stringify(word).slice(1, -1)), `forbidden text ${i + 1} is shown`);
    },
    damaged: async () => {
      if (!brokenRoot) return;
      const snapshot = await readSource(adapter, ctx(brokenRoot));
      const { source } = readSnapshot(snapshot);
      must(source.status === 'error' || source.skipped > 0, 'damaged input must be an error or be counted in skipped');
    },
    watch: async () => {
      if (!adapter.watch) return;
      const stop = adapter.watch(ctx(root), () => {});
      must(typeof stop === 'function', 'watch must return a stop function');
      await stop();
    },
    activity: async () => {
      if (!adapter.activity) return;
      for (const t of await attemptsOf()) {
        const raw = await adapter.activity(ctx(root), t.id);
        const { entries, problems } = readEntries(raw);
        must(!problems.length, problems.join(', '));
        for (const [i, e] of raw.entries()) {
          const extra = Object.keys(e).filter((key) => !(key in entries[i]));
          must(!extra.length, `entries may not carry ${extra}`);
        }
      }
      for (const id of STRANGE_IDS) must((await adapter.activity(ctx(root), id)) === null, `activity of unknown id ${JSON.stringify(id)} must be null`);
    },
    entry: async () => {
      if (!adapter.entry) return;
      must(adapter.activity, 'entry needs activity');
      const attempts = await attemptsOf();
      for (const t of attempts) {
        const list = (await adapter.activity(ctx(root), t.id)) ?? [];
        for (const e of list) must(readEntry(await adapter.entry(ctx(root), t.id, e.id)), `entry ${e.id} cannot be opened`);
        for (const id of STRANGE_IDS) must((await adapter.entry(ctx(root), t.id, id)) === null, 'an unknown entry must be null');
      }
      for (const id of STRANGE_IDS) must((await adapter.entry(ctx(root), id, id)) === null, 'an entry of an unknown attempt must be null');
    },
    'read-only': () => {
      const after = [root, emptyRoot, home, brokenRoot].filter(Boolean).map(fingerprint);
      must(String(before) === String(after), 'a folder was changed');
    },
  };

  const report = [];
  for (const rule of RULES) {
    try {
      await rules[rule]();
      report.push({ rule, ok: true, detail: null });
    } catch (thrown) {
      report.push({ rule, ok: false, detail: String(thrown?.message ?? thrown) });
    }
  }
  return report;
}

/** One test per rule, with any `test` function like the one of node:test. */
export function testAdapter(test, adapter, places) {
  let report;
  for (const rule of RULES) {
    test(`${adapter.id}: ${rule}`, async () => {
      report ??= checkAdapter(adapter, places);
      const { ok, detail } = (await report).find((r) => r.rule === rule);
      must(ok, detail);
    });
  }
}

function must(condition, detail) {
  if (!condition) throw new Error(detail);
}

function checkLinks(snapshot) {
  const ids = Object.fromEntries(KINDS.map((kind) => [kind, new Set(snapshot[kind].map((e) => e.id))]));
  const own = (id) => id?.startsWith(`${snapshot.source.id}:`);
  const link = (from, kind, id) => must(!own(id) || ids[kind].has(id), `${from} points to ${id}, which is not there`);
  for (const t of snapshot.attempts) must(ids.agents.has(t.agentId), `${t.id} has no agent`);
  for (const t of snapshot.tasks) must(ids.plans.has(t.planId), `${t.id} has no plan`);
  for (const a of snapshot.agents) {
    link(a.id, 'runs', a.runId);
    link(a.id, 'tasks', a.taskId);
    const run = snapshot.runs.find((r) => r.id === a.runId);
    must(!a.phaseId || !run || run.phases.some((p) => p.id === a.phaseId), `${a.id} is in a phase its run does not have`);
  }
  for (const e of [...snapshot.needs, ...snapshot.events]) link(e.id, 'agents', e.agentId);
  for (const e of snapshot.events) link(e.id, 'runs', e.runId);
  for (const kind of ['runs', 'agents', 'needs', 'events']) must(ids[kind].size === snapshot[kind].length, `${kind} has the same id twice`);
}

/** Names, sizes, times and content of a folder; `.env` files are never opened. */
function fingerprint(folder) {
  const hash = createHash('sha256');
  const walk = (path) => {
    for (const name of readdirSync(path).sort()) {
      const child = join(path, name);
      const stat = lstatSync(child);
      hash.update(`${child}\0${stat.mode}\0${stat.size}\0${stat.isDirectory() ? '' : stat.mtimeMs}\0`);
      if (stat.isSymbolicLink()) hash.update(readlinkSync(child));
      else if (stat.isDirectory()) walk(child);
      else if (stat.isFile() && !name.startsWith('.env')) hash.update(readFileSync(child));
    }
  };
  walk(folder);
  return hash.digest('hex');
}
