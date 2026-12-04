# runline-runners: the integration

Goal: the four parts of `openspec/changes/runline-runners/` (P, Q, R, S, sheets beside this one) made one working program a newcomer can use, proven end to end. Branch `work-integ4`, from `main` 13a28c5; the demo on `runline-demo` `main`.

## The merges

P, Q, R, S merged in that order (`e52784a`, `d7750a6`, `7a17f81`, `b36c3f2`).

| Conflict | Settled |
| --- | --- |
| `attempt.js`: P's `readLine` against Q's guard that read no script output | P's line kept, Q's guard dropped: the script row of the runner table reads nothing, so the guard said it twice |
| `core/attempts.js` imports | both: P's `reviewerOf`, `RUNNERS`, `argvOf`, Q's `researchPath` |
| `core/proof.js`: Q's `tested` list against P's account per runner | both |
| `e2e/world.js`: P's `runners` option against Q's `use`, `tags`, `files` | all four kept; tags of `tags`, `check` and `runners` all applied |
| `cli.js`, `cli.test.js`: R and S each built their command and edited the same test line | both commands built; the test says every command is built (the "not built" machinery stays for later plans) |
| `e2e.test.js`: P's runner cases and S's local cases, both appended at the end | P's then S's |
| S's `init.test.js` read `machine.account`, which P deleted | reads `accounts` |

## The integrator's lines

- `types.js`: `accountsSeen` by runner, `plan` in `AttemptKind` (not in `ATTEMPT_KINDS`, the kinds an order carries: a plan never crosses the wire), `instructions` on `AttemptSpec`, `evidence` on merged and red merges.
- Placement: the contract test and `fakePlace` build `paces` by runner; `pacesOf`, the one-line fallback to a single `pace`, is deleted.
- The plan spec carries `agent: { name, runner, model, effort, argv: argvOf(agent) }`. A planner declared by runner, model and effort ran the default line without them (test first, `plan.test.js`).
- Q's script e2e runs without its skip; Q's guard in `attempt()` is gone (above).
- `runCoordinator` and `runLocal` share one start, `hostCoordinator` in `coordinator.js`.
- `docs/work.md` holds the lines of P, Q and R, S's "it comes with group N" markers dropped, each sentence read against the code.

## The owner's decisions, built test first

| Decision | Where | Test |
| --- | --- | --- |
| a. Review fallback: no account of the other runner on any machine that takes work, the review runs on `agents.review` if placeable, else the default; a paused or busy account still waits; check, `ctl status` and the report say why | `reviewerOf`, `reviewsNote` (`core/work-file.js`), `placeableRunners` (`core/runners.js`), the coordinator, `core/report.js`, `core/proof.js`, `ctl-rules.js` | `work-file.test.js`, `runners.test.js` "review fallback", e2e "review fallback" |
| b. `runline work local --as <person>`: a session of the same unix user approves, refuses and repairs as that person, for projects that list them, recorded `said: 'keyboard'`; `runline work coordinator` refuses `--as` | `local.js`, `ctl.js` `asApplied`, `core/release.js` | `ctl.test.js` "at the keyboard", e2e "local --as maya", `coordinator.test.js`, the newcomer test |
| c. `ctl` with no coordinator says at once that the request is queued | `ctl.js`, `lock.js` `isHeld` (the lock's path moved there) | `ctl.test.js` "with no coordinator running" |
| d. `plan` in a folder with no remote: the local integration branch, else the current branch, said | `project.js` `here`, `plan.js` | `plan.test.js` "a folder with no remote" |
| e. `research-empty`, its path named | `core/evidence.js`, `types.js`, `protocol.js`, `failWords` | `kinds.test.js` 4.2 |
| f. A limit on stderr is read; a stderr line is never a finding nor usage | `readLine(…, stream)`, `attempt.js` | `runners.test.js`, `attempt.test.js` "printed on stderr" (red first; `--test-name-pattern` silently skipped that file, so it looked green) |

## Defects found in the parts

- **The merge review ignored the fallback** (found writing 2a): it ran `specOf` with no fleet, so with two runners and one account it ran on the runner no machine holds. It now uses the agent of the item's last review.
- **A script task's merge review** had no review attempt to follow, and fell back to every runner counted placeable: a red merge with two runners declared and one account (found by the docs pass). The tick now gives each project's workers the placeable runners (`e2e-kinds.test.js`).
- **init's ready fleet** held Claude's account only, so a project with a Codex agent waited forever for a machine. It now writes an account named after each other runner `agents.use` names (`init.test.js`). A work file without `agents.use` gets the same fleet as before.
- **The plan's agent** (above): R's seam ran the default line without model or effort.
- **The flaky page step** "machines: a row each…" was a page defect. `modelOf` (`src/web/main.js`) placed bars at `Math.max(120, s.width)` while `s.width` is still 0; the chart's real width comes one frame later from the ResizeObserver (`src/web/dom.js`). After a reload the server's first message holds every bar, so they were drawn squeezed into 120 px, then moved: the test's wait (three bars) was true on that first frame, the click landed where the bar no longer was, and the drawer never opened. A user saw the same jump. Now no bar is placed before the chart has told its width; the new step "after a reload, a bar is first drawn where it stays" is red without the fix (two runs of two). Found by a delegate; a first guess, a test helper that waited for the new document, was refuted and dropped. Before the fix 3 of 15 runs alone failed here (and the delegate saw 12 of 30, part of them under its own load); after it, 15 of 15 alone and 5 of 5 at load 7 to 10.

## Choices

- **One account per other runner in init**, named after the runner (`codex: { kind: subscription, runner: codex }`): the smallest fleet that runs every agent the project declares. A person who runs Codex elsewhere removes it.
- **The keyboard is applied, not stamped.** A session request is turned into the person when the coordinator applies it, so one rule covers "while a local run holds the lock" and "at its next start". It counts only for a session of the unix user the run was started by, only for approve, refuse and repair, only for projects whose `people` name the person.
- **No coordinator is the lock**: no lock, or one whose process is gone. ctl reads it after one poll, so a coordinator that answers at once still answers.
- **The first run in the docs stays two commands** (init, local); the approval is then `ctl approve` and `local --as maya`. The newcomer test starts `--as maya` from the first run, so it is told to approve "here". Both orders are applied the same way.
- **The newcomer test** clones the demo through a bare copy; the A/B runs on a clone of the demo at `9c097ed`, the demo before this wave's commits, so only runline differs from the proof.

## The newcomer's path, timed

`RUNLINE_DEMO=../runline-demo node --test test/work/newcomer.test.js`, demo `7252952`, `SCRIPTED_MS=300 SLOW=0`, this Mac:

| Step | Time |
| --- | --- |
| `runline work init` | 0.1 s |
| `runline work local --as maya`: 29 tasks merged, dev and staging on the head, production waits | 278.9 s |
| `runline work ctl approve` at the keyboard, no coordinator: queued, said at once | 0.3 s |
| `runline work plan "Tell boat owners when the harbour office is open" --change marina-hours` (openspec validate included) | 2.0 s |
| the person lists it in `run`, `runline work check` | 0.1 s |
| `runline work local --as maya`: the first head to production, marina-hours merged | 153.2 s |
| approve the new head, `runline work local --as maya`: production | 0.3 s, 5.4 s |
| the whole test | 445 s |

What it showed: 32 tasks merged; marina-hours 1.1 on `second` (the Codex stand-in) failed `named-check-red` once and its fix merged; 1.2 ran the script `gen`; 2.1 wrote its research note; `Tested:` trailers on the merge commits; the report gives "fix rounds: check 1", the commands per task, Codex usage on its own account (48,000 tokens in 32 samples) and the waits (order of the plan 63 %, no free slot 15 %). One item is left, service-surface 2.5, behind maya's own task 2.4, as the demo is written.

## `npm test`, whole

At `68d4c7d`, nothing else of mine running:

| Run | Load | Tests | Pass | Fail | Skipped | Time |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | alone | 1715 | 1714 | 0 | 1 | 490 s |
| 2 | alone | 1715 | 1714 | 0 | 1 | 489 s |
| 3 | six CPU burners, load 5 to 14 | 1715 | 1714 | 0 | 1 | 600 s |

The skipped test is the newcomer's, without `RUNLINE_DEMO` (run apart, above). The foundation ran 1608.

## The A/B measure

`tools/measure-ab.sh` of a clone of harbour at `9c097ed` (the demo before this wave's commits, so only runline differs), `RUNLINE` at `68d4c7d`, the settings of `docs/proof.md`:

| Run | Setting | Tasks an hour | Ready to merged, median | To production on the head | Before (integration 3) |
| --- | --- | --- | --- | --- | --- |
| A1 | alpha 2, beta 2 | 202.9 | 3.3 min | 656 s | 204.9, 3.3 min, 654 s |
| A2 | alpha 2, beta 2 | 203.5 | 3.3 min | 654 s | 204.7, 3.3 min, 649 s |
| B1 | alpha 1 | 121.2 | 7.2 min | 978 s | 121.2, 7.2 min, 988 s |
| B2 | alpha 1 | 121.3 | 7.2 min | 980 s | 121.1, 7.2 min, 979 s |

Within 1 % everywhere, medians equal, each pair agrees within a tenth (`--compare`): the wave cost nothing measurable. `docs/proof.md` has the runs in "Again after runline-runners". No demo service was left listening (ports 4891 to 4893).

## Unverified

- Every real agent: Claude, Codex and OpenCode are scripted here (2.5, 6.4, 8.3 open). Codex's and OpenCode's event fields, whether they print limits on stderr, and how a real agent answers "merge this head in".
- A real planner's plan: the scripted one copies a prepared change.
- A remote machine syncing over ssh to a `runline work local` coordinator.
- `--as` against a person with real access to the unix user: it vouches for that access only, by design.
- Linux.
