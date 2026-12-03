# Part C: attempts and usage

Goal: run one item on a machine as a fresh agent that cannot skip its task or be counted done without proof, and treat usage as a resource that slows work before a limit. Tasks 4.2 to 4.5, 4.7 to 4.10, and 5b.6. Task 4.1 (record a real stream) and 4.6 (blocked hosts) are not yours. Specs: `specs/work-attempts/spec.md`, `specs/work-usage/spec.md`.

## Files you own

- `src/work/attempt.js`, `src/work/logs.js`
- `src/work/core/attempts.js`, `src/work/core/usage.js`
- `test/work/attempt.test.js`, `test/work/attempts.test.js`, `test/work/usage.test.js`, `test/work/logs.test.js`

## Files you read only

`src/work/core/types.js`, `src/work/core/protocol.js`, `src/work/git.js`, `src/work/clock.js`, `src/redact.js`, `test/work/fakes/agent.mjs`, `fakes/repo.js`, `fakes/state.js`, `fakes/clock.js`.

## Functions you fill

| Function | Task |
| --- | --- |
| `createRunner(deps)`: start, stop, report, usage, logs, forget, running | 4.2, 4.3, 4.5 |
| `agentArgs(command, instructions)` | 5b.6 |
| `instructions(spec)`, `attemptEnv(env, removeEnv, attempt)`, `specOf(input)` | 4.2 |
| `verdict(facts)` | 4.3 |
| `nextRun({ attempts, control, allowed })` | 4.4, 4.5 |
| `readStreamLine(line, where)`, `totals(samples, now)` | 4.8 |
| `pace(input)` | 4.9 |
| `wrongAccounts(machines)` | 4.10 |
| `storeLogs`, `readLog`, `pruneLogs` | 4.7 |

The usage fields of the stream are not known until 4.1. Keep them in `readStreamLine` alone, write them against the provisional `UsageSample`, and say so in your decisions.

## What you call of the others

| Part | Call | Signature |
| --- | --- | --- |
| B | `State` | the interface in `types.js`; use `test/work/fakes/state.js` |
| E | `agents.command` from the work file reader | E adds the key; until then, build from `spec.command` |

## Who calls you

- B's machine agent holds your `Runner`. B's coordinator calls `nextRun`, `specOf`, `pace`, `totals`, `wrongAccounts`, `storeLogs`, `pruneLogs`.
- D's merger runs a review agent on the coordinator through your runner, given to it as a `review` function.

## The contracts

`test/work/contracts/runner.test.js` runs your runner with the scripted agent on a real repository: a done attempt with its branch pushed, a commit without the tick failing `not-ticked`, nothing on stdin, no removed name, the time limit. `pacing.test.js` holds `pace` and `totals`. Both run as soon as your code stops throwing.

## Choices

The brief of this build names these two sections "Choices" and "For the integrator"; they stand for the sheet's "Decisions" and "Asked of the integrator".

- **What a review answers.** A review agent ends its answer with one line per finding, each beginning `finding: `, or the one line `review: clean`. The runner reads the `result` text of a stream-json agent, or the plain stdout lines of another (`findingsOf`). A review that says neither counts as one finding ("the review ended without a verdict"), so a silent review never sends work to the merge.
- **What follows a failure.** A failed work or fix counts one failure and a new work follows from the integration head. A failed review counts one failure and the same head is reviewed again. Findings after the fix count one failure and a new work follows. A red merge (`done > failed`) counts against the merged attempt. A review of another head than the one wanted is stale and changes nothing.
- **Limits.** An attempt whose stream showed a limit and that did not end `done` is requeued for `usage`, a review included, so the item counts no failure. A limit message without a reset time pauses its account one hour from the message (`UNKNOWN_RESET_MS`), then one attempt tries again. With no sample at all the pace is `unread`; a window past its reset counts for nothing.
- **Usage fields (provisional until 4.1).** Only `readStreamLine` knows them: tokens and cost from the `result` line only (an assistant message's usage is not added, so nothing counts twice), window, percent and reset from a `rate_limit_event` line, a limit from a `rejected` status or a limit message in the result text (`...|<epoch>` gives the reset), and an `account` from the init line. The runner stamps a sample with the spec's declared account when the stream names none, so `wrongAccounts` only fires on an account the stream does name.
- **Totals** give `unit: 'usd'` when any sample of the row has a cost, else `'tokens'`. Periods are the UTC day, the ISO week from Monday and the UTC month.
- **The runner's checks before push** are the protected files only (`guard.protect`: a folder ending in `/`, a file and what is under it, or a glob). Numbers and secrets are checked by the merger (D, 5.2): the spec does not carry the numbered folder's pattern.
- **Owned tests**: each `tests.folders` command whose folder is an owned folder or holds one; the full suite when none. A test command is split on spaces with no shell, as `agents.command` is. The tests run in the attempt's worktree with the attempt's environment (removed names gone), inside the same time limit as the agent.
- **A machine-side failure** (clone, fetch, worktree) fails the attempt with `{ kind: 'exit', code: -1 }` and the git error in its log. It counts a failure, so a wrong `repo` stops its item after `attempts` tries instead of looping. No new `FailReason` is proposed.
- **A push that fails** fails the attempt `checks-red`, "the branch could not be pushed".
- **Branches are kept.** Whenever the attempt has a new commit its branch is pushed, done or not, so a failed attempt's work stays on the remote. While the agent runs, a new head is pushed every 30 s (`pushEveryMs`), with `+HEAD:` on the attempt's own branch.
- **Logs.** The runner redacts each whole line before it leaves the machine; `readLog` redacts the whole log again, for secrets over several lines. Offsets count characters of that redacted text (JS string length), not bytes. A hole is written into the log where it is.
- **After a machine restart** the final reports and the unacked logs are sent again from disk. Usage samples not yet acked are lost.
- **Process end.** The agent runs in its own process group; at the time limit or a stop it gets SIGTERM, then SIGKILL after 5 s.
- **The instructions head** writes `folders: ` and `numbers: ` with an empty value when there are none, as the scripted agent's reader expects.
- **Ticks.** The sheet's README says builders do not tick `tasks.md`; the brief of this build says to tick what was verified. I followed the brief.

## For the integrator

1. `src/work/core/types.js`, `AttemptSpec`: add two fields, which `specOf` already gives and `parseOrders` already passes through.
   ```js
    * @property {Sha | null} base       a review: the commit the work started from, read with `git diff <base> HEAD`; null otherwise
    * @property {string[]} findings     a fix: the findings of the review it answers; [] otherwise
   ```
   Without them a fix cannot be told what to fix, and a review cannot tell the work from what came before.
2. `nextRun` gives `{ kind: 'run', run, n, from }` plus `base` for a review and `base` and `findings` for a fix. The coordinator (B) passes that `run` object whole to `specOf`.
3. `AttemptState` of `requeued`: B should keep the attempt's last `head` when it moves `running > requeued` (`{ state: 'requeued', endedAt, why, head }`). `nextRun` then resumes a lost work from it, and reviews against the first base. Without it the work starts again from the integration head: correct, but the pushed work is lost.
4. `src/work/core/index.js`, the two lines of C:
   ```js
   export { instructions, attemptEnv, verdict, nextRun, specOf, findingsOf, failWords } from './attempts.js'; // C
   export { PACE, UNKNOWN_RESET_MS, readStreamLine, totals, pace, wrongAccounts } from './usage.js'; // C
   ```
   `failWords` gives a failure's reason in words for the status.
5. B, placement: `pace` takes the usage rows of the machines that declare the account; `paused` stops that account's running attempts with why `usage` and starts nothing until `resetAt`. `wrongAccounts` takes `{ machine, declared, seen }` with `seen` the `account` of the machine's usage rows; each result is a `drain` placement with its `why`, which the status shows.
6. E: `specOf` reads `project.work.agents.command ?? null`; the work file reader must give `agents.command` as a string, or null for the default agent.
7. D: the merge review can be a review spec run on the coordinator through `createRunner` (its report gives `findings`), or D's own agent call with `findingsOf` on its output. `totals` rows carry `unit` and an `account` that may be null.
8. `docs/work.md`: the review's answer (`finding: ` lines or `review: clean`), the instruction file's head lines, and `RUNLINE_INSTRUCTIONS` and `RUNLINE_ATTEMPT` in the agent's environment.
