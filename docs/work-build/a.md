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

## Decisions

## Asked of the integrator
