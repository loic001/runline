# Updating runline

Runline follows the branch `stable` of its repository: the last commit of `main` whose whole suite passed on GitHub. Every push to `main` runs `npm test` (`.github/workflows/test.yml`); when it passes, the workflow moves `stable` to that commit, and every runline installed under `~/.runline` takes it within about 5 minutes, without anyone running a command. A red commit never reaches a machine. A version is a commit, named by its first 12 hex digits (`804484b736a8`). Tags and `CHANGELOG.md` no longer decide what is installed.

This was chosen on 2026-12-06 (Loïc): projects that use runline kept running an old copy, and every fix needed a hand on every machine. Three things keep a bad commit off the fleet: the suite gates `stable`, an install proves itself before it switches, and the way back is one command.

## What a person sees

- **Nothing to do.** A coordinator or a machine started from `~/.runline` installs a new head of `stable` and restarts into it by itself (below). The page and `runline work local` install it and say `runline 0a5db4a1b2c3 is on main and installed: restart to run it`.
- **A notice.** One-shot commands read the last known head and say `runline 0a5db4a1b2c3 is on main (this is 804484b736a8). runline update`. `--json` carries it as `update: { current, latest }`. `--json --metrics` never checks: a hub asks machines every 15 seconds.
- **`runline update`** (or `runline upgrade`): installs the head of `stable` here now, then on every machine of `.runline/fleet.yaml`, one at a time, stopping at the first that fails.
- `runline update --check`: asks now, prints the notice or `up to date`, installs nothing.
- `runline update --to <commit>`: installs that commit (40 hex digits) here and on the fleet: the way back. A process that follows `stable` moves on at the next green push; set `RUNLINE_UPDATE_CHECK=off` where it runs to hold it.
- `runline update --here`: this machine only.

A clone of runline someone works in (no `REVISION` file) never updates itself, never restarts and shows no notice: `git pull` is theirs. `runline update --check` there says where main is.

## What the check costs

One `git ls-remote <source> refs/heads/stable`, at most every 5 minutes, by the commands that run long. The repository is public, so no credentials are needed; it sends the name of the repository and nothing of your projects. The answer is kept in `~/.runline/update.json` with its time, shared by every runline of that user. A check that fails is said once and tried again 5 minutes later; it never stops runline. `RUNLINE_UPDATE_CHECK=off` turns off the check, the install and the restart, on every command. `<source>` is the `repository` of `package.json`, or `RUNLINE_SOURCE`.

| Command | What it does about versions |
| --- | --- |
| `runline work coordinator`, `runline work machine` | ask every 5 minutes; from an install under `~/.runline`, install a new head and restart into it |
| `runline` (the page), `runline work local` | ask every 5 minutes; from an install, install a new head and say to restart (a restart would change the page's address) |
| `runline --json`, `runline work check` and the other short commands | read the kept answer only, never wait for the network |
| `--json --metrics`, `work sync`, `--help`, `--version`, `--demo` | nothing: their output is read by another program, or must stay clean |
| `runline update` | always asks, whatever the time and `RUNLINE_UPDATE_CHECK`: you asked |

## The restart

The coordinator ends its loop as Ctrl-C ends it (the merge under way is given up and run again at the next start, the state is closed, the lock released), then the same process becomes the new runline with `process.execve`: the same pid, the same arguments, the same environment. tmux, a `while` loop or systemd that watch it see nothing stop.

A machine first reports itself away (`restarting into a newer runline`), so the coordinator gives it nothing new, and keeps syncing until it runs no attempt; then it restarts the same way. No attempt is lost to an update.

With Node 22.15 or later (`process.execve`) it is the same process. With an older Node, the new runline runs as a child of the old one, which lives as long as it and passes it SIGINT, SIGTERM and SIGHUP: whatever watches the process still sees it run.

## The layout, on each machine

```
~/.runline/
  versions/804484b736a8/   one full copy per commit, with REVISION (the full commit), never changed once in place
  versions/0a5db4a1b2c3/
  current -> versions/0a5db4a1b2c3
  bin/runline              #!/bin/sh: exec node "$HOME/.runline/current/bin/runline.js" "$@"
  update.json              the last check
```

Start what runs long from there, so it follows `stable`: `node ~/.runline/current/bin/runline.js work machine`, and in `.runline/fleet.yaml`, `runline: /home/<user>/.runline/current/bin/runline.js`.

Installing a commit:

1. Get it: `git init`, `git fetch --depth 1 <source> stable` (or the commit asked), `git checkout FETCH_HEAD` in `versions/<pid>.part`, then drop its `.git` and write `REVISION`. On another machine of the fleet, `runline update` sends the copy of this machine through ssh as a tar stream.
2. Prove it: `node <part>/bin/runline.js --version` must end well and print a version.
3. Rename the part to `versions/<12 digits>`. A commit already in place is not fetched again.
4. Switch: a new link `current.part` to it, renamed over `current`. The rename is atomic: a process that starts reads the old version or the new, never half.

A failure before step 4 leaves `current` as it was, and the part is removed. Running twice ends in the same place. The two last installs are kept (the way back); older ones, and folders named by an older runline by version number (`0.1.0`), are removed after a switch.

## The fleet

For each machine of `fleet.yaml` with `ssh`, in order: send the tar stream to a fixed shell script that checks `REVISION`, proves it, renames and switches under that machine's `$HOME/.runline`, with the node of the machine (`node` in `fleet.yaml`). The script's text never changes: the commit's name (12 hex digits) and the node (`node` or an absolute path) are its two arguments, quoted. The script prints that machine's `$HOME`; when `runline` in `fleet.yaml` is not `<HOME>/.runline/current/bin/runline.js`, update prints the line to write there. It never writes `fleet.yaml`.

Each machine also follows `stable` by itself, so `runline update` is only needed to go faster, or to go back.

## Limits

- `stable` is what runs. A commit that breaks runline in a way the suite and `--version` do not show reaches the fleet; `runline update --to <commit>` and `RUNLINE_UPDATE_CHECK=off` are the way back.
- The launcher `~/.runline/bin/runline` runs the `node` of the `PATH`. Over a non-interactive ssh with nvm, there is none: call `<node> ~/.runline/current/bin/runline.js` instead. The fleet does, through `node` and `runline` in `fleet.yaml`.
- Not on Windows: it needs `tar`, `sh` and `execve`.
