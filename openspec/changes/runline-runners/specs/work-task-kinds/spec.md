# Spec Delta

## Purpose
Run a plain command and a research question as tasks of a plan, through the same queue, slots, time limit and proof as an agent's work.

## ADDED Requirements

### Requirement: Script tasks
A task whose agent has runner `script` SHALL run that agent's command with no model, in the attempt's checkout, under the time limit and the environment rules; when the command ends 0, the runner SHALL commit what changed with the task's title as subject and the task ticked, then apply the same proof as a work attempt.

#### Scenario: Generated code
- **WHEN** task 1.1 runs on `codegen`, whose command `npm run db:generate` writes files and ends 0
- **THEN** the runner commits those files with 1.1 ticked, runs the owned tests, and the attempt is done when they pass

#### Scenario: Script fails
- **WHEN** the script ends 2
- **THEN** the attempt is a failure with "the agent ended with code 2", and nothing is committed

#### Scenario: Protected file
- **WHEN** the script changes a file of `guard.protect`
- **THEN** the attempt is a failure, as for any agent

### Requirement: Scripts use no model
A script attempt SHALL report no usage, need no account on its machine, and have no review attempt; its merge SHALL still run the full suite and the merge review.

#### Scenario: After a script
- **WHEN** a script attempt is done
- **THEN** the item goes to the merge queue with no review attempt

### Requirement: Research tasks
A task tagged `[research]` SHALL be told, with `kind: research`, to answer its title in `openspec/changes/<change>/research/<task>.md`; its attempt SHALL count as done only when that file is new and not empty, the task is ticked, and no other file changed, and it SHALL be reviewed like any work.

#### Scenario: Research done
- **WHEN** task 2.2 is tagged `[research]` and its agent writes `openspec/changes/billing/research/2.2.md` and ticks 2.2
- **THEN** the attempt is done with no test run, and after the merge task 2.3 reads the file on the integration branch

#### Scenario: Research that writes code
- **WHEN** a research attempt also changes `apps/web/src/billing/table.js`
- **THEN** the attempt is a failure with "a research task changed files other than its document"

#### Scenario: Research on a script
- **WHEN** a task tagged `[research]` names a `script` agent
- **THEN** it waits for a person with the reason and the line
