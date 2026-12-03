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
- **A merge review asked twice.** D numbers a merge review above the item's attempts; after a push race the same review id comes back, and C's runner never starts an id twice. B's `reviewer` now keeps the verdict instead of forgetting it, so the same review gives the same answer, after a restart too.
- **`Placement` has no `drain` kind.** No part gave it. A drain is written on the machine row, by ctl and from wrong accounts.
- **`release:` in fleet.yaml** is read and checked against the machines of the file; without it, the release machine is the coordinator. It is not named among the defaults, so `runline work check` prints the same for fleets that do not write it. A release machine other than the coordinator runs nothing yet: the stages run in the coordinator process.
- **`agents.command` and `release` are named defaults** of work.yaml. The whole example of docs/work.md, the `ok-whole` fixture and init's template write both, so "the whole file takes no default" holds.
