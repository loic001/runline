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
