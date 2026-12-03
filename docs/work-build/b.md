# Part B: the state, the coordinator and the machines

Goal: one coordinator per fleet holds the state and decides; machines pull work over ssh with a forced command; a lost machine's items resume elsewhere. Tasks 3.1 to 3.6. Specs: `specs/work-placement/spec.md`, and the tables of `docs/work-architecture.md`.

## Files you own

- `src/work/state.js`, `src/work/lock.js`, `src/work/coordinator.js`, `src/work/sync.js`, `src/work/machine.js`
- `src/work/core/placement.js`
- `src/core/machines.js`: `headroom` and `nextMachine` move to read `src/work/core/placement.js` (3.4), and the page's tests stay green
- `test/work/state.test.js`, `test/work/lock.test.js`, `test/work/coordinator.test.js`, `test/work/sync.test.js`, `test/work/machine.test.js`, `test/work/placement.test.js`

## Files you read only

`src/work/core/types.js`, `src/work/core/protocol.js`, `src/hosts/config.js` (`readFleet`, `loadHosts`), `src/hosts/metrics.js` (`measure`), `src/hosts/ssh.js` (`sshCommand`), every skeleton of the other parts, `test/work/fakes/*`.

## Functions you fill

| Function | Task |
| --- | --- |
| `openState(path)`, `rebuild(state, input)` | 3.1 |
| `takeLock(path, me)` | 3.2 |
| `createCoordinator(deps)`, `runCoordinator(args, io)` | 3.1, 3.2, 3.6 |
| `handleSync(state, machine, line, now)`, `runSync(args, io)` | 3.3 |
| `createMachine(deps)`, `runMachine(args, io)` | 3.3 |
| `headroom(machine)`, `leaseOf(machine, attempt, startedAt)`, `place(view)` | 3.4, 3.5, 3.6 |

`state.js` is the only file that imports `node:sqlite`. Import it in `openState`, not at the top, if `runline work check` would otherwise load it.

## What you call of the others

Fake each in your tests; the fakes in `test/work/fakes/cores.js` and `fakes/runner.js` already meet the contracts.

| Part | Call | Signature |
| --- | --- | --- |
| A | `readProject` | `(folder, { git }) => Promise<ProjectSnapshot>` |
| A | `buildQueue` | `({ work, tasks, active }) => Queue` |
| A | `foldersOverlap` | `(a: string[], b: string[]) => string \| null` |
| A | `reserve`, `highestPresent`, `numberedName` | see `src/work/core/numbers.js` |
| C | `nextRun` | `({ attempts, control, allowed }) => run \| wait \| merge \| stopped` |
| C | `specOf` | `({ item, run, project, numbers, account }) => AttemptSpec` |
| C | `pace`, `totals`, `wrongAccounts` | see `src/work/core/usage.js` |
| C | `storeLogs`, `pruneLogs` | `(state, machine, chunks, now) => acks`, `(state, now) => number` |
| C | `createRunner` | `(deps) => Runner`, for `runMachine` only |
| D | `applyRequests` | `(state, viewAt, now) => void` |
| D | `createMerger` | `(deps) => { step(now) }` |
| E | `createStageRunner` | `(deps) => { step(now) }` |
| 6.1 | `statusOf` | `(rows) => WorkStatus`; until 6.1 is built, write no `status.json` |

## Who calls you

- C's runner is held by your machine agent through the `Runner` interface in `src/work/attempt.js`.
- D's ctl and merger, and E's stage runner, use your `State`.

## The contracts

`test/work/contracts/state.test.js`, `sync.test.js` and `placement.test.js` run against your code as soon as it stops throwing. `protocol.test.js` holds both sides of sync.

## For the integrator

In `src/work/cli.js`, drop `group: 3` from `coordinator`, `machine` and `sync` when they work. Update `test/work/cli.test.js` and the "Not built yet" part of `docs/work.md` with it.

## Decisions

## Asked of the integrator
