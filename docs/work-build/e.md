# Part E: the release

Goal: promote one commit through the stages a project declares, with checks, a person's approval where asked, and a way back. Tasks 5b.1 to 5b.5. Task 5b.6 is C's, but its key `agents.command` is yours to read. Spec: `specs/work-release/spec.md`.

## Files you own

- `src/work/core/release.js`, `src/work/release.js`
- `src/work/core/work-file.js`: the `release` section and the `agents.command` key only
- `src/work/core/report.js`: the lines `runline work check` prints for them
- `schemas/work.schema.json`: the same two
- `docs/work.md`: a section on `release` and a line on `agents.command`
- `test/work/release.test.js`, `test/work/release-core.test.js`, and new cases in `test/work/work-file.test.js` and `test/work/schemas.test.js`
- new fixtures under `test/fixtures/config/work/`

## Files you read only

`src/work/core/types.js` (`Stage`, `StageRun`, `Approval`, `STAGE_MOVES`, `stageBranch`), `src/work/core/ctl-rules.js` (`CtlVerb`, `CtlView`, `Effect`), `src/work/git.js`, `test/work/fakes/*`.

## Functions you fill

| Function | Task |
| --- | --- |
| reading `release` (stages in order with `from`, `deploy` or `branch`, `check`, `soak`, `approve`, `rollback`) into `Stage[]` | 5b.1 |
| reading `agents.command`: one line, a command, the default named | 5b.6, for C |
| `releaseActions(view)`, `stageStatus(view)` | 5b.2 |
| `createStageRunner(deps)` | 5b.3 |
| the `decide` of `approve` and `refuse` in `RELEASE_VERBS` | 5b.4 |
| `moveStageBranch(input)`, `whereIs(input)` | 5b.5 |

Do not read `runner`: see "Open" 3 in `docs/work-architecture.md`. Stages run in the coordinator process.

## What you call of the others

| Part | Call | Signature |
| --- | --- | --- |
| B | `State` | the interface in `types.js`; use `test/work/fakes/state.js` |
| D | `merges` rows | `{ project, item, attempt, life: { state: 'merged', at, commit } }`: the commits the first stage may take |
| D | `approvals` rows | `Approval`, written by D's `applyRequests` from your verbs' `approval` effect |
| D | the shared ctl rules | an attempt never reaches your `decide`; check the person and the commit only |

## Who calls you

- B's coordinator steps one stage runner per project that has a `release` section.
- D's `VERBS` spreads your `RELEASE_VERBS`.
- `status.json` (6.1) and `runline work report` (6b.2) will read `stageRuns` and the `events` rows you append at each stage move.

## The contracts

`test/work/contracts/release.test.js` holds `releaseActions`, and `ctl.test.js` holds the table of verbs. Both run as soon as your code stops throwing.

## Decisions

## Asked of the integrator
