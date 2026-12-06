# The shape of `runline work`

This page is for the five builders of `runline work` (parts A to E) and for the person who merges their branches. It fixes the data shapes, the state machines, the module owners, the sync protocol and the tables, so the parts fit at the first merge. The plan is `openspec/changes/runline-work/`. What each part builds, owns and calls is in `docs/work-build/<letter>.md`.

The code holds the truth. The shapes are JSDoc typedefs in `src/work/core/types.js`. The sync protocol is `src/work/core/protocol.js`, and it is built. Each seam has a contract test in `test/work/contracts/`. A contract runs against a fake in `test/work/fakes/` today, and against the real part as soon as that part stops throwing `not built: <task>`.

## Data shapes

Every shape below is a typedef in `src/work/core/types.js`. A shape with several cases is a tagged union, with `kind` for what a thing is and `state` for where it is in its life. `life` is the field that holds the `state` union of a stored row, so a row cannot say `done` without a `head`.

| Shape | What it is | Stored | Written by |
| --- | --- | --- | --- |
| `Task` | one line of a change's `tasks.md`, with its group and heading | no, read from git at each tick | A |
| `Item` | one open task of a listed change: id, folders, numbered resources, rank, `wait` | no, derived at each tick | A |
| `ItemWait` | why an item is not ready: `order`, `depends`, `owner` | no | A |
| `PersonWait`, `RefusedChange` | a task left out for a person, a change none of whose items is placed | no | A |
| `Reservation` | a number of a numbered resource held for an item: `held`, `released`, `merged` | `reservations` | A decides, B writes |
| `Attempt` | one run of one agent for one item on one machine; `kind` `work`, `review` or `fix`; `life` | `attempts` | B, D (see the machine below) |
| `Lease` | the right of a live attempt to go on, derived from its machine's last sync | no, derived | B |
| `AttemptSpec` | everything a machine needs to start an attempt, so it reads no project config | inside `orders` | C builds, B sends |
| `Report` | one line from a machine: metrics, `away`, attempt reports, usage, log chunks | `inbox` as received | machine (B), runner (C) |
| `Orders` | one line to a machine: the whole set it must run, stops with their reason, acks, drain | `orders`, the last per machine | B |
| `MachineRow` | what the coordinator keeps of a machine: last sync, metrics, account seen, drain, measured cost of an attempt | `machines` | B |
| `UsageSample` | what an attempt's stream said of tokens, cost, window and limit; a limit comes only from `rate_limit_event`, and `pace` holds it 8 days at most (`MAX_PAUSE_MS`) and not before a person's `unpause` | `usage` | C reads, B stores |
| `Pace` | the room of an account: `free`, `half`, `none`, `paused`, `unread` | no, derived | C |
| `Placement` | a decision of one tick: `start`, `stop` (a drain is written on the machine row) | no | B |
| `Merge` | one merge of one item: `merging`, `merged`, `red`, `refused`. With `merge.batch` above 1, several rows are `merging` at once, one job holds them | `merges` | D |
| `Control` | the last word of a person on an item: `hold`, `stop`, `clear` | `controls` | D, through ctl |
| `Request` | one `ctl` call, its caller and its `life`: `pending`, `applied`, `refused` | `requests` | ctl appends, the coordinator applies |
| `Stage` | one stage of `release.stages` as the work file reader gives it | no, read from `work.yaml` | E |
| `StageRun` | one deployment of one commit to one stage, and its `life` | `stageRuns` | E |
| `Approval` | a named person's approval or refusal of one commit for one stage | `approvals` | D writes the effect E's verb decides |
| `WorkStatus` | the value of `status.json` | file, by rename | 6.1 (see below) |

### Ids, the clock and randomness

Ids come from the domain. Nothing draws them.

| Id | Form | Built by |
| --- | --- | --- |
| item | `atlas/billing/2.2` | `itemId(project, change, task)` |
| attempt | `atlas/billing/2.2/a3` | `attemptId(item, n)`, `n` counts every attempt of the item, reviews included |
| attempt branch | `run/billing/2.2/a3` | `attemptBranch(attempt)`, for `work` and `fix` only |
| stage branch | `env/staging` | `stageBranch(stage)` |
| request, event, usage, log | `seq` from 1 | the append tables of the state |

The pure code never reads the clock. It takes `now`, in milliseconds. Shells take a `Clock` (`{ now, sleep }`): the real one is `src/work/clock.js`, and the tests use `test/work/fakes/clock.js`. No part needs randomness. A builder who wants jitter on the sync interval takes a `random` function in its deps.

## The life of an item

An item is never stored. At each tick the coordinator derives the state of every item from `tasks.md`, the attempts, the merges and the controls. It appends an `events` row when the derived state of an item changes. `status.json` and `runline work report` read those rows.

| State | Holds when | Derived by |
| --- | --- | --- |
| `waiting` with a cause | `ItemWait` is set: `order`, `depends` or `owner` | A, `buildQueue` |
| `ready` with why it was not started | `wait` is null and `nextRun` asks for a run; the cause is `whyNotStarted` of placement (`slots`, `machine`, `usage`, `owner`), or `person` when its project is paused | A, C and B |
| `running` with a kind | an attempt of the item is `ordered` or `running` | C, `nextRun` |
| `merge-queued` | the last review is clean | C, `nextRun` gives `merge` |
| `merging` | its merge is `merging`, alone or in a batch | D |
| `merged` | its merge is `merged`, until the tick shows on the integration branch | D |
| `held` | its last control is `hold` | D, through ctl |
| `stopped` with a reason | `attempts` failures since the last retry, or a merge refusal that needs a person: the refused attempt is failed, so after `ctl retry` a new work attempt follows | C, `nextRun`, and D |
| gone | its task is ticked on the integration branch | A |

Tasks that wait for a person never become items. They are listed apart as `PersonWait`. A refused change gives a `RefusedChange` and no item. A change with an open group that `owners` does not name is not refused: it runs as one line and gives a `WarnedChange`. A task for a person is out of its line: the tasks after it do not wait for it.

### What follows an attempt

`nextRun` (C, `src/work/core/attempts.js`) is the one place that decides what an item needs next. It reads only the attempts of the item and its last control.

1. No attempt yet, or the last one requeued: a `work` attempt.
2. A `work` or `fix` attempt `done`: a `review` attempt of its head.
3. A first `review` with findings: one `fix` attempt from the reviewed head, then a second `review`.
4. A second review with findings: a failure, `findings-after-fix`.
5. A clean review: `merge`.
6. As many failures as `agents.attempts` since the last retry: `stopped`. A requeue counts no failure. An end that does not fit the kind (a `work` or `fix` reported `reviewed`, a `review` reported `done`) counts one, `wrong-end`.

### The life of an attempt

`ATTEMPT_MOVES` in `types.js` lists every allowed move and the part that makes it. Any other move is a bug.

| From | To | Event | Part |
| --- | --- | --- | --- |
| `ordered` | `running` | the machine reports that the attempt started | B, sync |
| `ordered` | `requeued` | the machine was lost or drained before it started, or `UNACKNOWLEDGED_SYNCS` (3) of its reports did not name it: it refused its orders or never took them | B, placement |
| `running` | `done` | the machine reports that the proof held, for `work` and `fix` | B, sync |
| `running` | `reviewed` | the machine reports the end of a review, with its findings | B, sync |
| `running` | `failed` | the machine reports a failure with its `FailReason` | B, sync |
| `running` | `requeued` | lease lost, drain, usage pause, or a person | B, placement |
| `done` | `failed` | the suite or the merge review is red after the merge, or the merge is refused (`refused-merge`, with the rules) | D, merge |

`requeued` and `failed` are final. A machine that comes back after its lease expired is told to stop the attempt, and its branch is never merged, because only a `done` attempt that is the newest of its item can merge.

## The life of a stage run

`STAGE_MOVES` in `types.js` lists the moves. E makes all of them, in `src/work/release.js`.

| From | To | Event |
| --- | --- | --- |
| (new) | `awaiting-approval` | the stage names approvers |
| (new) | `deploying` | the stage names none |
| `awaiting-approval` | `awaiting-approval` | the stage before passed a newer commit: the run offers it (not a move of `STAGE_MOVES`, the run's commit changes) |
| `awaiting-approval` | `deploying` | a named person approves the offered commit, or an older one the stage before passed after what is live, which is deployed |
| `awaiting-approval` | `failed` | a named person refuses the offered commit |
| `deploying` | `checking` | the deploy command ended 0, or the branch moved |
| `deploying` | `failed` | the deploy command failed |
| `checking` | `soaking` or `passed` | the check passed, with or without a soak time |
| `checking` | `failed` | the check failed |
| `soaking` | `passed` or `failed` | the soak time passed with every check green, or a check failed |
| `failed` | `rolling-back` | toward the last passed commit |
| `failed` | `broken` | nothing passed the stage before: no way back is run |
| `rolling-back` | `rolled-back` or `broken` | the way back and its check passed, or the way back failed |
| (new) | `deploying`, as a repair | a person repairs a broken stage with `ctl repair`: the run holds `repair: { by }` and may move `env/<stage>` back under a lease on its head |

A move above follows only what the project's commands did. A phase that could not run (git or the remote failed, a command could not be started) is no move: the run keeps its phase, holds `retry: { why, tries, next, deployed }`, and the runner starts the phase again at `next`, 5 seconds after the first try and twice as long each time up to 5 minutes. `stageStatus` gives its `waiting` reason.

A stage is derived from its runs by `stageStatus`: `open`, `busy`, `stopped` after a failure until a later commit passes, `broken` until a person repairs it. `repair` (E, in `RELEASE_VERBS`) is allowed to the stage's approvers, else to the project's `people`, else to the fleet's `owner`; it writes an `Approval` with the verdict `repair`.

## Modules

`src/work/core` is pure. It imports only itself: no file, no process, no clock, no randomness. The page may import it and nothing else of `src/work` (`test/work/boundary.test.js`). The other files of `src/work` are shells: they read, spawn and write, and call the pure files for every decision.

| File | Owns | Part |
| --- | --- | --- |
| `core/types.js` | the shapes, ids, allowed moves, the table list | shared, built |
| `core/protocol.js` | parsing and writing the sync lines | shared, built |
| `core/queue.js` | items from `tasks.md`, person waits, order, folder overlap | A |
| `core/numbers.js` | numbered resources and their reservations | A |
| `project.js` | reading a project's `work.yaml`, `tasks.md` and numbered folders from git | A |
| `core/placement.js` | headroom, leases, which run goes where, drains | B |
| `state.js` | `node:sqlite` behind the `State` interface, the rebuild | B |
| `lock.js` | the coordinator lock | B |
| `coordinator.js` | the loop that reads, asks the pure parts, writes | B |
| `sync.js` | the forced command: one report in, one orders line out | B |
| `machine.js` | the machine agent loop | B |
| `core/attempts.js` | instructions, the attempt's environment, the done verdict, `nextRun`, `specOf` | C |
| `core/usage.js` | the stream's usage fields, totals, pace, wrong accounts | C |
| `attempt.js` | the runner on a machine: worktree, agent, time limit, tests, checks, push | C |
| `logs.js` | attempt logs on the coordinator: store, read, prune | C |
| `core/merge-order.js` | which finished item merges next, merge refusals | D |
| `merge.js` | the merger worker of one project | D |
| `core/ctl-rules.js` | the table of ctl verbs, parsing a request, the shared refusals | D |
| `ctl.js` | `runline work ctl`: submit, wait, print; applying requests in the loop | D |
| `core/release.js` | what each stage does next, stage status, where an item is live, `approve` and `refuse` | E |
| `release.js` | the stage runner worker of one project, stage branches | E |
| `core/work-file.js`, `schemas/work.schema.json` | the `release` section and `agents.command` | E |
| `core/status.js` | the value of `status.json`, its fields in docs/contract.md | task 6.1 |
| `core/proof.js`, `proof.js` | `runline work report`: where each item's time went, cause by cause | task 6b.2 |
| `git.js`, `clock.js` | one way to run git, the real clock | shared, built |

## The loop

The coordinator runs one tick every few seconds, and at once when its wake rings (`src/work/wake.js`): a merge job or a stage phase that ended, a sync line that moves an attempt, a ctl request. A ring only brings the next tick sooner; the tick reads every row itself. Each step reads what is there and writes only the difference, so a tick that runs twice, or after a crash at any point, ends in the same state.

1. Read `fleet.yaml` and each project with `readProject` (A). A refused work file stops that project only.
2. Apply the `inbox` rows after the last applied `seq` (B): machine rows, attempt moves, usage, log chunks (`storeLogs`, C). A usage sample that names another account than the one fleet.yaml gives its machine is dropped and said; the account it named still drains the machine (`wrongAccounts`). The last applied `seq` is in `meta`, written in the same transaction.
3. Apply the pending `requests` in `seq` order (`applyRequests`, D). Each effect and the request's `life` are written in one transaction.
4. Decide, with pure calls only: `buildQueue` (A), `nextRun` for each item (C), `reserve` (A), `pace` and `wrongAccounts` (C), `place` (B).
5. Write the new attempts, the `orders` row of each machine, and an `events` row for each item whose derived state changed. The merger of each project (D) and the stage runner of each project (E) take one `step(now)`.
6. Every 15 seconds, write `status.json` from `statusOf` to a temporary file, then rename it into place.

Sync never decides. It appends the report to `inbox` and answers with the machine's last `orders` row; when the line moves an attempt, it rings the loop first and waits, three seconds at most, for the `decided` mark the loop writes with the orders of that line. The loop is the only writer of decisions. Ctl appends to `requests`, waits until the loop sets the request's `life`, and prints the result. When no coordinator holds the lock (`isHeld` in `lock.js`: no lock, or one whose process is gone), ctl says after one poll that the request is queued for the next start, and ends with 1.

## The sync protocol

A machine runs `ssh <coordinator> runline work sync`. The key's `authorized_keys` line forces the command and names the machine, so the line cannot speak for another machine:

```text
command="runline work sync --machine beta",no-port-forwarding,no-X11-forwarding,no-agent-forwarding,no-pty ssh-ed25519 AAAA... beta
```

The machine writes one line and reads one line. Both carry `v: 1`. A line of another version, a line for another machine, or a line that breaks its shape is refused whole. The answer is then `{"v":1,"kind":"refused","why":"..."}`.

```json
{"v":1,"kind":"report","machine":"beta","sentAt":1767603600000,"metrics":{"cores":4,"load":[1,1,1]},"away":null,
 "attempts":[{"id":"atlas/billing/2.2/a1","state":"running","startedAt":1767603000000,"head":"aaaa...aaaa"},
             {"id":"atlas/billing/2.1/a2","state":"done","endedAt":1767603500000,"head":"bbbb...bbbb"}],
 "usage":[{"attempt":"atlas/billing/2.2/a1","account":"main","at":1767603590000,"tokens":null,"costUsd":0.4,"window":{"name":"week","percent":41,"resetAt":1767900000000},"limit":null}],
 "logs":[{"attempt":"atlas/billing/2.2/a1","offset":0,"text":"started\n"}]}
```

```json
{"v":1,"kind":"orders","machine":"beta","at":1767603601000,
 "run":[{"id":"atlas/billing/2.2/a1","kind":"work","project":"atlas","repo":"git@git.example:atlas.git","change":"billing","task":"2.2","title":"Fill the table",
         "branch":"run/billing/2.2/a1","from":"cccc...cccc","folders":["packages/db"],"numbers":[{"resource":"migrations","number":15,"name":"0015_*.sql"}],
         "rules":"Never deploy.","tests":{"full":"npm test","folders":{"packages/db":"npm test -w db"}},"command":null,"timeLimitMs":7200000,
         "removeEnv":["PAYMENT_*"],"blockHosts":["api.payments.example"],"protect":[".runline/"],"account":"main"}],
 "stop":[{"attempt":"atlas/search/1.4/a1","why":"lost"}],
 "ack":{"attempts":["atlas/billing/2.1/a2"],"usage":1767603590000,"logs":[{"attempt":"atlas/billing/2.2/a1","upTo":8}]},
 "drain":null}
```

The lines are shown over several lines here. On the wire each is one line. The full examples are `test/work/fakes/messages.js`.

These rules make a line safe to apply twice:

- `run` is the whole set of attempts the machine must run, not a delta. The machine starts what it does not run yet and stops what is not in `run`. `stop` only gives the reason.
- The runner never starts an attempt id it has started before, even after a restart. It keeps one file per attempt in its folder.
- The machine sends every result, usage sample and log chunk until an `ack` names it. The coordinator keys results by attempt id, usage by attempt and `at`, and logs by attempt and byte offset, so a resend is kept once.
- `away` carries fleet.yaml's `only`: a machine on battery says why, and placement gives it nothing new.

## runline-runners: agents, runners, the fix loop, evidence

The change `openspec/changes/runline-runners/` widens the shapes above. Its builders are P, Q, R and S (`docs/work-build/runners/`); the foundation they build on, and its choices, is `docs/work-build/runners/foundation.md`.

### Agents and tags

| Shape | What it is | Where |
| --- | --- | --- |
| `Agent` | `{ name, runner, model, effort, command }`: one agent of `agents.use`, or the one agent of `agents.command` | `readWork`, then `agentsOf` |
| `AgentPlan` | `{ use, default, review, fixes, named }`: the agents of a project with every default taken | `agentsOf(work)` in `core/work-file.js`, the one place that knows the defaults |
| `TaskTags` | `{ agent, checks, research }` read from the end of a `##` heading and of a task line | `readTasks` in `core/queue.js` |
| `Item.agent`, `Item.checks`, `Item.research` | the task's agent (its own tag over its heading's, else the default), its named checks (both), research (either) | `buildQueue` |

The reader's value of a file without the new keys is the value it gave before: `agents.use`, `agents.default`, `agents.review`, `agents.fixes` and `tests.named` appear in it only when written. `agentsOf` gives `{ use: { default: { runner: 'claude', command: agents.command } }, default: 'default', review: null, fixes: 2, named: {} }` for the five-line file.

Who reviews (`reviewerOf(plan, agent)`): when `agents.use` declares agents of two runners or more (a `script` agent does not count), the review runs on an agent of another runner than the one that did the work: `agents.review` when it is one, else `agents.default` when it is one, else the first such agent in the file. Otherwise `agents.review`, else `agents.default`. The coordinator passes `placeableRunners(fleet)` (`core/runners.js`): the runners of the accounts held by machines that take work, and `script`. When no agent of another runner is placeable, the review runs on `agents.review` when it is placeable, else on `agents.default`, instead of waiting forever. A paused or busy account still counts as placeable: placement makes the review wait for it. `reviewsNote(plan, placeable)` (`core/work-file.js`) gives the sentence `runline work check`, `runline work ctl status` and `runline work report` print, `reviews: <project>: reviews are not cross-runner: ...`; the coordinator keeps it in the meta row `reviews`. The merge review runs with the agent of the item's last review attempt. A script task has no review attempt; its merge review follows the rule from the default agent, with the runners the fleet can place (the tick gives them to each project's merger).

### The runner table

`RUNNERS` in `core/runners.js`, one row per runner, and nothing else names a runner. A row gives its command line, whether it takes a model and an effort, whether a machine needs an account of that runner to run it, and whether its readers were checked on a real run (`read`), are not yet (`unread`), or have nothing to read (`none`).

| Runner | Line | Model | Effort | Account | Readers |
| --- | --- | --- | --- | --- | --- |
| `claude` | `claude -p {text} --model {model} --effort {effort} --output-format stream-json --verbose` | yes | yes | yes | read |
| `codex` | `codex exec --json --model {model} -c model_reasoning_effort={effort} {text}` | yes | yes | yes | unread until 2.5 |
| `opencode` | `opencode run --model {model} {text}` | yes | no | yes | unread until 2.5 |
| `script` | the agent's `command` | no | no | no | none |

`argvOf(agent)` (P, 2.1) builds the argument list from the row or the agent's `command`: `{model}` and `{effort}` filled, a part with no value left out with its flag, `{file}` and `{text}` left for the machine. `readLine(runner, line, where, stream)` (P, 2.3) reads one line of output into a usage sample, the last message's text, and a limit with its reset. A line of stderr is read for the limit words only (`limitIn` in `core/usage.js`), never as a message or usage; a `script` reads nothing.

### What a machine is told and says: protocol v2

`PROTOCOL` is 2 and `READS` is `[1, 2]`: both sides write v2 and read v1 too, so the `inbox` and `orders` rows a coordinator kept across an upgrade still read. A parsed line keeps its `v`. On the wire, `runline work sync` refuses a report whose `v` is not `PROTOCOL` with "this coordinator speaks v2: update runline on beta" (P, 2.2).

| Field | In | Holds |
| --- | --- | --- |
| `agent` | `AttemptSpec` | `AgentOrder`, `{ name, runner, model, effort, argv }`; null or absent in a v1 order, which runs `command` |
| `checks` | `AttemptSpec` | `[{ name, command }]`: the task's named checks, run in order after its owned tests |
| `research` | `AttemptSpec` | the path of a research task's document, else null (Q) |
| `found` | `AttemptSpec` | a fix: `Found`, why the attempt it follows was found wanting; null otherwise. `findings` stays, for a review's findings |
| `head` | failed `AttemptReport` and `AttemptState` | the commit the machine pushed with the task ticked, when the failure came after the tick |
| `evidence` | done and failed `AttemptReport` | `Evidence[]`, what the runner ran (Q, 5.1) |

### The fix loop

`nextRun({ attempts, control, allowed, fixes })` stays the one place that decides what an item needs next. `fixes` is `agentsOf(work).fixes`; the coordinator and the merger pass the same value. An attempt is **found wanting** when it ended `reviewed` with findings, or `failed` with a reason of `WANTING` (`tests-red`, `named-check-red`, `conflict`, `red-merge`) and a `head`. Each gives a `Found` (`foundOf`), with its `cause`: `review`, `tests`, `check`, `conflict` or `merge`.

| After | Next |
| --- | --- |
| a `work` or `fix` done | a `review` of its head, against the base of the work |
| a clean review | the merge of the attempt it read |
| found wanting, and fewer fix rounds ended since the last work than `fixes` | a `fix` from the wanting attempt's head, told `found` |
| found wanting with no round left | one failure (`findings-after-fix` for a review), then a `work` from the integration head |
| any other failure | one failure, then a `work` from the integration head |
| a requeued `work` or `fix` | the same run again, from its last pushed commit; no round, no failure |

The runner (`attempt.js`) runs the owned tests, then each named check, and reports `tests-red` with the first red command, or `named-check-red` with its name and command, and the `head` it pushed. The merger (`merge.js`) fails a done attempt with `conflict` (`onto`, the integration head, and the files in conflict) when its merge stops on files that are not only ticks, and with `red-merge` when the suite or the merge review is red, keeping the head it took in `life.head`. A fix told a conflict must leave `onto` an ancestor of its head (`git merge-base --is-ancestor`), else it fails `conflict-unresolved`. `runline work report` counts the fix rounds by cause.

### Merge batches

`merge.batch` (1 to 5, by default 1, read by `mergeOf(work)`) lets one merge job hold several finished items. `nextMerges(view, batch)` (`core/merge-order.js`, pure) gives the picks: the first is the one a batch of one gives, the others come from the same queue past the same checks and touch no file an earlier pick touches, `tasks.md` files aside. Each pick passes `refusals` on its own and gets its own `merging` row. The job merges the members one after the other in the coordinator's clone, each its own `--no-ff` commit with its own subject (so `mergeCommitOf` and the rebuild read each as before), then runs one full suite on the top commit's tree and the merge review of every member on that same tree, at once. Green: the chain is written again with each member's own `Tested:` trailers (the suite's on the top commit only, the tree of the top commit unchanged), pushed once, and each row is `merged` with its own commit. A member after the first that does not merge beside the others is left out, its row removed, and picked again: its turn alone is a conflict as ever. A red batch of more than one fails no one: its rows go, and the merger takes one attempt at a time until one is green, so the culprit gets its own `red-merge` with its own output (the memory of it lives in the process: a restart goes back to batches, and a red batch again goes back to one at a time). A batch of one is red exactly as before. A guarded head that moved, a push that raced, a halt and a loss mean what they meant, for every member. After a crash with several `merging` rows and no job, each row the remote's integration branch holds is recorded `merged`; one other row is run again as before; several others are removed, so the next step picks them again. The members of one push are stamped a millisecond apart in merge order, because the release orders merges by `at` and the newest must be the one that holds the others.

### Evidence

`Evidence = { command, code, ms, head, tree, tail }`: one record per test and check command the runner or the merger ran, in order; `tree` when the worktree held exactly `head`; `tail` its last 20 lines, redacted, 2 KB at most. The merge commit carries one `Tested: <command>, exit <code>, <duration>` trailer per record, which `rebuild` reads back without the lines. `core/evidence.js` (Q).

### One process: `runline work local`

`runLocal` (`local.js`) is the coordinator and the machine `fleet.yaml` marks `local: true` in one process; it refuses a fleet whose coordinator is another machine, naming it. It is no second implementation. `runCoordinator` and `runLocal` share one start, `hostCoordinator` in `coordinator.js`: the lock, Ctrl-C and SIGTERM, the state and the wake socket beside `fleet.yaml`, and `coordinatorOf`; after its body, the merges under way are given up, the stage commands end, the state closes and the lock is released. The coordinator is ticked by the same loop, and the machine is `createMachine` with `createRunner`, whose transport hands each Report line to `runSync`, the forced command's handler, in this process. The lines are the protocol's, so a machine over ssh may still sync to it. The machine keeps its clones and attempts in `localFolder(root)`, in the system's temporary folder, outside the root, as the merge checks are.

After each tick it compares the attempts, merges and stage runs with the last look and prints what started, failed, merged, went live and waits for an approval. It ends when nothing moves without a person: no live attempt, no merge or stage phase under way, no item ready, running or queued for a merge, seen twice with every merge and stage command ended between. It then prints what waits and where each project's head is live, and `reportLines`. A stop (SIGINT, SIGTERM, or the `signal` a test gives) stops the machine's loop, stops each running attempt as requeued (`drain`), sends one last report without waiting for an answer, ticks once so the state holds the requeue, and gives the merges under way up, as `runCoordinator` does. A project whose remote has no integration branch gets one, from the remote's default branch, before the first tick.

`runline work local --as maya` gives `hostCoordinator` a `keyboard`, `{ person, user }`: the person, who must be in `people` of every project it runs, and the unix user it runs as. `applyRequests` (`ctl.js`, through `asApplied`) then applies an `approve`, `refuse` or `repair` of a session whose name is that user, for a project whose `people` list the person, as `{ kind: 'person', name, said: 'keyboard' }`; the approval keeps `said: 'keyboard'`. It vouches for access to that unix user only. `runCoordinator` refuses `--as` and gives no keyboard.

### Modules of runline-runners

| File | Owns | Part |
| --- | --- | --- |
| `core/types.js`, `core/protocol.js`, `core/index.js` | the shapes above, protocol v2 | foundation, built |
| `core/work-file.js`, `core/queue.js`, `src/hosts/config.js`, `schemas/*.json`, `core/report.js` | agents, tags, accounts per runner, `agentsOf`, `reviewerOf`, `check` | foundation (group 1), built |
| `core/attempts.js` (`nextRun`, `foundOf`, `specOf`, `instructions` of a fix), `attempt.js` (named checks, the conflict check), `merge.js` (conflicts), `core/proof.js` (fix rounds) | the fix loop | foundation (group 3), built |
| `core/runners.js`, `core/placement.js`, `core/usage.js`, `sync.js`, `coordinator.js` (spec agent, accounts per runner) | runners, protocol on the wire, placement by runner account | P |
| `core/evidence.js`, `kinds.js`, `core/status.js` | script and research tasks, evidence | Q |
| `core/plan.js`, `plan.js` | `runline work plan` | R |
| `local.js`, `core/init.js` (`readyFleetYaml`), `init.js`, `docs/work.md` | `runline work local`, init's ready fleet, the documents | S |

## The state

The state is one SQLite file on the coordinator, behind `src/work/state.js`, in mode 600. `TABLES` in `types.js` names every table. Rows are JSON values. The interface is `State` in `types.js`: `get`, `list`, `put`, `remove`, `append`, `amend`, `since`, `prune`, `transaction`, `close`. It is synchronous, as `node:sqlite` is. The fake in `test/work/fakes/state.js` has the same interface, and `test/work/contracts/state.test.js` holds both to it.

| Table | Key or order | Holds | Writer |
| --- | --- | --- | --- |
| `meta` | `name` | coordinator start time, the last applied `inbox` seq, pauses, when a person last cleared each account's usage pause (`usage-cleared`), schema version | B, D |
| `machines` | `name` | `MachineRow` | B |
| `attempts` | `id` | `Attempt` | B, and D for `done` to `failed` |
| `controls` | `item` | `Control`, the last per item | D |
| `reservations` | `project/resource/number` | `Reservation` | B, from A's `reserve` |
| `merges` | `attempt` | `Merge` | D |
| `stageRuns` | `project/stage/seq` | `StageRun` | E |
| `approvals` | `project/stage/commit/by` | `Approval` | D, from E's verb |
| `orders` | `machine` | the last `Orders` line of each machine | B |
| `inbox` | `seq` | each report as received: `{ machine, at, line }` | sync |
| `requests` | `seq` | `Request`, kept 90 days | ctl appends, D sets `life` |
| `events` | `seq` | `{ at, item, state, cause, machine, attempt, stage }`: the record | B for items, E for stages |
| `usage` | `seq` | `UsageSample` with its machine | B |
| `logs` | `seq` | log chunks with their machine, kept 30 days; only chunks of an attempt placed on the reporting machine are kept | C |

The state is rebuildable. When the file is lost, `rebuild` (B) lists the attempt branches `run/<change>/<task>/a<n>` of each project. The first report of each machine then names the attempts it runs, and the coordinator adopts an attempt whose item is open and has no newer attempt. It tells the machine to stop any other attempt. Tasks come from `tasks.md` again. The merges come back from the merge commits of each integration branch, the numbers an item holds from the numbered files its newest attempt branch adds, and one run per stage from the commit its branch `env/<stage>` holds: that run's check runs again, nothing is deployed again, and a stage that names approvers asks them again for a commit not yet deployed there. Only the history is lost: events, usage, logs, the ctl log, approvals.

`status.json` (task 6.1) reads `machines`, `attempts`, the last `events` row of each item, `usage` through C's `totals` and `pace`, `stageRuns`, `controls` and `meta`. `runline work report` (task 6b.2) reads `events` for the times each item was ready, started and merged and each stage passed, with the wait causes. It also reads `attempts` for the slot time of each machine, and `usage`.

## Decisions taken

A person can overturn each of these. Each names the simplest choice that keeps crash recovery.

| Decision | Why |
| --- | --- |
| A lease is derived from its machine's `lastSyncAt`, not stored. After a restart, a lease runs from the restart of the coordinator. | One fact, the sync time, instead of a lease row per attempt that must be renewed. A coordinator that was down for ten minutes loses no machine for it. |
| A machine says an attempt is done in its report. The merger then checks the branch in git itself: the tick, the protected files, the numbers. | The runner already holds the proof. The merger trusts the report for nothing it can read. |
| Sync appends to `inbox` and ctl appends to `requests`. The coordinator's loop is the only writer of decisions. | Three processes write the state. Each writes its own append table, so no two write the same row, and the loop applies the rows in `seq` order. |
| Orders are the whole wanted set of a machine, not a list of steps. | A line applied twice, or a lost answer, changes nothing. |
| An item is derived at each tick and never stored. | Its truth is `tasks.md`. A stored copy would drift. |
| The coordinator learns its projects from `--project <folder>`, repeated, or the folder it runs in. | fleet.yaml names no project and work.yaml names no machine. |
| A machine's `root` is its work folder. Attempts clone each project from the `repo` in their spec, under `<root>/.runline/attempts/`. | One fleet serves many projects. |
| Merges and stages run as workers inside the coordinator process. | The coordinator runs as its own user (task 5.5), so deploy commands get an environment no attempt can read. |
| The merge suite and the merge review run in a copy of the merge, a repository with no remote, under the system's temporary folder (`runline-check-<hash>`), outside the coordinator's folder, with an environment built from nothing (`checkEnv`: PATH, LANG, an empty HOME and TMPDIR, `guard.mergeEnv`). The coordinator pushes from its own clone the commit whose tree was tested, after reading the remote's integration and `env/*` heads again: a move it did not make refuses the merge (`remote-moved`) and pauses the project. | Code an attempt wrote never runs with the coordinator's environment, credentials or reach. Running the suite on a work machine as an attempt kind of its own would cross the protocol, placement and the policy; it is not built. What remains (the same unix user) is in docs/work.md, "What runline cannot protect". |
| The runner runs the owned tests and the checks itself, after the agent ends. It pushes each new commit of the branch when it sees one. | The proof is never the agent's word. A lost attempt resumes from its last pushed commit. |
| A lost attempt counts no failure. | The machine failed, not the task. |
| Findings after the fix count one failure, and a new `work` attempt follows. | The plan allows one fix. Three failures still stop the item. |
| The groups that `owners` lists for a change are independent of each other. The tasks of one group, and every task of a change `owners` does not name, keep their order. | The spec asks for groups "the project declares independent", and work.yaml has no key for it. Owned folders are what makes two groups safe together. |
| `agents.command` is one line, split on spaces, with no shell. `{file}` becomes the instructions file and `{text}` its text. With neither, the runner adds the file last. The default is `claude -p {text} --output-format stream-json --verbose`. | One contract for the real agent and a scripted one. |
| The instructions file begins with `project:`, `change:`, `task:`, `kind:`, `folders:` and `numbers:` lines, then a blank line. | A scripted agent reads its task without parsing prose. |
| Ctl knows its caller from the forced command of a person's key (`--as maya`), and reads the request from `SSH_ORIGINAL_COMMAND`, which cannot hold `--as`. `--as` outside a forced command, twice, or not of the shape of `people`, is refused. A session (no `--as`) never matches an approver, except at the keyboard of `runline work local --as <person>` (above, "One process"). `RUNLINE_ATTEMPT` in the environment always makes the caller an attempt, which never acts. | The request cannot name its own caller. What runline cannot vouch for is in docs/work.md, "Who asks". |
| E's `approve` and `refuse` sit in `RELEASE_VERBS`, which D's `VERBS` table spreads. | One table of verbs. D owns its use and E owns its two entries. |
| The coordinator lock is a file made with `O_EXCL` that holds the machine, the pid and the start time. A lock whose pid is dead on this machine is stale. | The coordinator's machine is named in fleet.yaml, so a pid check is enough. |
| Builders do not tick `tasks.md`, do not edit `docs/decisions.md`, and do not edit the contracts. | Adjacent lines of one file conflict at merge. The person who merges ticks and folds the decisions in. |

## Open

These are contradictions in the plan, or requirements that cannot be met as written. The specs are not edited.

1. **Owners.** work-queue says a listed change with a group that has no owner is refused. docs/work.md says that without `owners`, no folder is owned, and the five-line file is valid. Both cannot hold for a change that `owners` does not name. A builds this: a change that `owners` names must list every group that has an open task, or it is refused with the group named. A change that `owners` does not name owns no folder, and its tasks run one at a time.
2. **Independent groups.** The spec says "unless the project declares its task groups independent", and work.yaml has no key for that. The choice above reads `owners` as the declaration.
3. **`release.runner`.** Task 5b.1 asks to read `runner`, the machine that runs releases. "A project never names a machine" forbids it in work.yaml. E does not read it. Stages run in the coordinator process until a person decides.
4. **Forbidden deploys in ctl (5.4).** No key says that an item deploys or that the project forbids deploys to agents. No ctl verb adds an environment name. D builds the rule mechanism (`forbids` in `CtlView`) and one rule that holds today: an attempt never acts.
5. **A caller is declared.** A person's name comes from the forced command of their key. A session on the coordinator's own account can claim any name with `--as`. Approval by a named person is only as strong as the keys.
6. **Machine `root`.** docs/work.md says `root` is the folder of the project. The decision above makes it the machine's work folder, because one fleet serves many projects. docs/work.md needs the new wording once this is accepted.
7. **Usage fields.** They are unknown until task 4.1 runs a real agent. `readStreamLine` and `UsageSample` are provisional, and C reads them in one file only.
8. **A second review with findings** is not said by work-attempts. The decision above counts a failure.
9. **Real names before this change.** `src/core/eta.js` names a real person in its rules for person waits, and the plan's documents name real machines and a real project. The release check of task 8.1 will find them.

## Open points settled (2026-12-03, by the session that runs the build; a person may overturn each)

1. **Unowned groups.** `owners` stays optional. A change with no `owners` entry runs as one line of work, task after task. A change that lists owners for some of its groups and not all is refused, with the group named.
2. **Independent groups.** The groups `owners` lists for a change are the independent ones; no other key.
3. **Release machine.** It is named in `.runline/fleet.yaml` as `release: <machine>`, by default the coordinator. `work.yaml` names no machine.
4. **ctl and deployments (5.4).** A stage run is not an item. `retry`, `hold` and `drain` apply to items and machines only; a stage moves only by promotion, `approve` and `refuse`. Any other verb aimed at a stage is refused and logged.
5. **`--as`.** Only the forced command of a person's key names a person; the request comes from `SSH_ORIGINAL_COMMAND`. A session never stands for a person. Anyone who runs as the coordinator's own user can still fake a forced command: known limit until 5.5 (own system user, state in mode 600) is set up on a real fleet. docs/work.md, "Who asks", says so.
6. **Machine `root`.** The folder under which runline keeps one checkout per project on that machine: `<root>/<project>`.
7. **Usage fields.** Provisional until 4.1.
8. **Second review with findings.** One failure for the item; it is queued again and counts toward the three.
9. **Real names from before this change.** Left to 8.1.
