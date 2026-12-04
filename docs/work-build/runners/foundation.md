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
