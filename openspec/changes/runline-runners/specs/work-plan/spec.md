# Spec Delta

## Purpose
Turn a goal into an OpenSpec change that a person edits and lists before anything runs, so that no plan has to be written by hand.

## ADDED Requirements

### Requirement: Plan from a goal
`runline work plan "<goal>"` SHALL run one attempt of kind `plan` on this machine, through the attempt runner and the agent contract, in a temporary worktree of the integration head, with `--agent` or the project's default agent; it SHALL copy back `openspec/changes/<name>/` and nothing else, and SHALL refuse a name that already exists.

#### Scenario: New change
- **WHEN** a person runs `runline work plan "Let maya export invoices as CSV" --change invoice-export`
- **THEN** `openspec/changes/invoice-export/` holds a proposal, a design, specs and `tasks.md`, and no other file of the folder changed

#### Scenario: Writes outside
- **WHEN** the planning agent also changes `package.json`
- **THEN** nothing is copied, and the command says which file was outside the change and ends with 1

#### Scenario: Name taken
- **WHEN** `openspec/changes/invoice-export/` already exists
- **THEN** the command refuses before any agent starts

### Requirement: Plan checked, never started
After the agent ends, `runline work plan` SHALL check the change with `openspec validate` when it is installed, with Runline's reader of `tasks.md`, with the tags against `work.yaml` and with the neighbouring-lines rule, and SHALL print the problems, the `owners` the design proposes, the `run` line to add and what would start; it SHALL NOT edit `work.yaml`, commit, or start any work.

#### Scenario: Valid plan
- **WHEN** the change passes every check
- **THEN** the command prints the line to add to `run` and what the coordinator would start, and ends with 0

#### Scenario: Problems kept
- **WHEN** two task lines of groups that run together touch
- **THEN** the command names the file and the lines, keeps the change, and ends with 1

#### Scenario: Nothing runs
- **WHEN** a coordinator runs the project while a plan is made
- **THEN** no item of the new change is placed until a person lists the change in `run` on the integration branch
