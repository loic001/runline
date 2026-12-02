# Spec Delta

## Purpose
Keep everything specific to a project in that project, so runline holds only the engine and can be published without any project's data.

## ADDED Requirements

### Requirement: The project's work file
A project SHALL declare its work in `.runline/work.yaml`: the changes to run in order with their dependencies, the people, folder owners per change and group, numbered resources, test commands per folder and for the full suite, the integration branch, the rules file given to agents, environment names to remove, hosts to block and files to protect; the coordinator SHALL refuse a file with an unknown field or a bad value, with words naming it, and run none of that project's items.

#### Scenario: Unknown field
- **WHEN** the work file holds a field runline does not know
- **THEN** the project is refused in the status with the field named and its items are not placed

#### Scenario: Changed by a commit
- **WHEN** a person commits a new order of changes
- **THEN** the queue follows it at the next read

### Requirement: The machines' work field
`runline.hosts.json` SHALL accept, per machine, a `work` field with slots, maximum load, memory floor, disk floor and account name, and SHALL refuse an unknown key inside it with words; a machine without `work` SHALL be shown and never given work.

#### Scenario: Shown only
- **WHEN** a machine has no `work` field
- **THEN** the page shows it as today and no item is placed on it

### Requirement: Nothing of a project in runline
runline's repository SHALL hold no project's names, rules, hosts, accounts or data; its tests and demo SHALL use invented projects and machines.

#### Scenario: Release check
- **WHEN** the repository is checked before publishing
- **THEN** no file names a real project, host address, account or person
