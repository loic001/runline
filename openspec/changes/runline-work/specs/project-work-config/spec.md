# Spec Delta

## Purpose
Keep everything specific to a project in that project, so runline holds only the engine and can be published without any project's data.

## ADDED Requirements

### Requirement: The project's work file
A project SHALL declare its work in `.runline/work.yaml`, in six sections: `run` (changes in order with their waits), `people`, `tests` (full and per folder), `owners` and `numbered`, `agents` (rules file, time limit, attempts) and `guard` (environment names to remove, hosts to block, files to protect), with `version`, `project` and `integration` at the top; only `version`, `project`, `integration`, `run` and `tests.full` SHALL be required.

#### Scenario: Smallest file
- **WHEN** a file holds only version, project, integration, run and the full test command
- **THEN** it is accepted, and the status says which defaults apply

#### Scenario: Changed by a commit
- **WHEN** a person commits a new order of changes
- **THEN** the queue follows it at the next read

### Requirement: The fleet file
The machines SHALL be declared in `.runline/fleet.yaml` in the folder runline runs in: the coordinator, the accounts as labels, and per machine how to reach it, its account, its slots, its limits and when it may work; a machine without slots SHALL be shown and never given work, and the file SHALL name no project.

#### Scenario: Shown only
- **WHEN** a machine has no slots
- **THEN** the page shows it and no item is placed on it

#### Scenario: Old machines file
- **WHEN** only `runline.hosts.json` exists
- **THEN** it is read as before, no work is placed from it, and the page says how to convert it

### Requirement: Strict and helpful reading
The reader SHALL refuse an unknown version, section or key, a value without its unit, a value that looks like a secret and any YAML it does not support, each with the file, the line, the key and the nearest known key, and SHALL report every problem of both files at once; a refused project file SHALL stop that project only, a refused fleet file SHALL stop all placement.

#### Scenario: Misspelled key
- **WHEN** the file says `blockHost`
- **THEN** it is refused with its line and "did you mean blockHosts"

#### Scenario: A secret as a value
- **WHEN** a value has the shape of a key or a token
- **THEN** the file is refused and the value is not printed

#### Scenario: Bare number
- **WHEN** a time limit is written `2`
- **THEN** it is refused, naming the units it takes

### Requirement: Check and init
`runline work check` SHALL read both files and print every problem and what would be done, starting nothing; `runline work init` SHALL write both files with every section commented, from the changes, test scripts and old machines file it finds, and SHALL never overwrite an existing file.

#### Scenario: Check on a good pair
- **WHEN** both files are valid
- **THEN** it prints the items that would be queued, the machines that would take them, and exits 0

#### Scenario: Init twice
- **WHEN** init runs where the files exist
- **THEN** nothing is written and it says so

### Requirement: Schemas for editors
runline SHALL ship a JSON Schema of each file, kept equal to the reader by shared fixtures.

#### Scenario: Reader and schema disagree
- **WHEN** a fixture is accepted by one and refused by the other
- **THEN** the suite fails

### Requirement: Nothing of a project in runline
runline's repository SHALL hold no project's names, rules, hosts, accounts or data; its tests and demo SHALL use invented projects and machines.

#### Scenario: Release check
- **WHEN** the repository is checked before publishing
- **THEN** no file names a real project, host address, account or person
