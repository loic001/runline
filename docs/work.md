# Running work

`runline work` runs the open tasks of a project's OpenSpec plans with one coding agent per task, merges each finished task into an integration branch, and takes the merged commit through the stages of the project's release. This page goes the way a newcomer does: a first run on one machine, in two commands; then the two files that say what runs and where; then a fleet of machines.

The examples are an invented project, `atlas`, with its people Maya and Sam, and an invented fleet. Every file below is read by the tests and every command below is run by them as written (`test/work/docs.test.js`).

## First run, in two commands

In the checkout of a project whose plans are in `openspec/changes`, with a remote it may push to:

```sh
runline work init
runline work local
```

`runline work init` writes `.runline/work.yaml` from what the folder holds, when the project has none, and `.runline/fleet.yaml` with this machine alone: the coordinator, 2 agents at once, on the account `main`, and on an account named after each other runner the project's `agents.use` names (`codex: { kind: subscription, runner: codex }`). It never writes over a file. `runline work local` then runs the coordinator and this machine in one process, with no ssh: the same loop, runner, merger and stage runner as a fleet, the machine's line handed to the coordinator in the process instead of over ssh. When the integration branch is not on the remote yet, it makes it from the remote's default branch, and says so.

It says what it does as it goes, and once nothing moves without a person, it says what waits and where each commit is live, then prints the report (below, "The report"):

```text
runline work local: the coordinator and laptop in this process, 2 agents at once; attempts run in /tmp/runline-local-40897a712d07a1e3
started   atlas/billing/1.1 work on laptop
started   atlas/billing/1.1 review on laptop
merged    atlas/billing/1.1 as e5c8e85c2546
deploying e5c8e85c2546 to development
live      e5c8e85c2546 in development
started   atlas/billing/1.2 work on laptop
merged    atlas/billing/1.2 as 4522df0d9ab2
live      4522df0d9ab2 in staging
waits     production waits for maya to approve 4522df0d9ab2

Nothing more moves without a person:
atlas: every task for agents is merged, 4522df0d9ab2 on integ/main
  development        4522df0d9ab2 live, the head of integ/main
  staging            4522df0d9ab2 live, the head of integ/main
  production         nothing live yet
                     4522df0d9ab2 waits for maya to approve it, through their key:
                       runline work ctl approve --project atlas --stage production --commit 4522df0d9ab2f46258c438aab7f82caec0c9de42
```

What waits for a person: a task that names one (below, "Writing tasks.md"), until a person ticks it, and a stage that asks one to approve. On a fleet, a person approves through their own key on the coordinator, whose forced command names them (below, "Who asks"). On one machine you sit at the coordinator's keyboard: you type the approval, then start again as the person the stage names:

```sh
runline work ctl approve --project atlas --stage production --commit <commit>
runline work local --as maya
```

With no coordinator running, `runline work ctl` says at once that the request is queued for the next start, and ends with 1. `runline work local --as maya` is that start: maya must be a name of `people`, else it is refused and nothing starts. An `approve`, `refuse` or `repair` typed by your own unix user, for a project whose `people` list maya, then counts as maya's, while that run holds the lock or at its next start. The log says it was "said at the keyboard of the coordinator". It vouches for nothing more than access to this unix user (below, "Who asks"). Started with `--as maya` from the first run, `runline work local` says that production waits for maya to approve it "here" instead of "through their key".

Ctrl-C stops `runline work local`: its agents are stopped and the coordinator is told, so `runline work local` again starts them over from their last push, and runs nothing twice that ended. The machine keeps its clones and worktrees in a folder of the system's temporary folder named after the project's folder, outside it.

## The two files

Everything a person writes for `runline work` is in two files, in YAML, in a folder `.runline/`. Nothing else is configuration.

| File | Where | Says |
| --- | --- | --- |
| `.runline/work.yaml` | in the repository of the project | what to build, and under which rules |
| `.runline/fleet.yaml` | in the folder runline runs in | where work may run |

A project never names a machine and a fleet never names a project, so one fleet serves many projects. No secret is ever a value in them: they hold names of accounts, of environment variables and of files. `runline work check` and `runline work init` read and write them and start nothing.

## The project: `.runline/work.yaml`

The smallest file is five lines. Every other section has a default.

```yaml
# .runline/work.yaml
version: 1
project: atlas
integration: integ/main        # finished work is merged here
run: [billing, search]         # OpenSpec changes, in this order
tests: { full: npm test }
```

The whole of it, in eight sections that read top to bottom: what, who, how it is checked, who touches what, what agents are told, what is enforced, how finished work is merged, where it goes live.

```yaml
# .runline/work.yaml
version: 1
project: atlas
integration: integ/main

run:                            # what to build, in order
  - billing
  - change: search
    waits: { "4.2": billing 2.4 }   # search 4.2 starts after billing 2.4

people: [Ada, Linus]            # a task that names one of them waits for a person

tests:
  full: npm test
  folders:
    packages/db: npm test -w db

owners:                         # so two agents never touch the same folders
  billing:
    "2": [packages/db, apps/api/src/billing]
numbered:                       # resources numbered in order, reserved per agent
  migrations: { folder: packages/db/migrations, name: "NNNN_*.sql" }

agents:
  rules: .runline/rules.md      # given word for word to every agent
  timeLimit: 2h
  attempts: 3
  command: claude -p {text} --output-format stream-json --verbose

guard:                          # enforced by the runner and the merge, blockHosts not yet
  removeEnv: [PAYMENT_*, CLOUD_TOKEN]
  mergeEnv: [CI]                # all the merge suite and review get of the coordinator's environment, with PATH and LANG
  blockHosts: [api.payments.example]
  protect: [.runline/, openspec/config.yaml]
  forbid: [retry deploy]        # ctl requests refused for this project, whoever asks

merge:
  batch: 3                      # up to 3 finished items under one suite; by default 1

release:                        # where merged work goes live, stage after stage
  stages:
    - name: production
      from: merges
      deploy: npm run deploy
      check: npm run check
      soak: 10m
      approve: [Ada]
      rollback: npm run rollback
```

| Key | Takes | Without it |
| --- | --- | --- |
| `version` | `1`, and it comes first | refused |
| `project` | a name of lower case letters, digits and dashes, 24 at most | refused |
| `integration` | the branch finished work is merged into: a name git takes, so not `HEAD`, no part that begins with a dot or a dash, no `.lock` at the end | refused |
| `run` | a list of changes, each the name of its folder in `openspec/changes`, in the order to build them. An item is a name, or `change` with `waits`: tasks of that change that start after a task of another, `"4.2": billing 2.4`, or after several, `"4.2": [billing 2.4, search 1.1]`. The other change may be listed later. The number of a task has one spelling: `4.2`, never `04.2` or `4.02`. No task waits for itself, or in a circle, counting that a task comes after the ones before it in its change | refused. An empty list is read: nothing is queued |
| `people` | a list of names, each a letter a to z, then letters, digits, dots, dashes or underscores, 32 at most: the shape `--as` takes in the key of that person (below). `Maya Lopez` and `Zoé` are refused; write `maya.lopez`, `zoe`. A task that names one of them waits for a person | nobody: no task waits for a person by name |
| `tests` | `full`, the command of the whole suite, on one line; `folders`, the suite of one folder. Each is read by `sh -c`, by the runner on a machine and by the merger alike, so `npm test && npm run lint` works; a quote left open is refused | `full` is required; without `folders` only the full suite is known |
| `owners` | by change, then by group of tasks, the folders that group may change. `./a`, `a/` and `a` are one folder, and a folder has one owner in the file: written once, in one group of one change. `Db` and `db` are two folders | no folder is owned |
| `numbered` | by name, a `folder` and the `name` of its files, with `NN` where the number goes | nothing is numbered |
| `agents` | `rules`, a file of the project given word for word to every agent, 65536 characters at most (each order carries it to the machine; a larger one refuses the project); `timeLimit`, how long one attempt may last; `attempts`, how many a task gets, 1 to 10; `command`, the agent an attempt runs (below) | no rules, `2h`, `3`, the default agent |
| `guard` | `removeEnv`, names taken out of the environment of agents, a `*` at the end for all that begin so; `mergeEnv`, the only names of the coordinator's environment the merge suite and the merge review get, beside `PATH` and `LANG` (`removeEnv` still takes them out); `blockHosts`, hosts to keep agents and tests from, read and not enforced yet (see Not built yet); `protect`, files and folders an agent cannot change; `forbid`, the `runline work ctl` requests refused for this project whoever asks: `retry` or `hold`, alone or followed by words of a task title (`retry deploy` refuses a retry of any task whose title holds the word deploy), refused and logged | nothing removed, nothing of the coordinator's environment given to the merge, no host blocked, `.runline/` protected, no request refused. Written `protect: []`, nothing is protected, and `check` says that `.runline/` is not |

| `merge` | `batch`, how many finished items one merge may hold, 1 to 5: each keeps its own merge commit, then one full suite and one review round run on the top one (below, "A fleet"). When a batch is red nothing is failed, and the next merges go one at a time | `1`: one item per merge |
| `release` | `stages`, where merged work goes live, in order (below) | nothing is deployed: work is merged and stays there |

`agents.command` is the agent an attempt runs, on one line, split on spaces, with no shell: `{file}` becomes the path of the instructions file and `{text}` its text; with neither, the path is added last. Without it, an attempt runs `claude -p {text} --output-format stream-json --verbose`. A scripted agent goes through the same runner, the same time limit and the same checks.

Folders and files are paths from the root of the project, never absolute, never with `..`, and no part of them begins with a dash. A change that `waits` or `owners` name must be listed in `run`, and a change is listed once. `attempts` is a whole number, written without a decimal point.

## Where merged work goes live: `release`

`release.stages` lists the stages one commit goes through, in order. The commit that reaches the last stage is the one that passed every stage before it, byte for byte.

```yaml
# .runline/work.yaml
version: 1
project: harbour
integration: integ/main
run: [billing]
people: [maya, sam]
tests: { full: npm test }
release:
  stages:
    - name: development           # takes the newest merged commit, no person
      branch: true                # the pipeline deploys env/development
      check: npm run check:dev
    - name: staging
      from: development
      deploy: npm run deploy:staging
      check: npm run check:staging
      soak: 10m                   # checked again until 10 minutes have passed
      rollback: npm run rollback:staging
    - name: production
      from: staging
      deploy: npm run deploy:prod
      check: npm run check:prod
      approve: [maya]             # maya approves the commit before it is deployed
```

| Key | Takes | Without it |
| --- | --- | --- |
| `name` | lower case letters, digits and dashes, 24 at most, not `merges`; written once | refused |
| `from` | `merges`, or a stage written before it. No stage takes from itself or in a cycle | the stage before; `merges` for the first |
| `deploy` | the command that deploys the commit | `branch: true` instead: one of them, not both |
| `branch` | `true`: the project's pipeline deploys the branch `env/<name>` | `deploy` instead |
| `check` | the command that ends 0 when the commit works in the stage | refused: every stage is checked |
| `soak` | a time with its unit: the check runs again until it has passed | none: the commit passes with its check |
| `approve` | people of `people`; one of them approves one exact commit before it is deployed | nobody: deployed without a person |
| `rollback` | the command of the way back | the way back deploys the last commit that passed |

`runline work check` tells the stages in order:

```text
  release    development: the newest merge, deployed by its branch env/development, checked by npm run check:dev
             staging: what development passed, deployed by npm run deploy:staging, checked by npm run check:staging for 10m, back by npm run rollback:staging
             production: what staging passed, approved by maya, deployed by npm run deploy:prod, checked by npm run check:prod
```

The first stage follows the merges without a person: one deployment at a time, and when several items merged meanwhile, the next deployment takes the newest. A later stage takes only the last commit the stage before passed. Each stage runs one deployment at a time.

After the deployment, the check runs; with a `soak`, it runs again until that time has passed, and the commit passes only if every check was green. Only the project's own commands fail a run: the deploy, check or rollback command ending with a code other than 0. When runline could not run a step (git or the remote did not answer, a command could not be started), the run stays where it is and tries the step again, after 5 seconds, then twice as long each time up to 5 minutes; `runline work ctl status` says why it waits, and a deploy command that already ended 0 is not run again. When the deployment or a check fails, the stage goes back to the last commit that passed it and stops: it promotes nothing to the stages after it until a newer commit passes it. When the way back fails too, or when nothing passed the stage before (its first deployment failed, so there is nothing to go back to, the rollback command is not run, and `env/<name>` stays where the failed run left it), the stage is broken: nothing is deployed to it until a person repairs it.

`runline work ctl repair --project harbour --stage staging --commit <sha>` repairs a broken stage with one commit the stage before passed (a merged commit, for a first stage), often the last that was good there. The commit is deployed and checked with no approval more, `env/<name>` is moved to it even when that is back, under a lease on the head the branch holds, and the run is recorded as a repair by its person. When it passes, it is live and the stage is open again; when it fails, the stage stays broken. The stage's approvers may repair it; for a stage that names none, any person of `people`; for a project with no `people`, the `owner` that `.runline/fleet.yaml` names. `approve` does not take a stage out of broken: it says to use `repair`.

`runline work ctl approve --project harbour --stage production --commit <sha>` approves one commit, and `refuse` refuses it. Only a person the stage names may, never an attempt, and every request is logged with its caller. A stage that waits for approval offers the newest commit the stage before passed, and `runline work ctl status` names it: with frequent merges, one approval takes the newest, not every commit in turn. A person may still approve an older commit the stage before passed, if it is newer than the one live in the stage: that one is deployed, and the newest is offered after it. Any other commit is refused, and the refusal says which commit is offered.

Every stage moves the branch `env/<name>` forward to the commit deployed there, and back only by its recorded way back. The deployment and check commands run on the release machine, which `.runline/fleet.yaml` names (by default the coordinator), outside every attempt, with an environment no attempt reads. A project never names a machine.

## Agents, tags and named checks

One agent runs every task unless the project names more. `agents.use` names the agents a group or a task may take, each on a runner, with a model and an effort when the runner takes them; `agents.default` is the agent of a task that names none, and `agents.review` the agent of every review. `tests.named` names the checks a group or a task adds to its tests. With them, a project can give the careful work to one runner, the quick work to another, and generated code to a script:

```yaml
# .runline/work.yaml
version: 1
project: atlas
integration: integ/main
run: [billing, search]
people: [maya, sam]

tests:
  full: npm test
  folders:
    packages/db: npm test -w db
  named:                          # checks a group or a task adds with [check: <name>]
    e2e: npm run e2e
    types: npm run typecheck

owners:
  billing:
    "1": [packages/db]
    "2": [apps/web/src/billing]

agents:
  rules: .runline/rules.md
  timeLimit: 2h
  attempts: 3
  fixes: 2                        # fix rounds before a failure counts
  use:                            # the agents a group or a task may name
    careful: { runner: claude, model: opus, effort: high }
    quick: { runner: codex, model: gpt-5-codex, effort: low }
    codegen: { runner: script, command: npm run db:generate }
  default: careful                # the agent of a task that names none
  review: careful                 # the agent of every review
```

| Key | Takes | Without it |
| --- | --- | --- |
| `tests.named` | by name, a command on one line. A name takes lower case letters, digits and dashes, 24 at most | no named check: `[check: <name>]` makes its task wait for a person |
| `agents.fixes` | how many fix rounds an attempt gets before one failure counts, 0 to 5 | `2` |
| `agents.use` | by name, an agent: `runner`, and `model`, `effort` or `command` as the runner takes them | one agent, `agents.command` or the default command |
| `agents.use.<name>.runner` | `claude`, `codex`, `opencode` or `script` | refused |
| `agents.use.<name>.model` | a word, no space | the runner's own default model |
| `agents.use.<name>.effort` | `low`, `medium`, `high`, `xhigh` or `max`, for a runner that takes an effort | the runner's own default |
| `agents.use.<name>.command` | a command on one line, split on spaces, no shell; `{file}`, `{text}`, `{model}` and `{effort}` are filled | the runner's command line. Required for `script` |
| `agents.default` | a name of `agents.use` | the first agent of `agents.use` |
| `agents.review` | a name of `agents.use`, not a `script` agent | an agent of another runner when the project declares two runners or more (below, "Who reviews"), else `agents.default` |

`runline work check` refuses `agents.command` and `agents.use` written together, an unknown runner, a `model` or an `effort` for `script`, an `effort` for a runner that takes none, `{model}` in the command of an agent without a model, and a `default` or `review` that `agents.use` does not name, each with its file, line and key. It prints the agents, the named checks and the fix rounds, and the agent of each task it would start. A file without these keys reads as before: one agent, and 2 fix rounds.

**The runner table.** Each runner has one command line, built for each agent: `{model}` and `{effort}` become the agent's, and a part with no value is left out with its flag; `{text}` becomes the text of the instructions and `{file}` their path. An agent's own `command` replaces its runner's line.

| Runner | Its line | A machine needs an account of it |
| --- | --- | --- |
| `claude` | `claude -p {text} --model {model} --effort {effort} --output-format stream-json --verbose` | yes |
| `codex` | `codex exec --json --model {model} -c model_reasoning_effort={effort} {text}` | yes |
| `opencode` | `opencode run --model {model} {text}` | yes |
| `script` | the agent's `command` | no |

The output of each runner is read with its own reader, for usage and limits (below, "Usage limits"). Claude's reader was checked on a real run. Codex's and OpenCode's are not yet: they pause the account at the first line that holds the limit words.

**Who reviews.** When `agents.use` declares agents of two runners or more (a `script` agent does not count), a review runs on an agent of another runner than the one that did the work: `agents.review` when it is one, else `agents.default` when it is one, else the first such agent in the file. That agent must be one the fleet can run: a machine that takes work holds an account of its runner. When no machine does, the review does not wait forever. It runs on `agents.review` when the fleet can run it, else on `agents.default`, and `runline work check` (in its `reviews` row), `runline work ctl status` and `runline work report` say why:

```text
reviews: atlas: reviews are not cross-runner: no machine of the fleet holds an account of codex, so the work of claude agents is reviewed by careful (claude)
```

An account that a machine holds but that is paused or busy still makes the review wait for it. The merge review runs with the agent that reviewed the item.

**Tags in `tasks.md`.** The choice of agent lives in `tasks.md`, the agents in `work.yaml`. A tag goes at the end of a `##` heading or of a task line, in square brackets; OpenSpec reads it as words of the title, and runline takes it off the title it shows and passes on:

```markdown
## 1. Client [agent: codegen]

- [ ] 1.1 Generate the client from the schema

## 2. Invoices page [agent: quick]

- [ ] 2.1 Show the invoices, and verify the list is paged [check: e2e]
  - Note: the table of the design.
- [ ] 2.2 Find which totals the old page rounds, and write them down [research]
  - Note: 2.3 reads it.
- [ ] 2.3 Round the totals as the old page did [agent: careful] [check: types]
```

| Tag | On a heading | On a task line |
| --- | --- | --- |
| `[agent: <name>]` | every task of the group | this task, over its heading |
| `[check: <name>, ...]` | added to every task of the group | added to this task |
| `[research]` | every task of the group | this task |

An agent or a check that `work.yaml` does not name, or `[research]` on a `script` agent, makes that task wait for a person, with the reason and the line; the other tasks run. `## 3. Wording (a person) [agent: quick]` still waits for a person.

**Named checks.** A task's named checks run after its owned tests, with the agent's environment, in order. The first red one ends the proof: the attempt fails `named-check-red` with the check's name and command, and keeps its head.

**Fix rounds.** Red owned tests, a red named check, review findings, a merge conflict that is not only ticks, and a red suite or merge review after the merge each get a `fix` attempt from the attempt's own pushed head, told what was found: the command and its last 60 lines, the findings, or the integration head to merge in with the files in conflict. A fix that ends done is reviewed again, and a clean review sends the item to the merge. A fix told a conflict must leave the integration head in its history. After `agents.fixes` rounds, one failure counts and the next `work` attempt starts from the integration head. A requeue counts no round and no failure. `runline work report` counts the rounds by cause.

**Script tasks.** An agent of runner `script` runs its `command` with no model, in the attempt's checkout, and need not commit nor tick. When it ends with 0, the runner commits what changed, with the task's title as subject and the task's line ticked in that commit, then runs the owned tests and the named checks as for any work. Its output is its log, never read for usage or a limit, and it needs no account. It has no review attempt; its merge still runs the full suite and the merge review.

**Research tasks.** A `[research]` task is told `kind: research` and the path of its document, `openspec/changes/<change>/research/<task>.md`. It runs no test. It is done only when its commits add that document, new and not empty, tick its task, and change nothing else. Otherwise it fails: `no-commit` with no commit, `not-ticked`, `research-scope` naming the other files it changed, or `research-empty` naming the path when the document is missing, empty, or was there before. It is reviewed like any work.

## The fleet: `.runline/fleet.yaml`

```yaml
# .runline/fleet.yaml
version: 1
coordinator: alpha
accounts:                       # labels only: logins stay on each machine
  main: subscription
  spare: { kind: api-key, monthlyCap: 400 USD }
machines:
  alpha:
    ssh: dev@10.0.0.11
    root: /srv/atlas
    account: main
    slots: 16
    limits: { load: 28, freeMemory: 16GB, freeDisk: 20% }
  laptop:
    local: true
    account: main
    slots: 3
    only: [on-power, awake]
  viewer:                       # no slots: shown on the page, never given work
    ssh: dev@10.0.0.12
    root: /srv/atlas
```

| Key | Takes | Without it |
| --- | --- | --- |
| `version` | `1`, and it comes first | refused |
| `coordinator` | the name of the machine that holds the queue, one of `machines`; it may have no slots | no work is placed; the machines are shown |
| `owner` | a person, written as a name of `people`: repairs a broken stage of a project whose work.yaml names no people | nobody may repair such a stage |
| `release` | the machine that runs the deploy and check commands of the stages. Only the coordinator can be it today: the stages run in the coordinator's process, and `runline work check` and `runline work coordinator` refuse a fleet that names another machine | the coordinator |
| `accounts` | by label, `subscription` or `api-key`; or `kind` with `monthlyCap`, what an api-key may spend in a month, and `runner`, the runner the account is for (below). A label, never a login | no machine can be given work |
| `machines` | by name (a to z, digits, single dashes, 16 at most), 1 to 32 of them | refused |

For each machine:

| Key | Takes | Without it |
| --- | --- | --- |
| `local` | `true` for the machine runline runs on, one at most, without `ssh`, `root`, `runline` or `node` | reached over ssh |
| `ssh` | `user@host`, or a host of `~/.ssh/config` | required, unless local |
| `root` | the folder of the project there, an absolute path | required, unless local |
| `runline` | the absolute path of `bin/runline.js` there | the `runline` command of that machine |
| `node` | `node`, or an absolute path to it; it goes with `runline` | `node` |
| `account` | the label of the account its agents use, one of `accounts`; or a list of labels, one per runner at most | required with `slots` above 0 |
| `slots` | how many agents at once, 0 to 256, written without a decimal point | the machine is shown on the page and never given work. So is one with `0`, which needs no account |
| `limits` | `load`, a number; `freeMemory`, with its unit; `freeDisk`, a share. Beyond them it takes nothing | none written |
| `only` | `on-power`, `awake`: when it may work | whenever it answers |

`ssh`, `root`, `runline` and `node` end in a command that the other machine reads with its shell. They take letters, digits, dots, dashes, slashes and `@` only: a space, a quote, a `;` or a `$` is refused before anything starts, exactly as in the older `runline.hosts.json`. Without a `local` machine, the one runline runs on is added under its hostname, or as `here` when a machine of the file has that name, shown only.

The page reads the machines from this file, as it read them from `runline.hosts.json`. A refused or empty `fleet.yaml` does not stop the page: it shows the machine it runs on alone, and the terminal prints every problem. No work is placed and `runline work` stops until the file is read, and the older file beside it is never read in its place.

The file holds the addresses of your machines. `runline work init` says so in its first line, and `runline work check` warns when git tracks the file in a repository that has a remote.

A machine may hold one account of each runner, so it takes the tasks of each. `accounts.<label>.runner` takes `claude`, `codex` or `opencode`, `claude` by default; `machines.<name>.account` takes one label or a list of labels, one per runner at most. An item goes only to a machine that holds an account of its agent's runner; a `script` task needs no account. A ready item that no machine of the fleet can take for that reason waits, and `runline work report` counts that time as "no machine has an account of its runner":

```yaml
# .runline/fleet.yaml
version: 1
coordinator: alpha
accounts:
  main: subscription                          # runner claude, as before
  team: { kind: subscription, runner: codex }
machines:
  alpha:
    ssh: dev@10.0.0.11
    root: /srv/runline
    account: [main, team]                     # one account per runner
    slots: 16
  beta:
    ssh: dev@10.0.0.12
    root: /srv/runline
    account: main                             # takes Claude and script tasks only
    slots: 8
```

## Units are written

A bare number where a unit goes is refused, and the message names the units.

| Where | Written | Units |
| --- | --- | --- |
| `agents.timeLimit`, `soak` | `30s`, `90m`, `2h` | `s` for seconds, `m` for minutes, `h` for hours |
| `limits.freeMemory` | `512MB`, `16GB` | `MB`, `GB` |
| `limits.freeDisk` | `20%` | `%` of the whole, 1 to 99 |
| `monthlyCap` | `400 USD` | `USD`, what the usage is counted in |

`slots`, `attempts` and `limits.load` are counts: plain numbers.

## Strict reading

An unknown version, section or key, a value without its unit, a value with the shape of a secret, a control character, and YAML that is not read are all refused. Each problem comes with the file, the line, the key and, for a key that is not known, the nearest known one. Every problem of both files is given at once. A problem never holds a value, nor any part of a line: it names the file, the line and the key, and a key is named only when it is a plain name. A file is read up to 256 KB, a line up to 1024 characters, a value up to 512. It is read only when it is a regular file, or a link to one, and valid UTF-8: a pipe or a folder in its place is said, never waited for.

```yaml
# .runline/work.yaml, refused
version: 1
project: atlas
integration: integ/main
run: [billing, search]
tests: { full: npm test }
agents:
  timeLimit: 2
guard:
  blockHost: [api.payments.example]
  removeEnv: [AKIAIOSFODNN7EXAMPLE]
```

```text
.runline/work.yaml:8  agents.timeLimit: takes a time with its unit, as 90m or 2h: a number alone has no unit (s for seconds, m for minutes, h for hours)
.runline/work.yaml:10  guard.blockHost: runline does not know this key, did you mean blockHosts?
.runline/work.yaml:11  guard.removeEnv[1]: this has the shape of a secret (a key, a token, a password): no secret goes in this file, name the environment variable or the file that holds it
```

```yaml
# .runline/fleet.yaml, refused
version: 1
project: atlas
accounts:
  spare: { kind: api-key, monthlyCap: 400 }
machines:
  alpha:
    ssh: dev@10.0.0.11; reboot
    root: /srv/atlas
    slot: 16
```

```text
.runline/fleet.yaml:3  project: a project is named in its own .runline/work.yaml: the fleet file names none, so one fleet serves many projects
.runline/fleet.yaml:5  accounts.spare.monthlyCap: takes an amount with its currency, as 400 USD: a number alone has no unit (USD, what the usage is counted in)
.runline/fleet.yaml:8  machines.alpha.ssh: takes user@host or a host: letters, digits, dots, dashes, no space, quote or shell character
.runline/fleet.yaml:10  machines.alpha.slot: runline does not know this key, did you mean slots?
```

What has the shape of a secret, anywhere in a value, in a command too: a known key format, by the real shape of the keys (`sk_live_...` and its kin, `sk-ant-...`, `sk-proj-...`, `ghp_...`, `github_pat_...`, `glpat-...`, `npm_...`, `hf_...`, `whsec_...`, `xoxb-...`, `AKIA...`, `AIza...`, a signed token in three parts, a private key), and credentials in an `Authorization:` header. A word that only begins as a key does, `sk-something-long`, is a word.

Two things more, in a field that is not a command: credentials in an address (`https://user:password@host`), and a long random token that is the whole value, 32 characters or more with digits and both cases.

Test commands (`tests.full`, `tests.folders`) are checked for the known formats only, so `TOKEN="$CI_TOKEN" npm test`, `DATABASE_URL=postgres://postgres:postgres@localhost:5432/test npm test`, `pytest --keyspace=test` and `docker run img@sha256:...` are read. A commit id and a digest are not secrets. A `$NAME` is a name, not a value.

This is best effort: it reads shapes, not meaning. Do not rely on it to keep a secret out of the file. It does not know, among others:

- an AWS secret access key (only the id `AKIA...` is known), an Azure `AccountKey=...`;
- the keys of SendGrid, Twilio, Shopify, DigitalOcean, and a Slack webhook address;
- a password given by its place or its name: `curl -u user:pass`, `--password x`, `PASSWORD=x npm test`;
- any key of a format it has no shape for, written in a command.

A refused project file stops that project only. A refused fleet file stops all placement.

## The YAML that is read

The files are read by a small reader of runline's own, with no dependency. It reads maps, lists, words, numbers, `true` and `false`, comments, quoted words, and maps and lists on one line (`{ a: 1 }`, `[a, b]`). What it does not read is refused with its line, never guessed:

- anchors, aliases, merge keys and tags (`&name`, `*name`, `<<`, `!tag`);
- text over several lines (`|`, `>`, or words that go on below their key);
- a second document (a second `---`), and directives;
- complex keys (`? key`), a key that begins with one of `? , [ ] { } & * ! | > % @`, and a bracket or a brace inside unquoted words of a one-line list or map;
- a key written without quotes that a reader of YAML would take for something else than words: `2`, `1.10`, `on`, `null`, `012`, `2026-01-01`. Write `"2"`, `"4.2"`;
- characters that are not seen or that change the direction of the text (zero width, U+202A to U+202E, U+2066 to U+2069, a byte order mark inside the file), also in a comment;
- a space that is not a plain space at the edge of a key or of a value;
- control characters, and line breaks that are not line feeds (a lone carriage return, U+0085, U+2028, U+2029): the file is then not read at all;
- keys named `__proto__`, `constructor` or `prototype`;
- tabs;
- a key written twice;
- what two readers of YAML would read differently: `yes`, `no`, `on`, `off`, `True`, numbers written `0015`, `0x1F`, `0b101`, `1e5`, `1_000`, `.5`, `1:30`, and dates written `2026-12-02`. Quote them when they are words: `"0015"`.

In double quotes, `\\`, `\"`, `\n`, `\t`, `\xNN` and `\uNNNN` are read.

```yaml
# .runline/work.yaml, refused
version: 1
project: atlas
integration: integ/main
run: &changes [billing, search]
tests:
  full: |
    npm test
    npm run lint
people: [Ada, yes]
```

```text
.runline/work.yaml:5  run: anchors (&name) are not read: write the value where it is used
.runline/work.yaml:7  full: text over several lines (| or >) is not read: write it on one line, or name a file
.runline/work.yaml:10  people: write true or false, or quote the word
```

## Writing tasks.md

runline reads the `tasks.md` of each change `run` lists, on the integration branch. Write it so that it is read as you mean and so that two agents' ticks merge without a conflict:

```markdown
## 1. Store

- [ ] 1.1 Add the accounts table, and verify a duplicate email is refused
  - Note: the table of the design, nothing more.
- [ ] 1.2 Add the invoices table, and verify an invoice needs an account

## 2. Page

- [ ] 2.1 Show the invoices, and verify the list is paged
- [ ] 2.2 Ask Ada for the wording of the empty page
```

- One task a line: `- [ ] <number> <title>`. The number before the first dot is the group; `owners` names groups (`"2"`) or a part of one (`"2.1"`). A task is done when its box is `[x]` on the integration branch.
- The tasks of one group run one after the other, in the order of their numbers. Groups that `owners` lists run together when their folders do not overlap. A change that `owners` does not name runs as one line, task after task. A change that `owners` names but where an open group has no key runs as one line too, with a warning (`warned` in status.json, a line in the coordinator's log): it is never refused for that.
- A task waits for a person when its group's heading ends with `(a person)`, when its title names a person of `people`, or when it says `[blocked: <why>]`. It is stepped over: the tasks after it in its group do not wait for it. A task that needs what the person does says so with `waits` in work.yaml, or carries its own `[blocked: <why>]`.
- **Never put two task lines of groups that can run together next to each other.** Two branches that tick neighbouring lines conflict when they are merged. A heading and a blank line between groups is enough, as above; so is a note line under each task. `runline work check` warns when two such lines touch, naming the file and the lines. The merger also takes a conflict made only of ticks, but a file that never makes one is the cheaper guard.
- An agent ticks only its own task, and never edits another task's line.

## `runline work check`

Reads both files of the folder (or of `--root <folder>`; with `--project <folder>`, `work.yaml` and the plans there and `fleet.yaml` in the root, as `runline work coordinator --project` reads them), and starts no work: all it runs is `git`, asked whether the fleet file is tracked and whether the repository has a remote. With problems, it prints every one of both files and ends with 1. With two valid files it prints what was read, the defaults applied and what would be done, and ends with 0:

```text
$ runline work check
.runline/work.yaml: read. Project atlas; finished work is merged into integ/main.
  run        billing, then search
             search 4.2 waits for billing 2.4
  people     Ada, Linus
  tests      full: npm test
             packages/db: npm test -w db
  owners     billing 2: packages/db, apps/api/src/billing
  numbered   migrations: packages/db/migrations/NNNN_*.sql
  agents     rules .runline/rules.md, 2h at most for one attempt, 3 attempts for a task
             agent: claude -p {text} --output-format stream-json --verbose
  guard      removes PAYMENT_*, CLOUD_TOKEN from the environment of agents
             names api.payments.example to block: not enforced yet, agents can reach it
             refuses in ctl: retry deploy
             protects .runline/, openspec/config.yaml
  release    production: the newest merge, approved by Ada, deployed by npm run deploy, checked by npm run check for 10m, back by npm run rollback
  defaults applied: none, every section is written

.runline/fleet.yaml: read. 3 machines; the coordinator is alpha.
  accounts   main (subscription), spare (api-key, 400 USD a month at most)
  alpha      16 slots, account main, over ssh dev@10.0.0.11 in /srv/atlas
             takes nothing above a load of 28, under 16GB of memory free, under 20% of the disk free
  laptop     3 slots, account main, this machine
             only on-power, awake
  viewer     shown only: no slots, never given work; over ssh dev@10.0.0.12 in /srv/atlas
  defaults applied:
    machines.alpha.runline   the runline command of that machine
    machines.alpha.only      always: it may work whenever it answers
    machines.laptop.limits   none written
    machines.viewer.runline  the runline command of that machine
    machines.viewer.slots    none: shown on the page, never given work

What would be done now:
  start      nothing
  missing    billing has no tasks.md in this folder
             search has no tasks.md in this folder
  machines   alpha (16 slots) and laptop (3 slots) take work, 19 agents at once at most; viewer is shown only
  The tasks are read in this folder; the coordinator reads them on integ/main. Here a machine
  takes work by its slots; when it runs, by its load and memory too.

Both files are valid. Nothing was started.
```

With the `tasks.md` of the listed changes in the folder, it says what the coordinator would start now and on which machine, and why each other open task waits: the task before it, a task of another change it `waits` for, a folder another task takes, no free slot, or a person. Nothing runs during a check, so a machine takes work by its slots alone; the coordinator also weighs the load and memory each machine reports.

## `runline work init`

Writes both files in the folder (or in `--root <folder>`), every section with a comment that says what it is for. What it finds is written for real, the rest as an example in comments:

- the changes of `openspec/changes` that have a `tasks.md`, in the order of their names, the archive left out;
- `npm test` when `package.json` has a test script, and the suite of each workspace that has one;
- the machines of an older `runline.hosts.json`, converted, none with slots: they are shown, and given no work until you write `coordinator`, `accounts` and `slots`;
- without such a file, the machine it runs on, ready to work: `local: true`, the coordinator, `account: main` with an account `main: subscription`, and `slots: 2`, so that `runline work local` runs right after.

It never writes over a file. One that is there is left as it is, and init says so; run twice, it writes nothing. It writes through no link, and in no folder that is not there. Every word it writes is one the reader reads back as itself: a project named `yes`, a change named `0015` or a workspace named `@scope/pkg` is written in quotes. A workspace is written once however often it is listed, and what the reader would refuse (a folder named `constructor`, a path of more than 128 characters, a machine of that name) is left out and said. It reads regular files only, and asks whether a `tasks.md` is there without reading it. It says what is left to write: `integration` is set to `integ/main`, and a folder without a test script gets an empty `tests.full`, which `check` refuses until it is written. An old machines file that cannot be read is not converted, and `fleet.yaml` is then not written.

## `runline work plan`

An agent writes one OpenSpec change for a goal, and nothing runs:

```text
runline work plan "<goal>" [--change <name>] [--agent <name>] [--root <folder>] [--again]
```

The change is named by `--change`, else by the goal in a few words. The agent is `--agent`, else `agents.default`, run on its runner's line with its model and effort. A name `agents.use` does not hold, or a `script` agent, is refused: a script cannot write a plan.

It reads the project on the integration branch of the remote, after `git fetch`. In a folder whose remote does not hold that branch yet, or that has no remote, it reads the local integration branch, else the current branch. Its first line says which:

```text
Planning invoice-export with careful, in a temporary checkout of the local branch integ/main (this folder has no remote) at 4522df0d9ab2.
```

Before any agent starts, it refuses a change of that name already on that branch, or already in the folder unless `--again` is given. The agent works in a temporary checkout of that commit, through the attempt runner, with the time limit and `guard.removeEnv`, on this machine; it takes no slot of the fleet. Only `openspec/changes/<name>/` is copied back, and only when the agent wrote nothing else. The change is then checked (`openspec validate` when it is on the path, the reader of `tasks.md`, the tags against `work.yaml`, the neighbouring lines, the `## Owners` block below), and the command prints its problems, the `run` and `owners` lines to add to `work.yaml`, and what would start. It never edits `work.yaml` and never commits. It ends with these two lines:

```text
Listing the change in run is the approval: nothing runs before it.
Nothing was started, .runline/work.yaml was not edited, and nothing was committed.
```

`--again` asks the agent again for the change in the folder, telling it each problem; a change that passes every check is left as it is, and the command ends with 0.

| Exit | When | It says |
| --- | --- | --- |
| 0 | the change passed every check | `openspec/changes/x/: written by careful, and it passed every check.`, then the lines to write |
| 1 | the change has problems: it is kept | each problem as `<file>:<line>: <message>`, then `2 problems: the change is kept for you to edit. Ask the agent again with them: runline work plan "<goal>" --change x --again` |
| 1 | the name is taken | `openspec/changes/x/ exists already: choose another name with --change. Nothing was started.`, with `, or ask again with --again` when it is in the folder only |
| 1 | the agent failed | `The planning agent ended with code 3. Nothing was copied.`, or wrote nothing, ran out of its time, 2h, was stopped, stopped at a usage limit; then the end of its log, when it wrote one |
| 1 | the agent wrote elsewhere | `The planning agent wrote outside openspec/changes/x/: README.md, package.json. Nothing was copied.` |
| 2 | a wrong command line, an agent not in `agents.use`, a `script` agent | why, then `Try runline work plan --help` |

**The `## Owners` block.** The design of the change ends with a section `## Owners` that holds one YAML block: by group (or by task, `"2.1"`), the folders only that group writes, and an optional `waits`, by task, the task or the list of tasks of the same change it waits for. Every group with a task has an entry. The command turns the folders into the `owners` lines and `waits` into the `waits` of the `run` entry it prints:

```text
"1": [packages/db]
"2": [apps/web/src/invoices]
waits:
  "2.1": "1.2"
```

## In the editor

`schemas/work.schema.json` and `schemas/fleet.schema.json` are JSON Schemas (draft 2020-12) of the two files, so an editor completes the keys and underlines what `runline work check` would refuse. With the YAML language server, a first line in the file is enough, with the path to your copy of runline:

```
# yaml-language-server: $schema=../../runline/schemas/work.schema.json
```

The readers and the schemas are tested against the same fixtures, and against each valid fixture changed in one place at a time (`test/work/schemas.test.js`). A schema cannot say a rule between two places of a file, nor how a number is written: that `version` comes first, that a whole number has no decimal point (`3.0`), that a change is listed once, that `waits`, `owners`, `coordinator` and `account` name something the file lists, that no task waits in a circle, that a folder has one owner, that one machine at most is local. Only `runline work check` tells those.

## The older `runline.hosts.json`

It is still read, exactly as before, when there is no `.runline/fleet.yaml`, and with `--hosts <file>`. The terminal then says that it is the old format, naming the file. No work is placed from it. `runline work init` converts it; `every` is not carried over: a fleet reads every machine every 15 seconds.

## A fleet

On one machine, `runline work local` is the coordinator and the machine at once. On several, one machine of the fleet is the coordinator. It holds the queue, the leases and the state (`.runline/state.db`, beside `fleet.yaml`, in mode 600), and it merges and deploys. It runs in the folder of `fleet.yaml`, with each project's clone named once:

```text
runline work coordinator --project /srv/atlas
```

It knows which machine of the fleet it is by its host name; when the fleet names it otherwise, `--machine alpha` says it, as for `runline work machine`. Each machine with slots runs `runline work machine` in the folder of its own `fleet.yaml`. Under its `root`, it keeps one clone per project, `<root>/<project>`, and one folder per attempt, `<root>/.runline/attempts/`. Every few seconds it sends one line to the coordinator over ssh and reads one line back: what to run, what to stop. It listens on no port. Each agent runs in a process group of its own, whose id is written in the attempt's folder before the agent starts; if the machine's process dies, the next start of `runline work machine` stops that group, the agent and everything it started, and reports the attempt lost.

The machine's key on the coordinator forces the command and names the machine, so the key cannot speak for another machine nor run anything else:

```text
command="runline work sync --machine beta",no-port-forwarding,no-X11-forwarding,no-agent-forwarding,no-pty ssh-ed25519 AAAA... beta
```

Run them as services, so they start at boot, come back after any end, and keep a log:

```text
runline work service install coordinator -- --project /srv/atlas
runline work service install machine --env-file machine.env -- --coordinator runline-coordinator
runline work service status machine
runline work service remove machine
```

On Linux it is a systemd unit of this user (`~/.config/systemd/user/runline-<role>.service`, logs in `journalctl --user -u runline-<role>`); `sudo loginctl enable-linger <user>` once, so it starts at boot without a login. On macOS it is a launch agent (`~/Library/LaunchAgents/io.runline.<role>.plist`, logs in `~/.runline/logs/<role>.log`). Either runs `~/.runline/current/bin/runline.js` with the absolute path of the Node that installed it, in the folder it was installed from, with the `PATH` of that moment (the agents need `claude`, `git`, `ssh` and the project's tools). An env file holds `KEY=value` lines, such as a token for the agents; it is read at install into a copy only this user reads (`~/.runline/service/<role>.env`, or the launch agent itself, both mode 600), never printed: install again after a change. A line that is not `KEY=value` is refused by its number, never its text. A service follows `stable` like any process under `~/.runline` (docs/update.md): it restarts into a new install by itself, and its manager starts it again 5 seconds after any end.

**Alerts.** With `RUNLINE_ALERT_URL` in the environment of the coordinator and the machines (an env file of `runline work service`), runline POSTs one short text, with a `Title` header, to that URL: an [ntfy](https://ntfy.sh) topic works as it is, and anything that takes a text body does. The coordinator alerts a project stalled for 10 minutes and a machine with slots that has not synced within the lease (3 minutes); a machine alerts a coordinator it cannot reach for 5 minutes, since a coordinator that is down cannot say it. Each is sent when it starts, again every 6 hours while it lasts, and once when it ends. The text names the project or the machine and why, nothing else. Without the variable nothing is sent; a post that fails is said in the log.

A machine whose runline is older than the coordinator's speaks protocol v1, and its line is refused with `this coordinator speaks v2: update runline on beta`.

The coordinator merges one finished item at a time per project into the integration branch, runs the full suite and a review agent on the merge, and pushes only when both pass. With `merge.batch` above 1 a merge takes up to that many finished items at once: each keeps its own merge commit, one full suite runs on the top one, every item's review reads that same tree, and one push lands them. Only items that change no file in common go together, apart from `tasks.md`. When a batch is red nobody fails: the merger takes one item at a time until one is green, so the item at fault gets its own red with its own output. An item that does not merge beside the others waits for its own turn. By default `merge.batch` is 1: one item, one suite, one review. A merge runs beside the coordinator's loop: while a long suite runs, machines are still synced and given work. Two items of one change often tick adjacent lines of the same `tasks.md`, which git calls a conflict; a conflict that is only ticks in `tasks.md` files is merged as the union of the ticks. Any other conflict fails the attempt and keeps its head: a `fix` attempt starts from that head, told the integration head to merge in and the files in conflict, and counts as done only once that head is in its history. A red suite or merge review after the merge gets a fix the same way.

Before merging, the merger reads the branch itself and refuses it, stopping the item for a person, when: the attempt is not the live one; a file of `guard.protect` is changed, renamed away or deleted; a numbered file takes a number another item holds; an added line has the shape of a secret; the branch was pushed to `main`, `dev` or the integration branch; the item's own task is not ticked; or a `tasks.md` of any change is changed in any other way than that one line going from `[ ]` to `[x]`. The runner holds a work or fix attempt to the same rule on task lists, so a done attempt is one the merger takes. The refused attempt is failed (`the merge was refused: ...`), so after `runline work ctl retry` the item starts again with a new work attempt. A merge review cut short by a restart of the coordinator is no verdict: the merge runs again and its review is asked again under a new id (`<item>/m<n>.2`), counting no failure.

The coordinator does not wait for its next tick when something it waits for happens. A machine whose attempt ends syncs at once, and the coordinator answers that line with the orders it decides from it, within three seconds, so a finished work attempt gets its review in the same exchange. Sync and `ctl` ring the coordinator through `.runline/wake.sock`, beside the state; a merge job or a stage phase that ends rings it from inside. The tick every three seconds stays, for anything a ring missed.

The full suite of a merge is not run twice on one tree. A machine runs the full suite as the merge runs it: in an environment built from nothing (`PATH`, `LANG`, an empty `HOME` and `TMPDIR`, the names of `guard.mergeEnv`, `RUNLINE_ATTEMPT`), after the agent ended. When that run passed on a worktree that held exactly its commit, no file beside it, ignored or not, the machine reports the command, the tree and a sha256 of the environment. The merge skips the suite only when it holds that same tree (nothing was merged since the attempt began), the command is the project's full suite, and its own environment hashes the same; it says so in the coordinator's log, and its merge row keeps which command and tree. Another command, tree or environment (another `PATH` on the machine, another value of a `mergeEnv` name), or any file left beside the commit: the suite runs. A skipped suite changes nothing else: the remote's heads are read before and after the review, and the merge review always runs. A folder's own suite runs with the agent's environment, as before, and is never a reason to skip. A merge of several items (`merge.batch`) always runs its suite: its tree is none an attempt ran on.

The longest chain goes first. Each open task counts the tasks that wait on it, one after another, through the order of its line and the `waits` of every change. A free slot goes to the ready task with the longest such chain behind it, and so does a folder two ready tasks both want; the merger takes the finished item with the longest chain first, then the one that finished first. A tie keeps the order the plan is written in. `runline work check` lists the tasks in that order.

### Who asks: what runline can vouch for

A person is named by their own ssh key on the coordinator, whose line in the coordinator's `authorized_keys` forces the command and names them:

```text
command="runline work ctl --as maya",no-port-forwarding,no-X11-forwarding,no-agent-forwarding,no-pty ssh-ed25519 AAAA... maya
```

Maya then runs `ssh <coordinator> runline work ctl approve --project harbour --stage production --commit <sha>`. sshd runs the forced command and gives what she asked in `SSH_ORIGINAL_COMMAND`; ctl reads the request from there, and the request cannot name another person (`--as` or `--root` in it is refused). An `--as` that does not fit the shape of `people`, or written twice, is refused, never read as someone else.

On one machine there is no key. `runline work local --as maya` names the person at the keyboard of the coordinator: maya must be a name of `people` of every project it runs. While that run holds the lock, or at its next start, an `approve`, `refuse` or `repair` typed by a session of the same unix user, for a project whose `people` list maya, is applied as maya's. The request log names her "(at the keyboard)", the result ends with "said at the keyboard of the coordinator", and the approval keeps `said: keyboard`. `runline work coordinator` refuses `--as`: on a fleet, a person approves through their own key.

What runline vouches for today, and what it does not:

- A request through a person's key is that person's, as far as the key is theirs alone.
- A request said at the keyboard of `runline work local --as maya` vouches for nothing more than access to this unix user. Anyone who runs as that user, or starts `runline work local` with another name of `people`, approves as that person. It is for one machine whose user is one person.
- `ctl` run on the coordinator without `--as` is a session, named by its unix user. A session is never a person: it never approves, refuses or repairs, even when its user is called `maya`, unless a local run started `--as maya` applies its request, as above. It may pause, resume, drain, unpause, retry and hold, and those stay the session's at the keyboard too.
- `runline work ctl --as` outside a forced command is refused. Anyone who runs as the coordinator's own unix user can still set `SSH_ORIGINAL_COMMAND` themselves, or write the state file directly: runline cannot tell them from the coordinator. Until the coordinator runs as its own system user, with its state in mode 600 and no other login to that user (task 5.5), an approval is only as strong as the access to that user.
- `RUNLINE_ATTEMPT` is set by the runner in each attempt's environment, and a caller that has it is an attempt, which never acts. It is the caller's own word: an agent that removes it is a session, and a session cannot approve. It cannot become a person without a person's key.

A person or a session acts on the work with `runline work ctl` (`status`, `items`, `pause`, `resume`, `drain`, `unpause`, `retry`, `hold`, `log`, `approve`, `refuse`, `repair`). The coordinator applies each request in order and logs it with its caller for 90 days. What ctl prints may hold words a machine or an agent wrote: every line it prints has each control character shown as `?`. An attempt never acts. A request that `guard.forbid` names is refused and logged with the rule, whoever asks: with `forbid: [retry deploy]`, `runline work ctl retry --item atlas/billing/2.2` of a task titled "Deploy the worker" says `refused: the project forbids it: retry deploy`.

## The agent contract

This is all a project author needs to write an agent of their own, scripted or real. An agent of `agents.use` runs its runner's line, or its own `command` (above, "The runner table"); `agents.command` is the one agent of a project that declares no `agents.use`. With neither, it is `claude -p {text} --output-format stream-json --verbose`.

**How it is started.** The command is one line split on spaces, with no shell. `{file}` becomes the path of the instructions file and `{text}` its text; with neither, the path is added last. Its input is closed: nobody answers a question. It runs in a checkout of the project made for this attempt: for `work`, `research` and `fix`, on the attempt's branch `run/<change>/<task>/a<n>`; for `review`, on the commit under review, with no branch; for `plan`, on the commit `runline work plan` read, with no branch.

**The instructions file.** It begins with these lines, then a blank line, then the task, what counts as done, the process paragraph (`PROCESS` of `core/attempts.js`) and the rules of the project (`agents.rules`) word for word. The process paragraph tells every agent that runline is the process around it (the plan is `tasks.md`, one fresh agent per task, the review, the fixes, the tests and the merge are runline's) and to start no process of its own: no workflow or planning skill such as pstack or Superpowers unless the rules ask for one, no todo or plan file, no subagent, no worktree. The rules come after it, so a project can still ask for a skill of one technique, such as a failing test first:

```text
project: atlas
change: billing
task: 2.2
kind: work
folders: packages/db, apps/api/src/billing
numbers: migrations 0015 (0015_*.sql)
```

| Line | Holds |
| --- | --- |
| `project`, `change`, `task` | the item: `task` is the number of the line in `openspec/changes/<change>/tasks.md` |
| `kind` | `work` (do the task), `research` (answer the task in the document the text names, and change nothing else), `fix` (fix what was found, listed in the text), `review` (judge the work, change nothing) or `plan` (write one change under `openspec/changes/<change>/` for `runline work plan`, and commit nothing) |
| `folders` | the folders the task owns, comma separated; empty when it owns none |
| `numbers` | the numbers reserved for it, as `<resource> <number> (<file name>)`, comma separated; empty when none |

**The environment.** The machine's environment, without every name `guard.removeEnv` lists, plus:

| Variable | Holds |
| --- | --- |
| `RUNLINE_ATTEMPT` | the attempt id, `<project>/<change>/<task>/a<n>`; `n` counts every attempt of the item, reviews included |
| `RUNLINE_INSTRUCTIONS` | the path of the instructions file |

An agent that runs `runline work ctl` with `RUNLINE_ATTEMPT` set is always refused: an attempt never acts.

**What `work` and `fix` must leave.** One commit or more on the branch, in which the task's line is ticked (`- [x] 2.2 ...`) and no other line of any `tasks.md` changed, the owned folders' tests pass (`tests.folders`, or `tests.full` when none is owned), and no file of `guard.protect` changed. The runner checks each of these itself after the agent ends; the agent's word counts for nothing. It pushes every new commit it sees while the agent runs, so the agent never pushes. Exit code 0 is required; any other code is a failure (`the agent ended with code N`) whatever was committed.

**What `review` must print.** On its standard output, one line per finding, each beginning `finding: `, or the one line `review: clean`. Any other line is ignored; a review that prints neither counts as one finding. A stream-json agent says it in the `result` of its last line. Exit code 0 is required. A finding gives a `fix` attempt from the reviewed head and another review. So do red owned tests, a red named check, a merge conflict and a red merge: each gets a fix from the attempt's own pushed head, told what was found. `agents.fixes` bounds the rounds, 2 by default; past them, one failure counts and the next work starts from the integration head.

**Time and failures.** An attempt that outlives `agents.timeLimit` is stopped (SIGTERM, then SIGKILL) and fails. A task fails `agents.attempts` times at most before it stops for a person (`runline work ctl retry`). A machine that is lost, drained or paused for usage requeues the attempt without a failure, and the next one starts from the last pushed commit.

**Usage limits.** Each line of the agent's output is read with its runner's reader. A limit message pauses the account the machine holds for that runner. These are limit messages:

- for Claude, the stream's structured `rate_limit_event` with the status `rejected`, and the limit words in an error result. Words in its answer, such as "rate limit reached", never are;
- for Codex, the limit words in its error events, in its agent messages and in any line that is not one of its events;
- for OpenCode, the limit words in any line;
- for every runner but a script, the limit words in a line the agent prints on its standard error. Such a line is read for those words only, never as a finding or as usage.

The limit words are: a usage, session, weekly, daily or monthly limit; "you've hit your ... limit"; rate limit exceeded or reached; rate-limited; limit resets; quota exceeded; too many requests. The pause lasts until the reset the message names (Claude's event, or Codex's "try again at 3:05 PM", read on the machine's clock), an hour when it names none, and 8 days at most. A script's output is never read for a limit. A machine reports usage for its own account of each runner only, the ones `.runline/fleet.yaml` gives it: a sample that names another account is dropped and the coordinator says so, and the machine is drained, as below. `runline work ctl unpause --account main` clears the pause of an account: its machines take work again until its next limit. The standard output and error are the attempt's log, kept on the coordinator 30 days. Every line of the log, every finding of a review and the output of red tests is redacted on the machine before it enters a report; the attempt's files there are in mode 600.

## The report

`runline work report [--root <folder>] [--since <time>] [--until <time>] [--json]` reads the state of a run and prints, for the run or the window: tasks merged per hour; time from ready to merged (median, 90th percentile); time from merged to each stage; the share of slot time idle per machine; attempts failed by cause; agent usage per account; and where the time of the items went, cause by cause, with the largest limiter named. An item waiting for the order of its plan waits for whatever its predecessors waited for, so when that order is the largest wait the report also names the largest wait besides it. `runline work report --compare <state A> <state B>` prints two runs side by side. When they ran the same slots on the same machines and differ by more than a tenth, it says they are not repeatable and gives both numbers.

An item is ready when the coordinator first sees its task open, and merged when its merge commit is pushed. Every time in the report is read on one clock, the coordinator's: an attempt starts when it is ordered and ends when the coordinator reads its end, never at the time a machine says. Ready to merged counts merged items only; items that stopped or did not finish are listed beside it with their time so far, and the report says when there are any. Every piece of that time goes to one cause, so the causes of an item add up to its time:

| Cause | The item was |
| --- | --- |
| agents at work, reviewing, fixing | an attempt of it was running, from its order to when the coordinator read its end |
| waiting for the next tick | its attempt's end was read, and the coordinator had not decided its next step yet |
| no free slot | ready, and every slot was taken |
| no machine could take it | ready, slots were free, and no machine could take work: lost, drained, away or saturated |
| no machine has an account of its runner | ready, and no machine of the fleet holds an account of its agent's runner |
| usage pacing | ready, and the pace of the account withheld the slots that were free |
| a folder owned by another item | waiting for, or not started beside, an item owning one of its folders |
| order after another task | waiting for the task before it, or for a `waits` of work.yaml |
| a person | held, stopped, or its project paused |
| the merge queue | finished, waiting for the merger |
| suite and review of the merge | being merged: the full suite and the merge review |

A numbered resource never holds an item: every ready item gets its number in the tick it is ready. From merged to each stage, the time goes to the deploy and check of a run that holds the item, a person's approval, a stopped stage, or the wait for the stage to take a newer commit.

**Evidence.** Every test and check command the runner or the merger ran is kept as `{ command, code, ms, head, tree, tail }`: the commit it ran on, that commit's tree when the worktree held exactly it, and its last 20 lines, redacted, 2 KB at most. The merge commit carries one trailer per command, the attempt's then the merge suite's, as `Tested: npm test -w db, exit 0, 41s` (`3m12s`, `1h02m03s` for longer ones), so the proof outlives the state file: a rebuilt state reads them back, without the lines. The report lists them under "tested, per merged task", each merged task with its commands, codes and times.

## What runline cannot protect

The merge runs code an attempt wrote: the full suite, and a review agent reading that code. Runline runs both with nothing of the coordinator. Each merge is copied into a repository of its own, with no remote, in a folder of the system's temporary folder outside the coordinator's folder, so no path leads to `.runline/state.db`, the lock or the clones. Their environment is built from nothing: `PATH`, `LANG`, an empty `HOME` and `TMPDIR`, git told to read no system or global configuration (so no credential helper), and only the names `guard.mergeEnv` lists, without what `guard.removeEnv` takes, with `RUNLINE_ATTEMPT` set to the attempt whose code it is, so a `runline work ctl` it calls is an attempt and never acts. A review agent that needs its login names it there (`CLAUDE_CONFIG_DIR`, or the key's variable). The coordinator pushes the merge from its own clone, and only the commit whose tree was tested. After the suite and the review, it reads the remote's integration branch and every `env/<stage>` branch again: one that moved, except a stage branch the stage runner moved, refuses the merge, stops the item, pauses the project (`ALARM` on the coordinator's output, `paused` in `runline work ctl status`), and nothing more is merged or placed for it until `runline work ctl resume --project` after a person looked.

That is not a wall. The suite runs as the coordinator's unix user, so it can read what that user can read: its ssh keys, a credential store, the state file if it finds the path. Runline sees a push it did not make and stops, after the fact. For real use, two things are required, outside runline:

- **Server-side protection of the integration branch and of every `env/*` branch**: only the coordinator's key may push them, and no force push. Without it, a suite that finds a key can move a stage branch, and a pipeline that deploys `env/production` deploys it before runline's check runs.
- **A unix user of its own for the coordinator** (task 5.5), whose home holds the state, the keys and the release environment in mode 600, and a different user, with no key that can push, for nothing else to run as. The merge suite and review run as the coordinator's user today.

The suite could also run on a work machine as an attempt of its own; that is not built.

## Not built yet

`guard.blockHosts` is read and not enforced yet: an agent can reach those hosts.
