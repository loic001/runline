# Spec Delta

## Purpose

Takes what was merged to each environment of a project in order (development, staging, production), promoting one same commit from stage to stage, with checks, a person's approval where the project asks for one, and a way back.

## ADDED Requirements

### Requirement: Stages declared by the project
The system SHALL read the stages of a release from the project's work file, in order, each with where it deploys from, how it is deployed, how it is checked, and who may approve it, and MUST run no stage a project did not declare.

#### Scenario: No release section
- **WHEN** a work file has no release section
- **THEN** work is merged as before and nothing is deployed

#### Scenario: Stage without a check
- **WHEN** a stage declares a deployment and no check
- **THEN** the file is refused and the stage is named

### Requirement: One commit, promoted
The system SHALL deploy to a stage only a commit that passed the stage before it, and the commit that reaches production MUST be the one that was checked in staging, byte for byte.

#### Scenario: Newer commit in between
- **WHEN** staging passed commit A and the integration branch has since moved to B
- **THEN** production can be given A only, and B must pass staging first

#### Scenario: Skipped stage
- **WHEN** someone asks to deploy to production a commit staging never passed
- **THEN** the request is refused and logged with its caller

### Requirement: Development follows the merges
The system SHALL deploy the first stage after merges without a person, at most one deployment at a time per stage, taking the newest merged commit when several arrived meanwhile.

#### Scenario: Three merges during one deployment
- **WHEN** three items merge while a development deployment runs
- **THEN** one more deployment follows, of the newest commit

### Requirement: Checks and soak
The system SHALL run the stage's check after each deployment and, where the stage declares a soak time, check again until that time has passed, before the commit counts as passed.

#### Scenario: Check fails after the soak started
- **WHEN** a check fails during the soak
- **THEN** the commit is marked failed for that stage and is never promoted

### Requirement: A failed stage goes back and stops
The system SHALL, when a deployment or its check fails, bring the stage back to the last commit that passed it, stop promotions through that stage, and say which merged items lie between the two commits.

#### Scenario: Way back fails too
- **WHEN** the way back fails
- **THEN** the stage is shown as broken, nothing else is deployed to it, and a person is asked

#### Scenario: Fix merged
- **WHEN** a later commit passes the stage that had stopped
- **THEN** promotions through it resume

### Requirement: Approval by a named person
The system SHALL deploy a stage that names approvers only after one of them approved that exact commit, and MUST refuse an approval from an agent, from a person not named, or for another commit.

#### Scenario: Approval of an older commit
- **WHEN** production waits for approval, staging has passed A and then B, and neither is live in production
- **THEN** production offers B, the newest commit staging passed, and not each passed commit in turn
- **WHEN** a person approves A, older than the offer and newer than what is live
- **THEN** A is deployed, and B is offered after it
- **WHEN** a person approves a commit that is neither offered nor such an older one
- **THEN** the approval is refused, saying which commit is offered

#### Scenario: Agent approves
- **WHEN** a request to approve comes from an attempt's machine key or environment
- **THEN** it is refused and logged

### Requirement: Agents never deploy
Deployment and check commands MUST run only on the machine the project names for releases, outside every attempt, with an environment no attempt can read.

#### Scenario: Agent runs the deploy command
- **WHEN** an attempt runs the project's deploy command
- **THEN** it fails for lack of what the command needs, and the attempt is recorded as having tried

### Requirement: Stage markers a pipeline can follow
The system SHALL move one branch per stage, forward only, to the commit deployed there, so a project whose pipeline deploys on a branch can use that instead of a command.

#### Scenario: Pipeline deploys
- **WHEN** a stage declares a branch and no deploy command
- **THEN** the branch is moved, and the stage's check decides whether the commit passed

### Requirement: Release record
The system SHALL keep, for each commit and stage, when it was deployed, checked, approved and by whom, passed or failed, and gone back, and SHALL show for each merged item where it is live.

#### Scenario: Where is my task
- **WHEN** a person asks for an item
- **THEN** the answer names the furthest stage that holds it and since when
