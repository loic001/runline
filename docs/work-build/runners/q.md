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
