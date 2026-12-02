# Spec Delta

## Purpose
Treat Claude usage as a resource like CPU, so a usage limit slows work instead of stopping it by surprise, within the provider's terms.

## ADDED Requirements

### Requirement: One account per machine
Each machine SHALL work with the one account declared for it in `fleet.yaml`, a subscription logged in on that machine or an API key with a cap; the system SHALL never switch, pool or copy accounts, and SHALL drain and report a machine where it finds a second account in use.

#### Scenario: Second account found
- **WHEN** a machine's attempts report an account other than the declared one
- **THEN** the machine is drained, the status says why, and no account is changed

#### Scenario: Paused account
- **WHEN** one machine's account reaches its limit
- **THEN** its items are requeued for other machines and its own account is not replaced

### Requirement: Usage tracked
The system SHALL record the usage each attempt reports, per account and per machine, for the day, the week and the month.

#### Scenario: Sums
- **WHEN** three attempts on one account report their usage
- **THEN** the account's day total is their sum

### Requirement: Pacing
For each account the system SHALL halve the machine's free slots from 80 percent of a reported window, start nothing from 90 percent, and at a reported limit pause until the reported reset and requeue the account's items without counting a failure; for an API key, the same steps SHALL apply to its monthly cap.

#### Scenario: Near the limit
- **WHEN** an account reports 91 percent of its week
- **THEN** its machine starts no new item and the status says "limited by usage" with the reset time

#### Scenario: Limit message
- **WHEN** an attempt ends with a limit message and a reset time
- **THEN** its item is ready again for another machine and its failure count is unchanged

#### Scenario: Fields unknown
- **WHEN** the agent's output no longer carries the usage fields
- **THEN** pacing falls back to pausing at the first limit message and the status says usage is unread
