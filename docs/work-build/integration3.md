# Integration 3: f1, f2 and s1 made one, the suite made trustworthy, then measured

Goal: one runline with the merge-side security fixes (f1), the release and fleet fixes (f2) and the speed wave (s1), a suite that passes whatever the hour and the load, a measured answer on the demo, and the faults of task 6b.4 through the real program.

Branch `work-integ3`, from `main` 167026a. Demo: `runline-demo` on `main`.

## What was merged, and how the shared files were settled

f1, then f2, then s1, each a merge commit.

| Merge | Conflicts | Settled |
| --- | --- | --- |
| f1 | none | |
| f2 | `docs/work.md`, `core/attempts.js`, `core/init.js`, `core/types.js` | `FAIL_KINDS` holds both `refused-merge` (f1) and `wrong-end` (f2), and `failWords` says both. The protocol now refuses a `wrong-end` without the kind of attempt it did not fit (f2 had not checked `of`; test first). docs/work.md: f2's shape of `people`, f1's `sh -c` tests, f2's 64 KB rules, `guard` with f1's `mergeEnv` and f2's "blockHosts read, not enforced". The ctl paragraph is f2's (with `unpause`, `repair` and the forced command), after f1's paragraph on refusals. |
| s1 | `coordinator.js`, `core/placement.js`, `ctl.js`, `merge.js`, `release.js`, `docs/work.md`, five test files | Below. |

**s1 against f1 and f2.**

- `coordinator.js`: f1's per-item `specFor` (an item whose attempt cannot be named stops alone) keeps s1's `behind` on each run. The merge review runs in f1's check folder outside the root, with PATH only, and rings s1's wake when it ends. The merger gets f1's `checks` and s1's `onEnd` and `say`.
- `merge.js`: f1's isolated merge (check repository, `checkEnv`, the remote's heads read before the suite and after the review, the alarm, the push of the very tree tested) with s1's skip and back-to-back start. After an alarm the step throws before it starts another merge, and the pause stops the next step: s1's "start the next merge at once" does not pass an alarm.
- `ctl.js`, `release.js`: both imports and both doc lines. s1's ctl test used `--as maya` in a session, which f2 refuses: it now goes through the forced command.
- `merge.test.js`: f1's test of a remote that moved during the suite (an alarm) replaces s1's version of it (a race that merges again), since f1 changed the contract.

## The seams, each with a test written first

| Seam | What was wrong or unproven | Now | Test |
| --- | --- | --- | --- |
| No second suite on one tree, against f1's isolation | s1 skipped the merge suite when the attempt said it ran `tests.full` green on the merge's tree. The machine ran it with the agent's whole environment (less `removeEnv`), the merge with `checkEnv`: a suite green with the machine's secrets could skip a suite that would be red from nothing. `git status` did not count ignored files, so an agent could plant one (say in `node_modules/`) that the merge's copy lacks. | A machine runs the full suite as the merge does: `checkEnv` with the spec's new `mergeEnv`, an empty HOME and TMPDIR of the attempt's own, after the agent ended. It reports `{ command, tree, env }`, `env` a sha256 of the environment without HOME and TMPDIR (`suiteEnvId`). The tree counts only when no file is beside the commit, ignored ones included. The merger skips only when the tree, the command and its own environment's id are the same. Both sides set `RUNLINE_ATTEMPT` to the attempt, so a `ctl` the suite calls is an attempt and never acts, on the machine and in the merge. | attempt.test.js: an ignored file left; the full suite sees no token, `CI` from `mergeEnv`, the attempt mark, an empty HOME. merge.test.js: another environment runs the suite; a skipped suite still sees `env/production` pushed during the review and raises the alarm. protocol: `tested` without `env`, or with a malformed one, is refused; orders without `mergeEnv` are refused. |
| Event-driven loop, f1's remote check | | The check sits inside the merge job, before the suite and after the review, whatever wakes the step. | The skip test above; f1's alarm tests pass with s1's back-to-back start. |
| Event-driven loop, f2's backoff | A ring brings a step at once: would a ring retry a stage that could not run before its wait is over? | No: `step` returns while `now < retry.next`. | release.test.js: steps at the same instant and just before the end of the wait read the remote no more; the next try comes at `next`, and the wait doubles. |
| Event-driven loop, crash at any write | s1 adds the `decided` mark, read by sync. | It is written in the tick's one transaction with the orders. | coordinator.test.js "a crash at any write of a tick converges" passes with it among the writes, both on the fakes and on the real queue and pace. |
| `refused-merge` and `wrong-end` | | Both known kinds, both checked by the protocol, both counted in the report's causes. | protocol and proof tests. |
| f2's forced-command callers | The demo's run script approved with `ctl ... --as maya` in a session, which f2 refuses. | `tools/run-local.sh` acts as maya through `SSH_ORIGINAL_COMMAND` and `--as maya`, as her key's forced command would; status and items are a session's. The e2e world already used the forced form. | The smoke run below: four approvals by maya applied. |
| s1's chain-first order and `whyNotStarted` | | The coordinator gives `place` and `whyNotStarted` the same runs, `behind` included. | placement.test.js (s1): of two runs that want one folder, the one with more behind takes it and `whyNotStarted` names the folder for the other. |

## The suite, made trustworthy

| Test | Cause | Fix |
| --- | --- | --- |
| Three page tests, after midnight | The test read the wall clock; near midnight the estimate fell on the next day and the page wrote `Dec 4 00:58`, where the test expects `HH:MM`. | The page's server clock in the test runs from noon today at the real pace (set to 23:40, the same test fails). The page now says `tomorrow 00:58` for the next day and the date beyond: at 23:30 a bare 00:58 reads as gone, and a date asks the reader to know today's. |
| Release tests under load | `settle` stopped after 300 ms with no change while git still ran. | It waits for the runner's jobs to end, or for a call the test holds on purpose (the fake shell says when one waits). |
| The real coordinator and machine e2e test | Stopped its processes only on success; a timeout left them running and the file open (cancelled). | Stopped in a `finally`, within 20 s; the wait for the attempt is two minutes. A forced failure ends in 4 s. |
| "250 KB … not as its square" | Wall-clock time of the parser, and a 1500 ms bound, on a shared machine. | The process's CPU time, best of three alternated. |
| e2e rounds held behind a merge (`roundWithin`, 20 s) | A time bound used as the proof. | The hold is the proof; the bound is two minutes, a hang detector. |
| Contract seams on the fakes only | The 38 tests of the fleet harness (coordinator, seams, status) ran only on `fakeBuildQueue` and `fakePace`. The contracts in `test/work/contracts` already run each body on the fake and the real part (26 and 26). | `test/work/real-cores.test.js` runs the 38 again on the real `buildQueue` and `pace`; the harness's work file is the real reader's. |

Found on the way: f1's check folder (a copy of the merged code, an empty HOME and TMPDIR) stayed in the system's temporary folder after each merge, 573 of them after a day of test runs. The merge job now removes it when it ends.

<!-- RESULTS -->
