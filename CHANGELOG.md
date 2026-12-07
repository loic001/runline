# Changelog

What changes for a person, newest on top. Since 0.2.0 an install follows the branch `stable` (the last commit of `main` whose suite passed), not these numbers: a section here groups what a person notices.

## 0.2.0 (2026-12-07)

**Runline keeps itself up to date.** Every install under `~/.runline` takes a new version within 5 minutes, but only one that passed the whole suite on GitHub. The coordinator and the machines restart into it by themselves, without losing an attempt. `runline update --to <commit>` goes back.

**Runs as a service.** `runline work service install coordinator` or `machine` starts it at boot and again after any end (systemd on Linux, launchd on macOS).

**Tells you when it stops.** Set `RUNLINE_ALERT_URL` (an ntfy topic) and your phone hears of a project stalled, a machine silent, or a coordinator that does not answer.

**Every machine shows, even a laptop.** A machine sends what it reads of itself with its sync: no ssh to it is needed, and a large folder is read in time.

**Honest counts.** A source that could not be read says so; a project is never shown with 0 open or all done because of it. Large OpenSpec folders read in 2 s instead of 11.

**Agents work directly.** Each agent of `runline work` is told that runline is its process: no planning plugin, todo file or subagent of its own.

**Cleaner machines.** What an agent leaves running (a dev server) is stopped when its attempt ends, and the coordinator's state stays small.

## 0.1.0 (2026-12-04)

First numbered version.

**What runline does today.** It shows, on one page, where your coding agents are: how far each project is, what is stuck, what waits for you. It reads what your tools already write (Claude Code logs, git, your plans), on this machine and on the machines of your fleet over ssh. When you answer a question on the page, it writes one line to `runline.answers.md`, and the agent that asked reads it. `runline work` runs the open tasks of a plan with one agent per task, merges each finished task, and takes it through your stages up to production, with a person approving where you say so.

**Merges in batches.** `merge: { batch: 3 }` in `.runline/work.yaml` lets up to three finished tasks share one full suite and one review. On the demo plan the merge queue fell by about three quarters, and production came 10 % sooner. By default a merge still holds one task.

**pstack is the default method.** Runline reads pstack plans unless you say otherwise. `--plans superpowers` reads Superpowers plans instead, and `--plans all` reads both.

**`runline update`.** Runline now has versions. Once a day it checks whether a newer one is out, and tells you in one line: `runline 0.2.0 is out (this is 0.1.0). runline update`. The check sends only the name of the repository, nothing of your projects, and `RUNLINE_UPDATE_CHECK=off` turns it off. `runline update` (or `runline upgrade`) installs the latest version here and on every machine of `.runline/fleet.yaml`, one at a time, and tells you what changed and which processes to restart. `runline update --to 0.1.0` goes back to an older version. `runline update --check` only looks. `runline update --here` stays on this machine.
