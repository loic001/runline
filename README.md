# runline

See in five seconds where your coding agents are, what stopped, and what waits for you, and answer it. One page, on your machine, that reads, and writes one file, `runline.answers.md`, only when you press Apply.

![The demo: the summary, the plans, what waits, the machines and the work of a fleet, the agents at work](docs/demo.png)

## Start

Node 22 or later. Nothing to install with it, nothing to configure. It is not published yet: from a copy of this folder, `npm link` gives the command.

```
runline          in the folder you work in
runline --demo   with invented data
runline --json   the state, printed once
runline --read-only   no answers from the page, nothing written
runline --hosts machines.json   the machines to show, see below
runline --projects runline.projects.json   several projects
```

The terminal prints an address with a token. Keep it to yourself: it opens the page as long as the command runs. The browser is opened with another address, which works once and for 20 seconds, because other users of the machine can read the arguments of a process. The page is below a random path, so the browser does not send its cookie to other ports of 127.0.0.1.

## What it reads

| Source | Where |
| --- | --- |
| Claude Code | `~/.claude/projects`, the last 7 days, only agents that work in this folder or its worktrees, wherever they were started |
| Git | commits, worktrees, number of changed files |
| OpenSpec | `openspec/changes`, in every worktree; when each box was ticked, from the history; `loop/lanes/*.md` for starts and blocks |
| Superpowers | `.superpowers/sdd` |
| Ralph loop | `.claude/ralph-loop.local.md`, `loop/` |
| Work of a fleet | `.runline/status.json`, written by `runline work coordinator`: machines, slots, items, merges |
| Your notes | `runline.needs.md`: each open list item waits for you; `runline.answers.md`: what you answered |

Where an agent works is told by the files it writes, the folders it goes to and where its commands run, then by the folder it was started in. An agent that has not done anything yet is shown where it was started. One that works in several folders is shown where it works at least half of the time. Only the two ends of a long log are read for this, so it can be wrong.

A task is ticked by any worktree where it has the same number and the same title. A tick under another title is counted under Sources, not believed.

Any of them can be missing. One that cannot be read is said so, and changes no other.

It never starts, stops or writes anything in what it reads, never opens an env file, sends nothing outside, and answers on 127.0.0.1 only. It asks other machines, over ssh, only when `.runline/fleet.yaml`, or the older `runline.hosts.json`, lists them. Its one write is below. The formats of Claude Code are not documented: what is not understood is counted, under Sources.

## Machines

The page shows the machine it runs on: its load, its memory, its agents. To see others, write `runline.hosts.json` in the folder (or give one with `--hosts <file>`):

```json
[
  { "name": "mac", "local": true },
  { "name": "forge", "ssh": "ubuntu@10.0.0.11", "root": "/home/ubuntu/atlas/app", "runline": "/home/ubuntu/runline/bin/runline.js" }
]
```

Each other machine needs runline copied there and Node 22 or later. The page asks it, every 15 seconds while it is open, with

```
ssh -o BatchMode=yes -o ConnectTimeout=8 -- ubuntu@10.0.0.11 node /home/ubuntu/runline/bin/runline.js --json --metrics --root /home/ubuntu/atlas/app
```

No port is opened anywhere, and nothing is written there. Your ssh keys and `~/.ssh/config` do the rest: a password prompt is not answered, the machine is then unreachable. `node` may be an absolute path when `node` is not in the path of a non interactive ssh (nvm): `"node": "/home/ubuntu/.nvm/versions/node/v24.11.0/bin/node"`. `every` changes the 15 seconds (5 to 3600).

Names are `a` to `z`, digits and single dashes, 16 characters at most. `ssh`, `root`, `runline` and `node` take letters, digits, dots, dashes, slashes and `@` only: the other machine reads the command with its shell, so a space, a quote or a `;` is refused, with its reason, before anything starts. Without a `local` machine, this one is added under its hostname. A file that cannot be read stops runline.

Beside what waits for you, a row per machine: its state in words (`full` when saturated, in red), processor used, load for its cores, its agents at work and stuck. Below the rows, where to send the next task: the machine that answers and is not saturated, an ok one before a busy one, then the one with the most room, with its numbers; a busy one chosen says why it is busy. Click a row for everything: load over 1, 5 and 15 minutes with their history, swap, disk, Claude Code and test processes, its agents, its sources, the last reading, the errors. The machine buttons above the agents, or `m`, show the agents of one machine; `m` again goes to the next. Each agent wears a small chip with its machine.

| State | When |
| --- | --- |
| saturated | a load above 1.5 per core over the last minute, under 10 % of the memory available, critical memory pressure, or under 5 % of the disk free |
| busy | a load above 0.8 per core, under 25 % of the memory available, memory pressure warn, or under 10 % of the disk free |
| ok | below all of these |
| unreachable | the last question got no answer: since when is said, the last state stays greyed, its agents are not said at work. Asked again twice as late each time, every 5 minutes at most |

Memory available is `MemAvailable` on Linux and the free percentage of `memory_pressure` on macOS. Processes are counted from `ps`; no command line is kept. Plans are the same wherever they are read: a task ticked on any machine counts once, and says where. The log of an agent of another machine stays there: open runline there to read it.

## Projects

Without anything more, runline reads the folder it runs in. To see several projects in one page, write `runline.projects.json` in that folder, or give a file with `--projects`:

```json
{
  "stores": "all",
  "projects": [
    { "id": "crm", "code": ["~/projects/crm-app"] },
    { "id": "runline", "path": "~/projects/runline" }
  ],
  "people": ["JB"]
}
```

A project is an OpenSpec store, as `openspec store list --json` gives them (`"stores": "all"`, or a list of names), or a folder with `openspec/` (`path`). `code` adds the folders where its code lives: a store may hold the plans while the code is in other repositories. Every folder of a project is read by every source, and all that comes out carries the project. Without the `openspec` command, its registry file is read instead. A store that is not found is said in the terminal; the others are read.

On the page, a row of buttons at the top: `All projects`, then each, with what is at work and what is open. Every view shows the chosen one, and the address keeps it (`#p=crm`), so a link opens the same project. Only the needs of `runline.needs.md` in the folder runline runs in can be answered. A folder belongs to one project: listed again in another, it is left out there and the page says so, so its agents are not shown twice. With other machines, copy the same `runline.projects.json` into the root of each (its `path` and `stores` read there): what they send then carries the project, and their agents count in its time to finish.

## When the work ends

At the top, the project in view (or all): tasks done of all, `finishes ~18:40` with its P90, agents at work, stuck (no sign for 5 minutes or more) and what waits for you. Below, one row per plan: done, at work, stuck, `~18:40 (P90 21:10)`, the stuck first, then the latest finish; the plan opened says on how many tasks it rests and how sure it is. Measured, never guessed: a finished task lasts from the first sign of the agent asked `Task 2.3 of <change>` to the commit that ticked its box. Tasks that wait for a person (named in their title, or blocked in their lane file) are listed apart and never in the estimate. A thousand draws of the measured durations on the agents at work now give P50 and P90. Under 3 durations: `not enough finished tasks yet`. The whole method: `docs/estimates.md`.

## Run work on your machines

`runline work` runs the open tasks of a project's OpenSpec plans with one coding agent per task, merges each finished task into an integration branch, and takes the merged commit through the project's stages. All of it: `docs/work.md`.

The first run is on this machine, in the checkout of a project, in two commands:

```sh
runline work init
runline work local
```

`runline work init` writes the two files below from what the folder holds, never over a file: when there is no older `runline.hosts.json`, the fleet is this machine alone, the coordinator, 2 agents at once. `runline work local` runs the coordinator and this machine in one process, with no ssh. It says what started, what merged, where each commit is live and what waits for a person and why, and ends with the report once nothing moves without a person. Ctrl-C stops its agents; `runline work local` again starts them over from their last push.

A stage that asks a person to approve waits for them. On one machine you type the approval, `runline work ctl approve --project atlas --stage production --commit <commit>`, then start again as that person, `runline work local --as maya`: maya must be in `people`, and the approval is recorded as said at the keyboard of the coordinator. That vouches for access to this unix user only. On a fleet, a person approves through their own ssh key (`docs/work.md`, "Who asks").

### The two files

Both are YAML, in a folder `.runline/`, read strictly, and hold no secret.

`.runline/work.yaml`, in the repository of a project, says what to build and under which rules. Five lines are enough; the people, the owners of folders, the agents, the rules given to them and what is enforced have defaults.

```yaml
# .runline/work.yaml
version: 1
project: atlas
integration: integ/main        # finished work is merged here
run: [billing, search]         # OpenSpec changes, in this order
tests: { full: npm test }
```

### A fleet

`.runline/fleet.yaml`, in the folder runline runs in, says where work may run. It names no project, so one fleet serves many. One machine is the coordinator: it holds the queue, merges and deploys (`runline work coordinator`); every other machine with slots runs `runline work machine` and reaches it over ssh, through a key whose forced command is `runline work sync`. It replaces `runline.hosts.json`, which is still read when there is no `fleet.yaml`, as the old format: the terminal says so, and no work is placed from it. A `fleet.yaml` that is refused does not stop the page: it shows this machine alone, the terminal prints every problem, and the old file is never read in its place. The file holds the addresses of your machines: think before you commit it.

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

`runline work check` reads both files, prints every problem with its file, line and key, or what was read and what would start now, and starts nothing:

```sh
runline work check
```

An unknown key is refused with the nearest known one (`did you mean blockHosts?`), a number without its unit with the units it takes (`2h`, `16GB`, `20%`, `400 USD`), a value with the shape of a known key without printing it (best effort: `docs/work.md` says what it does not catch). `schemas/work.schema.json` and `schemas/fleet.schema.json` let an editor complete and underline while you type.

## States

| State | What it takes |
| --- | --- |
| at work | a sign in the last 5 minutes |
| quiet | no sign for 5 to 60 minutes, and nothing says it ended |
| done | a recorded result that says done, and no work after it |
| partial, blocked | a recorded result that says so |
| ended | a result that does not say if the work is done |
| cut | a recorded stop, or a new try that began after its last sign |
| unknown | anything else. Silence is never called done, nor cut |

`Stopped`, folded below the agents with the timeline (what is open stays in the address, `#open=stopped,timeline`), lists what did not finish. When an agent of the same name in the same run, or of the same task, began later, that is said and the line is folded: the same name does not prove the same work.

A step is done when its run is recorded as completed and all its agents are done. Before that it is "done so far".

## Answer what waits

Each list item of `runline.needs.md` that is not ticked waits for you. Lines below it that begin with `? ` give the answers to pick from:

```
- Deploy the new labels on Friday?
  The scanner refuses three words more.
  ? Yes | No, wait | Later
```

On the page, pick one, or write your own in the field, then press Apply. Runline adds one block to `runline.answers.md`, next to `runline.needs.md`: the id of the item, a hash of its words (`question:`), its title, your answer, the time. An answer belongs to those words: when the item changes, or an item of the same title takes its place, it is no longer answered. The same words written again later are the same question to runline: to ask again, change a word. It never changes `runline.needs.md` nor any other file. The item then says `answered: Yes at 10:04:12`, and can be answered again: the last answer counts, older ones stay in the file. The file is created readable by you only.

Only the page that the terminal's address opened can write, and only that: the cookie, its own origin, a token of the page, a small JSON body, an item that is in the file now, one of its answers or one line of under 2000 characters. `--read-only` turns it off, and the page shows no form. The demo never writes.

## Logs and secrets

Click an agent: what it was asked, what it does now, its result, its files, its interruptions, its activity. Commands and outputs are opened one by one, or all at once, and pass through redaction first: known key formats, headers, cookies, `NAME=value` with a secret name, private keys, passwords in addresses and arguments, long random strings. What touches an env file is not shown, as far as its name is written in the command or in the output.

Redaction is best effort. It knows shapes, not meaning: a secret that looks like an ordinary word stays. So do UUIDs, short hexadecimal strings and some random strings of 20 characters when no name before them says that they are secret, and passwords given by their place alone (`login bob hunter2`). Do not share a screen, a screenshot or `--json` as if nothing were in it.

## Keys

`/` search, `f` follow now, `m` next machine, `1` `2` `3` 30 min, 2 h, all, `+` `-` zoom, arrows move between agents or between marks, `Enter` opens, `Esc` closes. Drag on the timeline to choose a period, Ctrl and wheel to zoom.

## Write an adapter

An adapter turns one tool's files into facts. Only the core gives states. All the fields: `docs/contract.md`.

This one shows the jobs of a `jobs.json` like `[{ "name": "paint", "state": "done", "at": 1800000000000 }]`.

```js
// jobs.js
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const file = (ctx) => join(ctx.root, 'jobs.json');
const opaque = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);

export const jobs = {
  id: 'jobs',
  label: 'Jobs',
  detect: (ctx) => readFile(file(ctx)).then(() => true, () => false),
  async read(ctx) {
    const agents = [];
    const attempts = [];
    let skipped = 0;
    for (const { name, state, at } of JSON.parse(await readFile(file(ctx), 'utf8'))) {
      if (!name || !at) {
        skipped += 1; // what is not understood is counted
        continue;
      }
      const id = `jobs:${opaque(name)}`;
      agents.push({ id, label: name });
      attempts.push({
        id: `${id}.1`, agentId: id, startedAt: at, lastSignAt: at,
        evidence: state === 'done' ? [{ kind: 'result', outcome: 'done', at, proof: 'jobs.json' }] : [],
      });
    }
    return { schema: 1, source: { id: 'jobs', label: 'Jobs', status: 'ok', skipped, readAt: ctx.now() }, agents, attempts };
  },
};
```

Check it with the conformance kit, on folders made for the test:

```js
// jobs.test.js
import test from 'node:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testAdapter } from 'runline/testing';
import { jobs } from './jobs.js';

const top = mkdtempSync(join(tmpdir(), 'jobs-'));
const folder = (name, text) => {
  mkdirSync(join(top, name));
  if (text) writeFileSync(join(top, name, 'jobs.json'), text);
  return join(top, name);
};
testAdapter(test, jobs, {
  root: folder('root', '[{"name":"paint","state":"done","at":1700000000000}]'),
  brokenRoot: folder('broken', '[{"name"'),
  emptyRoot: folder('empty'),
  home: folder('home'),
});
```

Start runline with it. An adapter found in a folder is never loaded by itself: that would run the code of whatever project you look at.

```js
// runline.js
import { adapters } from 'runline/adapters';
import { start } from 'runline/start';
import { jobs } from './jobs.js';

await start({ adapters: [...adapters(), jobs] });
```

## Tests

`npm test`. The tests of the page drive a Chrome when there is one.
