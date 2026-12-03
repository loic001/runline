# Proposal

## Why

Agents now run on several machines: a Mac and a 32-thread server today, a small 4-thread server tonight, more tomorrow. Today a person, or a session acting for them, decides by hand what runs where, edits lane lists, gives migration numbers, and finds a Claude usage limit only when it stops everything. On 2026-12-02 one machine stood at load 87 while another sat idle, a runner bug skipped tasks unseen, and two sessions acted on the same server. Loïc asked for a multi-machine orchestrator, built into runline like the rest, elegant, and reusable by others once runline is public.

runline already sees every machine, its load, its agents and where the next task should go. It does not act. This change adds the part that acts, `runline work`, while the page stays a witness that only reads.

## What Changes

- New command `runline work`, the only part of runline that starts, stops or moves work. The page and `runline --json` keep their promise: they never start, stop or write anything but answers.
- A queue read from OpenSpec, never a second task list: one item per open task of the changes a project lists to run. Tasks that wait for a person are left out and listed apart. Inside a change, a task waits for the one before unless the project says groups are independent. Two items that own the same folders never run at once.
- One coordinator per fleet, on the machine the person chooses. It holds a lock, the run state and the leases. Machines pull work from it over the ssh access they already have; no port is opened anywhere.
- Placement by headroom: free slots, load, memory and the room left on the machine's Claude account. A machine above its limits takes nothing and drains. A machine silent for 3 minutes loses its items, which resume elsewhere from their last pushed commit.
- Each item runs as a fresh agent with its input closed, on its own branch, under a time limit. It counts as done only with a commit, its task ticked, its tests run in that attempt and the project's checks passed. A review agent and one fix follow. Three failures stop the item and show why.
- Claude usage as a resource: one account per machine, declared in the machines file. Work slows before a limit and pauses at it until the reset. Accounts are never switched or pooled, and a second account on a machine is refused.
- One merge at a time per project into its integration branch, with the full suite and a review, pushed only when both pass.
- Everything specific to a project lives in that project's repository, in `.runline/work.yaml` and the files it names: the changes to run and their order, the people, folder owners, numbered resources such as migrations, test commands, the rules given to every agent, environment names to remove and hosts to block. runline ships the engine only, with no project's data.
- Two config files, each with one job, in `.runline/`: `work.yaml` in the project (what to build, under which rules) and `fleet.yaml` where runline runs (machines, slots, limits, accounts as labels). Strict reading with helpful errors, `runline work check` and `init`, schemas for editors, never a secret as a value. `fleet.yaml` replaces `runline.hosts.json`, still read as the old format. The page shows slots, items, leases, pacing and what `runline work` did, from the coordinator's status file, read like any other source.
- Control from any session or the phone through one command, `runline work ctl` (status, items, pause, resume, drain, retry, hold, log), applied in order and logged with who asked.

## Capabilities

### New Capabilities
- `work-queue`: items from OpenSpec, what waits for a person, order and dependencies, folder ownership, numbered resources
- `work-placement`: the coordinator, machines pulling work, headroom, drain, leases and lost machines
- `work-attempts`: how one item runs on a machine, what counts as done, review, fix, failures, logs and the rules it carries
- `work-usage`: Claude usage per account and machine, pacing before a limit, and the account rules
- `work-merge`: merging finished items one at a time per project with the full suite, a review and the push
- `work-control`: the `ctl` command, its order and log, and what the page shows of the work
- `project-work-config`: `.runline/work.yaml` and `.runline/fleet.yaml`, how they are read, checked, started and refused

- `work-release`: stages of a release declared by the project, one commit promoted with checks, approval and a way back
- `work-proof`: a demo project and a report that show, with explained numbers, what several machines gain

### Modified Capabilities

None: runline has no specs yet. The page's read-only promise is kept and restated in `work-control`.

## Impact

- New code: `src/work/` (pure core for queue, placement, pacing; coordinator, machine agent, attempt runner, merge queue, ctl), `bin/runline.js` routes `work`, tests under `test/work/`, a fake fleet in the demo. Node 24 for `runline work` (built-in SQLite); the page keeps Node 22.
- `src/hosts/config.js` reads `.runline/fleet.yaml` (and the old `runline.hosts.json`); `schemas/` holds the two schemas. The page reads the coordinator's `status.json`.
- README section "Run work on your machines", `docs/work.md`, entries in `docs/decisions.md`.
- Projects that use it add `.runline/work.yaml`. For atlas this replaces `forge-lanes/run-lane.sh`, `lanes.json` and the shared `OPS.md` after a shadow run, and supersedes its plan `agent-orchestrator` (store atlas), whose decisions this change carries over.
- Each machine keeps its own Claude login or API key, set up by a person. Nothing here copies or moves credentials.
- Out of scope: sending only the tests of an agent to another machine (later change), starting work from CI after a deploy, renting or stopping machines, Kubernetes, team use beyond the person and the people they name.
