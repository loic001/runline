# The two work files

`runline work` will run the tasks of a project on your machines. Everything a person writes for it is in two files, in YAML, in a folder `.runline/`. Nothing else is configuration.

| File | Where | Says |
| --- | --- | --- |
| `.runline/work.yaml` | in the repository of the project | what to build, and under which rules |
| `.runline/fleet.yaml` | in the folder runline runs in | where work may run |

A project never names a machine and a fleet never names a project, so one fleet serves many projects. No secret is ever a value in them: they hold names of accounts, of environment variables and of files.

Today two commands read them, and nothing is started by either: `runline work check` and `runline work init`. The coordinator, the machines and the queue are not built yet. The examples below are an invented project, `atlas`, and an invented fleet; every one of them is read by the tests (`test/work/docs.test.js`).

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

The whole of it, in six sections that read top to bottom: what, who, how it is checked, who touches what, what agents are told, what is enforced.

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

guard:                          # enforced by the runner and the merge, not only said
  removeEnv: [PAYMENT_*, CLOUD_TOKEN]
  blockHosts: [api.payments.example]
  protect: [.runline/, openspec/config.yaml]
```

| Key | Takes | Without it |
| --- | --- | --- |
| `version` | `1`, and it comes first | refused |
| `project` | a name of lower case letters, digits and dashes, 24 at most | refused |
| `integration` | the branch finished work is merged into | refused |
| `run` | a list of changes, each the name of its folder in `openspec/changes`, in the order to build them. An item is a name, or `change` with `waits`: tasks of that change that start after a task of another, `"4.2": billing 2.4` | refused. An empty list is read: nothing is queued |
| `people` | a list of names. A task that names one of them waits for a person | nobody: no task waits for a person by name |
| `tests` | `full`, the command of the whole suite, on one line; `folders`, the suite of one folder | `full` is required; without `folders` only the full suite is known |
| `owners` | by change, then by group of tasks, the folders that group may change | no folder is owned |
| `numbered` | by name, a `folder` and the `name` of its files, with `NN` where the number goes | nothing is numbered |
| `agents` | `rules`, a file of the project given word for word to every agent; `timeLimit`, how long one attempt may last; `attempts`, how many a task gets, 1 to 10 | no rules, `2h`, `3` |
| `guard` | `removeEnv`, names taken out of the environment of agents, a `*` at the end for all that begin so; `blockHosts`, hosts agents and tests cannot reach; `protect`, files and folders an agent cannot change | nothing removed, no host blocked, `.runline/` protected |

Folders and files are paths from the root of the project, never absolute, never with `..`. A change that `waits` or `owners` name must be listed in `run`, and a change is listed once.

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
| `coordinator` | the name of the machine that holds the queue, one of `machines` | no work is placed; the machines are shown |
| `accounts` | by label, `subscription` or `api-key`; or `kind` with `monthlyCap`, what an api-key may spend in a month. A label, never a login | no machine can be given work |
| `machines` | by name (a to z, digits, single dashes, 16 at most), 1 to 32 of them | refused |

For each machine:

| Key | Takes | Without it |
| --- | --- | --- |
| `local` | `true` for the machine runline runs on, one at most, without `ssh`, `root`, `runline` or `node` | reached over ssh |
| `ssh` | `user@host`, or a host of `~/.ssh/config` | required, unless local |
| `root` | the folder of the project there, an absolute path | required, unless local |
| `runline` | the absolute path of `bin/runline.js` there | the `runline` command of that machine |
| `node` | `node`, or an absolute path to it; it goes with `runline` | `node` |
| `account` | the label of the account its agents use, one of `accounts` | required with `slots` |
| `slots` | how many agents at once, 0 to 256 | the machine is shown on the page and never given work. So is one with `0` |
| `limits` | `load`, a number; `freeMemory`, with its unit; `freeDisk`, a share. Beyond them it takes nothing | none written |
| `only` | `on-power`, `awake`: when it may work | whenever it answers |

`ssh`, `root`, `runline` and `node` end in a command that the other machine reads with its shell. They take letters, digits, dots, dashes, slashes and `@` only: a space, a quote, a `;` or a `$` is refused before anything starts, exactly as in the older `runline.hosts.json`. Without a `local` machine, the one runline runs on is added under its hostname, shown only.

The page reads the machines from this file, as it read them from `runline.hosts.json`. A refused `fleet.yaml` stops runline with every problem, and the older file beside it is not read instead.

## Units are written

A bare number where a unit goes is refused, and the message names the units.

| Where | Written | Units |
| --- | --- | --- |
| `agents.timeLimit` | `90m`, `2h` | `m` for minutes, `h` for hours |
| `limits.freeMemory` | `512MB`, `16GB` | `MB`, `GB` |
| `limits.freeDisk` | `20%` | `%` of the whole, 1 to 99 |
| `monthlyCap` | `400 USD` | `USD`, what the usage is counted in |

`slots`, `attempts` and `limits.load` are counts: plain numbers.

## Strict reading

An unknown version, section or key, a value without its unit, a value with the shape of a secret, and YAML that is not read are all refused. Each problem comes with the file, the line, the key and, for a key that is not known, the nearest known one. Every problem of both files is given at once. A value is never printed: it may be the secret.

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
  removeEnv: [sk-live-0000000000000000]
```

```text
.runline/work.yaml:8  agents.timeLimit: takes a time with its unit, as 90m or 2h: a number alone has no unit (m for minutes, h for hours)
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

What has the shape of a secret: known key formats (`sk-...`, `ghp_...`, `AKIA...`, a JWT), a private key, a password in an address, `NAME=value` where the name says secret, token, password or key, 32 hexadecimal characters, 40 random characters with digits and both cases. It reads shapes, not meaning: `TOKEN=$CI_TOKEN` in a test command is a name and is read; a short password that looks like a word is not seen.

A refused project file stops that project only. A refused fleet file stops all placement.

## The YAML that is read

The files are read by a small reader of runline's own, with no dependency. It reads maps, lists, words, numbers, `true` and `false`, comments, quoted words, and maps and lists on one line (`{ a: 1 }`, `[a, b]`). What it does not read is refused with its line, never guessed:

- anchors, aliases, merge keys and tags (`&name`, `*name`, `<<`, `!tag`);
- text over several lines (`|`, `>`, or words that go on below their key);
- a second document (`---` after the first), and directives;
- tabs;
- a key written twice;
- what two readers of YAML would read differently: `yes`, `no`, `on`, `off`, `True`, and numbers written `0015`, `0x1F`, `1e5`, `1_000`, `.5`, `1:30`. Quote them when they are words: `"0015"`.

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

## `runline work check`

Reads both files of the folder (or of `--root <folder>`), and starts nothing. With problems, it prints every one of both files and ends with 1. With two valid files it prints what was read, the defaults applied and what would be done, and ends with 0:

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
  guard      removes PAYMENT_*, CLOUD_TOKEN from the environment of agents
             blocks api.payments.example
             protects .runline/, openspec/config.yaml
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

What would be done:
  queued     the open tasks of billing, then search, in that order
  machines   alpha (16 slots) and laptop (3 slots) would take them, 19 agents at once at most; viewer is shown only
  Which tasks are open, and which machine takes which, cannot be said yet: the queue and
  the placement are not built (groups 2 and 3 of the plan).

Both files are valid. Nothing was started.
```

It does not yet list the items that would be queued, nor which machine would take which: that comes with the queue and the placement.

## `runline work init`

Writes both files in the folder (or in `--root <folder>`), every section with a comment that says what it is for. What it finds is written for real, the rest as an example in comments:

- the changes of `openspec/changes` that have a `tasks.md`, in the order of their names, the archive left out;
- `npm test` when `package.json` has a test script, and the suite of each workspace that has one;
- the machines of an older `runline.hosts.json`, converted, or else the machine it runs on. None has slots: they are shown, and given no work until you write `coordinator`, `accounts` and `slots`.

It never writes over a file. One that is there is left as it is, and init says so; run twice, it writes nothing. It says what is left to write: `integration` is set to `integ/main`, and a folder without a test script gets an empty `tests.full`, which `check` refuses until it is written. An old machines file that cannot be read is not converted, and `fleet.yaml` is then not written.

## In the editor

`schemas/work.schema.json` and `schemas/fleet.schema.json` are JSON Schemas (draft 2020-12) of the two files, so an editor completes the keys and underlines what `runline work check` would refuse. With the YAML language server, a first line in the file is enough, with the path to your copy of runline:

```
# yaml-language-server: $schema=../../runline/schemas/work.schema.json
```

The readers and the schemas are tested against the same fixtures, and against each valid fixture changed in one place at a time (`test/work/schemas.test.js`). A schema cannot say a rule between two places of a file: that `version` comes first, that a change is listed once, that `waits`, `owners`, `coordinator` and `account` name something the file lists, that one machine at most is local. Only `runline work check` tells those.

## The older `runline.hosts.json`

It is still read, exactly as before, when there is no `.runline/fleet.yaml`, and with `--hosts <file>`. The terminal then says that it is the old format. No work is placed from it. `runline work init` converts it; `every` is not carried over: a fleet reads every machine every 15 seconds.

## Not built yet

`runline work coordinator`, `machine`, `sync` and `ctl` say so and end with 1. Nothing in `.runline/work.yaml` is acted on yet: no queue, no placement, no agent started, no guard enforced.
