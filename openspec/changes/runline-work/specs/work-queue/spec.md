# Spec Delta

## Purpose
Turn the open tasks of OpenSpec changes into work items that machines can take, without a second task list and without ever placing a task that waits for a person.

## ADDED Requirements

### Requirement: Items come from OpenSpec only
The system SHALL make one item per open task of each change listed to run in a project's work file, read from that change's `tasks.md` on the project's integration branch, and SHALL make no item for a ticked task, an archived change or a change not listed.

#### Scenario: One item per open task
- **WHEN** a listed change has tasks 2.1 ticked and 2.2, 2.3 open
- **THEN** the queue holds items for 2.2 and 2.3 and none for 2.1

#### Scenario: Unlisted change
- **WHEN** a change exists in the store but is not in the work file
- **THEN** no item is made for any of its tasks

#### Scenario: Tick seen after a merge
- **WHEN** an item's task is ticked on the integration branch by a merge
- **THEN** the item leaves the queue at the next read and is not started again

### Requirement: Tasks that wait for a person
The system SHALL leave out a task whose group heading says it is for a person, whose text names a person of the project's people list as the one who acts, or that the project marks blocked, and SHALL list each such task apart with the reason found.

#### Scenario: Group for a person
- **WHEN** a task sits under a heading ending with "(a person)"
- **THEN** it is not an item and is listed as waiting for a person with that reason

#### Scenario: Answered later
- **WHEN** the person ticks that task or removes the block
- **THEN** the tasks after it become items at the next read

### Requirement: Order and dependencies
Inside a change, an item SHALL wait until the task before it is ticked on the integration branch, unless the project declares its task groups independent; across changes, an item SHALL wait for the tasks the work file names as its dependencies.

#### Scenario: Default order
- **WHEN** 2.2 and 2.3 of the same change are open and nothing is declared
- **THEN** 2.3 is not placed until 2.2 is merged

#### Scenario: Independent groups
- **WHEN** the project declares groups 3 and 4 of a change independent
- **THEN** the first open task of each group can run at the same time

#### Scenario: Cross-change dependency
- **WHEN** the work file says change B 4.2 needs change A 2.4
- **THEN** B 4.2 is not placed before A 2.4 is merged

### Requirement: Folder ownership
The system SHALL give each item the folders its task group owns, from the project's work file, and SHALL never run two items whose folders overlap.

#### Scenario: Same folder
- **WHEN** two ready items both own `packages/db`
- **THEN** only one is placed and the other waits

#### Scenario: Missing owners
- **WHEN** a listed change has a task group with no owner declared
- **THEN** the change is refused in the status with words naming the group, and none of its items is placed

### Requirement: Numbered resources
The system SHALL reserve, for an item that owns a folder the project declares as numbered, the next number above both the highest present on the integration branch and the highest reserved, give it to the attempt, and release it when the item merges or stops for good.

#### Scenario: Two migrations at once
- **WHEN** two items owning different migration folders of the same numbered resource start while the branch holds 0014
- **THEN** one gets 0015 and the other 0016

#### Scenario: Release
- **WHEN** the item holding 0015 stops for good while 0016 is reserved
- **THEN** 0015 is not given again before 0016 is released or merged
