# Integration of the five parts

The branches work-a to work-e were merged into work-integ, one by one, with their history. Only `openspec/changes/runline-work/tasks.md` was touched by more than one part; git merged it without a conflict, and the result is the union of every tick and note.

## Choices

Each was decided here, without asking, and a person may overturn it.

- **One pause name.** A pause is the meta row `paused:<project>`, or `paused:*` for all, as B reads it. D's ctl wrote `pause:`; it now writes `paused:`.
- **One state path.** `STATE_FILE` is `.runline/state.db` from the folder of fleet.yaml, defined once in `src/work/state.js`. ctl, sync and the coordinator read it there. D's guess, `state.sqlite`, is gone.
- **Where a requeued work resumes.** From the attempt row's `pushed`, the last commit its machine reported, which B already wrote on every report. C's `nextRun` read a `head` in the requeued life that nobody wrote, and B's coordinator had its own copy of the rule. `nextRun` now reads `pushed`, and the coordinator's copy is gone.
- **A spec gets the whole run.** The coordinator passes `nextRun`'s answer whole to `specOf`, so a review is told its `base` and a fix its `findings`.
- **Reservations of a merged item.** The coordinator moves an item's `held` reservations to `merged` once its `merges` row is `merged`. A's `reserve` already counts `merged` numbers as used.
- **Where a task is live, in ctl.** `ctl status` adds one line per stage, `live in <stage>: <items>`, from E's `whereIs`. ctl's rules are pure, so a merge commit's containment is read from the merge order of its project, not from git: the merger merges one at a time onto the integration branch, so a later merge holds every earlier one. Two merges of one project in the same millisecond would be ordered arbitrarily.
- **A merge review asked twice.** A merge review is numbered `m<n>` after the attempt it merges (w1: never an attempt's `a<n>`); after a push race the same review id comes back, and C's runner never starts an id twice. B's `reviewer` now keeps the verdict instead of forgetting it, so the same review gives the same answer, after a restart too.
- **`Placement` has no `drain` kind.** No part gave it. A drain is written on the machine row, by ctl and from wrong accounts.
- **`release:` in fleet.yaml** is read and checked against the machines of the file; without it, the release machine is the coordinator. It is not named among the defaults, so `runline work check` prints the same for fleets that do not write it. A release machine other than the coordinator runs nothing yet: the stages run in the coordinator process.
- **`agents.command` and `release` are named defaults** of work.yaml. The whole example of docs/work.md, the `ok-whole` fixture and init's template write both, so "the whole file takes no default" holds.
- **The merger and the stage runner work in a clone of their own**, `<root>/.runline/clones/<project>`, made at the first tick that reads the project. D's merger resets and cleans the folder it is given, and the coordinator gave it the person's checkout, which by default is also the folder of fleet.yaml and the state.
- **The release environment is the coordinator's whole environment**, as E asked ("PATH included"). B had passed PATH alone. The coordinator is meant to run as its own user (5.5), so its environment is the one releases may read.
- **A machine's runner works under the machine's root**: clones at `<root>/<project>`, attempts under `<root>/.runline/attempts/`, as settled point 6 says. B had given it `<root>/.runline/attempts`, which nested `.runline/attempts` twice.
- **The merge review waits by a function**, `reviewWait`, by default two seconds of the clock. The merge job waits for the merge review (w1: the tick no longer waits for the merge), so on an injected clock it would wait for time that never comes; a test polls the review process on real time instead.
- **The merger no longer cleans its clone at every step.** `merge()` cleans before it merges, and a half merge is cleaned by its recovery, so the step's own clean was a cost of four git calls a tick with nothing to merge.
- **A lost state gets its merges back** from the merge commits of each integration branch, whose subject the merger writes as `Merge <item> (<attempt>)` (`mergeSubject` and `parseMergeSubject` in merge.js, one place). Their `at` is the coordinator's clock just before the rebuild, one millisecond apart in branch order: git's dates are another clock, and the stages take the newest merge by `at`. The stages then deploy the newest merged commit again, production after a new approval. Stage runs are not rebuilt.
- **An attempt id ordered again after its result was acked** is answered `requeued` (`lost`) by the runner, never run again. Only a coordinator that lost its state does that: a rebuild numbers new attempts above the attempt branches, and a review has no branch.
- **The release stays in the coordinator process.** `runline work coordinator` starts the stage runners only when the fleet's release machine is the coordinator; otherwise it says that no release worker runs yet.
