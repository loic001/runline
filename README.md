# runline

See in five seconds where your coding agents are, what stopped, and what waits for you. One page, on your machine, that only reads.

![The demo: steps, agents at work, what stopped, what waits, the timeline](docs/demo.png)

## Start

Node 22 or later. Nothing to install with it, nothing to configure. It is not published yet: from a copy of this folder, `npm link` gives the command.

```
runline          in the folder you work in
runline --demo   with invented data
runline --json   the state, printed once
```

The terminal prints an address with a token. Keep it to yourself: it opens the page as long as the command runs. The browser is opened with another address, which works once and for 20 seconds, because other users of the machine can read the arguments of a process.

## What it reads

| Source | Where |
| --- | --- |
| Claude Code | `~/.claude/projects`, the last 7 days, only agents that work in this folder or its worktrees |
| Git | commits, worktrees, number of changed files |
| OpenSpec | `openspec/changes`, in every worktree |
| Superpowers | `.superpowers/sdd` |
| Ralph loop | `.claude/ralph-loop.local.md`, `loop/` |
| Your notes | `runline.needs.md`: each open list item waits for you |

Any of them can be missing. One that cannot be read is said so, and changes no other.

It never starts, stops or writes anything in what it reads, never opens an env file, sends nothing outside, and answers on 127.0.0.1 only. The formats of Claude Code are not documented: what is not understood is counted, under Sources.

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

A step is done when its run is recorded as completed and all its agents are done. Before that it is "done so far".

## Logs and secrets

Click an agent: what it was asked, what it does now, its result, its files, its interruptions, its activity. Commands and outputs are opened one by one, or all at once, and pass through redaction first: known key formats, headers, cookies, `NAME=value` with a secret name, private keys, passwords in addresses and arguments, long random strings. What touches an env file is not shown at all.

Redaction is best effort. It knows shapes, not meaning: a secret that looks like an ordinary word stays. Do not share a screen, a screenshot or `--json` as if nothing were in it.

## Keys

`/` search, `f` follow now, `1` `2` `3` 30 min, 2 h, all, `+` `-` zoom, arrows move between agents or between marks, `Enter` opens, `Esc` closes. Drag on the timeline to choose a period, Ctrl and wheel to zoom.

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
