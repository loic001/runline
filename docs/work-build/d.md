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
| `nextMerge(view)` | 5.1 |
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

## Decisions

## Asked of the integrator
