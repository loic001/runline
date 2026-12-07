# runline

[![test](https://github.com/loic001/runline/actions/workflows/test.yml/badge.svg)](https://github.com/loic001/runline/actions/workflows/test.yml)

See in five seconds where your coding agents are, what stopped, and what waits for you, and answer it. One page, on your machine, that reads, and writes one file, `runline.answers.md`, only when you press Apply.

![The demo: the summary, the plans, what waits, the machines and the work of a fleet, the agents at work](docs/demo.png)

[Why](#why) · [How it works](#how-it-works) · [What is measured](#what-is-measured) · [Compared to](#compared-to) · [Ready for production](#ready-for-production) · [Start](#start) · [Update](#update) · [Write an adapter](#write-an-adapter) · [Docs](#docs)

## Why

Ten coding agents on three machines make a new job: knowing which one stopped, which one waits for you, and how far each plan is. Today that means a terminal per agent, a pile of logs, and decisions that sit unseen while an agent idles.

Runline answers three questions in five seconds and nothing else: how far is each project, what is stuck, what waits for me. It reads what your tools already write (Claude Code logs, git, your plans), so it needs no change to the way you work, and it sends nothing about your work anywhere. Its contacts with the outside are a check for a new tested version of runline, which you can [turn off](#update), and, only if you turn them on, short alerts to a URL you choose. When you answer a question it writes one line to one file. The agent that asked reads it.

The time a plan loses is rarely in the agents. It is in the gaps: a question nobody saw, a loop that polls every few minutes, a merge that waits for the previous one. Runline shows the first and, with `runline work`, removes the other two.

## How it works

Everything is a read, except the one file you ask it to write.

```mermaid
flowchart LR
  subgraph Sources["What your tools already write"]
    A1["Claude Code logs"]
    A2["Git and worktrees"]
    A3["Plans: OpenSpec, pstack, Superpowers"]
    A4["Your notes: runline.needs.md"]
    A5["Other machines, over ssh"]
  end
  subgraph Adapters["Adapters (read only, one per source)"]
    B["detect and read"]
  end
  C["Core: merge()<br/>pure function, no file, no network"]
  D["State: one versioned JSON"]
  E["Server<br/>127.0.0.1 only, SSE"]
  F["The page<br/>plain ES modules"]
  G[("runline.answers.md")]
  A1 --> B
  A2 --> B
  A3 --> B
  A4 --> B
  A5 --> B
  B -->|snapshots| C --> D --> E --> F
  F -->|"Apply, one line"| G
  G -.->|"read by the agent that asked"| H["Your agents"]
```

A source that cannot be read is shown as such and changes no other. A line the tool does not understand is counted, never guessed. Silence is never called done.

Why this holds up:

- **Adapters are the only code that opens files.** They read, never write, never open an env file, and pass every text through redaction first.
- **The core is a pure function.** The same snapshots always give the same state, so every rule has a test that needs no machine.
- **One schema between every layer.** A new source is one file that passes the conformance kit (`runline/testing`), 13 rules, and shows up on the page.

### What an agent is called

An agent is never called done on silence. The state comes from the signs it left.

```mermaid
stateDiagram-v2
  state "at work" as work
  state "partial or blocked" as partial
  [*] --> unknown
  unknown --> work: a sign in the last 5 minutes
  work --> quiet: no sign for 5 to 60 minutes
  quiet --> work: a new sign
  work --> done: a result that says done, no work after it
  work --> partial: a result that says so
  work --> cut: a recorded stop, or a new try began
  quiet --> ended: a result that does not say if it is done
```

### Trust: who can do what

```mermaid
sequenceDiagram
  participant T as Terminal
  participant B as Browser
  participant R as runline (127.0.0.1)
  participant F as runline.answers.md
  T->>R: runline (prints an address with a token)
  R->>B: opens a one-time address (works once, 20 seconds)
  B->>R: first request
  R-->>B: cookie, page below a random path
  B->>R: Apply (cookie, own origin, page token, one line under 2000 characters)
  R->>F: appends one block, readable by you only
  Note over R,F: no path from the page ever reaches the disk, the item is read again from the file
```

`--read-only` turns the only write off. The demo never writes.

### From a task to production

`runline work` is the part that goes beyond reading. It runs the tasks of your plan on your machines over ssh and merges them one at a time, behind your tests.

```mermaid
flowchart LR
  P["Plan: tasks.md"] --> Q["Coordinator<br/>one tick, event-driven"]
  Q -->|"orders, over ssh"| M1["Machine alpha"]
  Q -->|"orders, over ssh"| M2["Machine beta"]
  M1 -->|"attempt, then review"| MQ["Merge queue<br/>full suite, one at a time or in batches"]
  M2 -->|"attempt, then review"| MQ
  MQ --> I["Integration branch"]
  I --> S1["Development"] --> S2["Staging"]
  S2 -->|"a named person approves, when the stage asks"| S3["Production"]
```

```mermaid
stateDiagram-v2
  state "awaiting approval" as awaiting
  state "rolling back" as rolling
  state "rolled back" as rolled
  [*] --> awaiting: the stage names approvers
  [*] --> deploying: the stage names none
  awaiting --> deploying: a named person approves
  awaiting --> failed: a named person refuses
  deploying --> checking
  checking --> soaking
  soaking --> passed: every check green
  checking --> passed: no soak time
  deploying --> failed
  checking --> failed
  soaking --> failed
  failed --> rolling: toward the last passed commit
  rolling --> rolled
  failed --> broken: nothing passed before
  broken --> deploying: a person repairs
```

One stage, from the commit it is offered to its end. The coordinator derives every state again at each tick and writes only the difference, so a crash at any point ends in the same state. Details: [docs/work-architecture.md](docs/work-architecture.md).

### Pick the method your plans come from

Runline reads the checklist your agents keep. By default that is pstack (`todo.md` and `.audit/*.todo.md`); Superpowers (`.superpowers/sdd`) is read when you ask.

```
runline                          pstack (the default)
runline --plans superpowers      Superpowers only
runline --plans all              both
```

A pstack step is done when it is ticked, or settled with `skip: <reason>`. The decision log (`.audit/*.tsv`) is not read. OpenSpec, git, Claude Code and your notes are always read.

This is about reading. The agents that `runline work` starts get no method of their own: runline is their process (the plan is `tasks.md`, one fresh agent per task, then its review, its fixes, the tests and the merge), so each is told to work directly, with no workflow plugin, todo file or subagent of its own. A second process inside every task pays for all of it twice. Your rules (`agents.rules`) can still ask for one technique, such as a failing test first for code that moves money.

## What is measured

The only speed figures here come from `docs/proof.md`: 29 tasks of three plans on the demo project, **scripted agents** that take 20 seconds a task, one Mac, 2026-12-04. They show what the scheduler and the merger cost, not how fast a real agent writes code.

| | One slot | Four slots (2 machines) |
| --- | --- | --- |
| Tasks an hour | 121 | 205 |
| To the last merge | 14.4 min | 8.5 min |
| To production on the head | 16.5 min | 10.9 min |

Two runs of each setting agree within 0.1 %. No attempt failed. Against the previous build, the same plan gained 32 to 63 % in tasks an hour, because of three changes, each measured on its own wait:

- **No polling.** "Waiting for the next tick" fell from about 5 minutes a run to under 3 seconds.
- **Back-to-back merges.** The gap between two merges fell from a median 4.5 seconds to 0.
- **The longest chain first.** Time lost to a folder owned by another task fell from 3.9 to 7.8 minutes a run to about 3.2.

**Merges in batches.** With `merge: { batch: 3 }` in the work file, up to three finished tasks share one full suite. On the same plan, interleaved against batches of one, the merge queue fell by about three quarters (10.5 and 11.9 min to 160 and 136 s) and production came 10 to 11 % sooner. No batch was red.

What this does not show: a comparison with another tool, or a gain with real agents. No tool listed below was measured. If you need that number, `docs/proof.md` says how to rerun the measure on your own plan.

## Compared to

Facts from each project's own pages, read on 2026-12-04. "Not stated" means the page did not say, not that the answer is no. Prices change: read them at the source.

| Tool | Runs where | Shows agents it did not start | Several machines | Acts on the repo | Licence |
| --- | --- | --- | --- | --- | --- |
| **runline** | your machine, 127.0.0.1 | yes (reads Claude Code logs) | yes, over ssh | the page reads only; `runline work` runs and merges tasks | not stated yet (private repository) |
| [Claude Squad](https://github.com/smtg-ai/claude-squad) | local, tmux and git worktrees | not stated | not stated | yes: a worktree per session, commit, push | AGPL-3.0 |
| [Conductor](https://www.conductor.build) | Mac app; optional cloud workspaces | not stated | cloud workspaces | yes: isolated workspaces, review and merge | not stated |
| [Vibe Kanban](https://github.com/BloopAI/vibe-kanban) | local web app | not stated | not stated | yes: a branch per workspace, PRs, merge | Apache-2.0 (its README says it is being sunset) |
| [OpenHands](https://github.com/All-Hands-AI/OpenHands) | self-hosted; a commercial cloud exists | not stated | yes: several agent servers | yes | MIT |
| [claudectl](https://github.com/mercurialsolo/claudectl) | local CLI and TUI | not stated | yes: a relay between your machines | yes: approve, kill, launch | MIT |
| [claude-session-dashboard](https://github.com/dlupiak/claude-session-dashboard) | local web page | yes (scans `~/.claude/projects`) | no | no, read only | MIT |
| [Claude Code agent view](https://code.claude.com/docs/en/agent-view) | in Claude Code | no: background sessions only | no | yes: dispatch, reply, stop | proprietary |
| [GitHub Copilot coding agent](https://docs.github.com/en/copilot/concepts/agents/coding-agent/about-coding-agent) | GitHub's cloud | not stated | no | yes: a branch and a PR per session | proprietary |
| [Devin](https://docs.devin.ai/get-started/devin-intro) | Devin's cloud | not stated | no | yes: draft PRs | proprietary |

What sets runline apart, as far as these pages say:

- **It shows the agents you already run**, wherever you started them, without launching them through it. Of the tools above, only a read-only dashboard says the same.
- **Runline sends nothing about your work outside.** Your agents still talk to their own provider, as they do without it. The exceptions are the check for a new tested version, which names the runline repository and nothing of your projects (`RUNLINE_UPDATE_CHECK=off` turns it off), and the alerts you turn on with `RUNLINE_ALERT_URL`, which name a project or a machine and what is wrong. Runline listens on 127.0.0.1 only, and its one write is a file you can read.
- **It puts your waiting questions first**, ahead of machines and logs.
- **Its limit is on purpose.** The page does not start, stop or steer an agent. If you want a tool that launches and steers sessions, several above do, and runline does not try to replace them. Use both.

## Ready for production

- **Tested before it ships.** About 1,830 tests with `node --test`, no dependency; the real page is driven in Chrome. GitHub runs the whole suite on every push to `main`, and only a green run moves the branch `stable` that every install follows: a red commit never reaches a machine. `npm test` runs all but the end-to-end files in about 2 minutes, for the work in between. Coverage measured 2026-12-04: 98 % of lines, 93 % of branches, 95 % of functions.
- **Updates itself, safely.** An install under `~/.runline` takes a new tested version within 5 minutes, beside the previous one, switched in one step. The coordinator and the machines restart into it by themselves, the same process, a machine once its attempts end. `runline update --to <commit>` goes back ([Update](#update)).
- **Runs as a service.** `runline work service install coordinator|machine` makes a systemd unit of your user on Linux, a launch agent on macOS: started at boot, again 5 seconds after any end, with an absolute Node and a private copy of its keys.
- **Says when it stops.** With `RUNLINE_ALERT_URL` (an [ntfy](https://ntfy.sh) topic works as it is), a project stalled for 10 minutes, a machine silent past its lease and a coordinator a machine cannot reach are sent to your phone, again every 6 hours while they last, and once when they end.
- **Security.** Answers on 127.0.0.1 only. A token, then a cookie, with Host and Origin checks and a strict CSP. One write, to one file, readable by you only. Secrets are redacted by shape before anything leaves a machine: best effort, see [Logs and secrets](#logs-and-secrets). What goes out is only the version check and the alerts you turn on.
- **Failure.** One source down changes no other, and a source not read is said, never shown as zero. What cannot be understood is counted under Sources, never believed. An agent's leftovers (a dev server it started) are stopped when its attempt ends.
- **Zero dependencies.** Node 22 or later (22.15 or later restarts in place), git, and nothing to install.

## Start

Node 22.15 or later and git. Nothing else to install, nothing to configure. The first time:

```sh
git clone --depth 1 https://github.com/loic001/runline.git /tmp/runline
node /tmp/runline/bin/runline.js update --here   # installs the head of main in ~/.runline
export PATH="$HOME/.runline/bin:$PATH"           # in your shell profile, once
```

From then on `runline` is the head of `main`, and it stays so by itself. To work on runline itself, `npm link` in your clone gives the command from the clone instead; a clone never updates itself.

```
runline                                    in the folder you work in
runline --demo                             with invented data
runline --json                             the state, printed once
runline --read-only                        no answers from the page, nothing written
runline --hosts machines.json              the machines to show, see Machines
runline --projects runline.projects.json   several projects, see Projects
runline --plans all                        whose plans to read: pstack (default), superpowers or all
runline --read-timeout 60                  seconds a source may take, 20 by default (a first read has 6 times as long)
runline --help                             every option
```

The terminal prints an address with a token. Keep it to yourself: it opens the page as long as the command runs. The browser is opened with another address, which works once and for 20 seconds, because other users of the machine can read the arguments of a process. The page is below a random path, so the browser does not send its cookie to other ports of 127.0.0.1.

## Update

Runline follows the branch `stable`: the last commit of `main` whose whole suite passed on GitHub (every push to `main` runs it, and moves `stable` when it is green). A version is a commit. Every 5 minutes, what runs long (the page, the coordinator, the machines) asks the repository for the head of `stable`. Installed under `~/.runline`, it installs a new one beside the current one and switches in one step; the coordinator and the machines then restart into it by themselves, the same process, a machine once its attempts end. The page says to restart it. That check is the one thing runline sends out: the name of the repository, nothing of your projects. `RUNLINE_UPDATE_CHECK=off` turns the check, the install and the restart off.

```
runline update                 install the head of stable here and on every machine of the fleet, now
runline update --check         only look
runline update --to <commit>   install that commit: the way back
runline update --here          this machine only
```

`runline upgrade` is the same command. What it costs, how it installs and restarts, and its limits: [docs/update.md](docs/update.md). A push to `main` reaches the machines only once its suite is green on GitHub.

## What it reads

| Source | Where |
| --- | --- |
| Claude Code | `~/.claude/projects`, the last 7 days, only agents that work in this folder or its worktrees, wherever they were started |
| Git | commits, worktrees, number of changed files |
| OpenSpec | `openspec/changes`, in every worktree; when each box was ticked, from the history; `loop/lanes/*.md` for starts and blocks |
| pstack | `todo.md` and `.audit/*.todo.md`: each is a plan, a step is done when ticked or settled with `skip:`. The default method |
| Superpowers | `.superpowers/sdd`, only with `--plans superpowers` or `--plans all` |
| Work of a fleet | `.runline/status.json`, written by `runline work coordinator`: machines, slots, items, merges |
| Your notes | `runline.needs.md`: each open list item waits for you; `runline.answers.md`: what you answered |

Where an agent works is told by the files it writes, the folders it goes to and where its commands run, then by the folder it was started in. An agent that has not done anything yet is shown where it was started. One that works in several folders is shown where it works at least half of the time. Only the two ends of a long log are read for this, so it can be wrong.

A task is ticked by any worktree where it has the same number and the same title. A tick under another title is counted under Sources, not believed.

Any of them can be missing. One that cannot be read is said so, and changes no other.

It never starts, stops or writes anything in what it reads, never opens an env file, answers on 127.0.0.1 only, and sends nothing about your work outside. The exceptions are the check for a new tested version (see [Update](#update), `RUNLINE_UPDATE_CHECK=off` turns it off) and the alerts you turn on (`RUNLINE_ALERT_URL`). It asks other machines, over ssh, only when `.runline/fleet.yaml`, or the older `runline.hosts.json`, lists them. Its one write is below. The formats of Claude Code are not documented: what is not understood is counted, under Sources.

## Machines

The page shows the machine it runs on: its load, its memory, its agents. To see others, write `runline.hosts.json` in the folder (or give one with `--hosts <file>`):

```json
[
  { "name": "mac", "local": true },
  { "name": "forge", "ssh": "dev@10.0.0.11", "root": "/srv/atlas", "runline": "/srv/runline/bin/runline.js" }
]
```

A machine of a fleet that runs `runline work machine` sends what it reads of itself with its sync, every 30 seconds, its sources kept warm: the page of the coordinator's folder shows it with no ssh at all, so a laptop that takes no inbound ssh shows with its agents. Any other machine needs runline there and Node 22 or later, and the page asks it, every 15 seconds while it is open, with

```
ssh -o BatchMode=yes -o ConnectTimeout=8 -- dev@10.0.0.11 node /srv/runline/bin/runline.js --json --metrics --root /srv/atlas
```

No port is opened anywhere, and nothing is written there. Your ssh keys and `~/.ssh/config` do the rest: a password prompt is not answered, the machine is then unreachable. `node` may be an absolute path when `node` is not in the path of a non interactive ssh (nvm): `"node": "/home/dev/.nvm/versions/node/v24.11.0/bin/node"`. `every` changes the 15 seconds (5 to 3600).

Names are `a` to `z`, digits and single dashes, 16 characters at most. `ssh`, `root`, `runline` and `node` take letters, digits, dots, dashes, slashes and `@` only: the other machine reads the command with its shell, so a space, a quote or a `;` is refused, with its reason, before anything starts. Without a `local` machine, this one is added under its hostname. A file that cannot be read stops runline.

Beside what waits for you, a row per machine: its state in words (`full` when saturated, in red), processor used, load for its cores, its agents at work and stuck. Below the rows, where to send the next task: the machine that answers and is not saturated, an ok one before a busy one, then the one with the most room, with its numbers; a busy one chosen says why it is busy. Click a row for everything: load over 1, 5 and 15 minutes with their history, swap, disk, Claude Code and test processes, its agents, its sources, the last reading, the errors. The machine buttons above the agents, or `m`, show the agents of one machine; `m` again goes to the next. Each agent wears a small chip with its machine.

| State | When |
| --- | --- |
| saturated | a load above 1.5 per core over the last minute, under 10 % of the memory available, critical memory pressure, or under 5 % of the disk free |
| busy | a load above 0.8 per core, under 25 % of the memory available, memory pressure warn, or under 10 % of the disk free |
| ok | below all of these |
| unreachable | the last question got no answer: since when is said, the last state stays greyed, its agents are not said at work. Asked again twice as late each time, every 5 minutes at most |

Memory available is `MemAvailable` on Linux and the free percentage of `memory_pressure` on macOS. Processes are counted from `ps`; no command line is kept. Plans are the same wherever they are read: a task ticked on any machine counts once, and says where. The log of an agent of another machine stays there: open runline there to read it.

## Projects

Without anything more, runline reads the folder it runs in. To see several projects in one page, write `runline.projects.json` in that folder, or give a file with `--projects`:

```json
{
  "stores": "all",
  "projects": [
    { "id": "atlas", "code": ["~/code/atlas-app"] },
    { "id": "harbour", "path": "~/code/harbour" }
  ],
  "people": ["maya"]
}
```

A project is an OpenSpec store, as `openspec store list --json` gives them (`"stores": "all"`, or a list of names), or a folder with `openspec/` (`path`). `code` adds the folders where its code lives: a store may hold the plans while the code is in other repositories. Every folder of a project is read by every source, and all that comes out carries the project. Without the `openspec` command, its registry file is read instead. A store that is not found is said in the terminal; the others are read.

On the page, a row of buttons at the top: `All projects`, then each, with what is at work and what is open. Every view shows the chosen one, and the address keeps it (`#p=atlas`), so a link opens the same project. Only the needs of `runline.needs.md` in the folder runline runs in can be answered. A folder belongs to one project: listed again in another, it is left out there and the page says so, so its agents are not shown twice. With other machines, copy the same `runline.projects.json` into the root of each (its `path` and `stores` read there): what they send then carries the project, and their agents count in its time to finish.

## When the work ends

At the top, the project in view (or all): tasks done of all, `finishes ~18:40` with its P90, agents at work, stuck (no sign for 5 minutes or more) and what waits for you. Below, one row per plan: done, at work, stuck, `~18:40 (P90 21:10)`, the stuck first, then the latest finish; the plan opened says on how many tasks it rests and how sure it is. Measured, never guessed: a finished task lasts from the first sign of the agent asked `Task 2.3 of <change>` to the commit that ticked its box. Tasks that wait for a person (named in their title, or blocked in their lane file) are listed apart and never in the estimate. A thousand draws of the measured durations on the agents at work now give P50 and P90. Under 3 durations: `not enough finished tasks yet`. The whole method: `docs/estimates.md`.

## Run work on your machines

`runline work` runs the open tasks of a project's OpenSpec plans with one coding agent per task, merges each finished task into an integration branch, and takes the merged commit through the project's stages. All of it: `docs/work.md`.

The first run is on this machine, in the checkout of a project, in two commands:

```sh
runline work init
runline work local
```

`runline work init` writes the two files below from what the folder holds, never over a file: when there is no older `runline.hosts.json`, the fleet is this machine alone, the coordinator, 2 agents at once. `runline work local` runs the coordinator and this machine in one process, with no ssh. It says what started, what merged, where each commit is live and what waits for a person and why, and ends with the report once nothing moves without a person. Ctrl-C stops its agents; `runline work local` again starts them over from their last push.

A stage that asks a person to approve waits for them. On one machine you type the approval, `runline work ctl approve --project atlas --stage production --commit <commit>`, then start again as that person, `runline work local --as maya`: maya must be in `people`, and the approval is recorded as said at the keyboard of the coordinator. That vouches for access to this unix user only. On a fleet, a person approves through their own ssh key (`docs/work.md`, "Who asks").

### The two files

Both are YAML, in a folder `.runline/`, read strictly, and hold no secret.

`.runline/work.yaml`, in the repository of a project, says what to build and under which rules. Five lines are enough; the people, the owners of folders, the agents, the rules given to them and what is enforced have defaults.

```yaml
# .runline/work.yaml
version: 1
project: atlas
integration: integ/main        # finished work is merged here
run: [billing, search]         # OpenSpec changes, in this order
tests: { full: npm test }
```

### A fleet

Run the coordinator and each machine as a service of your user, so they start at boot and come back after any end: `runline work service install coordinator -- --project /srv/atlas`, `runline work service install machine -- --coordinator <ssh name>` (systemd on Linux, launchd on macOS; docs/work.md, "A fleet").

`.runline/fleet.yaml`, in the folder runline runs in, says where work may run. It names no project, so one fleet serves many. One machine is the coordinator: it holds the queue, merges and deploys (`runline work coordinator`); every other machine with slots runs `runline work machine` and reaches it over ssh, through a key whose forced command is `runline work sync`. It replaces `runline.hosts.json`, which is still read when there is no `fleet.yaml`, as the old format: the terminal says so, and no work is placed from it. A `fleet.yaml` that is refused does not stop the page: it shows this machine alone, the terminal prints every problem, and the old file is never read in its place. The file holds the addresses of your machines: think before you commit it.

```yaml
# .runline/fleet.yaml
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

`runline work check` reads both files, prints every problem with its file, line and key, or what was read and what would start now, and starts nothing:

```sh
runline work check
```

An unknown key is refused with the nearest known one (`did you mean blockHosts?`), a number without its unit with the units it takes (`2h`, `16GB`, `20%`, `400 USD`), a value with the shape of a known key without printing it (best effort: `docs/work.md` says what it does not catch). `schemas/work.schema.json` and `schemas/fleet.schema.json` let an editor complete and underline while you type.

## States

| State | What it takes |
| --- | --- |
| at work | a sign in the last 5 minutes |
| quiet | no sign for 5 to 60 minutes, and nothing says it ended |
| done | a recorded result that says done, and no work after it |
| partial, blocked | a recorded result that says so |
| ended | a result that does not say if the work is done |
| cut | a recorded stop, or a new try that began after its last sign |
| unknown | anything else. Silence is never called done, nor cut |

`Stopped`, folded below the agents with the timeline (what is open stays in the address, `#open=stopped,timeline`), lists what did not finish. When an agent of the same name in the same run, or of the same task, began later, that is said and the line is folded: the same name does not prove the same work.

A step is done when its run is recorded as completed and all its agents are done. Before that it is "done so far".

## Answer what waits

Each list item of `runline.needs.md` that is not ticked waits for you. Lines below it that begin with `? ` give the answers to pick from:

```
- Deploy the new labels on Friday?
  The scanner refuses three words more.
  ? Yes | No, wait | Later
```

On the page, pick one, or write your own in the field, then press Apply. Runline adds one block to `runline.answers.md`, next to `runline.needs.md`: the id of the item, a hash of its words (`question:`), its title, your answer, the time. An answer belongs to those words: when the item changes, or an item of the same title takes its place, it is no longer answered. The same words written again later are the same question to runline: to ask again, change a word. It never changes `runline.needs.md` nor any other file. The item then says `answered: Yes at 10:04:12`, and can be answered again: the last answer counts, older ones stay in the file. The file is created readable by you only.

Only the page that the terminal's address opened can write, and only that: the cookie, its own origin, a token of the page, a small JSON body, an item that is in the file now, one of its answers or one line of under 2000 characters. `--read-only` turns it off, and the page shows no form. The demo never writes.

## Logs and secrets

Click an agent: what it was asked, what it does now, its result, its files, its interruptions, its activity. Commands and outputs are opened one by one, or all at once, and pass through redaction first: known key formats, headers, cookies, `NAME=value` with a secret name, private keys, passwords in addresses and arguments, long random strings. What touches an env file is not shown, as far as its name is written in the command or in the output.

Redaction is best effort. It knows shapes, not meaning: a secret that looks like an ordinary word stays. So do UUIDs, short hexadecimal strings and some random strings of 20 characters when no name before them says that they are secret, and passwords given by their place alone (`login bob hunter2`). Do not share a screen, a screenshot or `--json` as if nothing were in it.

## Keys

`/` search, `f` follow now, `m` next machine, `1` `2` `3` 30 min, 2 h, all, `+` `-` zoom, arrows move between agents or between marks, `Enter` opens, `Esc` closes. Drag on the timeline to choose a period, Ctrl and wheel to zoom.

## Write an adapter

An adapter turns one tool's files into facts. Only the core gives states. All the fields: `docs/contract.md`.

This one shows the jobs of a `jobs.json` like `[{ "name": "paint", "state": "done", "at": 1800000000000 }]`.

```js
// jobs.js
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const file = (ctx) => join(ctx.root, 'jobs.json');
const opaque = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);

export const jobs = {
  id: 'jobs',
  label: 'Jobs',
  detect: (ctx) => readFile(file(ctx)).then(() => true, () => false),
  async read(ctx) {
    const agents = [];
    const attempts = [];
    let skipped = 0;
    for (const { name, state, at } of JSON.parse(await readFile(file(ctx), 'utf8'))) {
      if (!name || !at) {
        skipped += 1; // what is not understood is counted
        continue;
      }
      const id = `jobs:${opaque(name)}`;
      agents.push({ id, label: name });
      attempts.push({
        id: `${id}.1`, agentId: id, startedAt: at, lastSignAt: at,
        evidence: state === 'done' ? [{ kind: 'result', outcome: 'done', at, proof: 'jobs.json' }] : [],
      });
    }
    return { schema: 1, source: { id: 'jobs', label: 'Jobs', status: 'ok', skipped, readAt: ctx.now() }, agents, attempts };
  },
};
```

Check it with the conformance kit, on folders made for the test:

```js
// jobs.test.js
import test from 'node:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testAdapter } from 'runline/testing';
import { jobs } from './jobs.js';

const top = mkdtempSync(join(tmpdir(), 'jobs-'));
const folder = (name, text) => {
  mkdirSync(join(top, name));
  if (text) writeFileSync(join(top, name, 'jobs.json'), text);
  return join(top, name);
};
testAdapter(test, jobs, {
  root: folder('root', '[{"name":"paint","state":"done","at":1700000000000}]'),
  brokenRoot: folder('broken', '[{"name"'),
  emptyRoot: folder('empty'),
  home: folder('home'),
});
```

Start runline with it. An adapter found in a folder is never loaded by itself: that would run the code of whatever project you look at.

```js
// runline.js
import { adapters } from 'runline/adapters';
import { start } from 'runline/start';
import { jobs } from './jobs.js';

await start({ adapters: [...adapters(), jobs] });
```

## Tests

```sh
npm test                                                  # every test but the end-to-end ones, a few minutes
npm run test:full                                         # all of them, about 10 minutes; GitHub runs it on every push
node --test test/pstack.test.js                           # one file
node --test --experimental-test-coverage "test/**/*.test.js"   # with coverage
```

No dependency: the runner is `node --test`. The tests of the page drive a Chrome when there is one, and are skipped without it. Each adapter passes the conformance kit, the same one an outside adapter uses. The examples of this README are run as written: the adapter above, the work files, the first run.

A few tests check that a time grows with the size of the input, not with its square. On a machine that is busy with other work they can fail once; run their file again alone before you look further.

## Docs

| Page | For |
| --- | --- |
| [docs/contract.md](docs/contract.md) | the schema, the adapter contract, every adapter, the server |
| [docs/work.md](docs/work.md) | `runline work`: the two files, every key, who may approve |
| [docs/work-architecture.md](docs/work-architecture.md) | the shapes, the states and the loop of `runline work` |
| [docs/proof.md](docs/proof.md) | the measure of `runline work`, and how to run it again |
| [docs/estimates.md](docs/estimates.md) | how a finish time and its P90 are drawn |
| [docs/design.md](docs/design.md) | the first design, its goals and non-goals |
| [docs/decisions.md](docs/decisions.md) | each review finding and each choice, with why |
| [docs/ordewell-notes.md](docs/ordewell-notes.md) | Ordewell, read for runline: what was taken from it |
