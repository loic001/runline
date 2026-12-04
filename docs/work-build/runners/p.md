# Part P: runners and placement by runner account

Goal: an item runs on the agent its task names, through one command line the coordinator builds from the runner table, on a machine that holds an account of that runner, and its usage and limits are read with that runner's readers. Tasks 2.1 to 2.4 of `openspec/changes/runline-runners/tasks.md`. Task 2.5 (a real Codex and OpenCode run) is not yours. Spec: `specs/work-agents/spec.md`.

Read first: `docs/work-architecture.md`, section "runline-runners", then `foundation.md` beside this sheet.

## Files you own

- `src/work/core/runners.js` (the rows are written: fill `argvOf` and `readLine`)
- `src/work/core/usage.js`, `src/work/core/placement.js`, `src/work/sync.js`
- in `src/work/coordinator.js`: `specFor` (the agent of each spec) and the machine rows given to `place`, `whyNotStarted`, `pace` and `wrongAccounts`
- in `src/work/core/attempts.js`: the `agent` field of `specOf`, nothing else
- in `src/work/attempt.js`: `agentArgs` and the `heard` reader of `attempt()`, nothing else
- `test/work/runners.test.js` (new), `test/work/usage.test.js`, `test/work/placement.test.js`, `test/work/sync.test.js`

## Functions you fill

| Function | Task |
| --- | --- |
| `argvOf(agent)` in `core/runners.js` | 2.1 |
| `specOf`: `agent: { name, runner, model, effort, argv }` from `agentsOf(work).use[item.agent]`; a review's agent from `reviewerOf(plan, item.agent)` | 2.2 |
| `runSync`: a report whose `v` is not `PROTOCOL` is refused with "this coordinator speaks v2: update runline on <machine>" | 2.2 |
| `agentArgs(spec, instructions)` in `attempt.js`: `spec.agent.argv` with `{file}` and `{text}` filled; `spec.command` only for a v1 order | 2.2 |
| `readLine(runner, line, where)`, and `attempt.js`'s `heard` through it; `findingsOf` reads the last message `readLine` gives | 2.3 |
| `usage.js`: the limit words of design.md, Codex's "try again at", per runner | 2.3 |
| placement: an item only on a machine with an account of its runner (`machine.accounts[runner]`), a script anywhere; the cause `runner` in `whyNotStarted` and in `runline work report` | 2.4 |
| `wrongAccounts` and `pace` per account of each runner | 2.4 |

## What you call of the others

| From | Call | Built |
| --- | --- | --- |
| foundation | `agentsOf(work)`, `reviewerOf(plan, name)` in `core/work-file.js` | yes |
| foundation | `Item.agent` from `buildQueue` | yes |
| foundation | `fleet.machines[].accounts`, a map from runner to the account label, from `readFleet` | yes |
| foundation | `RUNNERS[runner].account`: whether a runner needs an account (`script` does not) | yes |

`machine.account` is the first label the machine lists, kept so the coordinator runs as today. Move every reader of it (`coordinator.js`, `core/status.js`, `core/proof.js`, `core/report.js`) to `accounts` and delete `account` in the same wave.

## Who calls you

The coordinator calls `specOf`, `place`, `whyNotStarted`, `pace`, `wrongAccounts`. The machine's runner calls `agentArgs` and `readLine`. Q's script runner reads `spec.agent.runner === 'script'`. R's planner runs one `plan` attempt through `agentArgs`.

## For the integrator

- `core/index.js` already exports `RUNNERS`, `RUNNER_NAMES`, `DEFAULT_RUNNER`, `argvOf`, `readLine`. Add what else you export there in one line marked `// P`.
- `docs/work.md`: the runner table, accounts per runner in `fleet.yaml`, the wider limit words. Write the lines under "For the integrator"; S folds them in (8.1).
- A test that no file of `src` but `core/runners.js` names a runner (2.1) will find `claude` in `core/work-file.js` (`AGENT_COMMAND_DEFAULT`), `attempt.js` and `core/init.js`. Move them to the table, or list each with its reason in the test.

## For the integrator (written by P)

- `core/index.js`, the line marked `// P`: also exports `accountsOf` (moved from `src/hosts/config.js` to `core/runners.js`, so the core reads accounts by runner) and `limitIn` (`core/usage.js`).
- **The fleet's machine holds `accounts: string[]`**, the labels it lists, and no `account`. `accountsOf(fleet, machine)` gives them by runner. `src/hosts/config.js` changed only there; `test/hosts-fleet-yaml.test.js`, `test/work/fleet.js` and `test/work/rows.js` follow.
- **`MachineRow.accountSeen` is now `accountsSeen`**, `Record<RunnerName, string>`, written by `applyReport`. `types.js` still says `accountSeen: string | null`: change the typedef. Fake rows in `test/work/ctl*.test.js`, `test/work/rows.js` and the two placement tests still carry an unused `accountSeen`.
- **Placement's view machine is `{ row, slots, limits, paces }`**, `paces` the pace of its account of each runner it holds. `test/work/contracts/placement.test.js` and `fakePlace` in `test/work/fakes/cores.js` still build `{ account, pace }`; `place` reads `pace` as the default runner's when `paces` is absent (`pacesOf`, one line). Move the contract and the fake to `paces` and delete that line.
- **`wrongAccounts` takes `{ machine, held, seen: { runner, account }[] }`**. `fakeWrongAccounts` in `test/work/fleet.js` follows.
- **The fleet record** (meta `fleet`) keeps `{ slots, accounts }` by machine; `core/proof.js` still reads an older record's `account`.
- `test/work/fakes/messages.js` `REPORT` is `v: 1`: `test/work/sync.test.js` sends it with `v: PROTOCOL`, and sends the fake as is to prove the refusal. `contracts/sync.test.js` calls `handleSync`, which still reads v1 (READS): the refusal is on the wire only, in `runSync`.
- Task 2.2 names `test/work/contracts/protocol.test.js`; the foundation forbids editing the contracts. Its tests are in `test/work/sync.test.js` ("2.2: a report of protocol 1 ..."), `test/work/runners.test.js` ("2.2: ...") and `test/work/attempt.test.js` ("2.2: ...").
- `attempts.test.js` (the whole spec now names its `agent`, `findingsOf` reads messages), `attempt.test.js` (`agentArgs` takes the spec; the error result's limit words are a limit) and `e2e/world.js` (option `runners`, fake `claude` and `codex` commands in `e2e/runner-bin.cjs`) changed for these tasks.
- The runner reads only the agent's stdout (`runProgram` gives `onLine` stdout lines): a limit message a runner prints on stderr is not read. `runProgram` is not P's.
- `docs/work.md` (S, 8.1), lines to fold in:
  - The runner table: `claude -p {text} --model {model} --effort {effort} --output-format stream-json --verbose`, `codex exec --json --model {model} -c model_reasoning_effort={effort} {text}`, `opencode run --model {model} {text}`, a script runs its `command`. A part with no value is left out with its flag. Codex and OpenCode are `unread` until 2.5.
  - Accounts per runner: `accounts.<label>.runner` (claude by default); `machines.<name>.account: [main, team]`, one per runner. An item goes only to a machine holding an account of its agent's runner; a script needs none. A ready item with no such machine waits with the cause "no machine has an account of its runner".
  - The limit words: usage, session, weekly, daily or monthly limit; "you've hit your ... limit"; rate limit exceeded or reached; rate-limited; limit resets; quota exceeded; too many requests. Claude: its `rate_limit_event`, and the words in an error result. Codex: its error events, its agent messages and any plain line, with "try again at h:mm" as the reset. OpenCode: any line. Without a reset said, the account pauses an hour.
  - A v1 machine is refused: "this coordinator speaks v2: update runline on beta".

## Choices (P)

- **accountsOf moved to the core.** The coordinator, `core/status.js`, `core/proof.js` and `core/report.js` all need accounts by runner, and the core may not import `src/hosts`. `config.js` keeps the rule it checks (one account per runner) and stops writing `account`.
- **One view field, `paces` by runner.** A machine's room is its headroom with every pace free; each runner's account then caps what it adds (`slots` halved or none, less its own attempts). With one runner this is today's sum. A script counts against the slots and no account.
- **`whyNotStarted`'s `usage` is a counterfactual:** the run would have started with every account free. The old sum over all machines could not say which runner's pace took the room. `machine` and `slots` count only the machines that could run the item's runner.
- **The page keeps one account per machine** (`status.json` `machines[].account`, docs/contract.md): its account of the default runner, else the first it holds, with that account's pace. Showing every account is a page change, not P's.
- **The refusal is on the wire only.** `handleSync` still reads v1, as its contract test holds and the local mode needs nothing else. A report of a later version than the coordinator's is not told to update the machine: `receive` says the version it does not know, as before.
- **Readers fail closed where unread.** Codex and OpenCode: any line with the limit words is a limit, the agent's own words included; the reset is only the one a line names ("try again at h:mm" on the machine's clock, Claude's `|<seconds>`), else pacing's hour. A false pause costs an hour of that account; a missed limit costs a failed attempt and more refusals.
- **Claude's error result is a limit when it says the limit words.** Its answer (a `result` that is not `is_error`) and a scripted agent's plain lines never are. The old test that said the error result's words were not a limit now says they are (design.md: "rate_limit_event, the limit words").
- **findingsOf reads every message `readLine` gives**, not only the last: Claude has one result, a scripted agent prints its findings over plain lines. For Codex, every agent message is read; a reasoning item is not. To be checked against a real run (2.5).
- **A review's agent**: `reviewerOf` from the task's agent; for a script task, from the default agent; null only when the project has scripts alone. With two runners declared and a fleet holding an account of one, the review of that one's work waits with the cause `runner` (e2e "no machine holds an account of codex"). That is the rule as written; a person may prefer a fallback to a placeable reviewer.
- **wrongAccounts' words** stay as before for the default runner ("its attempts report the account spare, ...") and name another runner ("its codex attempts report ...").
- **A sample with no account** counts toward the machine's account of the default runner, as before; the runner stamps every sample with the spec's account, so only old rows have none.

## Ticked here (P)

| Task | Test |
| --- | --- |
| 2.1 | `runners.test.js` "2.1: ..." (six), the last scans all of `src` |
| 2.2 | `runners.test.js` "2.2: ..." (three), `sync.test.js` "2.2: a report of protocol 1 ...", `attempt.test.js` "2.2: ..." (two), e2e "two runners: ..." |
| 2.3 | `runners.test.js` "2.3: ..." (six), `usage.test.js` "2.3: ...", `attempt.test.js` "2.3: ..." (three), e2e "a Codex attempt that ends with "try again at h:mm" ..." |
| 2.4 | `placement.test.js` "2.4: ..." (five), `usage.test.js` "2.4: ...", `hosts-fleet-yaml.test.js` "1.2: ..." (the second account of one runner), e2e "two runners: ..." and "no machine holds an account of codex ..." |

2.5 stays open: it needs a real Codex and OpenCode run.

## Unverified (P)

- Every Codex and OpenCode field: `item.completed`/`agent_message`, `turn.completed.usage`, `error`, `turn.failed`, the wording of "try again at". Fakes only.
- Whether either CLI prints its limit on stderr, which the runner does not read.
- A machine's time zone other than the test's when it reads "try again at".

## `npm test`, whole (P)

| Run | Head | Tests | Pass | Fail |
| --- | --- | --- | --- | --- |
| 1 | 00817f9 | 1639 | 1638 | 1: rules.test.js "250 KB of a work file or of a fleet file is read ..." (5.1 s); alone it passes three times in 1.3 s; the machine's load was 14 with the other builders |
| 2 | after "Name once whether a machine can run a runner" | 1639 | 1639 | 0 |
