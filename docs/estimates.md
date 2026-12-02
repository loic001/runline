# When the work ends

Loïc, 2026-12-02: a time to finish, reliable and honest, per change, per project and for all. Measured, never guessed. `src/core/eta.js` does it all, pure, in the page as in the tests; `test/eta.test.js` checks each part.

## What is measured

A **duration** is the time a finished task took:

- **start**: the first sign of an agent that took the task: the start of its transcript. An agent takes a task when it was asked `Task 2.3 of buyer-trust-score` (what the lane runners write; `src/adapters/claude/task.js`). Without such an agent, the time a lane file gives (below). Signs after the tick do not count: they are fixes of a review.
- **end**: the commit that ticked its box: the author time of the commit that added its `- [x]` line to `tasks.md`. One `git log --branches -p -U0 -- openspec/changes` gives it for every task at once, which is what `git log -S'- [x] <id>'` gives task by task (`src/adapters/lib/ticks.js`). A tick taken back is forgotten, a tick given again after that takes the new time. The same tick added again without being taken back (on another branch, by a squash merge) keeps its first time: the later commit only carries it. A task is known by its change and its words, not by its number alone.

Only tasks with both ends, the start before the end, are kept. A finished task that waited for a person (below) is left out too: its time is the person's, and one such task of three days would make the P90 of ten-minute tasks; the estimate says how many were left out. A box ticked and not committed has no end yet. Agents are read for the last 7 days, so older tasks have no start. Changes that are archived are not read.

From **20 durations** on, those above the **95th percentile** are dropped, and the page says how many.

## What is left

Open tasks, less:

- tasks that **wait for a person**: their title names a person (`a person`, `someone`, `by hand`, Loïc, or a name in `people` of `runline.projects.json`), a decision, a signature, an approval, a go; or their lane file says they are blocked. They are listed apart, `waits for a person`, with the reason, and never enter the estimate. The page says how many there are: it is what limits the estimate most.
- lines that say a part of the plan cannot be read (`Its tasks cannot be read`, `OpenSpec counts 3 of 4`). They are neither work nor done, and the estimate says so. With nothing else left, the plan says `done as far as can be read`, or `its tasks cannot be read` when none can: never `all done`.

Words, not meaning: `the decision table` is taken as a decision. What is found is shown, so it can be seen.

### Lane files

`loop/lanes/<lane>.md`, in each worktree. Two forms are read:

```
- 2.3 started 2027-01-15T10:04:00Z               a start, with its time of day
- buyer-trust-score 2.4: started at 2027-01-15 10:30

## Blocked
- 3.1 needs a person to sign the labels.         blocked, until the next heading
- 2.2: blocked, no key for the sandbox           blocked, anywhere
```

A date alone (`(2026-12-01)`) is not a start. A line without its change belongs to the change the lane file names most, when no other is named as often, or else to the one change that has this number.

## The pace now

- **throughput**: tasks ticked per hour over the last 6 hours, the last hour weighing 6, the one before 5, down to 1. Shown, not used by the estimate.
- **agents at work now**: those with a sign in the last 5 minutes, counted as tasks at work: for a plan, a project or all, the distinct tasks of it that a running agent took. Two agents on one task (a retry, a reviewer) are one lane; an agent on no task (a chat, a review) is none, and the project and all say how many were left out. So a project never finishes before the one plan it holds.

## The estimate

A simple Monte Carlo, 1000 runs. Each run draws, for each task left, one of the measured durations, and gives it to the agent that is free first among the agents at work now (one when nobody works on it now, which is said). A run ends when its last task does. Of the 1000 ends:

- **P50**: half of the runs end before; **P90**: nine of ten.
- both as a clock time (`finishes around 18:40 (P90 21:10)`) and as a duration (`in about 2 h 10 min`).

The durations drawn are those **of the change** when it has at least 8, else **of its project** when it has 8, else **of all** when there are 3. The estimate says which, and on how many tasks it rests.

**Confidence**: low under 10 durations, medium under 30, high from 30. **Under 3 durations, no estimate at all**: `not enough finished tasks yet`.

The draws are seeded (mulberry32, one fixed seed): the same state gives the same words, on the page and in the tests, and the page does not flicker. It is computed again when the state changes, and once a minute.

## What it does not know

- A task already begun counts as a whole task.
- Agents do not all work at the same speed, nor on tasks of the same size: the draws mix them.
- Tasks wait for each other in a plan; the runs do not know it, so the finish can come later.
- A person who answers sooner or later moves everything. That is why those tasks are left out and counted apart.

## On the page

- On each plan: `2/5 · finishes around 18:40 (P90 21:10) · based on 23 tasks · medium`, and `3 wait for a person`. The plan opened lists them apart, with why.
- At the top of the board: tasks done and the finish of the project in view, or of all; the plans table gives each plan's, `~18:40 (P90 21:10)`, the stuck first, then the latest finish.
- `How the finish is estimated` says this in four lines.
