# Part C: attempts and usage

Goal: run one item on a machine as a fresh agent that cannot skip its task or be counted done without proof, and treat usage as a resource that slows work before a limit. Tasks 4.2 to 4.5, 4.7 to 4.10, and 5b.6. Task 4.1 (record a real stream) and 4.6 (blocked hosts) are not yours. Specs: `specs/work-attempts/spec.md`, `specs/work-usage/spec.md`.

## Files you own

- `src/work/attempt.js`, `src/work/logs.js`
- `src/work/core/attempts.js`, `src/work/core/usage.js`
- `test/work/attempt.test.js`, `test/work/attempts.test.js`, `test/work/usage.test.js`, `test/work/logs.test.js`

## Files you read only

`src/work/core/types.js`, `src/work/core/protocol.js`, `src/work/git.js`, `src/work/clock.js`, `src/redact.js`, `test/work/fakes/agent.mjs`, `fakes/repo.js`, `fakes/state.js`, `fakes/clock.js`.

## Functions you fill

| Function | Task |
| --- | --- |
| `createRunner(deps)`: start, stop, report, usage, logs, forget, running | 4.2, 4.3, 4.5 |
| `agentArgs(command, instructions)` | 5b.6 |
| `instructions(spec)`, `attemptEnv(env, removeEnv, attempt)`, `specOf(input)` | 4.2 |
| `verdict(facts)` | 4.3 |
| `nextRun({ attempts, control, allowed })` | 4.4, 4.5 |
| `readStreamLine(line, where)`, `totals(samples, now)` | 4.8 |
| `pace(input)` | 4.9 |
| `wrongAccounts(machines)` | 4.10 |
| `storeLogs`, `readLog`, `pruneLogs` | 4.7 |

The usage fields of the stream are not known until 4.1. Keep them in `readStreamLine` alone, write them against the provisional `UsageSample`, and say so in your decisions.

## What you call of the others

| Part | Call | Signature |
| --- | --- | --- |
| B | `State` | the interface in `types.js`; use `test/work/fakes/state.js` |
| E | `agents.command` from the work file reader | E adds the key; until then, build from `spec.command` |

## Who calls you

- B's machine agent holds your `Runner`. B's coordinator calls `nextRun`, `specOf`, `pace`, `totals`, `wrongAccounts`, `storeLogs`, `pruneLogs`.
- D's merger runs a review agent on the coordinator through your runner, given to it as a `review` function.

## The contracts

`test/work/contracts/runner.test.js` runs your runner with the scripted agent on a real repository: a done attempt with its branch pushed, a commit without the tick failing `not-ticked`, nothing on stdin, no removed name, the time limit. `pacing.test.js` holds `pace` and `totals`. Both run as soon as your code stops throwing.

## Decisions

## Asked of the integrator
