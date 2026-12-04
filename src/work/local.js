// `runline work local` (part S): the coordinator and the machine that fleet.yaml marks `local` in
// one process. The machine reaches the coordinator by calling the handler `runline work sync` runs,
// in this process, with no ssh: the same lines, the same loop, runner, merger and stage runner as a
// fleet. It refuses a fleet whose coordinator is not the local machine. It says as it goes what
// started, what merged, what is live where, and ends with the report once nothing moves without a
// person. Ctrl-C stops its attempts; the next start takes them again from their last push.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { FLEET_FILE, readFleet } from '../hosts/config.js';
import { measure as measureHere } from '../hosts/metrics.js';
import { buildQueue } from './core/queue.js';
import { isLive } from './core/placement.js';
import { reportLines, reportOf } from './core/proof.js';
import { releaseElsewhere } from './core/report.js';
import { formatProblem } from './core/shape.js';
import { readWork, WORK_FILE } from './core/work-file.js';
import { git } from './git.js';

const STOP_MS = 30_000; // how long a stop waits for its agents to end
const SHORT = 12;
const short = (sha) => (sha ? sha.slice(0, SHORT) : 'nothing');
const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const REQUEUED = { drain: 'stopped with runline work local', lost: 'its machine lost it', usage: 'its account reached its limit', person: 'a person stopped it' };
const WAITS = { order: 'after the task before it', depends: 'after a task it waits for', owner: 'another task holds its folder' };

/**
 * Where the local machine keeps its clones, worktrees and the record of what it ran: outside the
 * folder of the state, as the merge checks are, and the same for the same folder, so a restart
 * finds what the last run left.
 * @param {string} root
 */
export const localFolder = (root) => join(tmpdir(), `runline-local-${createHash('sha256').update(resolve(root)).digest('hex').slice(0, 16)}`);

function option(args, name) {
  const values = [];
  for (let i = 0; i < args.length; i += 1) if (args[i] === name && args[i + 1] !== undefined) values.push(args[(i += 1)]);
  return values;
}

/** The local machine of a fleet, or why this fleet cannot run here. */
export function localOf(fleet) {
  const here = fleet.machines.find((m) => m.local);
  if (!here) return { why: 'names no machine with local: true: runline work local runs the one that is this machine' };
  if (!fleet.coordinator) return { why: `names no coordinator: write coordinator: ${here.name}` };
  if (fleet.coordinator !== here.name) return { why: `names ${fleet.coordinator} as coordinator, and this machine is ${here.name}: runline work local runs the coordinator here. Write coordinator: ${here.name}, or run runline work coordinator on ${fleet.coordinator}` };
  if (!(here.slots > 0) || here.work === false) return { why: `gives ${here.name} no slots: write slots: 2 under it` };
  const elsewhere = releaseElsewhere(fleet);
  if (elsewhere) return { why: `release: ${elsewhere}` };
  return { machine: here };
}

/**
 * The integration branch a project's work file names, made on its remote from the remote's default
 * branch when it is not there yet: the first run of a fresh clone. Gives what to say, or null.
 */
async function integrationOf(folder) {
  await git(folder, ['fetch', '--quiet', 'origin']);
  let from = 'origin/HEAD';
  let text = await git(folder, ['show', `${from}:${WORK_FILE}`]);
  if (text.code !== 0) {
    from = 'HEAD';
    text = await git(folder, ['show', `${from}:${WORK_FILE}`]);
  }
  if (text.code !== 0) return null; // the coordinator says what is missing
  const integration = readWork(text.out).work?.integration;
  if (!integration) return null;
  const there = await git(folder, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${integration}`]);
  if (there.code === 0) return null;
  const sha = (await git(folder, ['rev-parse', `${from}^{commit}`])).out.trim();
  const pushed = await git(folder, ['push', '--quiet', 'origin', `${sha}:refs/heads/${integration}`]);
  if (pushed.code !== 0) return `${integration} is not on the remote and cannot be made: ${pushed.err.trim()}`;
  await git(folder, ['fetch', '--quiet', 'origin']);
  return `${integration} was not on the remote: made from ${from === 'HEAD' ? 'this checkout' : 'its default branch'} at ${short(sha)}; finished work is merged there`;
}

/** What the state holds that a person follows: attempts, merges, stage runs. */
function seen(state) {
  return {
    attempts: new Map(state.list('attempts').map((a) => [a.id, a])),
    merges: new Map(state.list('merges').map((m) => [m.attempt, m])),
    runs: new Map(state.list('stageRuns').map((r) => [r.id, r])),
  };
}

/**
 * The lines a person reads between two looks at the state: what started, ended without merging,
 * merged, went live, or waits for a person's approval. Pure.
 * @param {ReturnType<typeof seen>} before
 * @param {ReturnType<typeof seen>} after
 * @param {(project: string, stage: string) => string[]} approversOf
 */
export function changesOf(before, after, approversOf) {
  const lines = [];
  for (const [id, a] of after.attempts) {
    const was = before.attempts.get(id);
    const name = `${a.item} ${a.kind}${a.kind === 'work' && a.n > 1 ? ` (attempt ${a.n})` : ''}`;
    if (!was) lines.push(`started   ${name} on ${a.machine}`);
    if (was?.life.state === a.life.state) continue;
    if (a.life.state === 'failed') lines.push(`failed    ${name}: ${a.life.reason?.kind ?? 'no reason'}${a.life.head ? ', a fix starts from its head' : ''}`);
    else if (a.life.state === 'requeued') lines.push(`stopped   ${name}: ${REQUEUED[a.life.why] ?? a.life.why}, it starts again`);
  }
  for (const [attempt, m] of after.merges) {
    const was = before.merges.get(attempt);
    if (was?.life.state === m.life.state) continue;
    if (m.life.state === 'merged') lines.push(`merged    ${m.item} as ${short(m.life.commit)}`);
    else if (m.life.state === 'red') lines.push(`red       ${m.item}: the suite failed on the merge, a fix follows`);
    else if (m.life.state === 'refused') lines.push(`refused   ${m.item}: ${m.life.rule}`);
  }
  for (const [id, r] of after.runs) {
    const was = before.runs.get(id);
    if (was?.life.state === r.life.state && was.commit === r.commit) continue;
    const state = r.life.state;
    if (state === 'awaiting-approval') {
      const who = approversOf(r.project, r.stage);
      lines.push(`waits     ${r.stage} waits for ${who.join(' or ') || 'a person'} to approve ${short(r.commit)}`);
    } else if (state === 'deploying') lines.push(`deploying ${short(r.commit)} to ${r.stage}`);
    else if (state === 'soaking') lines.push(`soaking   ${short(r.commit)} in ${r.stage}, checked again until ${new Date(r.life.until).toISOString().slice(11, 19)} UTC`);
    else if (state === 'passed') lines.push(`live      ${short(r.commit)} in ${r.stage}`);
    else if (['failed', 'broken'].includes(state)) lines.push(`${state.padEnd(9)} ${r.stage} on ${short(r.commit)}: ${r.life.why}`);
    else if (state === 'rolled-back') lines.push(`back      ${r.stage} is back on ${short(r.life.to)}`);
  }
  return lines;
}

const MOVING = new Set(['ready', 'running', 'merge-queued', 'merging']);
const STAGE_BUSY = new Set(['deploying', 'checking', 'soaking', 'failed', 'rolling-back']);

/** Whether nothing moves without a person: no attempt, merge or stage run under way, no item to start. */
function stillNow(state, runner) {
  if (!state.get('meta', 'decided')) return false;
  if (runner.running().length) return false;
  if (state.list('attempts').some(isLive)) return false;
  if (state.list('merges').some((m) => m.life.state === 'merging')) return false;
  if (state.list('stageRuns').some((r) => STAGE_BUSY.has(r.life.state))) return false;
  return Object.values(state.get('meta', 'items')?.items ?? {}).every((item) => !MOVING.has(item.state));
}

const mark = (state) => JSON.stringify([state.list('attempts').length, state.list('merges').map((m) => m.life.state), state.list('stageRuns').map((r) => r.life.state)]);

/** What waits, and where each project's work is live, said at the end. */
function whereThingsAre(state, snapshots, keyboard) {
  const lines = [];
  const items = state.get('meta', 'items')?.items ?? {};
  const runs = state.list('stageRuns').sort((a, b) => a.seq - b.seq);
  for (const snapshot of snapshots) {
    if (!snapshot.work) {
      lines.push(`${snapshot.folder}: its work file is refused, nothing of it ran:`, ...snapshot.problems.map((p) => `  ${formatProblem(p)}`));
      continue;
    }
    const { project, integration, release } = snapshot.work;
    const queue = buildQueue({ work: snapshot.work, tasks: snapshot.tasks, active: [] });
    const mine = Object.entries(items).filter(([id]) => id.startsWith(`${project}/`));
    const open = mine.filter(([, i]) => i.state !== 'merged');
    lines.push(`${project}: ${open.length ? `${many(open.length, 'task')} left for agents` : 'every task for agents is merged'}, ${short(snapshot.integrationHead)} on ${integration}`);
    for (const person of queue.persons) lines.push(`  waits for a person  ${person.change} ${person.task}: ${person.reason}`);
    for (const [id, item] of open) lines.push(`  ${item.state.padEnd(18)} ${id.slice(project.length + 1)}${item.cause ? `: ${WAITS[item.cause] ?? item.cause}` : ''}`);
    for (const stage of release?.stages ?? []) {
      const own = runs.filter((r) => r.project === project && r.stage === stage.name);
      const live = own.filter((r) => r.life.state === 'passed').at(-1);
      const waiting = own.find((r) => r.life.state === 'awaiting-approval');
      lines.push(`  ${stage.name.padEnd(18)} ${live ? `${short(live.commit)} live${live.commit === snapshot.integrationHead ? `, the head of ${integration}` : ''}` : 'nothing live yet'}`);
      if (waiting) {
        const here = keyboard && stage.approve.includes(keyboard.person) && snapshot.work.people.includes(keyboard.person);
        lines.push(`  ${''.padEnd(18)} ${short(waiting.commit)} waits for ${stage.approve.join(' or ')} to approve it, ${here ? 'here' : 'through their key'}:`,
          `  ${''.padEnd(18)}   runline work ctl approve --project ${project} --stage ${stage.name} --commit ${waiting.commit}`);
      }
    }
  }
  return lines;
}

/**
 * Why `person` cannot sit at this keyboard, or null: every project run here must list them in
 * `people`, as its work file in the folder says.
 * @param {string} person
 * @param {string[]} projects
 */
async function notAPersonOf(person, projects) {
  for (const folder of projects) {
    let text;
    try {
      text = await readFile(join(folder, WORK_FILE), 'utf8');
    } catch {
      return `${folder} has no ${WORK_FILE}: runline work local --as reads its people`;
    }
    const { work } = readWork(text);
    if (!work) return `${WORK_FILE} of ${folder} is refused: runline work check says why`;
    if (!work.people.includes(person)) return `${person} is not in people of ${work.project} (${work.people.join(', ') || 'none'}): runline work local --as names one of them`;
  }
  return null;
}

/**
 * Gives the exit code: 0 when it ended (nothing left, or stopped), 1 when refused.
 * @param {string[]} args   `--root <folder>`, `--project <folder>` repeated
 * @param {{ print: (text: string) => void, complain: (text: string) => void, cwd: string, hostname?: string, env?: Record<string, string>, signal?: AbortSignal }} io
 *   `env`: the environment of agents and stages, the process's by default; `signal`: stops it, as Ctrl-C does
 * @returns {Promise<number>}
 */
export async function runLocal(args, io) {
  const { print, complain, cwd = process.cwd(), env = { ...process.env } } = io;
  if (args.includes('--help') || args.includes('-h')) {
    await print(LOCAL_HELP);
    return 0;
  }
  const root = resolve(cwd, option(args, '--root').at(-1) ?? '.');
  const projects = option(args, '--project').map((p) => resolve(cwd, p));
  if (!projects.length) projects.push(root);
  const named = option(args, '--as');
  if (named.length > 1) {
    await complain('--as is given twice: one person sits at this keyboard. Nothing was started.\n');
    return 2;
  }
  let keyboard = null;
  if (named.length) {
    const why = await notAPersonOf(named[0], projects);
    if (why) {
      await complain(`${why}. Nothing was started.\n`);
      return 1;
    }
    keyboard = { person: named[0], user: env.USER || env.LOGNAME || 'unknown' };
  }
  const path = join(root, FLEET_FILE);
  let text;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    await complain(error.code === 'ENOENT' ? `no ${FLEET_FILE} here: runline work init writes one for this machine\n` : `${path} cannot be read (${error.code ?? error.message})\n`);
    return 1;
  }
  const { fleet, problems } = readFleet(text);
  if (!fleet) {
    await complain(`${FLEET_FILE} is refused:\n${problems.map((p) => `  ${formatProblem(p)}`).join('\n')}\nrunline work check says the same. Nothing was started.\n`);
    return 1;
  }
  const { machine: here, why } = localOf(fleet);
  if (!here) {
    await complain(`${FLEET_FILE} ${why}. Nothing was started.\n`);
    return 1;
  }

  const { TICK_MS, hostCoordinator } = await import('./coordinator.js');
  const { readProject } = await import('./project.js');
  const snapshots = new Map();
  const remember = async (folder) => {
    const snapshot = await readProject(folder);
    snapshots.set(folder, snapshot);
    return snapshot;
  };
  return hostCoordinator({ root, projects, machine: here.name, env, complain, readProject: remember, keyboard, signal: io.signal }, async ({ state, coordinator, signal }) => {
    for (const folder of projects) {
      const said = await integrationOf(folder);
      if (said) await print(`${said}\n`);
    }
    return runBoth({ root, here, env, print, complain, signal, state, coordinator, snapshots, TICK_MS, keyboard });
  });
}

async function runBoth({ root, here, env, print, complain, signal, state, coordinator, snapshots, TICK_MS, keyboard }) {
  const { clock } = await import('./clock.js');
  const { createRunner } = await import('./attempt.js');
  const { createMachine, onBattery } = await import('./machine.js');
  const { runSync } = await import('./sync.js');
  const { createWake } = await import('./wake.js');
  const say = (line) => print(`${line}\n`);

  // The machine: the runner a fleet machine runs, and the line it would send over ssh handed to
  // sync's handler here. `hold` is how long sync waits for the loop's decision: none at the last
  // line, which the loop that stopped would never answer.
  const folder = here.root ?? localFolder(root);
  const machineWake = createWake(clock);
  const runner = createRunner({ clock, folder, env, onEnd: machineWake.ring });
  let hold;
  const transport = {
    async exchange(line) {
      const out = [];
      await runSync(['--machine', here.name, '--root', root], { print: (t) => out.push(t), complain: () => {}, cwd: root, stdin: Readable.from([`${line}\n`]), ...(hold === undefined ? {} : { holdMs: hold }) });
      return out.join('').trim();
    },
  };
  let before = null;
  const measure = async () => {
    const got = await measureHere({ root, before });
    before = got.times;
    return got.metrics;
  };
  const agent = createMachine({
    clock, machine: here.name, transport, runner, measure, folder, wake: machineWake,
    away: async () => (here.only.includes('on-power') ? onBattery() : null),
    // its first line comes before the loop read it: in one process, the next tick does
    say: (line) => (/has not read this machine yet/.test(line) ? undefined : complain(`${line}\n`)),
  });

  const approversOf = (project, stage) => [...snapshots.values()].find((s) => s.work?.project === project)?.work.release?.stages.find((s) => s.name === stage)?.approve ?? [];
  await say(`runline work local: the coordinator and ${here.name} in this process, ${many(here.slots, 'agent')} at once; ${keyboard ? `approvals typed at this keyboard count as ${keyboard.person}; ` : ''}attempts run in ${folder}`);
  // the machine's loop ends when this one does: at the end of the work, or when stopped
  const machineStop = new AbortController();
  const machineRun = agent.run(AbortSignal.any([signal, machineStop.signal]));
  let last = seen(state);
  let ended = false;
  try {
    let still = null;
    while (!signal.aborted) {
      try {
        await coordinator.tick();
      } catch (error) {
        await complain(`a tick failed: ${error.stack ?? error.message}\n`);
      }
      const now = seen(state);
      for (const line of changesOf(last, now, approversOf)) await say(line);
      last = now;
      // nothing moves twice in a row, with every merge and stage command ended between: done
      if (stillNow(state, runner)) {
        await coordinator.idle();
        if (still === mark(state)) {
          ended = true;
          break;
        }
        still = mark(state);
        continue;
      }
      still = null;
      await coordinator.wake.wait(TICK_MS, signal);
    }
  } finally {
    machineStop.abort();
    await stopAll({ runner, agent, coordinator, machineRun, setHold: (ms) => { hold = ms; } });
    for (const line of changesOf(last, seen(state), approversOf)) await say(line);
    if (ended) {
      await say('\nNothing more moves without a person:');
      for (const line of whereThingsAre(state, [...snapshots.values()], keyboard)) await say(line);
      const { recordOf } = await import('./proof.js');
      await say(`\n${reportLines(reportOf(recordOf(state))).join('\n')}`);
    } else {
      await say('\nStopped. The attempts under way were stopped; runline work local starts them again from their last push.');
    }
  }
  return 0;
}

/** The machine's loop ends, its agents are stopped and that is told to the coordinator. */
async function stopAll({ runner, agent, coordinator, machineRun, setHold }) {
  await machineRun.catch(() => {});
  const running = runner.running();
  for (const id of running) runner.stop(id, 'drain');
  const end = Date.now() + STOP_MS;
  while (runner.running().length && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
  if (running.length) {
    setHold(0);
    await agent.step();
    await coordinator.tick().catch(() => {});
  }
}

export const LOCAL_HELP = `runline work local: the coordinator and this machine in one process, with no ssh.

  runline work local
    --as <person>         you, at this keyboard: one of people. A runline work ctl approve, refuse
                          or repair typed by this unix user counts as that person, for the projects
                          that list them, while this run holds the lock or at its next start
    --root <folder>       the folder of .runline/fleet.yaml and of the state; this one by default
    --project <folder>    a project's checkout, repeated; the root by default

It runs the open tasks of the project's plans on this machine, the one .runline/fleet.yaml marks
local: true, which must be its coordinator. runline work init writes such a fleet.
It says what started, merged and went live, and ends with the report once nothing moves without
a person. Ctrl-C stops the attempts under way; the next start takes them again.
`;
