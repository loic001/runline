# Proposal

## Why

`runline work` runs every task of a project with one agent command, `agents.command`. A project cannot give a hard group to a strong model and a mechanical one to a cheap one, cannot mix Claude Code and Codex, and cannot run a plain command as a task. A red test throws a whole attempt away, and the next attempt starts again from the integration head. A merge conflict does the same. A person must write every plan by hand before anything runs, and a first run on one machine needs ssh to itself.

Ordewell, an open-source orchestrator for coding agents, solves the task-level half of this for one person on one machine. `docs/ordewell-notes.md` reads it from its source and compares it with Runline. This change takes what fits a fleet that merges and releases by itself, and leaves the rest.

## What Changes

- **Named agents.** `agents.use` in `.runline/work.yaml` names agents, each with a runner (`claude`, `codex`, `opencode` or `script`), a model and an effort. `agents.default` and `agents.review` pick among them. A `##` heading or a task line of `tasks.md` chooses one with `[agent: <name>]`. `agents.command` stays as the one-agent form, and the five-line file is unchanged.
- **Runners are a table.** For each runner, Runline knows the command line it builds, whether it takes a model and an effort, how its last message is read, and how its usage and its limits are read. A runner's readers are trusted only after one recorded real run, as task 4.1 of `runline-work` does for Claude.
- **Accounts per runner.** An account of `.runline/fleet.yaml` names its runner, Claude by default. A machine may hold one account per runner, never two of one runner. Placement gives an item only to a machine with an account of its runner.
- **One fix loop.** Red owned tests, a red named check, review findings, a merge conflict and a red merge each lead to a `fix` attempt from the attempt's own pushed head, with what was found. `agents.fixes` bounds the rounds, 1 by default. Past the bound, the item counts one failure. A task adds a named check with `[check: <name>]` from `tests.named`.
- **Script tasks.** An agent of runner `script` runs a command with no model. The runner commits and ticks for it, then the same tests, protected files, time limit and slot apply. It has no review attempt, and its merge is reviewed.
- **Research tasks.** `[research]` makes a task write `openspec/changes/<change>/research/<task>.md` and change nothing else but its tick.
- **Test evidence.** Every command the runner and the merger run is kept with its exit code, duration, commit and last lines. `status.json`, `runline work report` and the page show it per item. The merge commit carries a `Tested:` trailer per command.
- **A planner.** `runline work plan "<goal>"` runs one agent of kind `plan`. The agent writes one OpenSpec change and nothing else. Runline checks the change and prints what would start. The person edits it and lists it in `run`, and that listing is the approval.
- **One machine, one command.** `runline work local` runs the coordinator and this machine in one process, with no ssh. `runline work init` writes a one-machine fleet ready for it when it finds no older machines file.
- The agent contract stays one contract. The instructions file gains the kinds `research` and `plan`. The orders line carries the agent instead of the command, so the sync protocol moves to `v: 2`.

## Capabilities

### New Capabilities
- `work-agents`: named agents, the runner table, the choice per group and per task, accounts per runner, placement and limits per runner
- `work-fix-loop`: fix rounds after red tests, a named check, findings, a conflict or a red merge, and their bound
- `work-task-kinds`: script tasks and research tasks
- `work-evidence`: what the runner and the merger ran, kept and shown per item
- `work-plan`: `runline work plan`, from a goal to an OpenSpec change a person edits
- `work-local`: the coordinator and this machine in one process

### Modified Capabilities

None. `runline-work` is not archived, so `openspec/specs/` is empty. Its capabilities `work-attempts`, `work-usage`, `work-placement`, `work-merge` and `project-work-config` are widened here by new requirements under the names above. When both changes are archived, `work-fix-loop` replaces the "Review and fix" requirement of `work-attempts`, and `work-agents` replaces "One account per machine" of `work-usage`.

## Impact

- Code: `src/work/core/work-file.js` and `src/hosts/config.js` (the new keys), `src/work/core/queue.js` (tags), a new `src/work/core/runners.js` (the runner table), `src/work/core/attempts.js` (`nextRun`, `verdict`, `specOf`, `instructions`), `src/work/core/usage.js` (limit words per runner), `src/work/core/placement.js` (runner accounts), `src/work/attempt.js` (scripts, research, evidence), `src/work/merge.js` (conflict rounds, trailers), `src/work/core/protocol.js` (`v: 2`), `src/work/core/status.js`, `src/work/core/proof.js`, the page, new `src/work/plan.js` and `src/work/local.js`.
- Schemas: `schemas/work.schema.json`, `schemas/fleet.schema.json`.
- Docs: `docs/work.md` (agents, tags, fixes, evidence, plan, local), `docs/contract.md` (evidence in `status.json`), `docs/work-architecture.md` (shapes, `nextRun`, protocol).
- A machine and a coordinator of different protocol versions refuse each other, so a fleet is updated whole.
- Out of scope: Ordewell itself as an agent command, provider API runners, several accounts of one runner on a machine, a notify command, a TUI.
