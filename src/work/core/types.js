// The shapes of `runline work`, shared by every part (docs/work-architecture.md).
// Pure: no file, no clock, no randomness. Ids are built from the domain, never drawn.
// A shape with several cases is a tagged union: `kind` for what a thing is, `state` for
// where it is in its life. What this file builds is frozen.

/** Milliseconds since 1970, always given by the caller (`now`), never read here. @typedef {number} Ms */
/** A full commit id, 40 hex. @typedef {string} Sha */
/** A machine of fleet.yaml. @typedef {string} MachineName */
/** `<project>/<change>/<task>`, as `atlas/billing/2.2`. @typedef {string} ItemId */
/** `<item>/a<n>`, as `atlas/billing/2.2/a1`. @typedef {string} AttemptId */

export const LEASE_MS = 180_000; // a machine silent this long loses its attempts
export const STATUS_EVERY_MS = 15_000;
export const STATUS_STALE_MS = 60_000;
export const LOG_KEEP_MS = 30 * 86_400_000;
export const REQUEST_KEEP_MS = 90 * 86_400_000;

const PROJECT = /^[a-z][a-z0-9-]{0,23}$/;
const CHANGE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const TASK = /^(?:0|[1-9][0-9]{0,2})(?:\.(?:0|[1-9][0-9]{0,2})){0,2}$/;
const SHA = /^[0-9a-f]{40}$/;

export const isSha = (value) => typeof value === 'string' && SHA.test(value);

/** @returns {ItemId} */
export function itemId(project, change, task) {
  if (!PROJECT.test(project) || !CHANGE.test(change) || !TASK.test(task)) throw new Error(`not an item: ${project}/${change}/${task}`);
  return `${project}/${change}/${task}`;
}

/** @returns {{ project: string, change: string, task: string } | null} */
export function parseItemId(id) {
  const [project, change, task, ...rest] = typeof id === 'string' ? id.split('/') : [];
  if (rest.length || !PROJECT.test(project ?? '') || !CHANGE.test(change ?? '') || !TASK.test(task ?? '')) return null;
  return Object.freeze({ project, change, task });
}

/** @returns {AttemptId} */
export function attemptId(item, n) {
  if (!parseItemId(item) || !Number.isInteger(n) || n < 1 || n > 999) throw new Error(`not an attempt: ${item} a${n}`);
  return `${item}/a${n}`;
}

/** @returns {{ item: ItemId, n: number } | null} */
export function parseAttemptId(id) {
  const match = typeof id === 'string' ? id.match(/^(.+)\/a([1-9][0-9]{0,2})$/) : null;
  return match && parseItemId(match[1]) ? Object.freeze({ item: match[1], n: Number(match[2]) }) : null;
}

/** The branch of a work or fix attempt in the project's repository. A review has none. */
export function attemptBranch(id) {
  const parsed = parseAttemptId(id);
  if (!parsed) throw new Error(`not an attempt: ${id}`);
  const { change, task } = parseItemId(parsed.item);
  return `run/${change}/${task}/a${parsed.n}`;
}

/** The branch a stage moves forward to the commit deployed there. */
export const stageBranch = (stage) => `env/${stage}`;

// ---------------------------------------------------------------- the queue (part A)

/**
 * A task as read from a change's tasks.md on the integration branch.
 * @typedef {object} Task
 * @property {string} change
 * @property {string} task      '2.2'
 * @property {string} group     '2', the number before the first dot
 * @property {string} title     without its tags
 * @property {string} heading   the `##` heading it sits under, without its tags
 * @property {boolean} done
 * @property {number} [line]    its line in tasks.md, from 1
 * @property {TaskTags} [tags]  its own tags over its heading's: what it names, not yet checked against work.yaml
 */

/**
 * The tags at the end of a `##` heading or a task line, in square brackets: `[agent: <name>]`,
 * `[check: <name>, ...]`, `[research]`. A task's agent is its own over its heading's; its checks
 * are both; it is research when either says so.
 * @typedef {{ agent: string | null, checks: string[], research: boolean }} TaskTags
 */

/**
 * Why a task is not an item: it waits for a person. Listed apart, never placed. `line`: the line
 * of tasks.md the reason is about (an unknown agent or check), when there is one.
 * @typedef {{ change: string, task: string, title: string, reason: string, line?: number }} PersonWait
 */

/** A listed change none of whose items may be placed. @typedef {{ change: string, reason: string }} RefusedChange */

/**
 * Why an item is not ready. Order: the task before is not ticked. Depends: a `waits` of
 * work.yaml. Owner: a folder it owns is owned by an item running or waiting to merge.
 * @typedef {{ kind: 'order', after: ItemId }
 *   | { kind: 'depends', after: ItemId }
 *   | { kind: 'owner', busy: ItemId, folder: string }} ItemWait
 */

/**
 * One open task of a listed change. Derived at every read, never stored: its truth is tasks.md.
 * @typedef {object} Item
 * @property {ItemId} id
 * @property {string} project
 * @property {string} change
 * @property {string} task
 * @property {string} group
 * @property {string} title
 * @property {string[]} folders    owned folders, `sameFolder` form; [] when none is owned
 * @property {string[]} numbered   names of the numbered resources inside its folders
 * @property {number} rank         0 first: the most open tasks behind it, then run order, then task order
 * @property {number} behind       the length of the longest chain of open tasks that wait on it, across changes
 * @property {ItemWait | null} wait null: ready as far as the queue can tell
 * @property {string} [agent]      the name of its agent in `agentsOf(work).use`, tags read; absent: the default
 * @property {string[]} [checks]   the names of `tests.named` it runs after its owned tests
 * @property {boolean} [research]  it writes `openspec/changes/<change>/research/<task>.md` and nothing else
 */

// ---------------------------------------------------------------- agents and runners (runline-runners)

/** A row of the runner table, `RUNNERS` in src/work/core/runners.js. @typedef {'claude' | 'codex' | 'opencode' | 'script'} RunnerName */
/** How hard a model works, for a runner that takes it. @typedef {'low' | 'medium' | 'high' | 'xhigh' | 'max'} Effort */

/**
 * A named agent of `agents.use` in work.yaml, or the one agent of `agents.command`.
 * @typedef {object} Agent
 * @property {string} name
 * @property {RunnerName} runner
 * @property {string | null} model     null: the runner's own default
 * @property {Effort | null} effort    null: the runner's own default
 * @property {string | null} command   its own line ({file}, {text}, {model}, {effort} filled); required for `script`; null: its runner's line
 */

/**
 * The agents of a project with every default taken, as `agentsOf(work)` gives them: the one place
 * that knows the defaults of `agents.use`, `agents.default`, `agents.review`, `agents.fixes` and `tests.named`.
 * @typedef {object} AgentPlan
 * @property {Record<string, Agent>} use   by name; without agents.use, one agent `default` running agents.command or the default line
 * @property {string} default              the agent of a task that names none
 * @property {string | null} review        agents.review as written; who reviews is `reviewerOf`
 * @property {number} fixes                fix rounds before a failure counts, 0 to 5
 * @property {Record<string, string>} named  tests.named: a check's command by its name
 */

/**
 * The merger's settings of a project with every default taken, as `mergeOf(work)` gives them.
 * @typedef {object} MergePlan
 * @property {number} batch  how many finished items one merge, one suite and one review round may hold, 1 to 5; 1 is one merge per item
 */

/** A listed change that runs, but not as its work file says. @typedef {{ change: string, reason: string }} WarnedChange */
/** @typedef {{ project: string, items: Item[], persons: PersonWait[], refused: RefusedChange[], warned: WarnedChange[] }} Queue */

/**
 * A number of a numbered resource held for an item. `released` numbers are never given again
 * while a higher one is held (work-queue, Numbered resources).
 * @typedef {object} Reservation
 * @property {string} project
 * @property {string} resource  a key of `numbered`
 * @property {number} number
 * @property {ItemId} item
 * @property {'held' | 'released' | 'merged'} state
 * @property {Ms} at
 */

// ---------------------------------------------------------------- attempts (parts B, C, D)

/** @typedef {'work' | 'review' | 'fix' | 'plan'} AttemptKind  a plan is run by `runline work plan` on its own machine */
/** The kinds an order carries: a plan never crosses the wire. */
export const ATTEMPT_KINDS = Object.freeze(['work', 'review', 'fix']);

/**
 * Why an attempt failed. A failure counts toward the item's attempts unless the attempt was found
 * wanting (WANTING) and has a fix round left: then a fix follows from its `head` instead.
 * `tests-red`: the owned tests, `command` the first red one. `checks-red`: a protected file or a task
 * list changed, or the push failed (no fix: a failure). `named-check-red`: a check of `tests.named`
 * the task names with `[check: <name>]`. `conflict`: the merge stopped on files that are not only
 * ticks, against `onto`, the integration head. `conflict-unresolved`: a fix for a conflict ended
 * without `onto` in its history. `research-scope`: a research attempt changed more than its document. `research-empty`: it left no new,
 * non-empty document at `path`.
 * @typedef {{ kind: 'time-limit' }
 *   | { kind: 'exit', code: number }
 *   | { kind: 'no-commit' }
 *   | { kind: 'not-ticked' }
 *   | { kind: 'tests-not-run' }
 *   | { kind: 'tests-red', output: string, command?: string }
 *   | { kind: 'checks-red', output: string }
 *   | { kind: 'named-check-red', name: string, command: string, output: string }
 *   | { kind: 'findings-after-fix', findings: string[] }
 *   | { kind: 'red-merge', output: string }
 *   | { kind: 'refused-merge', output: string }
 *   | { kind: 'conflict', onto: Sha, files: string[] }
 *   | { kind: 'conflict-unresolved', onto: Sha }
 *   | { kind: 'research-scope', files: string[] }
 *   | { kind: 'research-empty', path: string }
 *   | { kind: 'wrong-end', of: AttemptKind }} FailReason
 */
export const FAIL_KINDS = Object.freeze(['time-limit', 'exit', 'no-commit', 'not-ticked', 'tests-not-run', 'tests-red', 'checks-red', 'named-check-red', 'findings-after-fix', 'red-merge', 'refused-merge', 'conflict', 'conflict-unresolved', 'research-scope', 'research-empty', 'wrong-end']);

/**
 * What a fix is told: why the attempt it follows was found wanting. `output` is the last 60 lines.
 * @typedef {{ cause: 'review', findings: string[] }
 *   | { cause: 'tests', command: string, output: string }
 *   | { cause: 'check', name: string, command: string, output: string }
 *   | { cause: 'conflict', onto: Sha, files: string[] }
 *   | { cause: 'merge', output: string }} Found
 */
export const FIX_CAUSES = Object.freeze(['review', 'tests', 'check', 'conflict', 'merge']);

/**
 * The failures that find an attempt wanting, and the cause of the fix each one gives. A failed
 * attempt is wanting only with a pushed `head` (its task ticked in it): the fix starts there.
 * Review findings are the fifth cause, read from a `reviewed` life. Every other failure counts one.
 */
export const WANTING = Object.freeze({ 'tests-red': 'tests', 'named-check-red': 'check', conflict: 'conflict', 'red-merge': 'merge' });

/** How many fix rounds an attempt gets before a failure counts, when `agents.fixes` is not written. */
export const FIXES_DEFAULT = 2;
/** How many lines of a red command a fix is given. */
export const FOUND_LINES = 60;

/** Why an attempt ended without counting a failure. @typedef {'drain' | 'usage' | 'lost' | 'person'} RequeueWhy */
export const REQUEUE_WHYS = Object.freeze(['drain', 'usage', 'lost', 'person']);

/**
 * Where an attempt is in its life. Moves, and the part that makes each, in ATTEMPT_MOVES.
 * @typedef {{ state: 'ordered' }
 *   | { state: 'running', startedAt: Ms, head: Sha | null }
 *   | { state: 'done', endedAt: Ms, head: Sha }
 *   | { state: 'reviewed', endedAt: Ms, findings: string[] }
 *   | { state: 'failed', endedAt: Ms, reason: FailReason, head?: Sha | null }
 *   | { state: 'requeued', endedAt: Ms, why: RequeueWhy }} AttemptState
 *   `failed.head`: the last commit its machine pushed with the task ticked, kept so a fix starts
 *   there; for a merge failure, the head the merge took. Absent or null: no fix can follow.
 */

/**
 * One run of one agent for one item, on one machine. Stored by the coordinator.
 * @typedef {object} Attempt
 * @property {AttemptId} id
 * @property {ItemId} item
 * @property {number} n
 * @property {AttemptKind} kind
 * @property {MachineName} machine
 * @property {string | null} branch  run/<change>/<task>/a<n>; null for a review
 * @property {Sha} from              the commit it starts from (a review: the head it reads)
 * @property {Ms} orderedAt
 * @property {Ms} [endSeenAt]  when the coordinator read its end, on the coordinator's clock as orderedAt; `life.endedAt` is what the machine said
 * @property {AttemptState} life
 * @property {Sha | null} pushed      the last commit its machine reported pushed; a requeued work resumes from it
 * @property {AttemptSpec | null} spec what its machine's orders carry; null for an adopted attempt until the next tick fills it
 */

/**
 * Allowed moves of an attempt: `from > to`, and who makes it. Anything else is a bug.
 * B applies machine reports and lease losses; C's policy decides what follows a result;
 * D fails a done attempt whose merge is red or refused.
 */
export const ATTEMPT_MOVES = Object.freeze({
  'ordered>running': 'B: sync, the machine reports it started',
  'ordered>requeued': 'B: placement, the machine was lost or drained before it started',
  'running>done': 'B: sync, the machine reports the proof held (work, fix)',
  'running>reviewed': 'B: sync, the machine reports a review ended (review)',
  'running>failed': 'B: sync, the machine reports a failure',
  'running>requeued': 'B: placement, lease lost, drain, usage pause, or a person',
  'done>failed': 'D: merge, the suite or the merge review is red after the merge, the merge stops on a conflict (keeping the head), or the merge is refused',
});

// The fix loop, read by `nextRun`: what follows an attempt that ended. `rounds` counts the fix
// attempts that ended since the item's last work attempt ended; `fixes` is `agents.fixes`.
//
//   work or fix done                       > review of its head
//   review clean                           > merge of the attempt it read
//   review with findings, rounds < fixes   > fix from the reviewed head, told the findings
//   failed WANTING with head, rounds < fixes > fix from that head, told what was found
//   wanting with no round left             > one failure, then work from the integration head
//   any other failure                      > one failure, then work from the integration head
//   requeued work or fix                   > the same run again from its last pushed commit, no round, no failure
//
// A fix for a conflict is done only when `onto` is an ancestor of its head (`conflict-unresolved`).

/** @returns {boolean} */
export const canMove = (from, to) => Object.hasOwn(ATTEMPT_MOVES, `${from}>${to}`);

/** The lease of a live attempt, derived from its machine's last sync. @typedef {{ attempt: AttemptId, machine: MachineName, renewedAt: Ms, expiresAt: Ms }} Lease */

// ---------------------------------------------------------------- machines and sync (part B)

/**
 * What a machine is told to run: everything it needs, so it reads no project config itself.
 * @typedef {object} AttemptSpec
 * @property {AttemptId} id
 * @property {AttemptKind} kind
 * @property {string} project
 * @property {string} repo       the remote the machine clones and pushes `branch` to
 * @property {string} change
 * @property {string} task
 * @property {string} title
 * @property {string | null} branch
 * @property {Sha} from
 * @property {string[]} folders
 * @property {{ resource: string, number: number, name: string }[]} numbers  name: the file name with the number in
 * @property {string} rules       the text of agents.rules, word for word ('' when none)
 * @property {{ full: string, folders: Record<string, string> }} tests
 * @property {string | null} command   agents.command; null: the default agent
 * @property {number} timeLimitMs
 * @property {string[]} removeEnv
 * @property {string[]} mergeEnv   the names of `guard.mergeEnv`: the full suite runs on the machine as the merge runs it
 * @property {string[]} blockHosts
 * @property {string[]} protect
 * @property {string | null} account   the label declared for the machine in fleet.yaml
 * @property {Sha | null} base       a review: the commit the work started from, read with `git diff <base> HEAD`; null otherwise
 * @property {string[]} findings     a fix: the findings of the review it answers; [] otherwise
 * @property {AgentOrder | null} [agent]  v2: the agent and its argument list; absent or null: `command` (a v1 order)
 * @property {{ name: string, command: string }[]} [checks]  the named checks of the task, run in order after the owned tests; [] or absent: none
 * @property {string | null} [research]  a research task: the path of its document, `openspec/changes/<change>/research/<task>.md`; null otherwise
 * @property {Found | null} [found]   a fix: why the attempt it follows was found wanting (a review's findings included); null otherwise
 * @property {string} [instructions]  a plan: its whole text, written by `runline work plan`; absent on every order
 */

/**
 * The agent an order names: the coordinator built `argv` from the agent and its runner's row, with
 * `{model}` and `{effort}` filled; `{file}` and `{text}` are left for the machine, which writes the
 * instructions. The machine runs `argv` only, and reads its output with the row of `runner`.
 * @typedef {{ name: string, runner: RunnerName, model: string | null, effort: Effort | null, argv: string[] }} AgentOrder
 */

/**
 * What the runner or the merger ran to prove a task: one record per command that ran, in order.
 * `head`: the commit it ran on; `tree`: that commit's tree when the worktree held exactly it, else
 * null; `tail`: its last 20 lines, redacted, 2 KB at most (never in a trailer).
 * @typedef {{ command: string, code: number, ms: number, head: Sha, tree: Sha | null, tail: string }} Evidence
 */

/**
 * What a machine says of one attempt in a report. `head`: last pushed commit. `tested`: each test
 * command the runner itself ran green, after the agent ended, on the worktree when it held exactly the
 * tree of `head` (no file beside it, ignored or not), with `env` the `suiteEnvId` of the environment
 * it gave the command: the merge need not run the same command on the same tree in the same environment.
 * @typedef {{ id: AttemptId, state: 'running', startedAt: Ms, head: Sha | null }
 *   | { id: AttemptId, state: 'done', endedAt: Ms, head: Sha, tested?: { command: string, tree: Sha, env: string }[], evidence?: Evidence[] }
 *   | { id: AttemptId, state: 'reviewed', endedAt: Ms, findings: string[] }
 *   | { id: AttemptId, state: 'failed', endedAt: Ms, reason: FailReason, head?: Sha | null, evidence?: Evidence[] }
 *   | { id: AttemptId, state: 'requeued', endedAt: Ms, why: RequeueWhy }} AttemptReport
 *   `failed.head`: the commit pushed with the task ticked, when the failure came after the tick (red
 *   tests, a red check, an unresolved conflict); `evidence` (Q, 5.1): the commands the runner ran.
 */

/**
 * What one attempt's stream said of usage. Fields provisional until task 4.1 names them.
 * @typedef {object} UsageSample
 * @property {AttemptId} attempt
 * @property {string | null} account   the account the stream reports, null when unread
 * @property {Ms} at
 * @property {{ input: number, output: number, cacheRead: number, cacheWrite: number } | null} tokens
 * @property {number | null} costUsd
 * @property {{ name: string, percent: number, resetAt: Ms | null } | null} window
 * @property {{ resetAt: Ms | null } | null} limit  a limit message was seen
 */

/** A piece of an attempt's log, by byte offset, so a resend is recognized. @typedef {{ attempt: AttemptId, offset: number, text: string }} LogChunk */

/**
 * One line from a machine to the coordinator (protocol.js parses it).
 * @typedef {object} Report
 * @property {1 | 2} v   2 is written; 1 is still read (an inbox row kept across an upgrade)
 * @property {'report'} kind
 * @property {MachineName} machine   must equal the name the forced command gives
 * @property {Ms} sentAt
 * @property {object | null} metrics  as readMetrics of src/core/machines.js gives
 * @property {string | null} away     why it takes nothing now, from fleet.yaml `only` ('on battery'); null when it may work
 * @property {AttemptReport[]} attempts every attempt it runs or ended and is not yet acked
 * @property {UsageSample[]} usage   not yet acked
 * @property {LogChunk[]} logs       not yet acked
 */

/**
 * One line from the coordinator to a machine: the whole wanted state, not a delta, so a line
 * applied twice changes nothing. The machine runs exactly `run`, stops the rest, and forgets
 * what `ack` names.
 * @typedef {object} Orders
 * @property {1 | 2} v
 * @property {'orders'} kind
 * @property {MachineName} machine
 * @property {Ms} at
 * @property {AttemptSpec[]} run
 * @property {{ attempt: AttemptId, why: RequeueWhy }[]} stop
 * @property {{ attempts: AttemptId[], usage: number, logs: { attempt: AttemptId, upTo: number }[] }} ack
 * @property {{ why: string } | null} drain
 */

/**
 * What the coordinator keeps of a machine.
 * @typedef {object} MachineRow
 * @property {MachineName} name
 * @property {Ms | null} lastSyncAt
 * @property {object | null} metrics
 * @property {Partial<Record<RunnerName, string>>} accountsSeen  by runner, the account its attempts last reported
 * @property {string | null} away     the machine's own word from its last report: it takes nothing now
 * @property {{ by: string, why: string, at: Ms } | null} drained
 * @property {{ loadPerAttempt: number, memoryPerAttempt: number }} measured  defaults 1.8 and 1 GB
 * @property {number} [running]        how many attempts its last report ran (the memory floor stops one per reading)
 * @property {AttemptId[]} [reported]  the attempts its last report said run: told to stop when not wanted
 * @property {AttemptId[]} [ackAttempts]  the ended attempts its last report named: acked in its orders
 * @property {Ms} [usageUpTo]          the newest usage sample kept, acked as `ack.usage`
 * @property {{ attempt: AttemptId, upTo: number }[]} [logAcks]  how much of each log is kept
 */

/**
 * The room of an account, as pacing says. Placement multiplies free slots by it.
 * @typedef {{ kind: 'free' }
 *   | { kind: 'half', percent: number, window: string }
 *   | { kind: 'none', percent: number, window: string, resetAt: Ms | null }
 *   | { kind: 'paused', resetAt: Ms | null }
 *   | { kind: 'unread' }} Pace
 */

/**
 * What placement decides at one tick. The coordinator applies them; applying the decisions of a
 * view, then deciding again on the view that results, gives no start and no stop. A drain is not
 * a placement: the coordinator writes `MachineRow.drained` from ctl and from wrong accounts.
 * @typedef {{ kind: 'start', spec: AttemptSpec, machine: MachineName }
 *   | { kind: 'stop', attempt: AttemptId, why: RequeueWhy }} Placement
 */

// ---------------------------------------------------------------- merge and control (part D)

/**
 * One merge of one finished item into its project's integration branch.
 * @typedef {object} Merge
 * @property {string} project
 * @property {ItemId} item
 * @property {AttemptId} attempt
 * @property {{ state: 'merging', startedAt: Ms }
 *   | { state: 'merged', at: Ms, commit: Sha, startedAt?: Ms, suite?: { skipped: string, tree: Sha, by: AttemptId }, evidence?: Evidence[] }
 *   | { state: 'red', at: Ms, output: string, startedAt?: Ms, evidence?: Evidence[] }
 *   | { state: 'refused', at: Ms, rule: string, file: string | null }} life
 *   `suite`: the full suite was not run on the merge, because the attempt `by` ran that command
 *   green on the very tree the merge holds. `evidence`: merged, what its `Tested:` trailers carry (the
 *   attempt's records, then the suite's); red, its suite's record.
 */

/**
 * Who asked. Read from the forced command or the environment, never from the request. A person
 * with `said: 'keyboard'` is a session of a local run's unix user, applied as the person that run
 * was started as (`runline work local --as`): it vouches for access to that user, not for a key.
 * @typedef {{ kind: 'person', name: string, said?: 'keyboard' } | { kind: 'session', name: string } | { kind: 'attempt', attempt: AttemptId }} Caller
 */

/**
 * One `runline work ctl` call, appended by ctl, applied in `seq` order by the coordinator.
 * @typedef {object} Request
 * @property {number} seq
 * @property {Ms} at
 * @property {Caller} caller
 * @property {string} verb    status, items, pause, resume, drain, retry, hold, log, approve, refuse
 * @property {Record<string, string>} args
 * @property {{ state: 'pending' }
 *   | { state: 'applied', at: Ms, result: string }
 *   | { state: 'refused', at: Ms, rule: string }} life
 */

/** What an item is told by a person, the last word wins. @typedef {{ item: ItemId, kind: 'hold' | 'stop' | 'clear', reason: string, by: string, at: Ms, afterAttempt: number }} Control */

// ---------------------------------------------------------------- release (part E)

/**
 * A stage of `release.stages`, as the work file reader gives it.
 * @typedef {object} Stage
 * @property {string} name
 * @property {'merges' | string} from   'merges' for the first, else the stage before
 * @property {{ kind: 'command', command: string } | { kind: 'branch' }} deploy
 * @property {string} check
 * @property {number} soakMs
 * @property {string[]} approve         people of `people`; [] for none
 * @property {string | null} rollback   null: the way back is deploying the last passed commit
 */

/**
 * One deployment of one commit to one stage. Moves in STAGE_MOVES.
 * @typedef {object} StageRun
 * @property {string} project
 * @property {string} stage
 * @property {Sha} commit
 * @property {number} seq
 * @property {{ state: 'awaiting-approval' }
 *   | { state: 'deploying', at: Ms }
 *   | { state: 'checking', at: Ms }
 *   | { state: 'soaking', at: Ms, until: Ms }
 *   | { state: 'passed', at: Ms }
 *   | { state: 'failed', at: Ms, why: string }
 *   | { state: 'rolling-back', at: Ms, to: Sha | null }
 *   | { state: 'rolled-back', at: Ms, to: Sha | null }
 *   | { state: 'broken', at: Ms, why: string }} life
 */

export const STAGE_MOVES = Object.freeze({
  'awaiting-approval>deploying': 'E: an approval of this commit by a named person',
  'awaiting-approval>failed': 'E: a refusal by a named person',
  'deploying>checking': 'E: the deploy command ended 0, or the branch moved',
  'deploying>failed': 'E: the deploy command failed',
  'checking>soaking': 'E: the check passed and the stage soaks',
  'checking>passed': 'E: the check passed and the stage does not soak',
  'checking>failed': 'E: the check failed',
  'soaking>passed': 'E: the soak time passed with every check green',
  'soaking>failed': 'E: a check failed during the soak',
  'failed>rolling-back': 'E: to the last passed commit',
  'failed>broken': 'E: nothing passed the stage before: nothing to go back to',
  'rolling-back>rolled-back': 'E: the way back and its check passed',
  'rolling-back>broken': 'E: the way back failed; a person is asked',
});

/** A person's verdict on one commit for one stage; `repair` names the commit that takes a broken stage out of `broken`; `said: 'keyboard'`, given at the keyboard of a local run, not through a key. @typedef {{ project: string, stage: string, commit: Sha, verdict: 'approve' | 'refuse' | 'repair', by: string, at: Ms, request: number, said?: 'keyboard' }} Approval */

// ---------------------------------------------------------------- the state (part B)

/**
 * The tables of the run state, with the key of each row. `append` tables take rows in order
 * and give them a `seq`; the others are upserted by key. Both State implementations read this.
 */
export const TABLES = Object.freeze({
  meta: { key: 'name' },
  machines: { key: 'name' },
  attempts: { key: 'id' },
  controls: { key: 'item' },
  reservations: { key: 'id' },        // `${project}/${resource}/${number}`
  merges: { key: 'attempt' },
  stageRuns: { key: 'id' },           // `${project}/${stage}/${seq}`
  approvals: { key: 'id' },           // `${project}/${stage}/${commit}/${by}`
  orders: { key: 'machine' },         // the last Orders line of each machine
  inbox: { append: true },            // { machine, at, line }: reports as received, read by the loop
  requests: { append: true },         // Request, written by ctl, its life by the coordinator
  events: { append: true },           // { at, item, state, cause, machine?, attempt?, stage? }: the record
  usage: { append: true },            // UsageSample & { machine }
  logs: { append: true },             // LogChunk & { machine, at }
});

/**
 * The run state, behind one module. Synchronous, as node:sqlite is. Rows go in and come out as
 * plain JSON values; a row given back is a copy.
 * @typedef {object} State
 * @property {(table: string, key: string) => object | null} get
 * @property {(table: string, filter?: (row: object) => boolean) => object[]} list  in key order, or seq order for an append table
 * @property {(table: string, row: object) => void} put        upsert by the table's key
 * @property {(table: string, key: string) => void} remove
 * @property {(table: string, row: object) => number} append    gives the seq, from 1, never reused
 * @property {(table: string, seq: number, row: object) => void} amend   replace the row of a seq (a request's life)
 * @property {(table: string, after: number) => (object & { seq: number })[]} since
 * @property {(table: string, before: Ms) => number} prune     drop append rows whose `at` is before; gives how many
 * @property {<T>(work: () => T) => T} transaction           all or nothing
 * @property {() => void} close
 */

/**
 * The time, given. Real: src/work/clock.js. In tests: test/work/fakes/clock.js.
 * @typedef {{ now: () => Ms, sleep: (ms: number, signal?: AbortSignal) => Promise<void> }} Clock
 */
