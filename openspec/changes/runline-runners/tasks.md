# Tasks

Every code task starts with a failing test. Agents are fakes except in 2.5, 6.4 and 8.3, which run a real one.

## 1. Agents and tags in the two files

- [x] 1.1 Read `agents.use`, `agents.default`, `agents.review`, `agents.fixes` and `tests.named` in `src/work/core/work-file.js`, test first with fixtures, and verify the five-line file and a file with `agents.command` read as before, the two-runner file of the design is accepted, and each refusal of the design names its file, line and key, all at once
  - Note: the schemas follow in 1.4.
- [x] 1.2 Read `runner` on accounts and a list in `machines.<name>.account` in `src/hosts/config.js`, test first, and verify the fleet of the design is accepted, two accounts of one runner on a machine are refused with the line, and a fleet without `runner` reads as before
- [x] 1.3 Read the tags `[agent: ]`, `[check: ]` and `[research]` at the end of headings and task lines in `src/work/core/queue.js`, test first, and verify the `tasks.md` of the design gives each task its agent, checks and research flag, titles come without tags, `(a person)` before a tag still waits, and an unknown agent or check makes only that task wait with its line
- [x] 1.4 Extend `schemas/work.schema.json` and `schemas/fleet.schema.json`, test first in `test/work/schemas.test.js`, and verify every new fixture gets the reader's verdict, rules between two places excepted as in 1.4c of `runline-work`
- [x] 1.5 Print the agents, the named checks and the fix rounds in `runline work check`, and the agent of each task in "what would be done now", test first, and verify the output on the design's project

## 2. Runners and one contract

- [ ] 2.1 Write the runner table in `src/work/core/runners.js` (command line, model, effort, last-message reader, usage reader), test first, and verify the argument vector of each row for an agent with and without model and effort, and that no other file of `src` names a runner
- [ ] 2.2 Carry the agent in the orders line as `agent: { name, runner, model, effort, argv }` and move the protocol to `v: 2`, test first in `test/work/contracts/protocol.test.js`, and verify a `v: 1` line is refused with a reason naming the version and the machine runs `argv` only
- [ ] 2.3 Read the last message, usage and limits with the runner's readers in `src/work/attempt.js` and `src/work/core/usage.js`, test first with fake streams of each runner, and verify a Claude review still gives its findings, a Codex "try again at 3:05 PM." pauses until then, and "quota exceeded" is a limit
- [ ] 2.4 Place an item only on a machine with an account of its runner, a script anywhere, and add the cause `runner` to `whyNotStarted` and the report, test first in `test/work/placement.test.js`, and verify the scenarios of work-agents "Accounts per runner"
- [ ] 2.5 Run one small task with `codex` and one with `opencode` on a real account, record the usage, limit and last-message fields, and verify the rows of the runner table against a redacted sample in `docs/work.md`, changing a row that differs
  - Note: as 4.1 of `runline-work` for Claude. Until a row passes here, its usage is `unread`.

## 3. The fix loop

- [x] 3.1 Keep the pushed head on a failed attempt and add the reasons `conflict` and `research-scope` to `FailReason` in `src/work/core/types.js`, test first, and verify `ATTEMPT_MOVES` and the contract tests still hold
- [x] 3.2 Make `nextRun` follow a found-wanting attempt with a fix from its head, bounded by `agents.fixes`, test first with tables for `fixes` 0, 1 and 2, and verify the scenarios of work-fix-loop and that today's sequences of `test/work/attempts.test.js` are unchanged with `fixes: 1`
- [x] 3.3 Run the named checks of a task after its owned tests in the runner, test first, and verify a red `[check: e2e]` gives a fix the command and its last 60 lines
- [x] 3.4 Turn a conflict that is not only ticks into a fix told the integration head to merge, and check `merge-base --is-ancestor` on that fix, test first with a fixture repository in `test/work/merge.test.js`, and verify a repaired conflict merges and an unrepaired one is a failure with its reason
- [x] 3.5 Count fix rounds by cause in `runline work report`, test first on a recorded run, and verify the waits still add up to each item's time

## 4. Script and research tasks

- [ ] 4.1 Run a `script` agent and let the runner commit what changed with the task ticked, test first with a fake script, and verify the scenarios of work-task-kinds "Script tasks", that no usage is reported and that the item goes to the merge with no review attempt
- [ ] 4.2 Tell a `[research]` task `kind: research` and its document's path, and prove it by the document, the tick and nothing else changed, test first, and verify a research attempt that touches code fails with its reason and a clean one runs no test
- [ ] 4.3 Add `research` and `plan` to the `kind` line of the instructions file, test first in `test/work/attempts.test.js`, and verify a scripted agent reads its kind from the head lines

## 5. Evidence

- [ ] 5.1 Keep an evidence record per test and check command in the runner and the merger, test first, and verify one record per command run, none for a command not run, and redacted lines
- [ ] 5.2 Write one `Tested:` trailer per record on the merge commit and read them back in `rebuild`, test first with a fixture repository, and verify `git log` shows them and a rebuilt state shows the evidence without the lines
- [ ] 5.3 Give each item's last evidence in `status.json`, list it per merged task in `runline work report`, and show it in the item's details on the page, test first in `test/work/status.test.js`, `test/work/proof.test.js` and `test/web/work.test.js`, and verify the fields against `docs/contract.md`

## 6. The planner

- [x] 6.1 Write `runline work plan "<goal>"` with `--change`, `--agent` and `--root`, running one `plan` attempt in a temporary worktree and copying back the change folder only, test first with a scripted planner, and verify a new change is copied, a write outside it copies nothing and ends with 1, and a taken name is refused before any agent starts
- [x] 6.2 Check the copied change (`openspec validate` when installed, the `tasks.md` reader, tags, neighbouring lines) and print the `owners` block, the `run` line and what would start, test first, and verify `work.yaml` is never edited and nothing is committed
- [x] 6.3 Write the planner's instructions in our own words (groups run together by default, a group waits only to use what another makes, each task proves its own work, a `## Owners` block in the design), test first on the head lines and the rules given, and verify the scripted planner receives the declared agents and checks
- [ ] 6.4 Plan a small goal with the real default agent on the demo project, and verify the change passes `runline work plan`'s checks and `runline work check` places its first tasks once listed

## 7. One machine, one command

- [ ] 7.1 Write `runline work local`, the coordinator and the local machine in one process through the sync handler, test first in `test/work/e2e.test.js`, and verify a scripted task merges with no `ssh` on the path and a fleet with another coordinator is refused
- [ ] 7.2 Let `runline work init` write a one-machine fleet ready to run when no `runline.hosts.json` is found, test first in `test/work/init.test.js`, and verify `check` reads it as one machine with 2 slots and the coordinator, and init still writes no slots when it converts an older file

## 8. Documents and a real run

- [ ] 8.1 Document agents, tags, named checks, fix rounds, script and research tasks, evidence, `plan` and `local` in `docs/work.md` with the design's invented project, and verify each example is read by `test/work/docs.test.js`
- [ ] 8.2 Update `docs/work-architecture.md` (the failed attempt's head, `nextRun`, the orders line `v: 2`, evidence) and `docs/contract.md`, and verify the contract tests read the new fields
- [ ] 8.3 Run the demo project with `careful` on Claude and `quick` on Codex on one machine with `runline work local`, and verify items of both runners merge, usage is reported per account, and a red test is fixed in a round instead of a new start
