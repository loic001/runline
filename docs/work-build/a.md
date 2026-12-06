# Part A: the queue

Goal: turn the open tasks of the changes a project lists into items that machines can take, without a second task list and without placing a task that waits for a person. Tasks 2.1 to 2.5 of `openspec/changes/runline-work/tasks.md`. Spec: `specs/work-queue/spec.md`.

## Files you own

- `src/work/core/queue.js`
- `src/work/core/numbers.js`
- `src/work/project.js`
- `test/work/queue.test.js`, `test/work/numbers.test.js`, `test/work/project.test.js`
- new fixtures under `test/fixtures/work-queue/`

## Files you read only

`src/work/core/types.js`, `src/work/core/work-file.js` (`readWork`, `sameFolder`), `src/core/eta.js` (`waitsFor`), `src/adapters/lib/tasks.js` (`parseTasks`), `src/work/git.js`, `test/work/fakes/repo.js`.

## Functions you fill

| Function | Task |
| --- | --- |
| `readTasks(text, change)` | 2.1 |
| `buildQueue({ work, tasks, active })` | 2.1, 2.3, 2.4 |
| `personReason(task, people)` | 2.2 |
| `foldersOverlap(a, b)` | 2.4 |
| `highestPresent(files, pattern)`, `reserve(input)`, `numberedName(pattern, number)` | 2.5 |
| `readProject(folder, { git })` | 2.1 |

## What you call of the others

Nothing. Your pure files take snapshots; `readProject` reads git with `src/work/git.js`.

## Who calls you

- B's coordinator calls `readProject` for each project, `buildQueue` at each tick, `reserve` and `highestPresent` before it builds specs.
- B's `place` calls `foldersOverlap` so two runs that share a folder never start in one tick.
- The page (6.3) will read the queue from `status.json`, never from your code.

## The contract

`test/work/contracts/queue.test.js` runs against your `buildQueue` as soon as it stops throwing. Read the decisions on owners and independent groups in `docs/work-architecture.md` ("Decisions taken", "Open" 1 and 2): build them as written there.

## Choices

- **No import of `src/core/eta.js`.** `src/work/core` imports only itself (boundary test), and `eta.js` names a real person in its rules. `personReason` has its own three cases: a heading ending "(a person)" (case does not matter), a name of `people` as a whole word in the title (case does not matter), and a title carrying `[blocked: why]` or `(blocked: why)`. The generic words of `eta.js` ("decision", "approval") are not used: the spec names three cases only.
- **The project's block** is written in the task line itself, `[blocked: why]`. work.yaml has no key for it and a `Task` has no field for it. To be confirmed by a person.
- **A task for a person holds the tasks after it.** It is no item, but it is an open task: the next open task of the same line of work waits for it (`order`, `after` its id), so "answered, the tasks after it come back" holds. A `depends` on such a task waits for it too.
- **Lines of work.** The groups a change lists in `owners` are independent (docs/work-architecture.md, settled point 2). Each group is one line; a task waits for the open task before it in its line. A change `owners` does not name is one line across all its groups. An `owners` key `3.1` (two numbers) is matched before `3`.
- **Warned change** (2026-12-06, it was a refused change and stalled a change for a day unseen). A change `owners` names, with an open task in a group that has no key, runs as one line and gives one `WarnedChange` (`group 3 has no owner in owners.billing`, or `groups 3 and 5 have ...`, followed by `: the change runs as one line`); its items and person waits are listed as for any change. A fully ticked group needs no owner.
- **One wait per item, in this order:** `order`, then `depends`, then `owner`. A later wait shows once the earlier one clears.
- **`depends`** waits only while the named task is open in a listed change; an archived change, a missing `tasks.md` or a ticked task counts as done.
- **`active`** items hold their folders even when their task is already ticked; their folders come from `owners` by their id, so an item no longer in `tasks` still blocks. An item does not wait for itself. Folder overlap among items that are all ready is left to placement through `foldersOverlap`, as the architecture says.
- **`foldersOverlap`** gives the deeper folder of the first overlapping pair (the contested one). The root `.` holds everything.
- **`numbered`** of an item: the resources whose folder is equal to or below one of its owned folders.
- **Tasks without a number, with a number that is not a plain one (`04.2`), or a repeated number** give no task (the first of a repeated number stays). Tasks are ordered by number, not by line.
- **`reserve`** counts `held` and `merged` numbers as in use, `released` ones not: a released number comes back only when nothing higher is in use. An item holding a `held` or `merged` number gets none. It does not release anything: B writes that.
- **`highestPresent`** counts a file only when its digits have exactly the width of the Ns; `*` stands for any text; a path counts by its file name.
- **`readProject`** reads the work file first on `origin/HEAD` (else `HEAD`) to learn the integration branch, then again on `origin/<integration>`, which is the truth. A failed fetch, a missing work file, a missing integration branch or a missing `agents.rules` file gives `work: null` and one problem with words; it never throws for git. A missing rules file refuses the project, because agents would run without the rules. `numberedFiles` holds file names only.

## For the integrator

- `QueueInput.active` must hold the items with a live attempt or a finished one waiting to merge (B builds it from `attempts` and `merges`).
- `buildQueue` returns persons and refused for a project; a refused change has no persons listed.
- B's `place` must call `foldersOverlap(a.folders, b.folders)` for items started in one tick.
- B should treat `snapshot.work === null` as a stopped project (its `problems` say why, including a failed fetch), not as an empty queue.
- docs/work.md could add the `[blocked: why]` mark under `people`, once a person accepts it.
- tasks.md: 2.1 to 2.5 are ticked in this branch.

## Asked of the integrator

Nothing: the shared shape fit.
