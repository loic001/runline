# Design

## Context

`docs/ordewell-notes.md` compares Ordewell with `runline work` and ranks what to borrow. This page fixes the shapes: the YAML, the tags in `tasks.md`, the runner table, the fix loop in `nextRun`, the evidence record, the planner and the one-process run. The shapes of `runline-work` (`docs/work-architecture.md`) hold unless this page changes them.

Every new key is optional. The five-line `work.yaml` of `docs/work.md` reads exactly as before, and so does a file with `agents.command`.

## Goals and non-goals

Goals: several runners in one project with a model and an effort per group or task; script, research and check tasks through the same queue, slots, limits and proof; no attempt thrown away for a red test or a conflict; evidence of what ran, kept with the merged task; a plan from a goal; a first run in two commands.

Non-goals: a plan outside git, completion by the agent's word, provider API runners, switching accounts, a TUI.

## The two files

### `.runline/work.yaml`: a project that mixes two runners

```yaml
# .runline/work.yaml
version: 1
project: atlas
integration: integ/main
run: [billing, search]
people: [maya, sam]

tests:
  full: npm test
  folders:
    packages/db: npm test -w db
  named:                          # checks a group or a task adds with [check: <name>]
    e2e: npm run e2e
    types: npm run typecheck

owners:
  billing:
    "1": [packages/db]
    "2": [apps/web/src/billing]

agents:
  rules: .runline/rules.md
  timeLimit: 2h
  attempts: 3
  fixes: 2                        # fix rounds before a failure counts
  use:                            # the agents a group or a task may name
    careful: { runner: claude, model: opus, effort: high }
    quick: { runner: codex, model: gpt-5-codex, effort: low }
    codegen: { runner: script, command: npm run db:generate }
  default: careful                # the agent of a task that names none
  review: careful                 # the agent of every review
```

| Key | Takes | Without it |
| --- | --- | --- |
| `tests.named` | by name, a command on one line. A name takes lower case letters, digits and dashes, 24 at most | no named check: `[check: <name>]` makes its task wait for a person |
| `agents.fixes` | how many fix rounds an attempt gets before one failure counts, 0 to 5, a whole number | `2` (answered 2026-12-04) |
| `agents.use` | by name (lower case letters, digits and dashes, 24 at most), an agent: `runner`, and `model`, `effort` or `command` as the runner takes them | one agent, `agents.command` or the default command |
| `agents.use.<name>.runner` | `claude`, `codex`, `opencode` or `script` | refused |
| `agents.use.<name>.model` | a word, no space | the runner's own default model |
| `agents.use.<name>.effort` | `low`, `medium`, `high`, `xhigh` or `max`, for a runner that takes an effort | the runner's own default |
| `agents.use.<name>.command` | a command on one line, split on spaces, no shell. `{file}`, `{text}`, `{model}` and `{effort}` are filled | the runner's command line. Required for `script` |
| `agents.default` | a name of `agents.use` | the first agent of `agents.use` |
| `agents.review` | a name of `agents.use`, not a `script` agent | an agent of another runner when the project declares two runners or more, else `agents.default` (answered 2026-12-04) |

`runline work check` refuses `agents.command` and `agents.use` written together, an unknown runner, a `model` or an `effort` for `script`, an `effort` for a runner that takes none, `{model}` in a command of an agent without a model, and a `default` or `review` that `agents.use` does not name. Every refusal names the file, the line and the key, as today.

### `.runline/fleet.yaml`: accounts per runner

```yaml
# .runline/fleet.yaml
version: 1
coordinator: alpha
accounts:
  main: subscription                          # runner claude, as before
  team: { kind: subscription, runner: codex }
machines:
  alpha:
    ssh: dev@10.0.0.11
    root: /srv/runline
    account: [main, team]                     # one account per runner
    slots: 16
  beta:
    ssh: dev@10.0.0.12
    root: /srv/runline
    account: main                             # takes Claude and script tasks only
    slots: 8
```

`accounts.<label>.runner` takes `claude`, `codex` or `opencode`, `claude` by default. `machines.<name>.account` takes one label or a list of labels, at most one per runner. A machine with slots still needs one account at least. The rule of `work-usage` "a second account on a machine is refused" becomes "a second account of one runner on a machine is refused".

## Choosing an agent in `tasks.md`

A tag goes at the end of a `##` heading or of a task line, in square brackets. OpenSpec reads it as words of the title. A scratch change with these lines passes `openspec validate`, and `openspec list` counts its tasks as before (measured 2026-12-03 with OpenSpec 2.1.1).

```markdown
## 1. Client [agent: codegen]

- [ ] 1.1 Generate the client from the schema

## 2. Invoices page [agent: quick]

- [ ] 2.1 Show the invoices, and verify the list is paged [check: e2e]
  - Note: the table of the design.
- [ ] 2.2 Find which totals the old page rounds, and write them down [research]
  - Note: 2.3 reads it.
- [ ] 2.3 Round the totals as the old page did [agent: careful] [check: types]
```

| Tag | On a heading | On a task line |
| --- | --- | --- |
| `[agent: <name>]` | every task of the group | this task, over its heading |
| `[check: <name>, ...]` | added to every task of the group | added to this task |
| `[research]` | every task of the group | this task |

- Tags are read from the end of the line and taken off the title Runline shows and passes on. The person rules of `work-queue` read the line without its tags, so `## 3. Wording (a person) [agent: quick]` still waits for a person.
- An agent or a check that `work.yaml` does not name, or `[research]` on a `script` agent, makes the task wait for a person, with the reason and the line. The other tasks of the change run.
- The choice lives in `tasks.md` and the agents live in `work.yaml`. One place says what exists and one place says who does what. A planner can then choose agents without editing `work.yaml`.

## The runner table

`src/work/core/runners.js` holds one row per runner. Nothing else in Runline names a runner.

| Runner | Command it builds | Model | Effort | Last message | Usage and limits |
| --- | --- | --- | --- | --- | --- |
| `claude` | `claude -p {text} --model {model} --effort {effort} --output-format stream-json --verbose` | yes | yes | `result` of the last stream line | `rate_limit_event`, the limit words |
| `codex` | `codex exec --json --model {model} -c model_reasoning_effort={effort} {text}` | yes | yes | the last agent message event | unread until 2.2, the limit words, "try again at" |
| `opencode` | `opencode run --model {model} {text}` | yes | no, until 2.2 shows a flag | unread until 2.2, then the last text | unread, the limit words |
| `script` | the agent's `command` | no | no | none | none |

- A part with no value is left out with its flag: `careful` without a model runs `claude -p {text} --effort high ...`.
- The command lines follow the flags Ordewell uses (`ClaudeCodeAdapter.ts:823-843`, `codex.manifest.ts`), but Ordewell drives Codex and OpenCode as servers and Runline runs one command. Task 2.2 runs each line once on a real account and records a redacted sample. A row is changed there if the installed command differs. Until then the row's usage is `unread`, and pacing falls back to a pause at the first limit message, as `work-usage` says.
- The limit words become those of Ordewell's `runnerExit.ts:26`: usage, session, weekly, daily or monthly limit; "you've hit your ... limit"; rate limit exceeded or reached; rate-limited; limit resets; quota exceeded; too many requests. A reset is read from Claude's `rate_limit_event`, from Codex's "try again at" text, or else defaults to one hour, as today.
- The machine reports the account of each attempt's runner. `wrongAccounts` compares it with the machine's account of that runner.

## One contract

- An attempt still runs one command line, split on spaces, with no shell, its input closed, under the time limit, in the attempt's checkout, with `guard.removeEnv` applied and `RUNLINE_ATTEMPT` and `RUNLINE_INSTRUCTIONS` set.
- The coordinator builds the argument vector from the agent and the runner table. The orders line carries it as `agent: { name, runner, model, effort, argv }` in place of `command`. The machine runs `argv` and reads its output with the runner's readers. The protocol becomes `v: 2`. A line of `v: 1` is refused with "this coordinator speaks v2: update runline on beta".
- The instructions file keeps its six head lines. `kind` takes two more values: `research` (write the document the task asks for) and `plan` (write one OpenSpec change). A scripted agent still reads its task without reading prose.
- What `work` and `fix` must leave is unchanged. A `script` agent need not commit or tick: the runner commits what changed, with the task's title as the subject, and ticks the task in that commit. A `research` attempt must leave its document and its tick and nothing else.

## The fix loop

`nextRun` stays the one place that decides what an item needs next. Today it reads review findings as the only reason for a fix. It now reads one more set of facts: an attempt **found wanting**.

An attempt is found wanting when its branch holds a pushed commit with the task ticked and one of these holds:

| Found | Given to the fix |
| --- | --- |
| owned tests red, or a named check red | the command and its last 60 lines |
| review findings | the findings, as today |
| a merge conflict that is not only ticks | the integration head to merge in, and the files in conflict |
| the suite or the merge review red after the merge | the command and its last 60 lines, or the findings |

Any other failure (time limit, exit code, no commit, no tick, protected file, push) counts a failure, as today.

1. A wanting attempt gets a `fix` attempt from its own pushed head while the rounds since its `work` attempt are fewer than `agents.fixes`.
2. A fix for a conflict must also leave the integration head as an ancestor of its head. The runner checks it with `git merge-base --is-ancestor`, as Ordewell's repair does (`docs/adr/isolation/0015-conflict-repair.md`).
3. A fix that ends done is reviewed. A clean review sends the item to the merge.
4. When the rounds are spent, the item counts one failure and the next `work` attempt starts from the integration head.
5. A requeue counts no round and no failure.

With `fixes: 1`, a review with findings leads to one fix and a second review, as today. A red test now also gets one fix instead of a new start. With `fixes: 0`, the first finding counts a failure.

The failed attempt's life gains `head`, the last commit its machine pushed, so `nextRun` knows where a fix starts. A merge refusal for a conflict becomes `done` to `failed` with reason `conflict` and its files.

## Evidence

The runner and the merger already run every test and check. They now keep a record of each command:

```text
Evidence = { command, code, ms, head, tail }   tail: the last 20 lines, redacted, 2 KB at most
```

- A `done` attempt's report carries `evidence`, one record per command run, in order. A command that did not run has no record.
- A merge row carries the evidence of the full suite on the merge commit.
- The merge commit carries one trailer per record of the item's last attempt and of the merge: `Tested: npm test -w db, exit 0, 41s`. The trailers keep the evidence when the state file is lost, and `rebuild` reads them back.
- `status.json` gives the last evidence of each item. `docs/contract.md` names the fields. `runline work report` lists each merged task with its commands, codes and times. The page shows them in the item's drawer.

## The planner

```text
runline work plan "<goal>" [--change <name>] [--agent <name>] [--root <folder>]
```

1. It refuses a change name that is already in `openspec/changes/`. Without `--change`, the name is a slug of the goal, 40 characters at most.
2. It makes a temporary worktree of the integration head and runs one attempt of kind `plan` there, with `--agent` or the project's default agent. The attempt runs on this machine, through the attempt runner, with the time limit, `guard.removeEnv` and its input closed. It takes no slot of the fleet.
3. The instructions give the goal, the house rules of `docs/work.md` "Writing tasks.md" (one task a line, a group per heading, a verify clause, no neighbouring lines of groups that run together), the agents and named checks `work.yaml` declares, and these rules in our own words: groups run together by default, a group waits for another only to use what it makes, and every task proves its own work. The design ends with a `## Owners` section, a YAML block of the folders each group would own.
4. When the agent ends, Runline copies `openspec/changes/<name>/` into the folder and nothing else. A file outside it is refused, and nothing is copied.
5. It checks the change: `openspec validate <name>` when `openspec` is on the path, else it says so; its own reader of `tasks.md`; the tags against `work.yaml`; and the neighbouring-lines rule of `runline work check`.
6. It prints what it found, the `owners` block, the `run` line to add, and what the coordinator would start once the change is listed. It never edits `work.yaml` and never commits. It ends with 0 when the change passed every check, and 1 otherwise, with the change kept.

The person edits the change, commits it, and adds it to `run`. Nothing runs before that.

## One process: `runline work local`

`runline work local` runs the coordinator and the machine that `fleet.yaml` marks `local` in one process. The machine talks to the coordinator through a function call to the same handler `runline work sync` uses, with no ssh. Remote machines may still sync to it over ssh. It refuses a fleet whose coordinator is not the local machine.

When `runline work init` finds no older `runline.hosts.json`, it now writes this machine as `local: true`, the coordinator, with `account: main`, an account `main: subscription` and `slots: 2`. The first run is then:

```text
runline work init
runline work local
```

## Decisions

| Decision | Why | Rejected |
| --- | --- | --- |
| Agents are declared in `work.yaml` and chosen in `tasks.md` by tag. | One place says what exists, one says who does what. The planner chooses without touching config. | A `by:` map in `work.yaml` keyed like `owners`: a second place that drifts from the plan. Tags only: the command lines would sit in every plan. |
| Runners are a closed table in code. | Runline must read each runner's last message, usage and limits. A runner it cannot read cannot be paced. | Ordewell's manifests as data files: more than four rows do not need. |
| `agents.command` stays. | The five-line file and every existing file read the same. It is the one-agent form of `agents.use`. | Deleting it: no gain for the person who runs one agent. |
| One bound, `agents.fixes`, for every "found wanting". | Review findings, red tests and conflicts are the same event: work that is close and needs a fix. One counter is one rule. | A bound per task in a tag: no case needs it yet. Ordewell's loop of separate fix tasks: Runline's fix is already an attempt kind. |
| Scripts are agents of runner `script`, not a task kind. | They go through the same queue, placement, slots, time limit and proof with no new path. | A `commands:` field per task as in Ordewell: a second way to write a command, inside a plan. |
| The runner commits and ticks for a script. | A script should not know Runline's tick. The proof still checks the tick and the tests. | Requiring the script to tick: every script would carry Runline's format. |
| A script task has no review attempt. | A model judging a generated diff against a title proves little. The merge is still reviewed. | A review of every script: usage spent for no finding. |
| Research writes a file under the change. | Later tasks read it on the integration branch. It merges like any work. | Ordewell's report to the planner: Runline has no planner during a run. |
| Evidence goes in trailers on the merge commit. | It survives a lost state, and `git log` shows it. | Git notes: one more ref to push and fetch. |
| The planner's approval is listing the change in `run`. | It is the gate that exists. | A draft state in the state file: a second truth. |

## Risks

- **Codex and OpenCode command lines are unconfirmed.** Task 2.2 runs them. Until a row passes, its readers are `unread`, and a project may still name it.
- **A fix from a red head may chase a flaky test.** The bound stops it, and the report counts fix rounds per cause.
- **Trailers carry command lines into history.** The test commands are checked for secret shapes when `work.yaml` is read, and the tail of the output is never in a trailer.
- **The protocol moves to v2.** A fleet must be updated whole. `runline work check` on the coordinator says which machines last spoke v1.

## Open questions

1. Answered 2026-12-04: yes, see below.
2. Answered 2026-12-04: another runner when there is one, see below.
3. Should a script task be reviewed when it changes files outside its owned folders? This design never reviews a script attempt.
4. Answered 2026-12-04: `fixes: 2`, see below.

## Answers of the plan's owner (2026-12-04)

These overrule the text above where they differ. The specs are adjusted only where they said otherwise.

- **Reviews.** When `agents.use` declares agents of two different runners (a `script` agent does not count), the review of a task runs on an agent of another runner than the one that did the work: a second look from another family. It is `agents.review` when that agent is of another runner, else `agents.default` when it is, else the first such agent in the file. Otherwise the review runs on `agents.review`, else on `agents.default`. The merge review follows the same rule from the item's agent. `reviewerOf` in `src/work/core/work-file.js`.
- **Init.** `runline work init` writes a one-machine fleet ready to run when no machines file exists: this machine, `local: true`, the coordinator, 2 slots, one account `main: subscription`. It still writes no slots when it converts an older `runline.hosts.json`.
- **Fix rounds.** `agents.fixes` defaults to 2. A review with findings, a red test, a red check, a conflict or a red merge gets two fix rounds before one failure counts.
