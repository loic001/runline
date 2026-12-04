# Tasks

Every code task starts with a failing test. Machines and agents are fakes until group 7.

## 1. Config and the witness boundary

- [x] 1.1 Create `src/work/` with `core/` and a `runline work` route in `bin/runline.js` that prints its subcommands, and verify `runline work --help` lists coordinator, machine, sync, ctl
- [x] 1.2 Add a test that fails when `src/server` or `src/web` import anything from `src/work` but `src/work/core`, and verify it fails on a planted import and passes without it
- [x] 1.3 Write the small YAML reader (maps, lists, scalars, comments, one-line maps and lists), test first, and verify anchors, tags, multi-line scalars and a second document are refused with their line
- [x] 1.3b Read `.runline/work.yaml` (version, project, integration, run, people, tests, owners, numbered, agents, guard), test first with fixtures, and verify the five-line file is accepted with its defaults named, and an unknown key, a bare number and a secret-shaped value are each refused with file, line, key and nearest key, all problems at once
- [x] 1.4 Read `.runline/fleet.yaml` (version, coordinator, accounts, machines with ssh or local, root, account, slots, limits, only) in `src/hosts/config.js`, test first, and verify a machine without slots is shown and given no work, a project name in it is refused, and `runline.hosts.json` alone still reads as today with the notice
  - Note: the old format is said on the terminal and by `runline work check`; the page does not say it yet (group 6). "Given no work" is the `work: false` the reader gives such a machine: nothing places work before group 3. Since the review, a refused `fleet.yaml` leaves the page with this machine alone instead of stopping it.
- [x] 1.4b Write `runline work check` and `runline work init`, test first, and verify check prints every problem of both files and starts nothing, and init writes commented files from a fixture folder, converts an old machines file and never overwrites
  - Note: check also prints what would start now and on which machine, and why each other open task waits (`test/work/check.test.js`, "with the tasks of the folder"). It reads the tasks.md of the folder, and places by slots alone: nothing runs, so no load or memory is read.
- [ ] 1.4c Ship `schemas/work.schema.json` and `schemas/fleet.schema.json`, and verify every fixture gets the same verdict from the reader and the schema
  - Open: both schemas are in `schemas/` and tested (`test/work/schemas.test.js`). Not every fixture gets the same verdict: the `only-*` ones are refused by the reader alone, for rules between two places of a file (a change listed once, waits, one owner a folder, coordinator, account, one local machine), for the order of keys (`version` first), and for a whole number written with a decimal point, none of which a JSON Schema can say (`docs/decisions.md`). To decide: accept that named difference, or take those rules out of the reader.
- [x] 1.5 Document both files in `docs/work.md` with an invented project, and verify the README example is parsed by a test

## 2. Queue

- [x] 2.1 Build items from the listed changes' `tasks.md` on the integration branch, test first with a fixture store, and verify one item per open task and none for ticked, archived or unlisted ones
- [x] 2.2 Leave out tasks that wait for a person (heading "(a person)", a person of `people` who acts, a project block), reusing the estimate's reader where it fits, test first, and verify each case is listed apart with its reason and comes back once answered
- [x] 2.3 Order items (task before, independent groups, cross-change deps), test first, and verify 2.3 waits for 2.2, two independent groups run together, and B 4.2 waits for A 2.4
- [x] 2.4 Apply folder ownership, test first, and verify two items owning `packages/db` never run together and a change with an unowned group is refused with the group named
- [x] 2.5 Reserve numbered resources, test first, and verify two items get 0015 and 0016 over a branch holding 0014 and a released 0015 is not reused while 0016 is reserved

## 3. Coordinator, machines and placement

- [x] 3.1 Store run state in `node:sqlite` behind one module (items, attempts, leases, reservations, usage, log), test first, and verify a deleted state file is rebuilt from a fixture store and machine reports
- [x] 3.2 Hold the coordinator lock, test first, and verify a second coordinator exits naming the holder
- [x] 3.3 Write `runline work sync` (one JSON line in: health and attempts; one out: orders) and the machine agent loop, test first with a fake ssh, and verify the `authorized_keys` line from `docs/work.md` lets only sync run
  - Note: `test/work/sync.test.js` reads the line from `docs/work.md`; `test/work/e2e.test.js` runs every exchange of two machines through the forced command, and `runline work machine` through a fake `ssh` that runs only it.
- [x] 3.4 Move `headroom` to `src/work/core` with slots, measured load and memory per attempt and usage room, used by both the page's next machine and placement, test first, and verify the roomiest machine wins, a saturated one takes nothing, and the page and coordinator pick the same machine on the same input
  - Note: `src/core/machines.js` reads placement's limits, headroom and order; "the page and the coordinator pick the same machine on the same input" runs in `test/work/placement.test.js`, and the page's tests pass in the browser.
- [x] 3.5 Drain on the memory floor and on a person's drain, test first, and verify the youngest attempt stops and requeues without a failure
- [x] 3.6 Add leases and attempt branches `run/<change>/<task>/a<n>`, test first, and verify a machine silent 3 minutes has its item resumed elsewhere from the last pushed commit and the old attempt is told to stop

## 4. Attempts and usage

- [ ] 4.1 Run `claude -p --output-format stream-json` on one small task and record the usage, account, limit and reset fields, and verify they are named in `docs/work.md` with a redacted sample
- [x] 4.2 Write the attempt runner (worktree, instructions file, input closed, time limit, stream log, removeEnv applied), test first with a fake claude, and verify a fake agent reading stdin gets nothing and its environment holds no removed name
- [x] 4.3 Count done only with a commit, the task ticked, owned tests run in the attempt and the project's checks passed, test first, and verify a commit without the tick is a failure (the skipped-task bug of 2026-12-02)
- [x] 4.4 Add the review agent and one fix attempt, test first with fakes, and verify a finding leads to a fix and a second review
- [x] 4.5 Stop an item after three failures with branches and logs kept, test first, and verify it is shown stopped with its reason and not restarted until retried
- [ ] 4.6 Block the project's hosts in the lane container and in the test setup, test first, and verify a test calling a blocked host fails with no request leaving
- [x] 4.7 Ship attempt logs to the coordinator, kept 30 days, test first, and verify a log of a gone machine is read by item and attempt after redaction
- [ ] 4.8 Track usage per account and machine for day, week and month, test first, and verify the sums match the sample of 4.1
  - Open: per account and machine for day, week and month is built and tested (`test/work/usage.test.js`); the sums cannot be checked against the sample of 4.1 until 4.1 runs a real agent.
- [x] 4.9 Pace (80 percent half slots, 90 percent no start, limit pause until reset with requeue, API cap), test first with fake limit messages, and verify each case and that a requeue counts no failure
  - Note: `pace` and the requeue of an attempt that hits a limit are tested here (`test/work/usage.test.js`, `test/work/attempt.test.js`); stopping the other attempts of a paused account is B's placement.
- [x] 4.10 Drain a machine reporting an account other than its declared one, test first, and verify no account is changed and the status says why
  - Note: the coordinator drains with C's `wrongAccounts`, and `runline work ctl status` says why (`test/work/seams.test.js`). `status.json` (6.1) is not built, so the page does not say it yet.

## 5. Merge and control

- [x] 5.1 Write the per-project merger (dependency order, full suite, review, push, undo on red), test first with a fixture repository, and verify a red merge is undone, nothing pushed, and the item gets a failed attempt
- [x] 5.2 Refuse at merge an expired attempt, a used number, a secret, a protected file and a push of main, dev or the integration branch, test first, and verify each case
- [x] 5.3 Write `runline work ctl` (status, items, pause, resume, drain, retry, hold, log) applied in order and logged with caller for 90 days, test first, and verify two simultaneous sessions each see the other's result
- [x] 5.4 Refuse ctl requests the project's rules forbid, test first, and verify a deploy item retry is refused and logged
  - Note: the rules are `guard.forbid` of work.yaml (`retry` or `hold`, alone or with words of a task title), read and in the schema; through the real coordinator and ctl, a retry a project's file forbids is refused and in `ctl log`, and one it does not name goes through (`test/work/e2e.test.js`). A verb aimed at a stage is refused (settled point 4).
- [ ] 5.5 Run the coordinator as its own system user with the state file in mode 600, and verify a session's direct write is refused

## 5b. Release cycle

- [x] 5b.1 Read the `release` section of `.runline/work.yaml` (stages in order, from, deploy or branch, check, soak, approve, rollback, runner), test first, and verify a stage without a check, an unknown approver and a cycle are refused with their line, and the schema agrees
  - Note: the release machine is fleet.yaml's `release:` (Open points settled 3), read with the machines of the file and in `schemas/fleet.schema.json` (`test/hosts-fleet-yaml.test.js`, `test/work/schemas.test.js`). A release machine other than the coordinator is refused by `runline work check` and at start (`test/work/check.test.js`, `test/work/coordinator.test.js`).
- [x] 5b.2 Write the pure release decisions (what each stage may take next, promotion only of a passed commit, newest wins in the first stage, stop and resume of a stage), test first, and verify the scenarios of work-release on snapshots
- [x] 5b.3 Write the stage runner on the release machine (deploy, check, soak, way back, one at a time per stage, environment kept from attempts), test first with fake commands, and verify a failed check goes back and stops promotions, and a failed way back marks the stage broken
- [x] 5b.4 Add approvals to `runline work ctl` (approve, refuse, by a named person, for one commit), test first, and verify an agent's request, an unnamed person and another commit are refused and logged
  - Note: through the real ctl and coordinator, sam, an attempt and another commit are refused and each is in `ctl log` with its caller (`test/work/e2e.test.js`).
- [x] 5b.5 Move the stage branches forward only and keep the release record, test first with a fixture repository, and verify "where is my task" names the furthest stage and a stage branch never moves back except by the recorded way back
- [x] 5b.6 Let the project replace the agent command (`agents.command`), test first, and verify a scripted agent runs through the same runner, limits and checks as the real one
  - Note: `agents.command` is read from work.yaml and carried by the spec; every agent of `test/work/e2e.test.js` is the project's scripted command, through the runner, the time limit and the checks.

## 6. The page

- [x] 6.1 Write `status.json` every 15 s with a schema version, test first, and verify its fields against `docs/contract.md`
  - Note: `test/work/status.test.js`: the value, its fields against the table of docs/contract.md both ways, the 15 s rhythm, the rename, and the real coordinator writing it beside its state.
- [x] 6.2 Add the `work` adapter and its conformance test, and verify a stale file makes the page say the coordinator is not answering
  - Note: `test/work-adapter.test.js`: the conformance kit (13 rules), a fresh status, a stale one (60 s, edges included), a missing one with fleet.yaml, a refused one, an entry the schema refuses. `src/adapters/work.js`; `source.work` and `agents[].machine` in `src/core/schema.js`, documented in `docs/contract.md`.
  - Note: the page says it (6.3): `test/web/work.test.js`, "a status older than 60 seconds says the coordinator is not answering", and the step of `test/web/page.test.js` run in Chrome.
- [x] 6.3 Show slots, items, leases and pacing per machine, item and attempt per agent, and "limited by usage" by the estimate, in the demo with an invented fleet, test first in the page tests, and verify no control to start, stop or move work appears
  - Note: `test/web/work.test.js` (the model, the machine rows and drawer, the items and merges, the agents' item and attempt, limited by usage, a silent coordinator, no control) and the Chrome step "the work of a fleet" in `test/web/page.test.js`. Per plan, "limited by usage" is said once under the one estimate of the page (`Finishes`), not in each plan row.
- [x] 6.4 Add a fake fleet to `runline --demo` and refresh `docs/demo.png`, and verify the demo test passes and no real name appears
  - Note: `test/demo.test.js` (machines alpha, beta, laptop, the work of project harbour, maya, the contract kit, no real name in the files or in what the demo says). `docs/demo.png` is made again with the harness of `test/web/chrome.js` (`page.shot()`) on `runline --demo`, 1440 x 1000: no script of the repository made it, the old image showed a page of before the summary and the machines.

## 6b. Proof on a demo project

- [ ] 6b.1 Build the demo repository (three plans, about thirty small tasks with order, owners and a numbered resource, tests that take time, three environments as local services with deploy, check and rollback scripts, a scripted agent with prepared work), and verify `runline work check` passes on it and no real name appears
- [x] 6b.2 Write `runline work report` (tasks per hour, ready to merged, merged to each stage, idle slot time, failed attempts, usage, and time waited by cause), test first on a recorded run, and verify the waits add up to the run
  - Note: `test/work/proof.test.js`: every cause worked out by hand on a small record, the waits of each item adding up to its time from ready to merged, a window, `--compare` saying two runs of one setting more than a tenth apart are not repeatable, and the run recorded from the end-to-end world (`test/fixtures/work-run/record.js`, `run.json`). The coordinator now records why a ready item was not started (`whyNotStarted` of placement), the slots of the fleet (meta `fleet`) and when a merge started.
- [x] 6b.3 Run the scripted proof on one machine with one slot, then on the fleet, twice each from the same commit, and verify the report of each and that two same runs agree within a tenth
  - Integration 2: run on one Mac with `tools/run-local.sh` (fake ssh, scripted agent 20 s a task, SLOW=1200), both settings twice, interleaved: one slot 74.4 and 78.5 tasks an hour (agree within a tenth), two machines of two slots 140.9 and 155.3 (10.2% apart, a placement race on service-surface 3.2; `docs/work-build/integration2.md`). Every report adds up. Not yet on two real machines.
  - Note: integration 3, one Mac, `tools/measure-ab.sh` (fake ssh, scripted agent 20 s a task, SLOW=1200), interleaved: one slot 121.2 and 121.1 tasks an hour, two machines of two slots 204.9 and 204.7: each pair agrees within a tenth (0.1 %). Every report adds up. `docs/proof.md`.
- [x] 6b.4 Run the faults (machine stopped mid task, red merge, failed staging check, production approval and way back), and verify each outcome against work-release and work-placement
  - Note: through `tools/run-local.sh` and `tools/faults/` on one Mac, plus a suite that reads DEPLOY_TOKEN and pushes env/production (it got nothing, the merge was refused and the coordinator raised the alarm). Each outcome is in `docs/proof.md`.
- [ ] 6b.5 Run a small set with the real agent on the fleet, and verify the tasks merged pass the demo's tests and usage is reported per account
- [ ] 6b.6 Write the result in `docs/proof.md` with what limited each number, and verify a second person can rerun it from the document
  - Open: the scripted half is written (integration 3); nobody else has rerun it, and 6b.5 is not in it.

## 7. Moving atlas over

- [ ] 7.1 Write atlas's `.runline/work.yaml` and the fleet's `.runline/fleet.yaml` with `runline work init` then by hand, verify `runline work check` passes on both, and for work.yaml: write it (changes and order from its loop, people, owners, numbered migrations, tests, rules with its five hard rules, `STRIPE_*`, `CF_API_TOKEN`, `CF_PROD_API_TOKEN` removed, Stripe hosts blocked, protected files) on a branch there, and verify `runline work ctl items` lists its open tasks with none waiting for a person among them
- [ ] 7.2 Set up forge as coordinator and forge and forge-2 as machines (accounts: Loïc's subscription on forge, nico's on forge-2, each logged in there), and verify sync works from both and a second account is refused
- [ ] 7.3 Shadow run for half a day beside the tmux lanes, placements printed only, and verify no item placed twice, none waiting for a person placed, placements match free folders
- [ ] 7.4 Stop the tmux lanes at a quiet point and run the coordinator alone, and verify a day's tasks per hour against the 23 an hour of 2026-12-02 and no task skipped
- [ ] 7.5 Add the Mac with 3 slots on power and awake, and verify a Mac attempt merges and a Mac put to sleep has its item resumed on another machine
- [ ] 7.6 Retire `run-lane.sh`, `lanes.json` and `OPS.md` writes on forge, and verify nothing writes them for a day

## 8. Publishing

- [ ] 8.1 Run the release check (no real project, host, account or person in the repository), and verify it fails on a planted forge address and passes after its removal
- [ ] 8.2 Write the README section "Run work on your machines" with the invented fleet, and verify each command in it runs as written in the test suite

## Workflow follow-up

- Mark `agent-orchestrator` (store atlas) superseded by this change once 7.4 passes.
- Later change: send only an agent's tests to the machine with the most room.
- Later change: start work from CI after a deploy to dev on GitLab team-plans.
