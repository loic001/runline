# Spec Delta

## Purpose
Decide which machine runs each item, keep exactly one machine on an item at a time, and recover when a machine disappears.

## ADDED Requirements

### Requirement: One coordinator
The system SHALL allow one coordinator per fleet, holding an exclusive lock on its machine; a second coordinator SHALL exit naming the machine and process that hold the lock.

#### Scenario: Second start
- **WHEN** `runline work coordinator` starts while another holds the lock
- **THEN** it exits with words naming the holder and changes nothing

#### Scenario: Restart
- **WHEN** the coordinator restarts while attempts run on machines
- **THEN** it rebuilds the queue from OpenSpec and keeps the running attempts whose machines report them

### Requirement: Machines pull work
Each machine SHALL run a machine agent that reaches the coordinator over ssh with a command the coordinator's account restricts to the sync, reporting its health and running attempts and receiving start and stop orders; the coordinator SHALL never connect to a machine.

#### Scenario: Forced command
- **WHEN** the machine agent's key is used to run any other command on the coordinator
- **THEN** only the sync runs

#### Scenario: No port
- **WHEN** a fleet runs work
- **THEN** no machine listens on a new port

### Requirement: Placement by headroom
The coordinator SHALL give a ready item to the machine with the most headroom, the smallest of its free slots, its load room, its memory room and the room left on its account; a machine with no headroom SHALL take nothing.

#### Scenario: Roomiest machine
- **WHEN** machine A has 6 free slots at load 10 of 28 and machine B has 2 free slots at load 3 of 3
- **THEN** the item goes to A

#### Scenario: Saturated machine
- **WHEN** a machine is above its maximum load or below its memory floor
- **THEN** it gets no new item

### Requirement: Drain
A machine below its memory floor SHALL stop its youngest attempt and requeue it, and a machine drained by a person SHALL finish its attempts and take nothing new.

#### Scenario: Memory floor
- **WHEN** free memory falls under the floor with three attempts running
- **THEN** the youngest stops and its item is ready again, without counting a failure

### Requirement: Leases
Each attempt SHALL hold a lease renewed by its machine's sync and SHALL work on its own branch, pushed after each green commit; when a machine is silent for 3 minutes its items SHALL resume elsewhere from their last pushed commit as a new attempt, and the old attempt's results SHALL never be merged.

#### Scenario: Lost machine
- **WHEN** a machine stops answering for 3 minutes during attempt 1 of an item
- **THEN** attempt 2 starts on another machine from attempt 1's last pushed commit

#### Scenario: Machine returns
- **WHEN** the lost machine answers again
- **THEN** it is told to stop attempt 1, and attempt 1's branch is refused at merge
