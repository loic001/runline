# Part Q: script and research tasks, evidence

Goal: a plain command and a research question run as tasks through the same queue, slots, time limit and proof as an agent's work, and every test and check command that proved a task is kept with it, shown and carried on its merge commit. Tasks 4.1 to 4.3 and 5.1 to 5.3. Specs: `specs/work-task-kinds/spec.md`, `specs/work-evidence/spec.md`.

Read first: `docs/work-architecture.md`, section "runline-runners", then `foundation.md` beside this sheet.

## Files you own

- `src/work/core/evidence.js`, `src/work/kinds.js` (skeletons, fill them)
- in `src/work/attempt.js`: `proof` (evidence records, the script commit, the research proof) and `verdict`'s callers; not `agentArgs` nor `heard` (P)
- in `src/work/core/attempts.js`: `specOf`'s `research` field, `instructions` for `kind: research` and `kind: plan` head lines, `verdict` for research
- `src/work/core/status.js`, `src/work/core/proof.js` (the evidence lines only; fix rounds are written), `src/work/merge.js` (the trailers, the merge's own evidence), `src/work/state.js` (`rebuild` reads the trailers), `docs/contract.md`
- `test/work/evidence.test.js` (new), `test/work/kinds.test.js` (new), `test/work/status.test.js`, `test/web/work.test.js`
- the page (`src/web`), the item's details: evidence per item

## Functions you fill

| Function | Task |
| --- | --- |
| `commitScript({ tree, spec, git })` in `kinds.js`, called from `proof` when `spec.agent?.runner === 'script'` and the script ended 0 | 4.1 |
| `nextRun` already sends a done attempt to review: for a script, no review attempt. Add the rule in `nextRun` as one row: a `work` done whose `spec.agent.runner` is `script` goes to the merge | 4.1 |
| `researchPath(change, task)` is written. `specOf` sets `research` from `item.research`; `researchProof(facts)`; a research attempt runs no test | 4.2 |
| `instructions`: `kind: research` (its document's path in the text) and `kind: plan` | 4.3 |
| `evidenceOf(ran)`, one record per command run in `proof` (owned tests, named checks, the full suite) and in the merge job | 5.1 |
| `trailersOf(records)` on the merge commit, `readTrailers(message, commit)` in `rebuild` | 5.2 |
| `statusOf`: each item's last evidence; `reportOf`: commands, codes and times per merged task; the page's drawer | 5.3 |

## What you call of the others

| From | Call | Built |
| --- | --- | --- |
| foundation | `Item.research`, `Item.checks`, a research task on a script agent waits for a person | yes |
| foundation | `spec.checks` run after the owned tests in `proof`; `tests-red` and `named-check-red` carry their command | yes |
| foundation | `Evidence` in `types.js`; `evidence` read on done and failed reports by `parseReport` | yes |
| foundation | `FailReason` `research-scope` | yes |
| P | `spec.agent` with `runner`; until P lands, test with a spec that carries `agent: { name, runner: 'script', model: null, effort: null, argv }` | no |

## Who calls you

The machine's runner calls `commitScript`, `evidenceOf`, `researchProof`. The merger calls `trailersOf`, `rebuild` calls `readTrailers`. `statusOf` and `reportOf` are read by the page, `ctl status` and `runline work report`.

## For the integrator

- `core/index.js` exports `TAIL_LINES`, `TAIL_BYTES`, `researchPath`, `evidenceOf`, `trailersOf`, `readTrailers`, `researchProof`. Add anything else on the line marked `// Q`.
- `docs/work.md`: script tasks, research tasks, evidence in the report. Lines for S, under "For the integrator".
- `nextRun` is the foundation's: keep its fix loop table green (`test/work/attempts.test.js`) when you add the script row.

## For the integrator (from the build)

- **Shared files changed, the smallest change each:**
  - `src/work/coordinator.js`, `integrationMergesOf`: the log reads `%H%x1f%B%x1e` and each merge carries its whole `message`, so `rebuild` (state.js) reads its `Tested:` trailers. Nothing else of the file.
  - `src/work/attempt.js`, `attempt()`: the `runProgram` call of the agent passes no `onLine` for a script (`spec.agent?.runner === 'script'`), so a script's output is never read for usage or limits. P's `heard` is untouched; when P moves `heard` to `readLine`, the script row's readers (`none`) give the same, and this guard can go.
  - `src/adapters/work.js`: `items[].evidence` and `merged[].evidence` (`{ command, code, ms, tail }`, 40 at most, cleaned) reach the page; `test/work-adapter.test.js` compares `merged` without `evidence`.
  - `test/work/rows.js`: item 1.1's first attempt is now `tests-red` with its head and evidence (it was `not-ticked`, which cannot have run a test), and the merge of 0.9 carries evidence, so the contract test sees every new field written.
  - `test/work/e2e/world.js`: options `use` (agents of `agents.use` beside `scripted`, the scripted agent, as block maps: a flow map refuses `{file}`), `tags` (a tag per task of billing; `check` is one of them now) and `files`.
  - `test/work/e2e/agent.mjs`: `kind: research` writes the document its text names and ticks; `code: true` also writes `code.js`.
  - `test/work/attempts.test.js`: the whole-spec comparison names `research: null`.
- **Types to fold into `core/types.js`:** `Merge.life` of `merged` and `red` takes `evidence?: Evidence[]` (merged: the records its trailers carry; red: its suite's). A rebuilt merge takes `message?: string` on the way in only; it is never stored.
- **A reason to add:** a research attempt whose document is missing, empty or was there before fails `no-commit` today. A reason of its own (`research-empty`, "a research task left no document at <path>") would read better; it needs `FAIL_KINDS`, the protocol and `failWords`.
- **`kind: plan` (R):** `instructions` gives `kind: plan` and a short body (the goal from `spec.title`, write only `openspec/changes/<change>/`, commit nothing) for a spec of kind `plan`. R may keep its own `planInstructions`: the runner writes `instructions(spec)`, so R either passes a spec whose `title` is the goal or asks for a spec field the runner prefers.
- **Lines for S (`docs/work.md`):**
  - Script tasks: an agent of runner `script` runs its `command` with no model in the attempt's checkout; when it ends 0 the runner commits what changed, the task's title as subject and its line ticked, then runs the owned tests and checks as for any work. Its output is its log, never read for usage. It has no review attempt; its merge still runs the suite and the merge review.
  - Research tasks: `[research]` is told `kind: research` and the path `openspec/changes/<change>/research/<task>.md`; it runs no test; it is done only when that document is new and not empty, the task ticked and nothing else changed, else `research-scope` (the other files) or `no-commit`. It is reviewed like any work.
  - The agent contract: `kind` takes `work`, `research`, `fix`, `review` and `plan`.
  - Evidence: each test and check command the runner or the merger runs gives a record (command, exit code, time, the commit and tree, the last 20 lines redacted, 2 KB at most). The merge commit carries `Tested: <command>, exit <code>, <time>` per record, the attempt's then the merge suite's (`41s`, `3m12s`, `1h02m03s`). A rebuilt state reads them back without the lines. `runline work report` ends with "tested, per merged task".
- **e2e of a script task:** `test/work/e2e-kinds.test.js` "4.1 e2e" is skipped until `argvOf` stops throwing (P). It passed in this session with P simulated (an `agent` built in `specOf` from `agentsOf(work).use[item.agent]`, `argv` the command split), then the simulation was removed.

## Choices (part Q)

- **One commit for group 4, one for 5.1 and 5.2, one for 5.3**, not one per task: the three tasks of group 4 change the same functions (`instructions`, `proof`, `specOf`), and 5.1 and 5.2 the same merge job.
- **A script's fix is not reviewed either**: `nextRun` sends any done attempt whose `spec.agent.runner` is `script` to the merge, work or fix, since a script task has no review attempt.
- **A script that changed nothing** fails `no-commit`; the runner ticks only when the script changed something, so a tick alone is never a script's work.
- **Research is proved from the start of its work**: a fix of a research task is judged from `spec.base` (where its work began), so its document is still new; a conflict fix from `onto`.
- **A document missing, empty or already there** fails `no-commit` (see "A reason to add").
- **Evidence durations** are read on the runner's and the merger's clock (`clock.now()`), as every time of the runner; on the e2e world's fake clock they are 0.
- **A command that did not start** (no shell) has no record; one that ran to a time limit has one, with its code.
- **The merge commit is written again with its trailers** (`git commit-tree`, the same tree and parents) after the suite and the review pass and the clone is checked, and that commit is pushed: the tree tested is the tree pushed, and `mergeCommitOf` (second parent) still finds it. A merge with no record keeps its plain commit.
- **The merge row carries what its trailers carry** (the attempt's records, then the suite's, the suite's `head` the pushed commit), so a rebuilt row and a lived one say the same, the lines aside. A red merge row carries its suite's record only. A merge recovered after a crash reads its evidence from its trailers.
- **`items[].evidence` in status.json** is the newest non-empty list among the item's attempts and their merges, in attempt order; a review never has one. **`merged[].evidence` has no `tail`**: 100 merges of lines would weigh on a file written every 15 s; the lines stay in the state.
- **The report's list** is every task merged in the window, its merge row's records, else the merged attempt's, "nothing recorded" when neither.
- **The page** folds evidence in a `<details>` under the item or merge (a summary "tested: 2 commands, green" or "1 of 2 red", each command with its code, time and lines); no button, no form.

## Ticked here

| Task | Test |
| --- | --- |
| 4.1 | `kinds.test.js` "4.1: ..." (five: commit and tick, exit 2, protected file, no change and red tests, no review in `nextRun`); `e2e-kinds.test.js` "4.1 e2e" skipped until P, green with P simulated |
| 4.2 | `kinds.test.js` "4.2: ..." (three); `e2e-kinds.test.js` "4.2 and 4.3 e2e", "4.2 e2e: ... writes code" |
| 4.3 | `attempts.test.js` "4.3: ..." (two); `e2e-kinds.test.js` "4.2 and 4.3 e2e" (the scripted agent logs `research` from the head lines) |
| 5.1 | `evidence.test.js` "5.1: ..." (three); `merge.test.js` "5.1: ..."; `e2e-kinds.test.js` "5.1 and 5.2 e2e" |
| 5.2 | `evidence.test.js` "5.2: ..." (two); `merge.test.js` "5.2: ..."; `e2e-kinds.test.js` "5.1 and 5.2 e2e" (git log, then a deleted state rebuilt) |
| 5.3 | `status.test.js` (the fields against `docs/contract.md`, "5.3: ..."); `proof.test.js` "5.3: ..."; `test/web/work.test.js` "5.3: ..." (two); `e2e-kinds.test.js` "5.3 e2e" |

## Unverified

- A script task through the real coordinator in the tree as it is: it needs P's `spec.agent`.
- Real durations on a real machine (the e2e clock is fake; the runner test reads a real 0.2 s).
- How the page's evidence looks in a browser: checked on the fake DOM only.

## `npm test`, whole

| Head | Tests | Pass | Fail | Skipped |
| --- | --- | --- | --- | --- |
| 43e7c52 | 1635 | 1634 | 0 | 1 (the script e2e, until P) |

The foundation, 13a28c5, ran 1608 of 1608.
