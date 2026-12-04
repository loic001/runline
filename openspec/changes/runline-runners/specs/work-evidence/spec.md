# Spec Delta

## Purpose
Keep, with each merged task, what was run to prove it, and show it where a person looks.

## ADDED Requirements

### Requirement: Evidence of each command
The runner and the merger SHALL keep a record of every test and check command they run: the command, its exit code, its duration, the commit it ran on, and its last 20 lines of output, redacted and 2 KB at most; a command that did not run SHALL have no record.

#### Scenario: Done attempt
- **WHEN** a work attempt runs `npm test -w db` and the named check `npm run e2e`, both green
- **THEN** its report carries two records, in that order, each with code 0, a duration and the attempt's head

#### Scenario: Redacted output
- **WHEN** a test prints a value with the shape of a secret
- **THEN** the record's lines hold the redacted form

### Requirement: Evidence on the merge commit
The merge commit of an item SHALL carry one `Tested:` trailer per record of the item's last attempt and of the merge's full suite, giving the command, the exit code and the duration, and the state's rebuild SHALL read these trailers back.

#### Scenario: Trailers
- **WHEN** item `atlas/billing/2.1` merges after `npm test -w db` and the full suite `npm test`
- **THEN** `git log` of the merge commit shows `Tested: npm test -w db, exit 0, 41s` and `Tested: npm test, exit 0, 3m12s`

#### Scenario: Lost state
- **WHEN** the state file is lost and rebuilt
- **THEN** the merged items show their evidence again, without the output lines

### Requirement: Evidence shown
`status.json` SHALL give each item's last evidence, with its fields in `docs/contract.md`; `runline work report` SHALL list each merged task with its commands, codes and durations; and the page SHALL show them in the item's details.

#### Scenario: Report
- **WHEN** a person runs `runline work report` after a run
- **THEN** each merged task is listed with the commands that proved it and their codes and durations
