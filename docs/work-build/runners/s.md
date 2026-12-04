# Part S: one machine, one command; the documents

Goal: `runline work init` then `runline work local` is a first run on one machine with no ssh, and `docs/work.md`, `docs/work-architecture.md` and `docs/contract.md` say what runline-runners built. Tasks 7.1, 7.2, 8.1 and 8.2. Task 8.3 (a real run on two runners) is not yours. Spec: `specs/work-local/spec.md`.

Read first: `docs/work-architecture.md`, section "runline-runners", then `foundation.md` beside this sheet.

## Files you own

- `src/work/local.js` (skeleton, fill it)
- `src/work/init.js`, and `readyFleetYaml` in `src/work/core/init.js` (skeleton)
- in `src/work/cli.js`: drop `group` and `plan` from the `local` command when it is built, and the line of `test/work/cli.test.js` that says it is not built
- `docs/work.md`; `docs/work-architecture.md` after the foundation's section. `docs/contract.md` is Q's (evidence in `status.json`)
- `test/work/local.test.js` (new), `test/work/init.test.js`, `test/work/docs.test.js`; a case in `test/work/e2e.test.js` for 7.1 (append it at the end of the file)

## Functions you fill

| Function | Task |
| --- | --- |
| `runLocal(args, io)`: the coordinator (`coordinatorOf`) and the machine the fleet marks `local` (`createMachine` with a transport that calls `runSync`'s handler in this process, as `test/work/e2e/world.js` does); refuse a fleet whose coordinator is not the local machine, naming it | 7.1 |
| `readyFleetYaml({ name })`, and `init` writes it when no `runline.hosts.json` is found: this machine `local: true`, the coordinator, `account: main`, `main: subscription`, `slots: 2`; init still writes no slots when it converts an older file | 7.2 |
| `docs/work.md`: agents, tags, named checks, fix rounds (default 2), script and research tasks, evidence, `plan`, `local`, with the design's invented project; each example read by `test/work/docs.test.js` | 8.1 |
| `docs/work-architecture.md`: the failed attempt's head, `nextRun`, protocol v2, evidence, as built; `docs/contract.md` is Q's, and 8.2 is ticked when both are | 8.2 |

## What you call of the others

| From | Call | Built |
| --- | --- | --- |
| B (runline-work) | `coordinatorOf`, `createMachine`, `createRunner`, `runSync` | yes |
| foundation | `readFleet` with `accounts` per runner; `describeWork` prints agents, named checks and fix rounds | yes |
| P, Q, R | the lines each writes under "For the integrator" in its sheet, for `docs/work.md` | no: fold them as they land |

## For the integrator

- `docs/work.md` is yours alone in this wave: P, Q and R write their lines in their sheets, not in it.
- The `local` e2e case goes at the end of `test/work/e2e.test.js`, after the foundation's fix loop cases.
- `runline work ctl approve` with no coordinator running waits 30 s before it says the request stays queued (exit 1). The first run's approval is made between two `runline work local`, so a newcomer waits those 30 s. ctl could read the coordinator's lock and say at once that the request waits for the next start; that is D's file, not changed here.
- `runCoordinator` and `runLocal` share the start (lock, state, wake socket, halt then idle). Folding them into one function of `coordinator.js` would remove the copy; `coordinator.js` is not in this sheet, so `local.js` repeats those lines.
- P, Q and R wrote no documentation lines in their sheets by this head. `docs/work.md` says script and research tasks, evidence and `plan` from the design, each marked "it comes with group N": drop those words, and correct what differs, as each lands.
- `docs/work-architecture.md` has "One process: `runline work local`". 8.2 stays open: `docs/contract.md` (evidence in `status.json`) is Q's.

## Choices

- **The machine's folder** is `localFolder(root)`, in the system's temporary folder, named by a hash of the root, unless the fleet gives the local machine a `root`. The merge checks already run outside the coordinator's folder for the same reason; a folder inside the checkout would also put nested clones where a project's test glob may find them.
- **The integration branch is made** on the remote from its default branch when a project has none: a fresh clone has only `main`, and without the branch nothing is ordered. It is said in one line. A remote that refuses the push is said, and the coordinator then says the branch is missing.
- **When it ends.** When nothing moves without a person, seen at two ticks with every merge and stage command ended between and nothing changed: no live attempt, no merge or stage phase under way, no item ready, running or queued for a merge. A stage waiting for approval and a task waiting for a person count as still. It ends with what waits, where each head is live, and the report. A usage pause or a saturated machine keeps it running: those resolve without a person.
- **A stop** requeues each running attempt with `drain`, sends one last report without waiting for an answer, and ticks once, so the state holds the requeue and `ctl status` is right while nothing runs. The next start runs a new attempt from the last push.
- **The narration** comes from the state after each tick (attempts, merges, stage runs), not from inside the loop's parts: no part changed. Only a review or fix shows no attempt number; a work attempt after the first does.
- **The first sync's refusal** ("the coordinator has not read this machine yet") is not printed: in one process the next tick reads it.
- **The ready fleet** writes `accounts.main` and the machine's `account` and `slots` for real, and keeps `spare`, `limits` and `only` as comments. A converted `runline.hosts.json` still gives machines with no slots.
- **The README** had no section "Run work on your machines": "The two work files" became it, with the first run, then "The two files", then "A fleet". The `sh` blocks of that section and of docs/work.md "First run" hold commands only; `test/work/docs.test.js` runs each as written, in order, in the e2e world's atlas checkout, `<commit>` filled with the integration head, and checks that every line the docs show of `runline work local` is one it printed, shas and folders aside.
- **The newcomer's test on the demo** (`test/work/newcomer.test.js`) runs only with `RUNLINE_DEMO=<demo checkout>`: it takes minutes, starts the demo's three services on free ports, and the demo is outside this repository. `npm test` skips it and says why.
- **The approval in the first run** goes through the forced command by hand (`SSH_ORIGINAL_COMMAND=... runline work ctl --as maya`). A session never approves (`core/release.js`), and on one machine the person is the coordinator's user anyway, as "Who asks" already says.

## Ticked here

| Task | Test |
| --- | --- |
| 7.1 | `e2e.test.js` "7.1: ..." (three): merges, stages and a restart after maya approves with no `ssh` on the PATH; another coordinator refused; Ctrl-C then a restart. `local.test.js` (refusals, help) |
| 7.2 | `init.test.js` "7.2: ..." and "an empty folder ..."; the first test still holds that a converted file gives no slots |
| 8.1 | `docs.test.js`: every yaml example read; "the first run ..." runs the commands as written; "the tags of docs/work.md ..." |

## The newcomer's path on the demo, timed

`RUNLINE_DEMO=../runline-demo node --test test/work/newcomer.test.js`, on this Mac (shared with the other builders' runs), demo at 9c097ed, `SCRIPTED_MS=300 SLOW=0`:

| Step | Time |
| --- | --- |
| `runline work local`, first run: 29 tasks merged, dev and staging on the head, production waiting for maya | 426 s |
| maya's approval through her forced command, no coordinator running (ctl waits 30 s, then says queued) | 30 s |
| `runline work local` again: production deployed and checked | 6 s |
| the whole test | 467 s |

The same first run by hand, with less else on the machine, took about 5 minutes; its report: 29 tasks merged in 3.5 min, the largest limiter the order of the plans (63 % of ready to merged), then "no machine could take it" (15 %), which is the load the machine measured. The last minute is staging's 60 s soak of the final head. A first run that failed on the way left the demo's services up, because each stage runs in a checkout of its own and the test looked for them in the wrong folder; the test now gives `ENVS_DIR` and stops them by `deploy/stop.sh all`.

## `npm test`, whole

| Head | Tests | Pass | Fail | Skipped |
| --- | --- | --- | --- | --- |
| 6636294 + the newcomer test's fix | 1617 | 1616 | 0 | 1 (the newcomer's test, without `RUNLINE_DEMO`) |

## Unverified

- A real agent: every run here is scripted.
- A remote machine syncing over ssh to a `runline work local` coordinator: the protocol allows it, no test runs it.
- Linux; the machine folder in a temporary folder that the system cleans between two runs (the next start then finds no record and the coordinator requeues what it lost).
