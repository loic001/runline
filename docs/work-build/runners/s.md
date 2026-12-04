# Part S: one machine, one command; the documents

Goal: `runline work init` then `runline work local` is a first run on one machine with no ssh, and `docs/work.md`, `docs/work-architecture.md` and `docs/contract.md` say what runline-runners built. Tasks 7.1, 7.2, 8.1 and 8.2. Task 8.3 (a real run on two runners) is not yours. Spec: `specs/work-local/spec.md`.

Read first: `docs/work-architecture.md`, section "runline-runners", then `foundation.md` beside this sheet.

## Files you own

- `src/work/local.js` (skeleton, fill it)
- `src/work/init.js`, and `readyFleetYaml` in `src/work/core/init.js` (skeleton)
- in `src/work/cli.js`: drop `group` and `plan` from the `local` command when it is built, and the line of `test/work/cli.test.js` that says it is not built
- `docs/work.md`; `docs/work-architecture.md` after the foundation's section. `docs/contract.md` is Q's (evidence in `status.json`)
- `test/work/local.test.js` (new), `test/work/init.test.js`, `test/work/docs.test.js`; a case in `test/work/e2e.test.js` for 7.1 (append it at the end of the file)

## Functions you fill

| Function | Task |
| --- | --- |
| `runLocal(args, io)`: the coordinator (`coordinatorOf`) and the machine the fleet marks `local` (`createMachine` with a transport that calls `runSync`'s handler in this process, as `test/work/e2e/world.js` does); refuse a fleet whose coordinator is not the local machine, naming it | 7.1 |
| `readyFleetYaml({ name })`, and `init` writes it when no `runline.hosts.json` is found: this machine `local: true`, the coordinator, `account: main`, `main: subscription`, `slots: 2`; init still writes no slots when it converts an older file | 7.2 |
| `docs/work.md`: agents, tags, named checks, fix rounds (default 2), script and research tasks, evidence, `plan`, `local`, with the design's invented project; each example read by `test/work/docs.test.js` | 8.1 |
| `docs/work-architecture.md`: the failed attempt's head, `nextRun`, protocol v2, evidence, as built; `docs/contract.md` is Q's, and 8.2 is ticked when both are | 8.2 |

## What you call of the others

| From | Call | Built |
| --- | --- | --- |
| B (runline-work) | `coordinatorOf`, `createMachine`, `createRunner`, `runSync` | yes |
| foundation | `readFleet` with `accounts` per runner; `describeWork` prints agents, named checks and fix rounds | yes |
| P, Q, R | the lines each writes under "For the integrator" in its sheet, for `docs/work.md` | no: fold them as they land |

## For the integrator

- `docs/work.md` is yours alone in this wave: P, Q and R write their lines in their sheets, not in it.
- The `local` e2e case goes at the end of `test/work/e2e.test.js`, after the foundation's fix loop cases.
