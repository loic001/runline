# Design

## Context

See proposal.md for why. runline today: adapters read sources, a pure core merges them, a local server streams to a page (`docs/design.md`). It reads other machines by running `runline --json --metrics` over ssh (`src/hosts/`), and already computes per machine a look (`ok`, `busy`, `saturated`, `unreachable`) and the next machine by headroom (`src/core/machines.js`). It reads OpenSpec projects from `runline.projects.json` and estimates the time to finish from tick commits (`docs/estimates.md`, branch `projects-eta`). Its promise: it never starts, stops or writes anything but answers.

The plan `agent-orchestrator` in the atlas store (2026-12-02) designed the same orchestrator inside that project. This design keeps its decisions where they hold and moves the engine into runline, generic, with each project's specifics in that project. The running setup it replaces on forge: tmux lanes, `run-lane.sh`, `lanes.json`, a flock and `OPS.md`.

## Goals / Non-Goals

**Goals:** as many tasks an hour as machines and usage allow; nothing started twice, nothing skipped unseen; a limit slows work instead of stopping it; one place to look, one command to act; a stranger can run it on their own fleet with only their project's `.runline/work.yaml`.

**Non-Goals:** sending only tests to another machine (a later change, it needs the leases of this one first); renting machines; a web control panel; any network service of our own.

## Decisions

**1. A separate command, the same package.** `runline work coordinator`, `runline work machine` and `runline work ctl` live in `src/work/`, routed by `bin/runline.js`. The page's code never imports the acting half: `src/server` and `src/web` may import `src/work/core` (pure) only, and a test fails if they import anything else from `src/work`. This keeps the witness honest while the user installs one tool. Alternatives: code in a project's `infra/` (agent-orchestrator's choice, refused: every project would copy it, and Loïc wants it in runline); a second package (more to publish for no gain yet).

**2. Pure core, thin shells.** Queue building, readiness, ownership, numbering, placement, pacing and merge order are pure functions in `src/work/core/` taking snapshots and returning decisions, tested without processes. Shells do the I/O: read OpenSpec and git, run ssh, spawn agents, write state. Same shape as runline's adapters and core.

**3. State in SQLite on the coordinator.** Node 24's built-in `node:sqlite`, no dependency. It holds run state only: items seen, attempts, leases, reservations, usage, the ctl log. Tasks stay in OpenSpec; a lost state file is rebuilt from OpenSpec plus what machines report, losing only history. `runline work` needs Node 24; the page keeps Node 22. Alternatives: JSON files under flock (today's races came from that); git refs as distributed locks (no single point, but merging and numbering need one place anyway, and refs leak into the project's remote).

**4. Machines pull over ssh with a forced command.** The machine agent runs `ssh <coordinator> runline work sync` with a key whose `authorized_keys` line forces that command. It sends health (the metrics runline already reads) and its running attempts as one JSON line, and gets orders back. The coordinator never holds a key to a person's Mac. Lost after 3 minutes of silence. Alternatives: coordinator pushes over ssh (it would hold keys to every machine); an HTTP endpoint (a port, a token, TLS: more to secure).

**5. One item per task; a lane is a view.** Kept from agent-orchestrator: Loïc asked one agent per task. Collisions are avoided by order inside a change, declared independent groups, folder ownership, and one merge at a time. The B option discussed on 2026-12-02 (one lease per lane) is not kept: ownership gives its safety with finer placement.

**6. Placement.** Headroom per machine = min(free slots, (maxLoad − load) / load per attempt measured on that machine, (free memory − floor) / memory per attempt measured, usage room of its account). Ready items in queue order go to the machine with the most headroom; ties to the coordinator's machine. Defaults when nothing is measured yet: 1.8 load and 1 GB per attempt (measured on forge, 2026-12-02: 19 lanes at load 35, 21 GB). The same `headroom` function feeds the page's "where to send the next task", so the page and the coordinator never disagree.

**7. Leases and attempt branches.** Kept from agent-orchestrator: branch `run/<change>/<task>/a<n>` per attempt, pushed after each green commit, lease renewed by sync, expiry requeues from the last pushed commit, only the live lease merges.

**8. Attempt runner.** Worktree from the item's start commit; instructions written to a file; `claude -p "$(cat file)" --output-format stream-json < /dev/null` under a time limit; the stream is the log. On a machine that runs lane containers, inside the container. Proof of done is read from git and the test runner's recorded output, never from what the agent says.

**9. Project rules are data.** `.runline/work.yaml` names: `changes` (order and cross-change deps), `people`, `owners` per change and group, `numbered` (folder and pattern, e.g. `packages/db/migrations` with `^(\d{4})_`), `tests` (per folder and full), `integration` branch, `rules` (a Markdown file given verbatim to every agent), `removeEnv` (glob names), `blockHosts`, `protect` (files the merge refuses). Strict reader, unknown fields refused with words, like `runline.hosts.json`. For atlas, its file carries today's hard rules: no Stripe request, live closed, no deploy, no message to people, no secret in commits.

**10. Usage.** Read from the stream Claude Code prints (tokens, cost, limit messages and reset times). The exact fields are recorded first on one small task (task 4.1) before pacing is built on them. One account per machine, named in `work.account`; the runner checks the account the stream reports against it.

**11. Merge per project.** One merger per project on the coordinator, dependency order, merge into `integration`, full suite, review agent, push when both pass, undo on red.

**12. What the page reads.** The coordinator writes `status.json` (schema versioned) every 15 s next to its state. On the coordinator's machine, a new adapter `work` reads it; other machines' pages get it through the existing ssh reading. The page adds per machine slots, items, leases, pacing; per agent its item and attempt; per plan "limited by usage" next to the estimate. No control appears.

## Risks / Trade-offs

- [Coordinator machine lost] → machine agents finish their attempts then wait; the state rebuilds on another machine from OpenSpec and their reports; the person starts the coordinator there.
- [Ownership wrong, two items collide] → one merge at a time, rebase and retest; a collision costs a retry, never a broken integration branch.
- [Usage fields change] → fallback to pause at the first limit message, said in the status.
- [Many small agents spend more usage than long lanes] → measured during the shadow run; one agent per task stays the person's choice.
- [A Mac sleeps mid-attempt] → its lease expires, the item resumes elsewhere.
- [Publishing leaks a project] → the release check of `project-work-config` runs before any publish.
- [`node:sqlite` still marked experimental on Node 24] → state access sits behind one small module; a JSON-lines fallback is possible without touching the core.

## Migration Plan

1. Build and test with fake machines and a fake `claude` on any machine.
2. Write atlas's `.runline/work.yaml` with its owners and rules (in that project, on its own branch, merged by a person or on their go).
3. Shadow run on forge beside the tmux lanes for half a day: placements printed, nothing started; compare.
4. Stop the tmux lanes at a quiet point, start the coordinator on forge, the machine agents on forge and forge-2.
5. Add the Mac with 3 slots, only on power and awake.
6. Retire `run-lane.sh`, `lanes.json` and `OPS.md` writes; mark agent-orchestrator superseded in the atlas store.

Rollback: stop the coordinator and machine agents; the tmux lanes start again from GitLab.
