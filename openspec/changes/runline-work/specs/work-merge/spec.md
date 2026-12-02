# Spec Delta

## Purpose
Bring finished items into each project's integration branch one at a time, so the branch stays green and nothing protected changes.

## ADDED Requirements

### Requirement: One merge at a time
For each project, the system SHALL merge finished items into its integration branch one at a time, in dependency order, then run the project's full suite and a review, and SHALL push only when both pass.

#### Scenario: Red suite
- **WHEN** the full suite fails after a merge
- **THEN** the merge is undone, nothing is pushed, and the item gets a failed attempt with the output

#### Scenario: Owned folder busy
- **WHEN** a finished branch touched a folder owned by a running item
- **THEN** it waits, is rebased when that item merges, and is tested again

### Requirement: Merge refusals
The merge SHALL refuse an attempt that is not the live lease, a used reserved number, a secret found by the project's checks, a change to a file the project protects, and any push of the project's main, dev or integration branch from an attempt.

#### Scenario: Protected file
- **WHEN** an item's branch changes a file listed as protected
- **THEN** the merge is refused with the file named and the item stops for a person

#### Scenario: Expired attempt
- **WHEN** a branch of an attempt whose lease expired is finished
- **THEN** it is never merged
