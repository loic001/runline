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

**9. Two config files, each with one job (Loïc, 2026-12-02: "un framework, avec des fichiers de config ultra propres").** Everything a person writes lives in `.runline/`, in YAML, and nothing else is configuration.

`.runline/work.yaml`, in the project's repository, says what to build and under which rules. The smallest valid file is five lines; every other section has a safe default.

```yaml
version: 1
project: atlas
integration: integ/main        # finished work is merged here
run: [billing, search]         # OpenSpec changes, in this order
tests: { full: npm test }
```

The whole of it, in six sections that read top to bottom as "what, who, how it is checked, who touches what, what agents are told, what is enforced":

```yaml
version: 1
project: atlas
integration: integ/main

run:                            # what to build, in order
  - billing
  - change: search
    waits: { "4.2": billing 2.4 }   # search 4.2 starts after billing 2.4

people: [Ada, Linus]            # a task that names one of them waits for a person

tests:
  full: npm test
  folders:
    packages/db: npm test -w db

owners:                         # so two agents never touch the same folders
  billing:
    "2": [packages/db, apps/api/src/billing]
numbered:                       # resources numbered in order, reserved per agent
  migrations: { folder: packages/db/migrations, name: "NNNN_*.sql" }

agents:
  rules: .runline/rules.md      # given word for word to every agent
  timeLimit: 2h
  attempts: 3

guard:                          # enforced by the runner and the merge, not only said
  removeEnv: [PAYMENT_*, CLOUD_TOKEN]
  blockHosts: [api.payments.example]
  protect: [.runline/, openspec/config.yaml]
```

`.runline/fleet.yaml`, in the folder runline runs in, says where work may run. It replaces `runline.hosts.json` and the `work` field planned for it.

```yaml
version: 1
coordinator: alpha
accounts:                       # labels only: logins stay on each machine
  main: subscription
  spare: { kind: api-key, monthlyCap: 400 USD }
machines:
  alpha:
    ssh: dev@10.0.0.11
    root: /srv/atlas
    account: main
    slots: 16
    limits: { load: 28, freeMemory: 16GB, freeDisk: 20% }
  laptop:
    local: true
    account: main
    slots: 3
    only: [on-power, awake]
  viewer:                       # no slots: shown on the page, never given work
    ssh: dev@10.0.0.12
    root: /srv/atlas
```

Rules that keep them clean:
- One format, one folder, one job per file. Machines never appear in a project's file, a project never appears in the fleet file, so one fleet serves many projects.
- No secret is ever a value. Files hold names of accounts, of environment variables and of files; a value that looks like a key is refused.
- `version: 1` first. An unknown version, section or key is refused with the file, the line, the key and the nearest known key.
- Units are written (`2h`, `16GB`, `20%`, `400 USD`); a bare number where a unit is expected is refused.
- Keys are plain words in one case style; no abbreviation; the same word means the same thing in both files.
- `runline work check` reads both files, prints every problem at once and what the coordinator would do with them, and starts nothing. `runline work init` writes both files with every section commented, from what it finds (OpenSpec changes, package test scripts, an existing `runline.hosts.json`).
- A JSON Schema of each file ships in `schemas/`, so an editor completes and underlines while the person types. The reader and the schema are tested against the same fixtures.
- YAML is read by a small reader of our own (maps, lists, strings, numbers, booleans, comments, one-line maps and lists): no anchors, no tags, no multi-line scalars, no second document. What it does not read is refused, never guessed. No runtime dependency is added.
- `runline.hosts.json` is still read when no `fleet.yaml` exists, the page says it is the old format, and `init` converts it.

Alternatives: one file for all (refused: a fleet belongs to a person, the work to a project); JSON (no comments, and these files are read by people first); a `work` field inside `runline.hosts.json` (the earlier choice, replaced).

**10. Usage.** Read from the stream Claude Code prints (tokens, cost, limit messages and reset times). The exact fields are recorded first on one small task (task 4.1) before pacing is built on them. One account per machine, named in `fleet.yaml`; the runner checks the account the stream reports against it.

**11. Merge per project.** One merger per project on the coordinator, dependency order, merge into `integration`, full suite, review agent, push when both pass, undo on red.

**12. What the page reads.** The coordinator writes `status.json` (schema versioned) every 15 s next to its state. On the coordinator's machine, a new adapter `work` reads it; other machines' pages get it through the existing ssh reading. The page adds per machine slots, items, leases, pacing; per agent its item and attempt; per plan "limited by usage" next to the estimate. No control appears.

**13. Release cycle: one commit promoted through declared stages (the owner, 2026-12-03).** Stages live in `release.stages` of `.runline/work.yaml`, in order. The first follows the merges by itself; later ones take only a commit the stage before passed; a stage that names approvers waits for one of them through `ctl`. A stage is deployed either by a command or by moving its branch (`env/<stage>`, forward only) for a pipeline to follow; in both cases the stage's check decides. A failed stage goes back to its last passed commit and stops promotions until a later commit passes. Deploy and check commands run on `release.runner`, outside attempts, with an environment attempts never see. Runline holds no deploy secret and knows no platform. Refused: runline calling a cloud API itself (not a library's business); a branch per release (the promoted commit is the release); agents approving (a person's act).

**14. The agent command is the project's.** `agents.command` defaults to the real agent; a project may name another program with the same contract (instructions file in, work committed, exit code). The proof uses a scripted one. The runner, limits, checks and review are the same for both.

**15. Proof before the move.** A demo repository of its own (`runline-demo`, invented project) carries the plans, a scripted agent and three local environments. `runline work report` reads the run state and gives the numbers with the time waited by cause, so a speed-up is explained and not only stated. The move of a real project (group 7) starts after the proof.

**16. One coordinator, no election.** The fleet file names the coordinator. A second one exits. If its machine dies, work stops being placed and attempts under way finish and push their branches; a person names another coordinator in the fleet file and starts it, and it rebuilds its state from the branches and the machines' reports (3.1). Refused: leader election over a git branch, as in the scripts this replaces, which twice left two leaders or none.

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
