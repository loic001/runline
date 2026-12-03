# Spec Delta

## Purpose

Shows on a small invented project, with numbers that can be explained, whether running work on several machines is faster than one agent after another, and that the release cycle holds.

## ADDED Requirements

### Requirement: A project that stands for a real one
The proof SHALL run on a demo project of its own repository, with several plans, tasks that depend on each other, folders with owners, a numbered resource, tests that take real time, and three environments.

#### Scenario: Nothing real
- **WHEN** the demo repository and its fleet file are read
- **THEN** no real project, account or person appears in them

### Requirement: Scripted and real agents
The system SHALL let a project replace the agent's command, so the proof can run with a scripted agent that does a prepared piece of work in a set time, and with the real agent on small tasks.

#### Scenario: Scripted agent fails on purpose
- **WHEN** the script makes a task fail twice then pass
- **THEN** the item is retried and merged, and its attempts are counted

### Requirement: Same work, two ways
The proof SHALL run the same set of tasks once with one slot on one machine and once on the fleet, from the same starting commit, and report for each: tasks merged per hour, time from ready to merged, time from merged to each environment, share of slot time idle, attempts failed, and agent usage where real agents ran.

#### Scenario: What held the number back
- **WHEN** a run is reported
- **THEN** the report names what limited it (slots, order between tasks, owned folders, the merge queue, tests, usage) with the time spent waiting on each

#### Scenario: Not repeatable
- **WHEN** two runs of the same setting differ by more than a tenth
- **THEN** the report says so and gives both

### Requirement: Faults shown
The proof SHALL include a machine that stops mid task, a red merge, a failed staging check and a production approval, and show for each what the system did.

#### Scenario: Machine stops
- **WHEN** a machine is stopped during an attempt
- **THEN** its item is merged from another machine and nothing is merged twice
