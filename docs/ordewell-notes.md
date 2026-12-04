# Ordewell, read for Runline

Ordewell is an open-source task orchestrator for coding agents. This page says what it does and how, compares it with `runline work` feature by feature, and records what Runline takes from it. The plan that follows from it is `openspec/changes/runline-runners/`.

Source read: `https://github.com/ordewell/ordewell`, commit `58b4465` of 2026-12-03, cloned with `--depth 1` into an empty folder and only read. Nothing of it was installed or run. The CLI package is `@ordewell/cli` 0.15.3 (`packages/cli/package.json:3`), newer than the 0.11 we had in mind. Paths below are from the root of that repository. The desktop, VS Code, web and ui packages were listed and not read.

**License.** Apache-2.0 (`LICENSE`, `packages/cli/package.json:5`). `NOTICE` keeps the name, the wordmark and the logos out of the license: we may name Ordewell to compare, and we may not name a product of ours after it. Two prompt workflows in it are adapted from MIT-licensed skills, with their notice in `NOTICE`. Runline takes ideas and writes its own code and its own words. It copies no file and no prompt text, so it owes no notice. If a later change copies code, that change carries the Apache notice.

## What Ordewell does

One person gives one goal on one machine. A planner turns the goal into a plan of tasks. The person edits the plan, then runs it. Each task runs on a coding agent of its own choosing, in a worktree of its own, and lands on one integration branch of the run in plan order. The person merges that branch into their own branch at the end.

### The plan

- A plan is not a file a person writes. It is the `plan` field of one session JSON, `.ordewell/sessions/<date>_<goal>_<id>.json`, written atomically (`packages/core/src/utils/sessionStore.ts:137-153, 203`). `.ordewell/` is git-ignored except `.ordewell/skills/`.
- A task has `id, order, title, description, type, dependencies, prompt, assignedRunner, assignedModel {modelId, thinkingEffort}, taskMode, readOnly, research, commands, script, timeoutMs, loop`, and its run state on the same object (`packages/core/src/models/Task.ts:358-560`).
- One table of fields, `TASK_FIELDS`, drives the planner's tool schemas, the parse of a text reply and the validation (`packages/core/src/services/TaskSpec.ts:45-94`). A refusal names the task, the field and what it takes (`TaskSpec.ts:180-216`).
- Order is `order`. Independence is the absence of a `dependencies` edge. `"*"` means after every other top-level task (`packages/core/src/services/AfterAll.ts`). There are no named groups.

### The planner

- A planner is either a coding agent on its own sign-in or a provider API with a key. A signed-in agent wins over a key it finds (`docs/planners-and-runners.md:10-69`).
- `ordewell plan --goal "..." --no-chat` asks for one plan. The planner answers through tools, `submit_plan` and `edit_plan` (`packages/core/src/services/mcp/tools.ts:754-788`). A planner without tools answers in JSON, and a bounded loop asks again on bad JSON (`packages/core/src/services/PlanRepair.ts`).
- The planner's instructions ask for parallel slices by default, a dependency only to consume what another task creates, and each task proving its own slice (`packages/core/src/services/PlanPrompts.ts:404-432`).
- A plan waits as `draft` until the person runs it. `autorun` is off by default (`packages/core/src/services/runSettingsDefaults.ts:80`). The person changes runner, model, effort, mode and dependencies per task in the TUI or with `ordewell task-runner|task-model|task-effort|task-mode|task-deps <id> [value]`. A command without a value lists the choices (`packages/cli/src/tui/planKeys.ts:21-79`, `packages/cli/src/help.ts`).

### Kinds of task

`TaskType` is `ai`, `user`, `script` or `delegated` (`packages/core/src/models/Task.ts:85`). The rules of each kind are one table, `TASK_KINDS` (`packages/core/src/models/TaskKind.ts:23-38`).

- **AI task.** It runs on a runner. `readOnly` runs it in a throwaway worktree and lands nothing. `research` is a read-only task whose report goes back to the planner.
- **Script task.** It has `commands`, argument vectors run in order with no shell, or `script`, one shell body. The timeout is 10 minutes by default and 24 hours at most (`packages/core/src/models/ScriptTask.ts:10,16`). It passes on exit 0 alone (`packages/core/src/services/VerdictEngine.ts:533-540`). `ordewell run` prints each script before it runs.
- **Check-and-fix loop.** A check task carries `loop: { body, maxRounds }`. The body is fix tasks that depend on the check. While the check fails, the body and the check run again, 3 rounds by default and 10 at most (`packages/core/src/models/Loop.ts:15-18`). A check counts as failed only when the agent itself reported `failed`. A blocked check or a silent exit starts no round (`Loop.ts:51-53`).
- **User task.** It has steps a person ticks.
- **Delegated task.** It is a child plan with a token budget and protected paths, and it is off by default.

### Runners

- Each runner is data, a `RunnerManifest` with its command, its modes, how to discover models and how to read sign-in (`packages/core/src/plugins/types.ts:4-47`). Fourteen are built in (`packages/core/src/plugins/builtin/*.manifest.ts`), among them `claude-code`, `codex` and `opencode`.
- Each runner is driven through a structured channel, never by reading a terminal. Claude Code runs as `claude -p --input-format stream-json --output-format stream-json ... --permission-mode <mode> [--effort <level>] [--model <id>]` (`packages/core/src/services/harness/ClaudeCodeAdapter.ts:253-266, 823-843`). Codex runs as `codex app-server` over JSON-RPC (`CodexAdapter.ts:357, 528-560`). OpenCode runs as `opencode serve` over HTTP (`OpenCodeAdapter.ts:413`).
- The planner picks runner, model and effort per task. When it leaves the model out, Ordewell takes the first model of the allowlist that the runner lists. It moves the effort to the nearest level the model has (`packages/core/src/services/TaskAssignment.ts`, `resolveAssignment`). The mode comes from the autonomy setting, Guarded by default (`runSettingsDefaults.ts:26-27`).
- One agent may have several accounts, each its own home folder, `CLAUDE_CONFIG_DIR` or `CODEX_HOME` (`packages/core/src/plugins/builtin/claude-code.manifest.ts:114`).

### Running, proving, landing

- A task that changes code runs in `.ordewell/worktrees/<run>/<order>-<slug>/` on branch `ordewell/<run>/<order>-<slug>`. Five tasks run at once by default, with no ceiling (`packages/core/src/utils/maxParallel.ts:2-15`).
- An AI task passes only when the agent calls the tool `task_complete` with `done`. A clean exit without that call fails (`VerdictEngine.ts:497, 574-593`). The agent leaves a handoff: a summary of 1,500 characters at most, a commit subject and body, numbered findings with typed evidence such as `file:line`, and artifacts (`packages/core/src/models/Handoff.ts:224-236`). Ordewell runs no test itself. It warns the planner that a handoff is "that task's own claims" (`mcp/tools.ts:642`).
- Landing is one queue: one `git merge --no-ff` per passed task into `ordewell/<run>/integration`, the lowest `order` first among the tasks that wait. The queue never waits for a task that is not done (`docs/adr/isolation/0013-worktree-isolation.md:139-172`). The merge message is the task's own commit subject.
- A conflict starts a repair attempt of the same task on the same runner, told to merge the integration tip in. It counts as repaired only when the agent says done, the tip is an ancestor of the branch, `git diff --check` is clean and the landing then succeeds. Two repairs by default, then the task waits for the person (`docs/adr/isolation/0015-conflict-repair.md`).
- `ordewell merge` merges the integration branch into the branch the person has checked out, all or nothing, after a `git merge-tree` preflight. It refuses when the person is on another branch. It merges by itself only with `mergeAtGatesAutomatically`, off by default. Ordewell never pushes and never deploys.

### Limits

- A usage limit is read from a structured field when the runner gives one (Codex `usageLimitExceeded`), else from words: `usage|session|weekly|daily|monthly limit`, "you've hit your ... limit", "rate limit exceeded|reached", "rate-limited", "limit resets", "quota exceeded", "too many requests" (`packages/core/src/services/runnerExit.ts:26`). Other patterns tell a 5xx, a network error, a 402 and a 401 apart (`runnerExit.ts:35-107`).
- The reset time is read from Claude's "resets <date>" text and from Codex's "try again at" text or its rate-limit windows (`harness/claudeUsageLimit.ts:3`, `codexUsageLimit.ts:5, 85-87`).
- At a limit the task waits with reason `usage-limit` and keeps its worktree, and the whole run holds. It resumes the same agent session one minute after the reset. A limit hit again within 5 minutes is not retried alone (`packages/core/src/services/LimitPauses.ts:14,17`).

### CLI, files, first run

- One binary, `ordewell`, a client of a background daemon. With no argument it opens a full-screen TUI. Commands cover plan, run, status, merge, the settings of a run and each task field (`packages/cli/src/commands/registry.ts`). A parity test keeps the CLI and the TUI names identical.
- `ordewell run` ends 0 when every task completed or was skipped, 2 when a task failed or is blocked, and 3 with `--unattended` when a person must act (`help.ts`).
- Settings are `~/.ordewell/settings.json`, keys in `~/.ordewell/.env`, accounts in `~/.ordewell/accounts.json`, and `.ordewell/env` per project, ignored when git tracks it (`packages/core/src/services/workspaceEnv.ts:8,32`).
- First run: no `init` and no `doctor`. `ordewell demo` runs a scripted plan offline in a throwaway repository. `ordewell setup` writes a starter `.env`. Runners and models are found on the machine.
- Messages say what did not happen and the next command: "Not confirmed: nothing was changed. Pass --yes to confirm without a prompt." (`packages/cli/src/commands/merge.ts`), "Nothing was started. Re-run with `--stash` ... or `--without-isolation`" (`packages/cli/src/commands/run.ts:512`).
- `ORDEWELL_NOTIFY_COMMAND`, a JSON argument vector run with no shell, is called when a person is needed. Repository config cannot set it (`docs/planners-and-runners.md:624-669`).

## Feature by feature

The Runline column is the code of branch `work-o1` at `167026a`. "Not found" means the code and the docs have no such thing.

| Feature | Ordewell | Runline today |
| --- | --- | --- |
| Where the plan lives | session JSON under `.ordewell/`, git-ignored | `openspec/changes/<change>/tasks.md` on the integration branch, listed in `run` of `.runline/work.yaml` (`src/work/core/queue.js:35`) |
| Who writes the plan | a planner agent or API, from one goal | a person or a session, by hand. Planner: not found |
| Editing before a run | TUI keys and `task-*` commands on a draft | edit `tasks.md`; a change runs only once listed in `run` |
| Order and parallel work | `order` plus a dependency graph, `"*"` | tasks of a group in order; groups that `owners` lists run together; `waits` across changes (`docs/work.md`) |
| Folder ownership | not found: parallel tasks may touch the same files, and the conflict comes at landing | `owners`, so two items never touch the same folders (`src/work/core/queue.js`) |
| Numbered resources | not found | `numbered`, reserved per item (`src/work/core/numbers.js`) |
| Runner per task | per task, 14 runners | one `agents.command` for the project (`src/work/core/work-file.js:60, 269`) |
| Model and effort per task | per task, filled and clamped from the runner's list | only inside the one command line |
| Several runners in one project | yes | not found |
| Script task | `commands` or `script`, exit 0 passes | only by making the whole project's command a script (`docs/work.md`, task 5b.6) |
| Research task | read-only, its report wakes the planner | not found |
| Check-and-fix loop | `loop` on a check, 3 rounds by default | review, then one fix, then a second review (`src/work/core/attempts.js`, `nextRun`). Red tests fail the attempt and the next one starts again from the integration head |
| What proves a task | the agent's `task_complete` call and its handoff | facts the runner reads itself: a new commit, the task ticked, the owned tests green, no protected file changed, the push (`src/work/core/attempts.js`, `verdict`) |
| Test evidence | not found as a record; the handoff's findings carry `file:line` evidence | test commands written in the attempt log, kept 30 days; the output kept only when red (`src/work/attempt.js:269-278`). A record per task: not found |
| Review | not found as a step | a fresh review agent on each done attempt, and one on each merge |
| Integration | one queue, plan order among ready tasks, `--no-ff` | one merge at a time per project, full suite and review on the merge, then push (`src/work/merge.js`) |
| Conflict at landing | a bounded repair attempt that must prove itself | a conflict made only of ticks is merged as their union; any other fails the attempt, and the item starts again from the new head (`src/work/merge.js:281-295`) |
| To the main branch | the person runs `ordewell merge` | release stages deploy, check, soak, wait for a named person, and roll back (`src/work/core/release.js`) |
| Machines | one | a fleet: a coordinator and machines over ssh, slots, load and memory limits (`src/work/core/placement.js`) |
| Parallel agents | 5 by default, one machine | slots per machine, across the fleet |
| Usage limit | words or a field; the whole run holds until reset plus one minute | per account: half the slots at 80 percent of a window, no start at 90, pause at a limit until its reset, items requeued without a failure (`src/work/core/usage.js`). The words read: `usage limit`, `hit your limit`, `rate limit reached` (`usage.js:57`) |
| Accounts | several per runner, chosen per task | one per machine, never switched or pooled (`docs/work.md`) |
| Commands for a person | CLI, TUI, VS Code, desktop, web | `runline work ctl`, applied in order and logged with the caller; the page only reads |
| Config | JSON settings in the home folder, env files | two YAML files, a strict reader, schemas, `check` and `init` (`docs/work.md`) |
| First run on one machine | `ordewell demo`, then `ordewell` | `init`, edit both files, then a coordinator and a machine that talk over ssh even on one machine (`src/work/machine.js:96-99`) |
| Notify a person | `ORDEWELL_NOTIFY_COMMAND` | not found; the page and `ctl status` show what waits |
| Report | not found beyond status | `runline work report`: tasks per hour, waits by cause, the largest limiter (`src/work/core/proof.js`) |
| State | session JSON, one JSONL log per attempt | SQLite on the coordinator, rebuildable from git (`src/work/state.js`) |

## What each does better

Ordewell is better at the start and at the edges of a task:

- A goal becomes a plan without a person writing it, and the person edits a draft before anything runs.
- Each task picks its runner, model and effort. Runner support is data, one manifest per agent.
- Script tasks, research tasks and check loops are kinds of task with their own rules, held in one table.
- A conflict is repaired by the task's own agent, under a proof, instead of throwing the work away.
- It reads more limit messages and reads Codex's reset time.
- A first run is one command on one machine.

Runline is better at proof and at scale:

- The runner checks the work itself. Ordewell trusts the agent's `task_complete` and says so.
- A review agent judges every task and every merge.
- Owned folders and numbered resources stop two agents from writing the same files or the same migration number. Ordewell finds that out at landing.
- Work spreads over machines and accounts, with pacing before a limit instead of a full stop at it.
- Merged work goes on to deployment with checks, a soak, approval and a way back.
- The plan is in git, reviewable, and the state rebuilds from git.

## Where the models differ at the root

| | Ordewell | Runline |
| --- | --- | --- |
| Unit of work | one goal, planned for this run | standing OpenSpec changes, listed in order, run until every task is ticked |
| Truth | the session file on the person's machine | `tasks.md` on the integration branch |
| Place | one machine, the person's | a fleet, one coordinator |
| Who merges | the person, at the end | the coordinator, one item at a time, then the release stages |
| Who proves | the agent says done | the runner reads git and runs the tests |
| Who is around | a person at the screen, asked when needed | nobody: input closed, a person only through `ctl` and named approvals |

Each borrowing below has to fit Runline's side of this table. A task's choices go in git beside the task, not in a session file. A loop's bound is part of the attempt policy in `nextRun`. A planner writes an OpenSpec change that a person lists, and nothing runs before that.

## What Runline borrows

In order of value. The plan is `openspec/changes/runline-runners/`.

1. **A fix loop after a red proof, a finding or a conflict (c).** Today a red test throws away a whole attempt and the next one starts again from the integration head. Ordewell's loop and its conflict repair both feed the failure back to the same work. Runline gets one bound, `agents.fixes`, for every "found wanting": red owned tests, a red named check, review findings, a merge conflict. Each round is a `fix` attempt from the attempt's own pushed head. A task may add a named check with `[check: <name>]`. Cost: `nextRun` and the failed attempt's shape (it must carry its pushed head), and a conflict path in the merger. The default `fixes: 1` keeps today's review behaviour.
2. **Agents named per group or task, with runner, model and effort (a).** The owner's main ask, and the reason several runners can share a project. `agents.use` in `work.yaml` names agents. A heading or a task line chooses one with `[agent: <name>]`. Runline knows a small table of runners, `claude`, `codex`, `opencode` and `script`, each with its command line, the model and effort it takes, and how its stream and its limits are read. Cost: accounts in `fleet.yaml` gain a runner, a machine may hold one account per runner, and placement gains a cause, "no machine has an account for codex". Each new runner needs one recorded real run before its readers are trusted, as task 4.1 did for Claude.
3. **A planner, `runline work plan "<goal>"` (f).** It removes the hand-written plan, the largest step between a person and a first run. It runs one agent of the project, of a new kind `plan`, through the same contract. The agent writes `openspec/changes/<name>/` and nothing else. Runline then checks the change with `openspec validate`, its own reader and the neighbouring-lines rule, and prints what would start. The person edits the change and lists it in `run`. That listing is the approval. Cost: a new command, a `plan` kind in the instructions, and planner instructions written from our own rules (parallel groups, owners, the verify clause).
4. **Test evidence kept with each merged task (e).** Each command the runner ran, with exit code, duration, the commit it ran on and its last lines, is kept on the attempt. The full suite of the merge is kept the same way. `status.json`, `runline work report` and the page show it per item. The merge commit carries one `Tested:` trailer per command, so the evidence survives a lost state file. Cost: one field in the report line and the status, the trailers, a drawer on the page. This is Runline's proof made visible, not Ordewell's handoff.
5. **Script tasks (b).** An agent of runner `script` runs a command with no model. The runner commits what it changed and ticks the task itself, then the same tests, protected files, time limit and slot apply. A script task has no review attempt; its merge is still reviewed. Cost: a commit by the runner, and a placement rule that a script needs no account.
6. **One machine, one command: `runline work local` (first run).** The coordinator and the local machine run in one process, with no ssh. With `init`, a first run takes two commands. Cost: a transport that calls `sync` in the process, which the tests already fake.
7. **Research tasks (d).** `[research]` on a task makes it write `openspec/changes/<change>/research/<task>.md` and nothing else but its tick. Later tasks read it on the integration branch. Cost: one more proof path in `verdict`, a `research` kind in the instructions.
8. **Small things.** The wider limit words and Codex's reset reader (`runnerExit.ts:26`, `codexUsageLimit.ts`). The planner's decomposition rules, in our own words. Messages that say what did not happen and the next command, which `check` mostly does already.

## What Runline leaves

- **Ordewell as one agent command inside Runline (g).** It works through the contract today: a script that runs `ordewell plan --no-chat --yes`, `ordewell run --unattended` and `ordewell merge --yes` in the attempt's checkout. It is not worth more than that. One slot would run five agents, so slots and usage pacing would be wrong. Ordewell holds its whole run at a limit, while Runline's time limit kills it. Its daemon, its accounts and its `Planned-with` trailer would live inside an attempt. Runline's own runners per group give the same mix without the nesting.
- **A plan outside git.** The session JSON, the TUI editing and plan edits as op batches belong to a person at a screen. Runline's plan stays `tasks.md`.
- **Completion by the agent's word** (`task_complete`, the handoff). Runline's runner reads git and runs the tests.
- **Holding the whole run at one limit.** Runline paces each account and moves work to others.
- **Several accounts per runner on a machine, chosen per task.** Runline never switches or pools accounts. One account per runner per machine is the widening it takes.
- **Permission modes and autonomy levels.** A Runline attempt has its input closed. The guard is enforced by the runner and the merge, not by a mode.
- **Provider API runners and API planners.** Runline runs installed coding agents only.
- **Delegated child plans, `wait_for` a sibling, `"*"` dependencies.** Runline orders by groups, owners and `waits`.
- **A notify command.** Useful, not part of this change. The page and `ctl status` already show what waits for a person.
