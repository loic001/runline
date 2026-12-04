# Part R: the planner, `runline work plan`

Goal: a person gives a goal and gets one OpenSpec change, checked, that they edit and list in `run`; nothing runs before that. Tasks 6.1 to 6.3. Task 6.4 (a real planning run) is not yours. Spec: `specs/work-plan/spec.md`.

Read first: `docs/work-architecture.md`, section "runline-runners", then `foundation.md` beside this sheet.

## Files you own

- `src/work/plan.js`, `src/work/core/plan.js` (skeletons, fill them)
- in `src/work/cli.js`: drop `group` and `plan` from the `plan` command when it is built, and the line of `test/work/cli.test.js` that says it is not built
- `test/work/plan.test.js` (new)

## Functions you fill

| Function | Task |
| --- | --- |
| `planName(goal)`: a slug of the goal, 40 characters at most, of the shape `WORK_SHAPES.change` | 6.1 |
| `runPlan(args, io)`: refuse a taken name before any agent starts; a temporary worktree of the integration head; one attempt of kind `plan` with `--agent` or `agentsOf(work).default`, through the attempt runner (`createRunner`) and the agent contract, on this machine, taking no slot; copy back `openspec/changes/<name>/` and nothing else; a file outside it copies nothing and ends with 1 | 6.1 |
| `planProblems({ change, files, work })`: `readTasks` with its tags against `agentsOf(work)`, `touchingTicks`, the `## Owners` block of the design; `openspec validate <name>` when `openspec` is on the path (shell side, in `plan.js`) | 6.2 |
| what `runPlan` prints: the problems with file and line, the `owners` block, the `run` line to add, what `buildQueue` would start once listed; never edits `work.yaml`, never commits | 6.2 |
| `planInstructions(input)`: the six head lines with `kind: plan`, the goal, the rules in our own words, the declared agents and named checks | 6.3 |

## What you call of the others

| From | Call | Built |
| --- | --- | --- |
| foundation | `readWork`, `agentsOf`, `readTasks` with `tags` and `line`, `buildQueue` (its `persons` say an unknown agent or check), `touchingTicks` | yes |
| C (runline-work) | `createRunner` in `attempt.js`: start one spec, wait for its report | yes |
| P | `spec.agent` and `argvOf`; until P lands, build the spec with `command` from `agentsOf(work).use[name].command ?? AGENT_COMMAND_DEFAULT` | no |
| Q | `instructions` with `kind: plan`: use your own `planInstructions` for the file; the runner writes `instructions(spec)`, so give the runner a spec whose instructions are yours (an `instructions` field on the spec the runner prefers, asked of the integrator) or write the file yourself | no |

## For the integrator

- `core/index.js` exports `PLAN_NAME_MOST`, `planName`, `planInstructions`, `planProblems` (`// R`).
- `docs/work.md`: the `plan` command, its exit codes, its messages. Lines for S.
- How the runner takes a `plan` attempt's instructions is open between you and Q: write your choice under "Choices" here.
