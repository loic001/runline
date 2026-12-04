# Changelog

Each version is a tag `vX.Y.Z` with its section here. The newest is on top.

## 0.1.0 (2026-12-04)

First numbered version.

**What runline does today.** It shows, on one page, where your coding agents are: how far each project is, what is stuck, what waits for you. It reads what your tools already write (Claude Code logs, git, your plans), on this machine and on the machines of your fleet over ssh. When you answer a question on the page, it writes one line to `runline.answers.md`, and the agent that asked reads it. `runline work` runs the open tasks of a plan with one agent per task, merges each finished task, and takes it through your stages up to production, with a person approving where you say so.

**Merges in batches.** `merge: { batch: 3 }` in `.runline/work.yaml` lets up to three finished tasks share one full suite and one review. On the demo plan the merge queue fell by about three quarters, and production came 10 % sooner. By default a merge still holds one task.

**pstack is the default method.** Runline reads pstack plans unless you say otherwise. `--plans superpowers` reads Superpowers plans instead, and `--plans all` reads both.

**`runline update`.** Runline now has versions. Once a day it checks whether a newer one is out, and tells you in one line: `runline 0.2.0 is out (this is 0.1.0). runline update`. The check sends only the name of the repository, nothing of your projects, and `RUNLINE_UPDATE_CHECK=off` turns it off. `runline update` (or `runline upgrade`) installs the latest version here and on every machine of `.runline/fleet.yaml`, one at a time, and tells you what changed and which processes to restart. `runline update --to 0.1.0` goes back to an older version. `runline update --check` only looks. `runline update --here` stays on this machine.
