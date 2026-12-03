# Spec Delta

## Purpose
Let a person run the work of a project on one machine with one command, with no ssh.

## ADDED Requirements

### Requirement: Coordinator and machine in one process
`runline work local` SHALL run the coordinator and the machine that `fleet.yaml` marks `local` in one process, the machine reaching the coordinator through the same handler as `runline work sync` and not through ssh; it SHALL refuse a fleet whose coordinator is not the local machine.

#### Scenario: First run
- **WHEN** a person runs `runline work local` in a folder whose fleet has one local machine, the coordinator, with 2 slots
- **THEN** open tasks run and merge with no `ssh` program on the path

#### Scenario: Other coordinator
- **WHEN** `fleet.yaml` names `alpha` as coordinator and the local machine is `laptop`
- **THEN** the command refuses and names the coordinator

### Requirement: A fleet ready for one machine
When `runline work init` finds no older `runline.hosts.json`, it SHALL write this machine as `local: true`, the coordinator, with an account `main: subscription` and `slots: 2`, so that `runline work init` then `runline work local` is a first run.

#### Scenario: Fresh folder
- **WHEN** `runline work init` runs in a folder with no `.runline/` and no `runline.hosts.json`
- **THEN** `runline work check` reads the fleet as one machine with 2 slots, the coordinator, ready to take work
