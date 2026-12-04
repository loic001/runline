# Updating runline

A version is a tag `vX.Y.Z` of the runline repository, with its section in `CHANGELOG.md`. Nothing else is a version: a commit on `main` is not offered to anyone.

## What a person sees

- **A notice, at most once a day.** `runline`, `runline work …` and the page say, when a newer version is out: `runline 0.2.0 is out (this is 0.1.0). runline update`. `--json` carries it as `update: { current, latest }`. `--json --metrics` never checks: a hub asks machines every 15 seconds.
- **`runline update`** (or `runline upgrade`): installs the latest version on this machine, then on every machine of `.runline/fleet.yaml`, one at a time, and stops at the first that fails. It prints what changed (the sections of `CHANGELOG.md` between the two versions), what it did on each machine, and which running processes must be restarted to run the new version.
- `runline update --check`: checks now, prints the notice or `up to date`, installs nothing.
- `runline update --to 0.1.0`: installs that version instead, older or newer. This is the way back.
- `runline update --here`: this machine only.

## What the check costs

One `git ls-remote --tags --refs <source>` at most once a day, with the git credentials of this machine. It sends the name of the repository and nothing of your projects. The answer is kept in `~/.runline/update.json` with its time. A check that fails is said once in the terminal and tried again the next day; it never stops runline. `RUNLINE_UPDATE_CHECK=off` turns it off, on every command. `<source>` is the `repository` of `package.json`, or `RUNLINE_SOURCE`.

Which commands ask:

| Command | What it does about versions |
| --- | --- |
| `runline` (the page), `runline work coordinator`, `runline work local` | read the kept answer at once, then ask in the background when it is older than a day |
| `runline --json`, `runline work check` and the other short commands | read the kept answer only, never wait for the network |
| `runline work machine` | read the kept answer only: a machine of the fleet gets its version from the coordinator, and often has no access to the repository |
| `--json --metrics`, `work sync`, `--help`, `--version`, `--demo` | nothing: their output is read by another program, or must stay clean |
| `runline update` | always asks, whatever the day and `RUNLINE_UPDATE_CHECK`: you asked |

`--json` carries `update` only when a newer version is out. A page already open shows a notice found later after it reconnects.

## The layout, on each machine

```
~/.runline/
  versions/0.1.0/        one full copy per version, never changed once in place
  versions/0.2.0/
  current -> versions/0.2.0
  bin/runline            #!/bin/sh: exec node "$HOME/.runline/current/bin/runline.js" "$@"
  update.json            the last check
```

Installing a version:

1. Get it: `git clone --depth 1 --branch v0.2.0 <source>` into `versions/0.2.0.part`, then drop its `.git`. On another machine of the fleet, the copy of this machine is sent through ssh as a tar stream: that machine needs neither git credentials nor runline.
2. Prove it: `node versions/0.2.0.part/bin/runline.js --version` must print `0.2.0`.
3. Rename `versions/0.2.0.part` to `versions/0.2.0`. A version already in place is kept, not fetched again.
4. Switch: a new link `current.part` to `versions/0.2.0`, renamed over `current`. The rename is atomic: a process that starts reads the old version or the new, never half.

A failure before step 4 leaves `current` as it was, and `.part` is removed. Running twice ends in the same place. The two last versions are kept; older ones are removed after a switch.

## The fleet

For each machine of `fleet.yaml` with `ssh`, in order: send the tar stream to a fixed shell script that does steps 2 to 4 under that machine's `$HOME/.runline`, with the node of the machine (`node` in `fleet.yaml`). The script's text never changes: the version (it must read `X.Y.Z`) and the node (`node` or an absolute path) are its two arguments, quoted. A `fleet.yaml` that is refused installs here only, says why, and ends with 1. The script prints that machine's `$HOME`; when `runline` in `fleet.yaml` is not `<HOME>/.runline/current/bin/runline.js`, update prints the line to write there. It never writes `fleet.yaml`.

## Limits

- The launcher `~/.runline/bin/runline` runs the `node` of the `PATH`. Over a non-interactive ssh with nvm, there is none: call `<node> ~/.runline/current/bin/runline.js` instead. The fleet does, through `node` and `runline` in `fleet.yaml`.
- Nothing finds which processes run: the list to restart comes from the roles of `fleet.yaml`.
- Not on Windows: it needs `tar` and `sh`.

## Running processes

A switch changes the files, not a process that runs. A coordinator or a machine that runs keeps its version until it is restarted. `runline update` lists them (`runline work coordinator` on alpha, `runline work machine` on beta) and says to restart the coordinator last: machines of a newer protocol are refused by an older coordinator until it restarts, and that refusal is a wait, not a loss.

## Releasing

1. `CHANGELOG.md`: a section `## 0.2.0 (date)` on top, in plain words: what changes for a person.
2. `package.json`: `"version": "0.2.0"`. A test checks that the two agree.
3. `npm test` green.
4. Tag `v0.2.0` on that commit and push the tag. From then on, every runline that checks sees it within a day.

Step 4 is a release to everyone who runs runline: it waits for Loïc's go.
