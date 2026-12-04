# runline-runners: the foundation

Goal: the shapes every part of `openspec/changes/runline-runners/` builds on, then its group 1 (agents and tags in the two files) and group 3 (the fix loop), so that four builders work at once on the rest. Branch `work-n1`, from `main` da54ed9.

| Part | Sheet | Builds |
| --- | --- | --- |
| P | [p.md](p.md) | the runner table's readers and command lines, the agent in the orders, protocol v2 on the wire, placement by runner account (group 2 but 2.5) |
| Q | [q.md](q.md) | script and research tasks, evidence (groups 4 and 5) |
| R | [r.md](r.md) | `runline work plan` (group 6 but 6.4) |
| S | [s.md](s.md) | `runline work local`, init's ready fleet, the documents (group 7, group 8 but 8.3) |

The shapes are in `docs/work-architecture.md`, section "runline-runners", and in `src/work/core/types.js`.

## Rules for every part

- Edit only what your sheet owns. Where two sheets name one file (`attempt.js`, `core/attempts.js`, `coordinator.js`), each names the functions it may change: change no other.
- Start every task with a failing test. Agents are fakes (`test/work/e2e/agent.mjs`, `test/work/fakes/agent.mjs`); no real agent runs.
- A skeleton throws `not built: <task>`. Leave none in your files when you are done.
- Do not edit `core/types.js`, `core/protocol.js`, `core/index.js` (but your own marked line), `test/work/contracts/`, `test/work/fakes/`. A shape that is wrong goes under "For the integrator" in your sheet, with the reason, and you build against your proposal behind a fake.
- Tick in `openspec/changes/runline-runners/tasks.md` only a line whose whole text a test of yours proved.
- `npm test` stays green, `test/work/boundary.test.js` included: `src/work/core` imports only itself, the page imports only `src/work/core`. No runtime dependency.
- Invented names only: projects atlas and harbour, machines alpha, beta and laptop, people maya and sam.

## Choices

Each names what it changed and why; a person may overturn each.

- **v1 still read, v2 written.** The design says a `v: 1` line is refused; the kickoff of this build says v1 is still read. Both hold: `parseReport` and `parseOrders` read `READS = [1, 2]` and keep the line's `v`, so the `inbox` and `orders` rows a coordinator kept across an upgrade still read, and every side writes `PROTOCOL = 2`. Refusing a v1 report on the wire, with "this coordinator speaks v2: update runline on beta", is `runSync`'s, P's task 2.2.
- **The reader's value is unchanged without the new keys.** `agents.use`, `agents.default`, `agents.review`, `agents.fixes` and `tests.named` appear in `readWork`'s value only when written, and their defaults are named only when `agents.use` is written. `agentsOf(work)` is the one place that knows them. So the five-line file and a file with only `agents.command` give the very value, defaults and `check` output they gave before (the tests of `work-file.test.js` and `check.test.js` hold this, unchanged).
- **`check` says the fix rounds only for a file that writes agents.use or agents.fixes**, for the same reason. The five-line file still gets 2 rounds; `docs/work.md`, "The agent contract", says so.
- **`nextRun`'s `fixes` is 1 when a caller gives none.** The coordinator and the merger give `agentsOf(work).fixes` (2 by default); the old tests of `attempts.test.js` call it without, and their sequences are today's, as task 3.2 asks.
- **A fix after review findings returns `findings`, after any other cause `found`.** So the run objects of today's tests are unchanged; `specOf` turns both into `spec.found`, a review's findings included, and keeps `spec.findings` for a v1 machine.
- **Who is found wanting.** A `reviewed` attempt with findings, or a `failed` one whose reason is in `WANTING` (`tests-red`, `named-check-red`, `conflict`, `red-merge`) and that has a `head`. `checks-red` (a protected file, a task list, the push) is never wanting: the design counts it a failure. A failure before the tick has no head, so it is never wanting.
- **What a round is.** A fix attempt that ended (done, failed, or reported reviewed) since the last work attempt ended. A requeued fix runs again from its last pushed commit with what it was told, and counts no round, as a requeued work.
- **The runner judges a conflict fix beside the head it merged.** Found by the e2e conflict case: the fix merges the integration head in, which brings other items' ticks into its task list, and the runner, comparing with the fix's own start, refused it (`checks-red`). It now compares with `onto`, as the merger compares with the integration branch (`attempt.test.js` 3.4 holds it, red without the change).
- **The order of the proofs.** A conflict fix that did not merge `onto` fails `conflict-unresolved` before its tests run, and that is a failure, not a round: a fix that ignores what it was told would otherwise loop on the tests. Named checks run after the owned tests, with the agent's environment, as a folder's suite; the first red one ends the proof.
- **A conflict keeps every file in conflict**, a task list among them, and the merge row stays `red` with the output, as before. Only the attempt's reason changed, from `red-merge` to `conflict`.
- **Fix rounds in the report** are counted from each fix attempt's `spec.found.cause`. `recordOf` kept no spec; it now keeps that cause only.
- **`machine.account` stays**, the first label the machine lists, so placement, status and the coordinator run as today. `accountsOf(fleet, machine)` gives the account per runner, Claude's by default. P moves the readers of `account` to it and deletes `account` in one wave.
- **A second account of one runner on a machine** is a rule between two places (the label's runner is written under `accounts`), so the schema accepts it and `check` refuses it, as `is not an account of this file`.
- **Agents in the schema** are a `oneOf` by runner, so a model or an effort a runner does not take, and `{model}` without a model, are refused by both. `default` and `review` naming an agent `use` does not declare, and `review` naming a script, are rules between two places.
- **Review by another family** (`reviewerOf`): among the agents of another runner, `agents.review` first, then `agents.default`, then the first in the file. A script never reviews and is never reviewed.
- **An item always carries `agent`, `checks` and `research`**, and a task always carries `line` and `tags`. Two tests that compared these shapes whole now name the new fields.
- **The e2e world's change.** `world({ search, check })` runs billing alone with both its groups, and tags a task `[check: lint]`; the work file names `tests.named.lint`. The scripted agent writes `RED`, `LINT` or `NOTES.md` on demand, and a fix removes the faults and merges the head it is told. The test of a red merge keeps passing: its item is now merged by a fix instead of a new work.
- **Two sentences of `docs/work.md`** that described the old loop (a conflict tried again from the new head, one fix after findings) now describe the fix loop. The rest of the documents is S's (8.1).
- **Attribution.** Commits end with `Co-Authored-By: Claude Fable 5.2`, as the kickoff asks.

## Ticked here

| Task | Test |
| --- | --- |
| 1.1 | `work-file.test.js` "1.1: ..." (four), fixtures `ok-agents`, `ok-agents-own-line`, `no-agents-shapes`, `only-agents-unknown` |
| 1.2 | `hosts-fleet-yaml.test.js` "1.2: ..." (two), fixtures `ok-runners`, `no-runners-shapes`, `only-runners-twice` |
| 1.3 | `queue.test.js` "1.3: ..." (three) |
| 1.4 | `schemas.test.js`, every fixture and every one-place change of each valid fixture, with the new fixtures |
| 1.5 | `check.test.js` "1.5: ..." (two) |
| 3.1 | `attempts.test.js` "3.1: ..." (three), `merge.test.js` "3.1: a red merge keeps the head", `attempt.test.js` "3.1: red owned tests ...", `contracts/protocol.test.js` "v2: ..." |
| 3.2 | `attempts.test.js` "3.2: ..." (six), with `fixes` 0, 1 and 2 |
| 3.3 | `attempt.test.js` "3.3: ...", e2e "a red named check ..." |
| 3.4 | `merge.test.js` "3.4: ...", `attempt.test.js` "3.4: ...", e2e "a merge conflict that is not only ticks ..." |
| 3.5 | `proof.test.js` "3.5: ...", e2e "red owned tests ..." on the recorded run |

## Unverified

- A real agent fixing anything: every agent here is scripted.
- How a real agent answers "merge this head in" (`git merge <sha>` in its instructions).
- Linux; real machines.

## `npm test`, whole, twice

| Run | Head | Tests | Pass | Fail |
| --- | --- | --- | --- | --- |
| 1 | 4ab1e3d | 1608 | 1608 | 0 |
| 2 | 4ab1e3d | 1608 | 1608 | 0 |

The base, da54ed9, ran 1578 of 1578.
