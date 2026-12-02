# Spec Delta

## Purpose
Give one way to act on the work for every session and the phone, and show the work on the page without the page ever acting.

## ADDED Requirements

### Requirement: The page stays a witness
The page, `runline --json` and the machine readings SHALL never start, stop or move work, nor write anything but answers; only `runline work` SHALL act.

#### Scenario: Page open during work
- **WHEN** the page shows a fleet at work
- **THEN** it offers no control that starts, stops or moves an item

### Requirement: One command, in order, logged
`runline work ctl` SHALL offer status, items, pause, resume, drain, retry, hold and log; each call SHALL be applied in the order received and logged with its caller and result for 90 days, and the run state SHALL be writable by the coordinator only.

#### Scenario: Two sessions at once
- **WHEN** two sessions pause and retry at the same moment
- **THEN** both are applied one after the other and each sees the other's result in the log

#### Scenario: Direct write
- **WHEN** a session writes the run state file directly
- **THEN** the write is refused by the file's owner and mode

### Requirement: Refused requests
`ctl` SHALL refuse a request that the project's rules forbid to agents, such as an item that deploys or a request that adds a removed environment name, and log the refusal.

#### Scenario: Deploy item
- **WHEN** a retry is asked for an item whose task deploys and the project forbids deploys
- **THEN** it is refused with the rule named and logged

### Requirement: What the page shows
The coordinator SHALL write a status file every 15 seconds, and the page SHALL show from it, per machine, its slots, items, leases and pacing, and per item its machine, attempt and state, and SHALL mark an estimate limited by usage when the account is the bottleneck.

#### Scenario: Status missing
- **WHEN** the status file is older than 60 seconds
- **THEN** the page says the coordinator is not answering, and keeps showing machines and agents as before
