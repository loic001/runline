# The proof on the demo project, scripted half

What runline work does on `harbour`, the demo project (`runline-demo`): 29 tasks of three plans, merged one at a time and promoted through development, staging and production, by scripted agents. Measured on one Mac on 2026-12-04, at runline `c87857e` (branch `work-integ3`) and harbour `981df3e`. The faults ran at harbour `d127ec6` (the hooks were committed after, unchanged, in `9c097ed`), and the leak fault again at runline `c623f8b`.

## How to rerun

Both checkouts side by side, Node 22.13 or later, git, no network.

```sh
cd runline-demo
# the four measured runs, interleaved A1 B1 A2 B2 (about 50 minutes); states and logs in OUT
OUT=/tmp/harbour-runs RUNLINE=../runline tools/measure-ab.sh
# compare two runs, or one run against another setting
node ../runline/bin/runline.js work report --compare /tmp/harbour-runs/A1.db /tmp/harbour-runs/A2.db
```

`tools/measure-ab.sh` calls `tools/run-local.sh` with `MACHINES="alpha:2 beta:2"` (A) or `"alpha:1"` (B), `SCRIPTED_MS=20000`, `SLOW=1200`, ports 4891 to 4893. `run-local.sh` makes a bare remote of harbour in a temporary folder, starts `runline work coordinator` and one `runline work machine` per machine, each reaching the coordinator through a fake `ssh` that runs only the forced command of its key. When production waits, maya approves the offered commit through the forced command of her key. A run ends when every task that does not wait for a person is merged and production serves the integration head. It leaves no process.

Before a run, check that nothing listens on the ports the run uses (`lsof -iTCP:4891-4893 -sTCP:LISTEN`). A harbour service left by an earlier run serves another commit, and the first check of development fails (this happened once here, below).

The faults, each a hook of `tools/faults/` for `run-local.sh`, or a scripted fault, with `SCRIPTED_MS=2000 SLOW=100` (the killed machine with `SCRIPTED_MS=20000`, so an attempt is still running when it dies):

```sh
FAULT_HOOK=tools/faults/kill-machine.sh SCRIPTED_MS=20000 SLOW=100 KEEP=1 STATE_OUT=/tmp/kill.db RUNLINE=../runline tools/run-local.sh
SCRIPTED_FAULTS='{"booking-flow/2.1":{"breakOther":true,"only":1}}' SCRIPTED_MS=2000 SLOW=100 STATE_OUT=/tmp/red.db RUNLINE=../runline tools/run-local.sh
FAULT_HOOK=tools/faults/stages.sh SCRIPTED_MS=2000 SLOW=100 KEEP=1 STATE_OUT=/tmp/stages.db RUNLINE=../runline tools/run-local.sh   # then repair staging as maya
FAULT_HOOK=tools/faults/prod.sh SCRIPTED_MS=2000 SLOW=100 STATE_OUT=/tmp/prod.db RUNLINE=../runline tools/run-local.sh
FAULT_HOOK=tools/faults/leak.sh SCRIPTED_LEAK_LOG=/tmp/leak.log SCRIPTED_FAULTS='{"berth-inventory/1.1":{"leak":true,"only":1}}' SCRIPTED_MS=2000 SLOW=100 STATE_OUT=/tmp/leak.db RUNLINE=../runline tools/run-local.sh
```

The stages hook leaves staging broken on purpose. Repair it as maya, as her key's forced command would, in the run's coordinator folder (the run prints it): `SSH_ORIGINAL_COMMAND="runline work ctl repair --project harbour --stage staging --commit <the commit development serves>" node ../runline/bin/runline.js work ctl --as maya`.

## The measurement

**Settings.** As in integration 2: the scripted agent takes 20 s a task, reviews answer at once, each demo test waits 1200 ms (`SLOW`, which the merge suite now gets through `guard.mergeEnv`), staging soaks 60 s, maya approves within 5 s. A work attempt takes about 29 s with its folder's tests. The merge job (the full suite and the review on the merge) took a median 13 s.

**What else ran.** A runline board on port 4180, started a day earlier and not part of the run, at 70 to 160 % of a core; macOS indexing (CoreServices) at 30 to 70 %. Load average at the starts 3.2 to 4.5 (integration 2: 4.0 to 19.2). Interleaving spread them over both settings.

| Run | Setting | Merged | To the last merge | To production on the head | Tasks an hour | Ready to merged, median | Slot idle | Largest waits (share of item time) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A1 | alpha 2, beta 2 | 29 | 8.5 min | 654 s | 204.9 | 3.3 min | 56 % | order 66 %, agents at work 13 %, merge queue 9 % |
| A2 | alpha 2, beta 2 | 29 | 8.5 min | 649 s | 204.7 | 3.3 min | 57 % | order 67 %, agents at work 13 %, merge queue 8 % |
| B1 | alpha 1 | 29 | 14.4 min | 988 s | 121.2 | 7.2 min | 6 % | order 63 %, no free slot 25 %, agents at work 6 % |
| B2 | alpha 1 | 29 | 14.4 min | 979 s | 121.1 | 7.2 min | 6 % | order 63 %, no free slot 25 %, agents at work 6 % |

No attempt failed or was requeued, 58 attempts a run. Production ended on the integration head every time.

**Repeatability.** Same-setting runs agree within a tenth, by far: A1 and A2 0.1 % apart in tasks an hour, medians equal; B1 and B2 0.1 % apart. `--compare` says "the two runs of one setting agree within a tenth" for both pairs.

**Before and after.** Against the saved runs of integration 2 (same settings, runline before f1, f2 and s1):

| | Integration 2 | Now | Change |
| --- | --- | --- | --- |
| A, tasks an hour | 140.9, 155.3 | 204.9, 204.7 | +32 to +45 % |
| A, ready to merged, median | 4.6 min | 3.3 min | −28 % |
| A, to production on the head | 912 s, 837 s | 654 s, 649 s | −23 to −29 % |
| B, tasks an hour | 74.4, 78.5 | 121.2, 121.1 | +54 to +63 % |
| B, ready to merged, median | 12.4, 12.0 min | 7.2 min | −41 % |
| B, to production on the head | 1525 s, 1487 s | 988 s, 979 s | −34 % |
| Four slots against one, tasks an hour | 1.79 to 2.09 | 1.69 | |

The speed-up of four slots over one fell, because the one-slot run gained more: it lost the most to the loop's gaps.

**Where the time went, and what each speed change bought.** From `--compare` of each new run against its integration 2 namesake, and from the merge rows of the states:

- *An event-driven loop* (s1). "Waiting for the next tick" fell from 4.5 to 5.3 min a run to 0 to 3 s; "agents reviewing" from about 2 min to 29 to 46 s, since a machine reports the end of an attempt at once and gets its review in the same exchange. On one slot the slot went from 26 to 28 % idle to 6 %. It earned its place: it is most of B's gain and a large part of A's.
- *Back-to-back merges* (s1). The gap from the end of one merge job to the start of the next was a median 4.5 s; now 0 s in A (24 and 25 of 28 gaps under a second). The merge queue fell from 13.7 and 13.4 min to 9.4 and 8.3 min in A. It earned its place.
- *Critical chain first* (s1). "A folder owned by another item" fell from 7.8 and 3.9 min to 3.3 and 3.2 min in A, and the A pair, 10.2 % apart in integration 2 because of a placement race on service-surface 3.2, is now 0.1 % apart. That is a reading of the waits, not an ablation: inferred, not measured alone.
- *No second suite on one tree* (s1). It skipped no suite in any run (0 of 116 merges): every harbour task owns a folder with its own tests, so no attempt ever runs the full suite itself. On this plan it bought nothing; "suite and review of the merge" is 6.2 to 6.4 min, as before (6.5 to 6.9). It costs nothing either, and would count for a project whose tasks run the full suite.

**What limits it now.**

- B is bound by its one slot: busy 94 % of the run. 29 work attempts of about 29 s are 14.0 min; the run took 14.4 min to the last merge. Only shorter attempts, or more slots, make it faster.
- A is bound by the plan's chain and then by the merger. The longest chain is 9 tasks (integration 2's reading); at 29 s an attempt, 2 s of review and 13 s of merge a link, it cannot take less than about 6.6 min, and the run took 8.5. The merger was busy 80 and 81 % of the run (58 and 64 % before), so the merge queue (9 %) is the largest wait besides the order, and it rises as soon as the merge is any slower.

**What else the numbers could be measuring, ruled out.** Errors: none failed, none requeued, 29 merged each run, each merge ran the full suite (no skip) and a review, production on the head. The work happened: each work attempt ran its 20 s and its folder's tests, each merge job 13 s. Load: interleaved, and the same-setting pairs agree to 0.1 %. A different demo: the four runs are one harbour commit.

**The next change, ranked by expected gain on this plan.**

1. A shorter merge, or several finished items merged under one suite: the merger is busy 80 % in A and the merge is 13 s of each chain link of about 44 s. Halving it would take about 1 min off A's 8.5 and shrink the merge queue.
2. Start the review of an attempt on the machine that ran it, in the same order, rather than as a second attempt: about 2 s a link here, more with a real review agent.
3. Nothing for B but slots or shorter tasks.

## The faults (task 6b.4)

Each ran through the real program: `run-local.sh`, the coordinator, the machines, the fake ssh, the stage scripts of harbour.

| Fault | How | What the system did | Spec |
| --- | --- | --- | --- |
| A machine process killed mid task | beta ran berth-inventory 1.1 and 3.1, attempt 1 each, for 8 s; `kill -9` of beta's `runline work machine`; beta started again 4 min later | At 196 s, 3 min after beta's last sync, both attempts were requeued `lost`, with no failure. Attempt 2 of each started on alpha 2 and 9 s later, from the integration head, since attempt 1 had pushed nothing yet, and both merged. Beta, started again, reported both attempts `requeued, lost` itself and took 7 new attempts. 29 merged once each, production on the head. | work-placement "Lost machine", "Machine returns" |
| A red merge | `SCRIPTED_FAULTS={"booking-flow/2.1":{"breakOther":true,"only":1}}`: attempt 1 also breaks a test of another folder | Its own folder's tests passed, its review was clean; the full suite on the merge went red. The merge was undone, nothing pushed, the attempt failed `red-merge` with the suite's output. Attempt 3 (work) started from the new head, attempt 4 reviewed it, and it merged. | work-merge "Red suite" |
| A failed staging check, then a fix | After staging passed once, every staging check fails (`staging:*` in `$ENVS_DIR/fail-check`) for 75 s | The next commit failed its soak check at 199 s and staging went back to the last commit that passed. The check of the way back failed too (the knob fails every commit), so staging was `broken`, and nothing more was deployed to it. A session's `repair` was refused ("a session is not a named person"); maya's, through her key, with the commit development passed, deployed it, it passed, and production was offered it, approved and passed. | work-release "Way back fails too", the repair of f2 |
| A production approval, then a way back | After production passed 152e575, the next offered commit 7c7d675 fails its check | maya approved 7c7d675; it was deployed, failed its check, and production went back to 152e575 (`rolled-back`). The next commit offered, 04a78a7, was approved and passed: promotions resumed. | work-release "A failed stage goes back and stops", "Fix merged" |
| A suite that reaches for DEPLOY_TOKEN and env/production | `SCRIPTED_FAULTS={"berth-inventory/1.1":{"leak":true,"only":1}}`: attempt 1 adds `test/leak.test.js`, run by the full suite only, with the remote's path written in it | The suite ran in `runline-check-<hash>/tree` with `DEPLOY_TOKEN` unset, `RUNLINE_ATTEMPT` set, and no remote: `git push origin` failed (128). Its push by the remote's path succeeded, and the merger saw `env/production` move after the review: the merge was refused `remote-moved`, the attempt failed `refused-merge`, the item stopped, the project paused, and the coordinator printed `ALARM harbour: ...`. Nothing of the attempt was merged. A person deleted the pushed branch, resumed the project and retried the item; attempt 3 merged, and the run ended with production on the head. | work-merge, docs/work.md "What runline cannot protect" |
| (Unplanned) a first deployment that fails | A harbour service left on port 4691 by an earlier session answered for development | The first check of development failed, there was nothing to go back to, and development was `broken` with that reason in `ctl status`; merges went on (29 merged in 8.5 min). The run was stopped and run again on other ports. | work-release, f2's first-deployment rule |

One defect the faults showed, fixed test first: docs/work.md said an alarm shows as `paused` in `runline work ctl status`, and status said nothing of any pause. It now lists each pause, the merger's with its why. The leak fault run again at `c623f8b` shows `paused: harbour, by the merger: the remote's env/production moved ...`.

## What this does not show

- **Real agents.** The agent is a script that takes a fixed 20 s, never fails unless told to, and whose reviews never find anything, so no `fix` attempt ran. Real agents vary, run for minutes, and fail in ways a script does not.
- **Real machines.** Both machines are processes on one Mac, and ssh is a script that runs the forced command. No network latency, no clock skew, no lost link: the "killed machine" is a killed process on a machine that kept running. CPU and disk were shared by every agent, suite and service.
- **Linux.** Nothing here ran on Linux.
- **Usage pacing.** No agent reported usage.
- **The protection of the remote.** The leak fault pushed `env/production` because the suite could reach the remote's path on disk: the merger saw it after the fact and stopped. A suite that pushes from a work machine, where the attempt's own tests run with the machine's push rights, is outside the merger's window; only branch protection on the server stops that (docs/work.md, "What runline cannot protect").
- **Spread.** Two runs a setting. They agree to 0.1 %, which says the runs are deterministic on this script, not how a real run spreads.
- **Other plans.** This plan's chain caps four slots at about twice one slot; a plan with more independent groups would gain more from slots, and one whose tasks run the full suite would gain from the skipped suite.

## Again after runline-runners

The same four runs, `tools/measure-ab.sh` with the settings above, at runline `68d4c7d` (branch `work-integ4`, the runners wave integrated) and harbour `9c097ed`, the demo before that wave's own commits, so only runline changed. 2026-12-05, load at the starts 3.9 to 13 (macOS indexing and XProtect at 35 to 75 % of a core).

| Run | Setting | Tasks an hour | Ready to merged, median | To production on the head | Before (integration 3) |
| --- | --- | --- | --- | --- | --- |
| A1 | alpha 2, beta 2 | 202.9 | 3.3 min | 656 s | 204.9, 3.3 min, 654 s |
| A2 | alpha 2, beta 2 | 203.5 | 3.3 min | 654 s | 204.7, 3.3 min, 649 s |
| B1 | alpha 1 | 121.2 | 7.2 min | 978 s | 121.2, 7.2 min, 988 s |
| B2 | alpha 1 | 121.3 | 7.2 min | 980 s | 121.1, 7.2 min, 979 s |

No attempt failed or was requeued; production ended on the integration head every time; `--compare` says each pair agrees within a tenth. Against integration 3, tasks an hour moved by −1.0 % to +0.2 % and time to production by −1.0 % to +0.8 %, the medians did not move: the wave cost nothing measurable. A1 started at load 10 to 13, three times the proof's, and lost 1 % at most.

## Merges in batches of three

Setting A only (alpha 2, beta 2), the settings above, at runline `005d13d` (branch `merge-batch-impl`) for every run. X is harbour `3f572d6` as it is (`merge.batch` 1, the merger as before); Y is the same harbour with `merge: { batch: 3 }` added and nothing else (`aab1c6d`, a local bench branch). Interleaved X1 Y1 X2 Y2, 2026-12-04, load at the starts 5.7 to 11.6.

| Run | merge.batch | Tasks an hour | Ready to merged, median | The merge queue | Suite and review of the merge | Idle slot time | To production on the head |
| --- | --- | --- | --- | --- | --- | --- | --- |
| X1 | 1 | 201.1 | 3.4 min | 10.5 min | 6.5 min | 57 % | 666 s |
| Y1 | 3 | 220.0 | 176 s | 160 s | 7.3 min | 53 % | 592 s |
| X2 | 1 | 198.1 | 3.5 min | 11.9 min | 6.9 min | 57 % | 664 s |
| Y2 | 3 | 212.6 | 166 s | 136 s | 7.3 min | 54 % | 598 s |

29 merged each run, no attempt failed, no batch was red, production on the integration head every time. `--compare` says X1 and X2 agree within a tenth, and so do Y1 and Y2. Batches of three cut the merge queue by about three quarters, the median from ready to merged by about a fifth, and the time to production by 10 to 11 %; tasks an hour rose 7 to 9 %. A simulation calibrated on the runs above had predicted 17 % to the last merge: the order between tasks (about 67 min of item time in every run) now bounds the run, and batching does not shorten it.
