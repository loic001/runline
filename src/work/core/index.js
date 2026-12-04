// The pure core of `runline work`: no file, no network, no process, no clock.
// It is the only part of src/work that the page's code (src/server, src/web) may import.
export { distance, nearest } from './words.js';
export { SECRET_SHAPES, SECRET_ADDRESS, SECRET_ALONE, CONTROL, UNSEEN, ODD_EDGE, SECRET_MESSAGE, looksSecret, hasControl, printable, shown } from './secret.js';
export { MAX_FILE, parseYaml, toPlain } from './yaml.js';
export { UNITS } from './units.js';
export { MAX_WORDS, MAX_KEY, formatProblem, named, open } from './shape.js';
export { WORK_FILE, WORK_SHAPES, WORK_DEFAULTS, AGENT_COMMAND_DEFAULT, readWork, sameFolder } from './work-file.js';
export { describeWork, describeFleet, describePlan, describeProblems, describeTouching } from './report.js';
export { projectName, yamlWord, workYaml, fleetYaml, readyFleetYaml } from './init.js'; // readyFleetYaml: S
// The shapes and the pure parts of the work (docs/work-architecture.md). Each line names its part.
export { LEASE_MS, STATUS_EVERY_MS, STATUS_STALE_MS, LOG_KEEP_MS, REQUEST_KEEP_MS, ATTEMPT_KINDS, FAIL_KINDS, FIX_CAUSES, WANTING, FIXES_DEFAULT, FOUND_LINES, REQUEUE_WHYS, ATTEMPT_MOVES, STAGE_MOVES, TABLES, isSha, itemId, parseItemId, attemptId, parseAttemptId, attemptBranch, stageBranch, canMove } from './types.js';
export { PROTOCOL, READS, MAX_LINE, MAX_LOG_CHUNK, MAX_RULES, parseReport, parseOrders, refusal, encode } from './protocol.js';
export { readTasks, personReason, buildQueue, foldersOverlap } from './queue.js'; // A
export { highestPresent, reserve, numberedName } from './numbers.js'; // A
export { PER_ATTEMPT, headroom, leaseOf, place } from './placement.js'; // B
export { instructions, attemptEnv, verdict, nextRun, specOf, findingsOf, failWords } from './attempts.js'; // C
export { PACE, UNKNOWN_RESET_MS, MAX_PAUSE_MS, readStreamLine, totals, pace, wrongAccounts } from './usage.js'; // C
export { nextMerges, refusals } from './merge-order.js'; // D
export { VERBS, parseRequest, decide } from './ctl-rules.js'; // D
export { SOAK_CHECK_EVERY_MS, releaseActions, stageStatus, whereIs, wayBack, RELEASE_VERBS } from './release.js'; // E
export { STATUS_SCHEMA, statusOf } from './status.js'; // 6.1
export { reportOf } from './proof.js'; // 6b.2
// runline-runners: each line names its part (docs/work-build/runners/).
export { RUNNERS, RUNNER_NAMES, DEFAULT_RUNNER, argvOf, readLine, accountsOf } from './runners.js'; export { limitIn } from './usage.js'; // P
export { TAIL_LINES, TAIL_BYTES, researchPath, evidenceOf, trailersOf, readTrailers, researchProof } from './evidence.js'; // Q
export { PLAN_NAME_MOST, planName, planInstructions, planProblems } from './plan.js'; // R
