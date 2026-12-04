# Part D: merge and control

Goal: merge finished items into each project's integration branch one at a time, so the branch stays green and nothing protected changes; give every session one command to act on the work, applied in order and logged. Tasks 5.1 to 5.4. Task 5.5 (the coordinator's own user) is not yours. Specs: `specs/work-merge/spec.md`, `specs/work-control/spec.md`.

## Files you own

- `src/work/merge.js`, `src/work/ctl.js`
- `src/work/core/merge-order.js`, `src/work/core/ctl-rules.js` (except the entries of `RELEASE_VERBS`, which are E's)
- `test/work/merge.test.js`, `test/work/merge-order.test.js`, `test/work/ctl.test.js`, `test/work/ctl-rules.test.js`

## Files you read only

`src/work/core/types.js`, `src/work/core/release.js`, `src/work/core/attempts.js`, `src/work/git.js`, `src/redact.js`, `test/work/fakes/*`.

## Functions you fill

| Function | Task |
| --- | --- |
| `nextMerges(view, batch)` | 5.1 |
| `refusals(facts)` | 5.2 |
| `createMerger(deps)` | 5.1, 5.2 |
| the `decide` of `status`, `items`, `pause`, `resume`, `drain`, `retry`, `hold`, `log` | 5.3 |
| `parseRequest(argv, caller)`, `decide(request, view)` | 5.3, 5.4 |
| `callerOf(argv, env)`, `submit(state, request, now)`, `applyRequests(state, viewAt, now)`, `runCtl(args, io)` | 5.3 |

`decide` applies the rules every acting verb shares before the verb's own `decide`: an attempt never acts, and what `forbids` names is refused with the rule. Then E's verbs need no rule of their own for agents.

## What you call of the others

| Part | Call | Signature |
| --- | --- | --- |
| B | `State` | the interface in `types.js`; use `test/work/fakes/state.js` |
| C | `nextRun` | `({ attempts, control, allowed }) => ...`; the merger takes items whose answer is `merge`. Take it as a dep of `createMerger`. |
| C | a review agent | `review(spec, cwd) => Promise<{ findings: string[] }>`, a dep of `createMerger` |
| E | `RELEASE_VERBS` | spread into `VERBS`; its `decide` throws until E builds it |

## Who calls you

- B's coordinator calls `applyRequests` at each tick and steps one merger per project.
- E's stage runner reads the `merges` rows you write (`life.state === 'merged'`, `life.commit`) as the commits the first stage may take, and the `approvals` rows your `applyRequests` writes from its verbs' effects.

## The contracts

`test/work/contracts/merge.test.js` and `ctl.test.js` run against your code as soon as it stops throwing.

## For the integrator

In `src/work/cli.js`, drop `group: 5` from `ctl` when it works. Update `test/work/cli.test.js` and docs/work.md with it.

Lines to add (all small):

1. `src/work/cli.js`: drop `group: 5` from `ctl`. `test/work/cli.test.js` then fails on purpose: its "not built yet" loop names `ctl`; remove `ctl` from that list and from `docs/work.md` "Not built yet".
2. Coordinator, each tick, step 3: `applyRequests(state, viewAt, now)`. `viewAt(now)` must give `now`, `projects` (`{ project, people, stages, forbids }`), `items` and `stageRuns`. `controls`, `machines`, `approvals`, `attempts`, `merges` and `log` are read from the state by `applyRequests` itself, fresh for each request, so a request sees the one before it.
3. Coordinator, step 5, one merger per project: `createMerger({ clock, state, project, folder, review })`. Extra deps are optional and default to the real parts: `nextRun` and `specOf` (C), `read` (A: `readProject` then `buildQueue`, so `read` returns `{ work, items, project }`), `git`, `shell` (the full suite, default `sh -c`). `review(spec, cwd)` is C's runner used locally. Call `step(now)` each tick; it fetches by itself.
4. Placement reads two kinds of `meta` rows that ctl writes: `{ name: 'pause:<project>' | 'pause:*', paused: true, by, at }` (absent means not paused). A drained machine is `machines[name].drained`, as `MachineRow` says.
5. A control that ctl writes is stamped `afterAttempt` = the highest attempt number the item has at that moment (hold, stop and clear alike). C's `nextRun` counts failures after it. The merger writes a `stop` control (`by: 'merger'`) when it refuses a merge.
6. The state file path for `runCtl` is one function, `defaultState(root)` in `src/work/ctl.js` (`<root>/.runline/state.sqlite`). B should settle the path and this one line follows.
7. E: `RELEASE_VERBS.approve.decide` and `refuse.decide` get the same `(request, view)` as mine. Shared refusals (an attempt never acts, an argument the verb does not take, a project's `forbids`) run before them. Their effect is `{ kind: 'approval', approval }`; `applyRequests` writes the row `approvals` keyed `project/stage/commit/by`. Until E builds them, a request for them is refused "approve is not built yet", and the requests after it go on. The merger writes `merges` rows only; E reads `life.state === 'merged'` and `life.commit`.
8. A (reservations): when an item merges the merger does not touch its `reservations` rows. Setting them `merged` is the writer's (B, from A's `reserve`) to do from the `merges` row.

## Choices

- Not ticked in `tasks.md`: the sheet and the architecture say the integrator ticks. Verified here: 5.1 `test/work/merge.test.js` (green merge pushed, red suite undone and attempt failed, review findings, conflict, one at a time, crash after push, crash mid merge, push race) and `merge-order.test.js`; 5.2 the same files (expired attempt, used number, secret, protected file, push of main or dev or the integration branch); 5.3 `ctl.test.js` and `ctl-rules.test.js` (two sessions each see the other in `log`, applied once, logged with caller); 5.4 `ctl.test.js` "a retry of an item whose task deploys is refused with the rule named, and logged". The 90 day keep is a prune in `applyRequests`; the "direct write refused" half of 5.3 is 5.5's.
- Refusal rules are stable words in `Merge.life.rule`: `expired-attempt`, `protected-file`, `number-used`, `secret`, `protected-branch`; `file` names the file, `migrations 15`, or the branch. Several reasons: the first goes in the row, all of them in the control's reason.
- A refused merge stops the item for a person (a `stop` control). A red merge fails the attempt (`red-merge`), so the policy counts it as one of the three.
- A push of a protected branch by an attempt is told by the remote: the attempt's head is already inside `origin/main`, `origin/dev` or `origin/<integration>` before the merger merged it. It is refused after the fact, because the merger cannot stop a push; it stops the item.
- A secret is a line added by the branch that has a known key shape (`SECRET_SHAPES`), checked in the merger, not a project check: work.yaml has no `checks` key.
- A review that cannot run counts as findings (the merge is undone and the attempt fails), so a broken review agent stops the item after three tries, never loops.
- A push the remote rejects (it moved during the suite) undoes the merge and removes the `merging` row, so the next step merges onto the new head. No failure is counted.
- `forbids` (settled point 4): an entry is `<verb>` or `<verb> <words>`; with words, it matches an item whose title holds them as whole words, in any case (`retry deploy` refuses a retry of "Deploy the worker"). It applies to acting verbs only. Nobody fills `forbids` yet: the coordinator passes `[]` until the work file has a key for it.
- `resume` also takes `--machine` and lifts a drain; `pause` and `resume` without `--project` act on all.
- `--as <name>` is taken from the command's own arguments. With an ssh forced command the client's words arrive in `SSH_ORIGINAL_COMMAND`; reading them is the integrator's wrapper (5.5), not done here and not tested.
- A request that makes `decide` throw is refused with the reason, so one bad request never stops the queue.

## Decisions

## Asked of the integrator
