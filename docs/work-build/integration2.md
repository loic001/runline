# Integration 2: w1, w3 and w2 made one, then measured

Goal: one runline that runs the open tasks of a project's plans on several machines, merges them and promotes one commit through dev, staging and production, and a measured answer on the demo project to "is it faster than one agent after another?".

Branch `work-integ2`, from `main` 70cb12f. Demo: `runline-demo` on `main`.

## What was merged, and how the shared files were settled

w1, then w3, then w2, each a merge commit.

| Merge | Conflicts | Settled |
| --- | --- | --- |
| w1 | none | |
| w3 | `coordinator.js`, `check.js`, `core/report.js`, `docs/work.md`, `coordinator.test.js`, `e2e.test.js` | All additive. The coordinator imports `releaseElsewhere` (w1) and `fleetLimits` (w3). Check imports `releaseElsewhere` and `describeTouching`. `docs/work.md` has `--machine` and the process group in one paragraph, and w1's merge paragraph beside w3's ctl paragraph with `guard.forbid`. w3's warning on touching task lines stays: w1's merger now takes a conflict made only of ticks, but a file that never makes one is the cheaper guard, and the docs already say so. |
| w2 | `merge.js`, `coordinator.js`, `merge.test.js`, `docs/work.md` | `merge.js` keeps w1's job. The seam is below. The coordinator keeps w1's `halt` and adds w2's status writer and `whyNotStarted`, which receives the same view as `place`, limits converted by w3's `fleetLimits`. `docs/work.md`: only `guard.blockHosts` is still "not built". |

**The seam.** w2 recorded a merge's `startedAt` against a merger that ran inside the tick, so the merged row's `at` was the end of the suite. With w1, the merge is a job, and the step that applies its result comes up to a tick later. Without a fix, a merged row lost its `startedAt`, and its `at` became the time of that later step. Now the job stamps when it ended, and `apply` writes `merged` or `red` with the `startedAt` of the `merging` row and `at` set to the job's end. Tests, written first:

- `merge.test.js`: a later step does not move `at`, and the attempt of a red merge ends at the job's end.
- `e2e.test.js`: a suite held for twelve rounds is counted in full as "suite and review of the merge" for its item, and an item finished behind it waits in "the merge queue". It failed on w1's `merge.js` and passes now.
- `placement.test.js`: with limits written as fleet.yaml writes them, the cause `whyNotStarted` gives each run not started agrees with what `place` started.

## The approval rule (decided by the owner of the plan)

A stage that waits for approval offers the newest commit the stage before passed. When a newer commit passes, the awaiting run moves its offer: its commit changes, an event records it, and `ctl status` names the new one. A person may still approve an older commit the stage before passed, if it is newer than the one live in the stage. That commit is deployed, and the newest is then offered by a run of its own. Any other commit is refused, and the refusal says which commit is offered, for example `production offers cccccccccccc; aaaaaaaaaaaa is not one to approve: production already ran it`. The spec scenario "Approval of an older commit" says so (the one spec edit). Pure decisions are in `core/release.js` (`offerOf`, `releaseActions`, `judge`) and the shell in `release.js` (the `offer` action). Tests are in `release-core.test.js`, `release.test.js` and `ctl-rules.test.js`. In the measured runs production deployed 11 commits on four slots and 19 on one slot, instead of one approval for each commit staging passed.

## Defects the runs showed, each fixed at its cause, test first

| Defect | Cause | Fix | Test |
| --- | --- | --- | --- |
| No item was ever recorded `merging` or `merged`: in events, ctl and status.json, an item went from `merge-queued` to `gone` | the coordinator read the merge row of the item's newest attempt, the review; a merge row is keyed by the work or fix attempt it merges | it reads the row of the attempt `nextRun` says to merge | `e2e.test.js`, the held-suite test asserts a `merging` event |
| The report showed "not recorded 0 s" and a note in A1 (36 ms on service-surface 1.3) | `gone` is stamped with the start of the tick that read the ticked task; a push between that start and the read puts `gone` before the merge's own stamp | `gone` belongs with the merge states: that piece is the merge's | `proof.test.js`, "a task seen ticked by a tick that began just before the push" |
| Every run's limiter read "order after another task", which hid the slot on one machine | an item waiting for its plan's order waits for whatever its predecessors waited for | when order is the largest wait, the report and `--compare` also name the largest wait besides it | `proof.test.js`, "the report also names the largest wait besides it" |

The measured runs ran at a0e1595, before these three fixes. The fixes change only what is recorded and how it is read: no placement, merge or release decision. The reports below are from the saved states, read by the head's report. One fast run at the head (smoke settings, ended done in the same way) records a `merging` event for each of its 29 items. It records no `merged` event, because the tick that sees the merge also reads the ticked task, and the item is gone.

## `npm test`

At a0e1595, whole, twice in a row: 1465 tests, 1465 pass, 0 fail, both times. At the head: see the last section.

## The measurement

**Claim to test**: "On harbour, two machines of two slots merge the 29 tasks about twice as fast as one machine of one slot, and the plan's dependency chain, not the slots, bounds the four-slot run."

**Settings.** `tools/run-local.sh` on one Mac (12 cores), all machines local, a fake `ssh` that runs the forced command. Agent: the scripted agent, `SCRIPTED_MS=20000` (20 s a task; reviews answer at once), so a work attempt takes a median 29 to 30 s with the owned folder's tests. Tests: `SLOW=1200`. The full suite takes 3.7 s on the first commit and about 15 s once all 33 tasks are in (replayed: 7.7 s at 600, 18.4 s at 1500); a merge job took a median 13.5 to 13.8 s. Staging soaks 60 s. Production waits for maya, whom the script plays, approving the offered commit within 5 s. Runs interleaved A1, B1, A2, B2. Background: another process held one core at 99% throughout (a runline page started a day earlier, not part of the run). Load average at the starts: 4.0, 19.2, 7.3, 9.8.

| Run | Setting | Tasks merged | Wall time to last merge | To production on the head | Tasks per hour | Median ready to merged | Top three waits (share of item time) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A1 | alpha 2, beta 2 | 29 | 12.3 min | 912 s | 140.9 | 4.6 min | order 64%, agents at work 10%, merge queue 9% |
| A2 | alpha 2, beta 2 | 29 | 11.2 min | 837 s | 155.3 | 4.6 min | order 67%, agents at work 10%, merge queue 9% |
| B1 | alpha 1 | 29 | 23.4 min | 1525 s | 74.4 | 12.4 min | order 67%, no free slot 23%, agents at work 4% |
| B2 | alpha 1 | 29 | 22.2 min | 1487 s | 78.5 | 12.0 min | order 67%, no free slot 23%, agents at work 4% |

No attempt failed or was requeued in any run. 58 attempts each (29 work, 29 reviews). Production ended on the integration head every time. Four tasks wait for maya (booking-flow 4.1 and 4.2, service-surface 2.4, then 2.5) and are not counted.

**Repeatability.** B1 and B2 agree within a tenth (tasks per hour 5.5% apart, medians 3% apart). A1 and A2 do not: medians equal, tasks per hour 10.2% apart, just over the tenth. The cause is service-surface 3.2: its folder lies inside the folder of service-surface group 1, the plan's critical chain. In A1, each time a group-1 task merged, the next group-1 task (ranked first) took the folder in the same tick, so 3.2 waited until the chain ended and then added 82 s after it. In A2 it got the folder at 407 s, between two group-1 tasks. Placement works as designed here, and the ranking makes the outcome depend on timing. Two runs per setting are too few for a spread; the 10% gap is that race.

**Speed-up.** Four slots against one: 1.79 to 2.09 times the tasks an hour over the four pairings (`--compare`), 2.6 to 2.7 times on the median ready to merged (12.0 to 12.4 min against 4.6 min), about 1.7 times on the wall time to production.

**Why not four times.** The plan's longest chain is 9 tasks (berth-inventory 3.1 to 3.3, booking-flow 2.1 to 2.3, service-surface 1.2 to 1.4; computed from tasks.md and work.yaml's waits), and depth 1 holds 7 tasks. In A1 the chain ended at 659 s of a 741 s window, and in A2 at 672 s, the last merge. A chain link took about 73 s: a 29 s attempt, 4 s of review, 14 s of merge, and about 25 s of waiting (a tick to see the end of the work, the merge queue behind other merges, a tick to see the tick on the integration branch). With no waiting at all the chain would take 9 × 48 s = 7.2 min. One slot needs at least 29 × 34 s = 16.4 min of attempts. So this plan caps the speed-up at about 2.3 even with a perfect loop; the measured 1.9 to 2.1 is close to that cap.

**What limited each run, per the report.** Every report names "order after another task" as the largest wait (64 to 67%). Besides the order: the merge queue (9%) in A1 and A2, and no free slot (23%) in B1 and B2. Reading: B is bound by its one slot (busy 72 to 74% of the time; the rest is ticks and the review handoff); A is bound by the plan's chain, and on the chain by the merge queue and tick latency. The merger was busy 58 to 64% of the time in A and 30 to 31% in B.

**What else the numbers could be measuring, ruled out.** Errors: 0 failed, 0 requeued, 29 merged each time, every merge passed the full suite and a review, production on the head. The work happened: each work attempt took 29 to 30 s (20 s of agent, plus the owned tests at SLOW=1200), and the merge jobs ran the full suite (8.7 to 19 s, rising as tests are added). Loop overhead only: no, agents at work are 10% of item time in A. That 10% is low because item time counts each item's wait for the order of its plan, about two thirds of the total. Load: interleaving the settings spread the background core over both; B's spread is 5.5%.

## An honest reading

The numbers show that on one Mac, with scripted agents that take a fixed 20 s and a suite that grows to 15 s, runline runs four agents at once, merges one commit at a time without losing a task, and promotes to production with one approval for the newest commit. On this plan, four slots are about twice as fast as one. They also show where the rest of the time goes: the plan's dependency chain, then the merge queue and three-second ticks on that chain.

They do not show:

- Real agents: an agent whose time varies, fails, or needs a fix attempt (the scripted reviews never find anything, so no `fix` ran).
- Real machines: both "machines" are processes on one Mac, and ssh is a script that runs the forced command. There is no network latency, no clock skew and no lost machine. CPU and disk were shared by all agents and by the suite.
- Usage pacing: no agent reported usage, so "usage pacing" is untested here.
- Spread: two runs a setting. That is enough to see the A pair over the tenth and the cause, not enough for a range.
- Other plans: a plan with a shorter chain or more independent groups would gain more from slots; this one caps near 2.3.

## What would go faster, ranked by expected gain on this plan

1. **Rank the critical chain first, in placement and in the merge queue.** On A1's chain, the time from a clean review to the start of its merge summed to 133 s, much of it behind merges off the chain. The 3.2 race added 82 s to A1. Expected: 1 to 2 min of 11 to 12 (10 to 15%), and a smaller spread.
2. **React to a report at once instead of on the next 3 s tick** (the end of an attempt, the end of a merge job). Each chain link waits about three ticks (end of work to review, review to merge, merge to the next start): about 10 s a link, 90 s of the chain (about 13%).
3. **Start the next merge in the step that applies the last.** The gap from the end of one merge job to the start of the next was a median 4.5 s against 14 s of merge (6.2 s against 4.9 s in the fast smoke run). This matters most where the merger is the bound: 5 to 8% here, more with short suites.
4. **A shorter full suite on the merge**, part of every chain link (14 s of 73 s).

## Choices

- **Attribution.** Commits end with `Co-Authored-By: Claude Opus 5.5`, the model that wrote them, as the session's attribution rule says, rather than the name in the kickoff.
- **A merge's `at` is the end of its job**, not the step that read it, and it keeps its `startedAt` in `merged` and `red`. A merge run again after a crash keeps the first `startedAt`, so the downtime counts as merge time.
- **The offer moves the awaiting run's commit** rather than closing the run and opening a new one: one run per approval wait, no new stage state. The event of the move has state `awaiting-approval` and cause `offered: ...`.
- **"Newer than what is live"** is the order in which the stage before passed its commits; for a first stage, the merge order. A first stage's approval is not checked against the offer in ctl, because ctl's view does not hold the merges; the stage runner deploys only a merged commit.
- **A refusal counts only on the offered commit.** A refusal of an older commit is recorded and keeps that commit from being deployed; it does not fail the awaiting run.
- **run-local.sh** takes `MACHINES`, `SCRIPTED_MS`, `SLOW` and `STATE_OUT`, and prints the report. A1 ran from harbour f3b9e01 and the other three from 0946e06. The two differ only in tools/run-local.sh and README.md, which no task reads.
- **The report's limiter line keeps "order"** and adds the largest wait besides it, rather than leaving order out: order is what bounds the four-slot run, through the chain.
- **6b.3 is not ticked.** Both settings ran twice and every report adds up, but the two four-slot runs are 10.2% apart.

## Unverified

- Linux: nothing here ran on Linux.
- The page with a live status.json from a demo run was not opened in a browser in this integration; its tests pass.
- The fix and red-merge paths, a lost machine and the way back did not occur in these runs (6b.4 is still open).
- `npm test` at the head: see the final report of this integration.
