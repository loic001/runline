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

Also the "Choices" the build brief asks for.

1. **Shape of `release`.** `release: { stages: [...] }`, a list of maps with `name`, because the order is the meaning. A stage takes `deploy: <command>` or `branch: true` (the pipeline deploys `env/<name>`), one of them; `check` is required; `soak` is a time with its unit (`10m`); `approve` names people of `people`; `rollback` is a command. `from` is optional: `merges` for the first stage, the stage before for the others. It may name `merges` or a stage written before it; a stage written after it, an unknown stage and a cycle are refused with the line. A stage is not named `merges`. `stages: []` is refused: leave the section out instead.
2. **`release.runner` is refused** in work.yaml with the fleet message (Open points settled, 3). Nothing of fleet.yaml is read by E.
3. **Defaults not named for the two absent keys.** A missing `release` and a missing `agents.command` are not added to `defaults`: `test/work/docs.test.js` counts 10 defaults for the five-line file and `test/work/init.test.js` wants none for init's whole template, and neither file is E's. `work.release` is `null` and `work.agents.command` is `null`; the default command is the constant `AGENT_COMMAND_DEFAULT` of `core/work-file.js`, named in docs/work.md and in the schema. Inside a written release section, every default of a stage is named (`release.stages.<name>.from`, `soak`, `approve`, `rollback`).
4. **`runline work check`** prints `agent: <command>` under `agents` only when written, and a `release` row with one line a stage only when the section is there, so the outputs of files without them do not change.
5. **The stage runner never waits for a command.** `step(now)` applies the results that came back, asks `releaseActions`, and starts each phase as a job. The phase lives in `stageRuns`, so a runner made after a crash starts again the phase a run was in (`deploying`, `checking`, `rolling-back`) and nothing else. It also returns `idle()`, which resolves when the jobs started so far ended: for tests, and for a coordinator that stops.
6. **Commands** run by `/bin/sh -c` in a worktree of the coordinator's clone at the commit (`<folder>/.git/runline/stages/<stage>`), with exactly `deps.env` plus `RUNLINE_PROJECT`, `RUNLINE_STAGE` and `RUNLINE_COMMIT`. Nothing of the process environment is added, PATH included: the coordinator gives it.
7. **Every stage moves `env/<stage>`**: a branch stage by the move itself, a command stage after its deploy ended 0. Forward only; back only in the way back (`--force-with-lease` on the head read).
8. **The way back** runs `rollback` when written (with `RUNLINE_COMMIT` the commit gone back to), else deploys that commit again; then the check runs on it. A first deployment that fails has nothing to go back to: `rolled-back` with `to: null`.
9. **A failure stops the stage at once**: while a run is `failed` or `rolling-back`, and after `rolled-back`, the stages after it take nothing from it until a newer commit passes it. A stage never takes a commit it already ran, so after a failure only a newer commit (the fix) goes through.
10. **A refusal** moves `awaiting-approval > failed > rolling-back > rolled-back` in one transaction without running anything: nothing was deployed, the stage stays where it was.
11. **A broken stage** takes nothing until a person approves a commit there after it broke (any person of `people` when the stage names no approvers). That is the "person acts" of the spec, with the two stage verbs only (Open points settled, 4).
12. **Soak**: the check runs again every `SOAK_CHECK_EVERY_MS` (one minute) and once more when the soak time is over; `soaking.at` is the time of the last green check.
13. **The release record** is the `events` rows the runner appends at each move: `{ at, item: null, project, stage, commit, seq, state, cause, to?, by?, items? }`. `by` is on the move an approval or a refusal made; `items` on `rolling-back` lists the merged items between the commit gone back to and the failed one.
14. **approve/refuse** accept a `person` or a `session` caller by its name (Open points settled, 5). For a first stage (`from: merges`) the commit cannot be checked against the merges, which `CtlView` does not hold; the runner starts only merged commits whatever is approved.
15. Commit trailers use the attribution this session was given (`Claude Opus 5.5`), not the one in the brief.

## Asked of the integrator

Also "For the integrator".

1. **B, coordinator**: build one runner per project whose `work.release` is not null: `createStageRunner({ state, project, folder, env, stages: () => work.release.stages, git, shell })`. `stages` is a new dep (the shape of `StageRunnerDeps` in the skeleton had none); a function lets a re-read work file take effect. `env` is the coordinator's own environment for releases, PATH included.
2. **B, fleet.yaml**: the `release: <machine>` key of Open points settled 3 is in `src/hosts/config.js`, not E's. E runs stages in the coordinator process.
3. **C, 5b.6**: read `work.agents.command` (null: run `AGENT_COMMAND_DEFAULT`, exported by `src/work/core/work-file.js`; add it to `core/index.js` if wanted: `export { AGENT_COMMAND_DEFAULT } from './work-file.js';`).
4. **D, applyRequests**: write the `approval` effect as a row of `approvals` with `id: \`${project}/${stage}/${commit}/${by}\``; the refusals of approve and refuse are logged by the request's `life` with its caller, which is D's.
5. **6.1 and 6b.2**: stage events have `item: null` and a `stage`; read them apart from item events.
6. **core/index.js**: export `SOAK_CHECK_EVERY_MS` and `wayBack` beside `releaseActions` if the page needs them.
7. When `test/work/docs.test.js` and `src/work/init.js` may change: name `release` and `agents.command` in `defaults` (count 12 for the five-line file), and let init write a commented `release` example.
