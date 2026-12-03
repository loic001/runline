# Building `runline work` in five parts

Five builders fill the skeletons at the same time, one part each. Read `docs/work-architecture.md` first, then your own sheet.

| Part | Sheet | Builds |
| --- | --- | --- |
| A | [a.md](a.md) | the queue: items, person waits, order, owners, numbers |
| B | [b.md](b.md) | the state, the lock, the coordinator, sync, the machine agent, placement |
| C | [c.md](c.md) | the attempt runner, the attempt policy, usage and pacing, logs |
| D | [d.md](d.md) | the merger and ctl |
| E | [e.md](e.md) | the release: stages, the stage runner, approvals, stage branches |

Rules for every part:

- Edit only the files your sheet owns. Read the rest.
- Start every task with a failing test, as `tasks.md` asks. Put your tests in the test files your sheet names.
- Fake the other parts with `test/work/fakes/`. A function of another part throws `not built` until its builder fills it, so never call it unfaked in your tests.
- Leave no `not built:` in your files. When none is left, the contracts of your seam run against your code instead of skipping.
- Do not edit `test/work/contracts/`, `test/work/fakes/`, `src/work/core/types.js`, `src/work/core/protocol.js` or `src/work/core/index.js`. If a contract or a shape is wrong, write it under "Asked of the integrator" at the end of your sheet, with the reason, and build against your proposal behind a fake.
- Do not tick `openspec/changes/runline-work/tasks.md` and do not edit `docs/decisions.md`. Write your decisions under "Decisions" at the end of your sheet. The integrator folds them in.
- `npm test` stays green, and `test/work/boundary.test.js` passes: `src/work/core` imports only itself.
- Invented names only: projects atlas and harbour, machines alpha, beta and laptop, people maya and sam.
