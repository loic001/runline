// `runline work report [--root <folder>] [--since <time>] [--until <time>] [--json]` and
// `runline work report --compare <state A> <state B>` (task 6b.2): reads the state of a run and
// prints core/proof.js. Opens the state only to read it; never a state that is not there.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { compareLines, compareOf, reportLines, reportOf } from './core/proof.js';

const RECORD_TABLES = ['events', 'attempts', 'merges', 'stageRuns', 'usage'];

/** The rows of a state the report reads: its record, without what an attempt's orders carried but the cause of a fix. */
export function recordOf(state) {
  const rows = Object.fromEntries(RECORD_TABLES.map((table) => [table, state.list(table)]));
  rows.attempts = rows.attempts.map(({ spec, ...attempt }) => (spec?.found ? { ...attempt, spec: { found: { cause: spec.found.cause } } } : attempt));
  rows.fleet = state.get('meta', 'fleet');
  rows.reviews = state.get('meta', 'reviews')?.notes ?? {};
  return rows;
}

function option(args, name) {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
}

/** A time as ISO 8601 or milliseconds; undefined when not given. */
function timeOf(text) {
  if (text === undefined) return undefined;
  const ms = /^\d+$/.test(text) ? Number(text) : Date.parse(text);
  if (Number.isNaN(ms)) throw new Error(`not a time: ${text.slice(0, 40)}; give an ISO date or milliseconds`);
  return ms;
}

async function readRecord(path) {
  if (!existsSync(path)) throw new Error(`no state at ${path}: run the coordinator there first, or name a state file`);
  const { openState } = await import('./state.js');
  const state = openState(path);
  try {
    return recordOf(state);
  } finally {
    state.close();
  }
}

/** Gives the exit code. */
export async function runReport(args, io) {
  const { print, complain, cwd = process.cwd() } = io;
  const { STATE_FILE } = await import('./state.js');
  try {
    const window = { from: timeOf(option(args, '--since')), to: timeOf(option(args, '--until')) };
    const json = args.includes('--json');
    const compare = args.indexOf('--compare');
    if (compare !== -1) {
      const [a, b] = args.slice(compare + 1, compare + 3);
      if (!a || !b) throw new Error('--compare takes two state files: runline work report --compare <state A> <state B>');
      const both = compareOf(reportOf(await readRecord(resolve(cwd, a)), window), reportOf(await readRecord(resolve(cwd, b)), window));
      await print(json ? `${JSON.stringify(both)}\n` : `A: ${a}\nB: ${b}\n${compareLines(both).join('\n')}\n`);
      return 0;
    }
    const report = reportOf(await readRecord(resolve(cwd, option(args, '--root') ?? '.', STATE_FILE)), window);
    await print(json ? `${JSON.stringify(report)}\n` : `${reportLines(report).join('\n')}\n`);
    return 0;
  } catch (error) {
    await complain(`${error.message}\n`);
    return 1;
  }
}
