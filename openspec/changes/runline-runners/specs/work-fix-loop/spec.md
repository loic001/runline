# Spec Delta

## Purpose
Keep work that is close: when an attempt's proof, its review or its merge finds something, fix it from the attempt's own head a bounded number of times before a failure counts.

## ADDED Requirements

### Requirement: Found wanting leads to a fix
An attempt whose branch holds a pushed commit with its task ticked SHALL count as found wanting when its owned tests or a named check are red, its review has findings, its merge meets a conflict that is not only ticks, or the suite or the merge review is red after its merge; a found-wanting attempt SHALL be followed by a `fix` attempt from its own pushed head, given what was found.

#### Scenario: Red tests
- **WHEN** a work attempt ends with a commit, its task ticked, and its owned tests red
- **THEN** a fix attempt starts from that commit with the test command and its last 60 lines, and no failure is counted

#### Scenario: Other failure
- **WHEN** an attempt ends without its task ticked
- **THEN** it counts one failure, and the next work attempt starts from the integration head, as before

### Requirement: Fix rounds are bounded
The number of fix attempts since an item's last work attempt SHALL be at most `agents.fixes`, 2 by default and 0 to 5; a found-wanting attempt with no round left SHALL count one failure.

#### Scenario: Default bound
- **WHEN** `agents.fixes` is not written and a review finds something, and the review of each fix finds something again
- **THEN** two fixes run, each reviewed, and findings in the third review count one failure

#### Scenario: Two rounds
- **WHEN** `agents.fixes` is 2 and a work attempt's tests are red, then its fix is reviewed with findings
- **THEN** a second fix runs from the first fix's head

#### Scenario: No rounds
- **WHEN** `agents.fixes` is 0 and a work attempt's tests are red
- **THEN** the attempt counts one failure

### Requirement: Named checks per task
`tests.named` SHALL name check commands, and `[check: <name>, ...]` on a heading or a task line SHALL add those commands to the task's proof, run by the runner after the owned tests.

#### Scenario: Named check red
- **WHEN** task 2.1 is tagged `[check: e2e]` and `npm run e2e` ends 1 after its work
- **THEN** the attempt is found wanting, and the fix is given that command and its output

#### Scenario: Unknown check
- **WHEN** a task names a check that `tests.named` does not declare
- **THEN** the task waits for a person with the reason and the line

### Requirement: Conflicts are fixed by the task's work
A merge conflict that is not only ticks SHALL lead to a fix attempt from the item's head, told the integration head to merge in and the files in conflict; that fix SHALL count as done only when the integration head is an ancestor of its head and every other proof holds.

#### Scenario: Conflict repaired
- **WHEN** an item's merge stops on a conflict in `apps/web/src/billing/table.js`
- **THEN** a fix attempt runs from the item's head, and the item merges once that fix holds the integration head and its review is clean

#### Scenario: Conflict not resolved
- **WHEN** the fix ends without the integration head in its history
- **THEN** the fix is a failure with that reason
