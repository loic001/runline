# Spec Delta

## Purpose
Let one project run several coding agents, each with its runner, model and effort, chosen per group or per task, through one agent contract and within the account rules of the fleet.

## ADDED Requirements

### Requirement: Named agents in work.yaml
`.runline/work.yaml` SHALL accept `agents.use`, a map of named agents, each with a `runner` of `claude`, `codex`, `opencode` or `script` and, as its runner takes them, a `model`, an `effort` and a `command`, and SHALL accept `agents.default` and `agents.review` naming agents of that map. A file without these keys SHALL read exactly as before.

#### Scenario: Five-line file
- **WHEN** a project has the five-line `work.yaml` of `docs/work.md`
- **THEN** `runline work check` accepts it, and every task runs the default command as before

#### Scenario: Two runners
- **WHEN** `agents.use` names `careful` on runner `claude` with model `opus` and effort `high`, and `quick` on runner `codex` with effort `low`
- **THEN** `runline work check` accepts the file and prints both agents and which one is the default

#### Scenario: Refused agent
- **WHEN** `agents.use` names an agent of runner `script` with a `model`, or `agents.command` and `agents.use` are both written
- **THEN** `runline work check` refuses the file with the file, the line and the key

### Requirement: Agent chosen in tasks.md by tag
Runline SHALL read `[agent: <name>]` at the end of a `##` heading as the agent of every task of that group, and at the end of a task line as the agent of that task, over its heading; a task with no tag SHALL run `agents.default`. Tags SHALL be removed from the title Runline shows and passes on, and SHALL NOT change how OpenSpec counts the tasks.

#### Scenario: Group and task
- **WHEN** heading `## 2. Invoices page [agent: quick]` holds task 2.1 with no tag and task 2.3 tagged `[agent: careful]`
- **THEN** 2.1 runs on `quick`, 2.3 runs on `careful`, and both titles are shown without the tags

#### Scenario: Unknown agent
- **WHEN** a task names an agent that `agents.use` does not declare
- **THEN** that task waits for a person with the reason and the line, and the other tasks of the change run

#### Scenario: Person rule kept
- **WHEN** a heading reads `## 3. Wording (a person) [agent: quick]`
- **THEN** its tasks wait for a person

### Requirement: One agent contract
Every agent SHALL run as one command line with no shell, its input closed, under the time limit, in the attempt's checkout, with the environment rules of `work-attempts`; the coordinator SHALL build the line from the agent and its runner's row and send it in the orders line, and the machine SHALL run that line only.

#### Scenario: Built line
- **WHEN** an item runs on agent `careful` of runner `claude` with model `opus` and effort `high`
- **THEN** the machine runs `claude -p <instructions> --model opus --effort high --output-format stream-json --verbose`

#### Scenario: Old machine
- **WHEN** a machine sends a report line of protocol `v: 1` to a coordinator of `v: 2`
- **THEN** the line is refused with a reason that names the version, and the machine is given no work

### Requirement: Runners read before they are trusted
For each runner, Runline SHALL read the agent's last message, usage and limit messages with that runner's readers, and SHALL treat a runner whose readers have no recorded real sample as `unread`, pausing its account at the first limit message.

#### Scenario: Codex limit
- **WHEN** a Codex attempt ends with "try again at 3:05 PM."
- **THEN** its account pauses until that time, and the item is requeued without a failure

#### Scenario: Wider limit words
- **WHEN** an attempt ends with "quota exceeded" or "too many requests"
- **THEN** it is read as a limit and requeued without a failure

### Requirement: Accounts per runner
An account of `.runline/fleet.yaml` SHALL belong to one runner, `claude` by default, and a machine SHALL hold at most one account per runner; placement SHALL give an item only to a machine holding an account of its agent's runner, and a `script` agent SHALL need no account.

#### Scenario: Two runners on one machine
- **WHEN** machine `alpha` holds `main` (claude) and `team` (codex), and `beta` holds `main` only
- **THEN** items on `quick` (codex) are placed on `alpha` only, and items on `careful` or `codegen` (script) on either

#### Scenario: Second account of one runner
- **WHEN** a machine lists two accounts of runner `claude`
- **THEN** `runline work check` refuses the fleet file with the machine and the line

#### Scenario: No machine for a runner
- **WHEN** no machine holds an account of runner `codex` and an item on `quick` is ready
- **THEN** it is not started, its cause is "no machine has an account of codex", and the report counts that time under it

#### Scenario: Paused runner account
- **WHEN** the codex account of `alpha` reaches its limit
- **THEN** `alpha` starts no codex item until the reset and still starts claude and script items
