# Spec Delta

## Purpose
Run one item on a machine as a fresh agent in a way that cannot skip its task, break the project's rules, or be counted done without proof.

## ADDED Requirements

### Requirement: Fresh agent, closed input
An attempt SHALL run one fresh agent in its own worktree with its instructions from a file, its standard input closed and a time limit, and the instructions SHALL name the project, change, task, owned folders, reserved numbers and the project's rules.

#### Scenario: Agent reads its input
- **WHEN** the agent tries to read standard input
- **THEN** it gets nothing, and the task it works on is the one named

#### Scenario: Time limit
- **WHEN** the attempt runs past its limit
- **THEN** it is stopped and counted as a failure with the reason "time limit"

### Requirement: Done only with proof
An attempt SHALL count as done only when its branch holds a new commit, the task is ticked in that commit's `tasks.md`, the project's tests for the owned folders ran inside the attempt and passed, and the project's checks before push passed.

#### Scenario: Skipped task
- **WHEN** the agent ends with a commit but its task is not ticked
- **THEN** the attempt is a failure with that reason

#### Scenario: Tests not run
- **WHEN** the task is ticked but no test run is recorded in the attempt
- **THEN** the attempt is a failure

### Requirement: Review and fix
After a done attempt, a second fresh agent SHALL review the diff against the task and its specs; when it reports findings, one fix attempt SHALL follow, then a second review.

#### Scenario: Finding
- **WHEN** the review reports a finding
- **THEN** a fix attempt runs and is reviewed again before the item is ready to merge

### Requirement: Failures stop an item
An item SHALL stop after three failed attempts, keep its branches and logs, and be shown as stopped with its last reason; it SHALL not start again until a person retries it.

#### Scenario: Third failure
- **WHEN** an item fails for the third time
- **THEN** it is stopped, its reason shown, and no new attempt starts

### Requirement: Project rules given and enforced
Every attempt SHALL receive the project's rules text, SHALL run with the environment names the project lists removed, and SHALL have the hosts the project lists blocked where the machine can block them.

#### Scenario: Removed names
- **WHEN** the project lists `STRIPE_*` and an attempt starts on a machine whose environment holds `STRIPE_SECRET_KEY`
- **THEN** the agent's environment holds no name matching `STRIPE_*`

#### Scenario: Blocked host
- **WHEN** an attempt's test calls a host the project blocks
- **THEN** the call fails and no request leaves the machine

### Requirement: Logs
Each attempt's log SHALL be kept on the coordinator for 30 days and readable by item and attempt, after the page's redaction.

#### Scenario: Log of another machine
- **WHEN** an attempt ran on a machine that is now gone
- **THEN** its log is still read on the coordinator
