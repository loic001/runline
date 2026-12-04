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

## The seams, settled

| With | What R does now | What the integrator does once the other part lands |
| --- | --- | --- |
| P (`argvOf`, `spec.agent`) | the plan spec carries `command: agent.command` and no `agent`: the runner runs it as a v1 order, so an agent with no `command` runs the default Claude line, without its model or effort | add `agent: { name, runner, model, effort, argv: argvOf(agent) }` to the spec in `runPlan` (`src/work/plan.js`, the line under "until part P's argvOf lands") and drop the comment. P's `agentArgs` reads `spec.agent.argv` first, so nothing else changes |
| Q (`instructions` for `kind: plan`) | the plan spec carries `instructions`, the whole text from `planInstructions`, and the runner writes `spec.instructions ?? instructions(spec)` | nothing for the plan: Q's `kind: plan` head lines in `instructions` are never used by `runline work plan`. Keep the one line in `attempt()` |

## For the integrator, from R

- `src/work/attempt.js`, in `attempt()` only: `spec.instructions ?? instructions(spec)`, and `spec.kind === 'plan' ? await planOf(rec, agent)`; `planOf` is new in `createRunner`. A plan attempt runs the agent, then the runner commits what it left (`git add -A`, on no branch, never pushed), so the commit outlives the worktree in the clone; no proof, no tests. Q's `proof` and P's `agentArgs` and `heard` are untouched.
- `core/types.js` (not mine to edit): `AttemptKind` and `ATTEMPT_KINDS` lack `plan`, and `AttemptSpec` lacks `instructions` (a plan's own text; absent on every order). A plan spec never crosses the wire, so `parseOrders` need not read either.
- `core/index.js` already exports `PLAN_NAME_MOST`, `planName`, `planInstructions`, `planProblems`; nothing more.
- `src/work/cli.js`: `plan` lost its `group`. `test/work/cli.test.js`: the not-built line now names `local` only and `plan --help` is asserted; S's edit of the same lines will conflict: keep both (plan built, local as S leaves it).
- `test/work/e2e/agent.mjs`: two lines hand a `kind: plan` to `test/work/e2e/planner.mjs` (new). The prepared changes are in `test/work/e2e/plans/`.
- `planInstructions` takes `{ project, goal, change, work, rules, again }` (the skeleton said `agents`): it needs `work` for the integration branch and the tests, and computes `agentsOf(work)` itself. `planProblems` also gives `waits`.
- For S (`docs/work.md`, 8.1), the command:

  ```text
  runline work plan "<goal>" [--change <name>] [--agent <name>] [--root <folder>] [--again]
  ```

  It reads the project as the coordinator does (`git fetch`, then `work.yaml` and the rules on `origin/<integration>`), refuses a name in `openspec/changes/` of the folder or of the integration branch before any agent starts, runs one `plan` attempt with the agent (`--agent`, else `agents.default`; a script is refused) in a temporary checkout of the integration head, copies back `openspec/changes/<name>/` only when the agent changed nothing else, then checks it and prints the `run` and `owners` lines to write in `work.yaml` and what would start. Exit codes: 0 every check passed; 1 a problem (the change kept), a refused name, an agent that failed, wrote nothing, wrote outside, or was stopped (nothing copied); 2 a wrong command line. Messages: "openspec/changes/x/ exists already: choose another name with --change[, or ask again with --again]. Nothing was started."; "The planning agent wrote outside openspec/changes/x/: README.md, package.json. Nothing was copied."; "The planning agent ended with code 3 | wrote nothing | ran out of its time, 2h | was stopped | stopped at a usage limit. Nothing was copied."; each problem as `<file>:<line>: <message>`, then "N problems: the change is kept for you to edit. Ask the agent again with them: runline work plan "<goal>" --change x --again"; "Listing the change in run is the approval: nothing runs before it."; "Nothing was started, .runline/work.yaml was not edited, and nothing was committed."
- The design's `## Owners` block (documented for S): one YAML block, by group (or `N.M`) its folders, and an optional `waits:` map, task to the task (or list) of the same change it waits for. The command turns `waits` into the `run` entry's `waits`.

## Choices

Each names what it changed and why; a person may overturn each.

- **The plan runs through `createRunner`, with one new branch in `attempt()`.** The runner removes its worktree when an attempt ends, and a plan's files had to outlive it. The runner commits what the agent left, on no branch, in its clone, and `runline work plan` reads that commit before it removes the temporary folder. An agent that commits its plan itself is read the same way. `git add -A` leaves out files the project ignores: they are never seen, never copied.
- **The instructions travel on the spec** (`spec.instructions`), rather than through Q's `instructions(spec)`: the goal, the agents and the asked-again problems are not fields of a spec, and the text is all R's.
- **The project is read as the coordinator reads it** (`readProject`: `git fetch`, then the integration branch). The plan starts from the commit the coordinator would, the tags are checked against the `work.yaml` it would read, and the planner gets its rules. A project with no remote cannot plan; it cannot run either.
- **A name is taken** when the folder exists in the person's folder or on the integration branch. Only the first can be asked again.
- **Asked again (`--again`)** re-reads the kept change, computes its problems now (so a person's edits count), gives the agent each problem with its line and every file of the plan, and replaces the folder only when the new plan was copied back whole. With no problem left it starts nothing and ends with 0.
- **What counts as a problem**: a missing `proposal.md`, `design.md` or `tasks.md`; a task line with no number, written twice, under no group heading or under another group's; a task with no "verify"; a ticked box; a tag the queue would make wait for a person (the queue's own reasons, read from `buildQueue`'s `persons` with a line); no `## Owners` block, a group with a task and no owner, an owner of no task, a folder that is not a project folder or that another change or group owns already (work.yaml would refuse it), a `waits` naming no task of the change; two touching lines of groups that run together (`touchingTicks` on the proposed owners); and every line `openspec validate` prints when it refuses. A circle of `waits` is not checked here: `runline work check` refuses it once the lines are written.
- **openspec's warnings are not problems.** `openspec validate` exits 0 with a warning for a task under another group's heading; the planner's own check finds that one with its line.
- **Problems go to standard error, the summary to standard output.** The summary (owners, run lines, what would start) is printed for a refused plan too, as the design says.
- **Stopping the command stops the agent.** The runner starts the agent in a process group of its own, so Ctrl-C reached only `runline`; the agent ran on and the temporary checkout stayed. `runPlan` now stops the attempt on SIGINT and SIGTERM (found by the test, red before).
- **The e2e case lives in `test/work/plan.test.js`**, in the shared world, so as not to touch `e2e.test.js`, which every part edits. It plans while the coordinator merges billing, shows no item of the plan placed, then writes the printed lines in a person's own clone, pushes, and sees the plan's first task placed and the task that waits not.
- **Attribution.** Commits end with `Co-Authored-By: Claude Fable 5.2`, as the kickoff asks.

## Ticked here

| Task | Test (`test/work/plan.test.js`) |
| --- | --- |
| 6.1 | "6.1: a change name ..." (two), "6.1, 6.2: a new change is copied ...", "6.1: without --change ...", "6.1: --agent names the agent ...", "6.1: a planner that also writes outside ...", "6.1: a name already taken ...", "6.1: a planner that fails ...", "6.1: a planner that commits ...", "6.1: a wrong command line ...", "6.1: a plan stopped by the person ..." |
| 6.2 | "6.2: the prepared plan ...", "6.2: a bad plan ...", "6.2: a missing file ...", "6.2: research on a script ...", "6.2: one folder given to two groups ...", "6.2: a refused plan is kept ...", "6.2: --again on a change ...", "6.2: openspec on the path ...", "e2e: a plan made while the coordinator runs ..." |
| 6.3 | "6.3: the instructions begin ...", "6.3: the instructions give the goal ...", "6.3: the rules a planner is given ...", "6.3: one agent and no named check ...", "6.3: asked again ...", "6.3: the scripted planner receives ..." |

6.4 (a real planning run) is not R's and stays open.

## Unverified

- A real agent planning: every planner here is scripted. Whether the instructions give a good plan is for 6.4.
- The real `openspec` inside a test: the tests put a fake on the path, or none. By hand, the prepared good plan passes `openspec validate --strict` (OpenSpec 2.1.1), and the bad one passes it with one warning.
- Model and effort of a plan agent without its own `command`, until P lands (see the seams).
- Linux.

## `npm test`, whole

| Head | Tests | Pass | Fail |
| --- | --- | --- | --- |
| 819e6e5 | 1634 | 1633 | 1 |

The one failure is `test/hosts-ssh.test.js`, "32 machines that each send too much publish in a time that grows with them, not with its square": a timing bound, red under the load of the whole run, green alone. It touches no file of R.
