# The schema and the adapter contract

Schema version 1. One message shape between adapters, core, server and page; every message carries `schema`.

## States

An adapter gives facts (`startedAt`, `lastSignAt`, `evidence`). Only the core gives a state, always with a reason.

| State | Needs | Reason |
| --- | --- | --- |
| done | a recorded result `done` with a proof, and no work after it | `result` |
| partial, blocked | a recorded result that says so, and no work after it | `result` |
| cut | positive evidence that it ended without a result | `stopped`: a recorded stop. `restarted`: a newer attempt of the same agent began after its last sign |
| running | a sign in the last 5 minutes | `recent-sign` |
| quiet | no sign for 5 to 60 minutes, nothing says it ended | `no-recent-sign` |
| unknown | anything else | `long-silence`, `no-sign`, `clock`, `no-outcome`, `no-proof`, `unread-evidence`, `source-error` |

- Silence is never cut. Silence is first quiet, then unknown.
- Work more than 15 seconds after an end cancels that end.
- When two results cannot be ordered, the least green counts.
- A source in error keeps its results and shows nobody at work.
- Whatever the schema refuses is counted in `source.skipped` and takes the green away from what it belonged to.
- A run carries its `outcome`: `completed`, `killed`, `failed`, or null when it is not known. A phase is done when the run ended as `completed` and all its agents are done. Without that, a phase whose agents are all done is `idle`, shown as "done so far". A later phase that began says nothing: steps loop.
- A task ticked in one worktree under the same title is done and counts once; `doneIn` and `openIn` say where. A tick under another title is not believed, and counted in `skipped`.
- A task may carry `tickedAt` (the commit that ticked it), `laneAt` (a start written in a lane file) and `blocked` (why its lane file says it is blocked). Joined across worktrees: the first tick of a place where it is done, the first start, the first block. They are left out when not known, and feed the estimates (`docs/estimates.md`, `forecast(state)` of `src/core/eta.js`).
- Every entry and every source may carry `project`, a name of 1 to 24 lower case letters, digits and dashes. It is left out when runline reads one folder: that state is the same as before projects.

## Adapter

`{ id, label, detect(ctx), read(ctx), watch?(ctx, onChange), activity?(ctx, attemptId), entry?(ctx, attemptId, entryId) }`, described in `src/adapter.js`. The fields of each kind are the table in `src/core/schema.js`.

- It only reads. It uses `ctx.home`, never the real home folder, and never opens a `.env` file. The one write of runline, an answer, is the server's, not an adapter's.
- Every id is `adapterid:opaque`, with no slash. Ids name things, never places on disk.
- Two attempts share an agent only if one is a new try of the other. Equal labels are not enough.
- `lastSignAt` is the last time the agent itself wrote something.
- A result may carry `note` (a few words, drawn by the bar) and `sections` (`[{ title, text }]`, shown with the agent).
- `outcome: 'done'` only when the tool recorded that claim, with `proof` saying where. If the result does not say, leave `outcome` null.
- `{ kind: 'stopped' }` only for a recorded stop, or a process seen ended. Give `cause` only when it is written down.
- Evidence that is there but cannot be read goes in `unread` on the attempt. Unknown lines go in `source.skipped`.
- `activity` never carries commands or outputs: a title is the tool's own words, the first line of a message, or the program, a known sub-command and a file name. `entry` carries them, and the server redacts it.
- A file that cannot be read is `unread` on what it belongs to. It must not hide the rest. A fault of the system is told by its code only: its text holds paths.
- `readSource` gives a read 20 s (`--read-timeout <seconds>`, `ctx.timeoutMs`), and a first read six times as long: its files are cold and its caches empty. Past that the read is aborted and the source is in `error`, with its last good snapshot if any. A source of a project that reads several folders and could not read one of them is `ok` with `error` saying how many were not read. A source with `error` is never a quiet zero: the project switcher says `1 source not read` beside its count, and the finish of its project is never `all done`.

## The adapters

`adapters()` from `runline/adapters` gives one of each. `adapters({ plans })` chooses whose plans are read: `'pstack'` (the default), `'superpowers'` or `'all'`; the other adapters are always there. Make them once: they keep what did not change between two reads. None has `watch`: read them again every few seconds.

| Adapter | Reads | Says |
| --- | --- | --- |
| openspec | `openspec/changes/*/tasks.md` of every worktree, and `openspec list --json` when installed and a file changed; `git log --branches -p -U0 -- openspec/changes` when a head moved; `loop/lanes/*.md` of every worktree | Plans and tasks. When the two counts differ, the plan keeps an open task that says so. `tickedAt`, `laneAt`, `blocked` on tasks. |
| git | the last 40 commits of all branches, the status of the 20 worktrees with the last commits | Events `commit` and `worktree`. |
| claude | `~/.claude/projects` of the last 7 days (an agent asked `Task 2.3 of <change>` gets `taskId` `openspec:<change>:2.3`): workflow journals, scripts, run files, head and tail of transcripts | Runs, agents, attempts, needs from blocked results, activity, entries. An agent is of this folder when it works in it or in one of its worktrees (`claude/work.js`: files written, folders gone to, then where it was started). Under a run that ended nobody is at work: who has no end there is cut, or unknown when a line of the journal is not understood. The name Claude gives to a folder is shared by several, so it counts only when no agent of the group tells where it works. A run that lost agents this way has no outcome. |
| pstack | `todo.md` and `.audit/*.todo.md` of every worktree, inside the folder only; the decision log `.audit/*.tsv` is not read | Plans and tasks. A file with no checklist step is no plan. A plan is known by its file and its title, so the same file in two worktrees is one plan. A step is done when ticked, or settled with `skip: <reason>`. |
| superpowers | `.superpowers/sdd/*/progress.md` and the plan it names, inside the folder only | Plans and tasks. A plan is known by its folder, its file and its title. A task is done when its last line is one of the two complete lines of the tool. |
| work | `.runline/status.json` (see below), and `.runline/fleet.yaml` to know whether this machine is the coordinator | The work of a fleet in `source.work`, and one agent for each item with a live attempt, linked to its OpenSpec task. |
| needs | `runline.needs.md`, and `runline.answers.md` beside it | Needs: each list item not ticked, or a heading with a text. Lines `? A \| B \| C` below it give its `choices`. `rank` is its place in the file. `question` is a hash of the title, the detail and the choices as shown, and of the place of the need among the needs that say exactly the same and of their number. `answer` is `{ text, at }`, the last block of its `question` in `runline.answers.md`, or null: an answer never passes to another question that took its id. A block that misses a field is counted in `skipped`. |

- Claude records that an agent ended, rarely how well. A result without `status` gives `unknown`, reason `no-outcome`: show it as ended with nothing claimed, not as a problem.
- Files of a Claude attempt are those seen in the last part of its transcript.
- Free text is redacted by the adapters already. `redact(text)` from `runline/redact` can be applied again to all that leaves.

`git` never starts a filter program: a file that a filter changes may then count as changed.

Check yours with `runline/testing` and load it with `start()` from `runline/start`: the README has a whole example.

## The work of a fleet

The `work` adapter reads `<root>/.runline/status.json` (below) and nothing else of `runline work`. A snapshot may carry `work`; the state keeps it on the source (`source.work`), and the page shows it. Fields the schema does not know are dropped, an entry it refuses is counted in `source.skipped`, and a `work` that cannot be read at all is left out: it never hides the agents of the snapshot.

| Field | What it holds |
| --- | --- |
| `answering` | false when the file is older than 60 seconds (`STATUS_STALE_MS`, by the clock of the machine that reads it, 60 s either way), or when it is missing and `.runline/fleet.yaml` names this machine as its coordinator; the page then says the coordinator is not answering |
| `at` | when the coordinator wrote the file, ms; null when it is missing |
| `coordinator` | its machine |
| `machines[]` | `name`, `account`, `slots`, `running`, `free`, `answering`, `lastSyncAt`, `metrics` (its load as its last sync told it, read as `--json --metrics` is), `away`, `drained` (`{ by, why }` or null), `pace` (as in status.json), `items` (ids), `leases` (`{ attempt, item, expiresAt }`) |
| `items[]` | the open items, 400 at most, in queue order: `id`, `title`, `state`, `cause`, `machine`, `attempt`, `failures`, `evidence` (`{ command, code, ms, tail }`, 40 at most: what ran last to prove it) |
| `merged[]` | `item`, `at`, `live`: the stage the merge is live in, or null; `evidence` (`{ command, code, ms, tail: null }`: what proved it) |

When `answering` is false the lists are empty: what an old file said is not shown as if it were true now, and nobody of the work is at work. A missing file when no fleet.yaml names this machine is not a fault: the source is absent.

- An attempt that is live in a lease gives an agent `work:<project>.<change>.<task>` and an attempt `work:<project>.<change>.<task>.a<n>`. The agent's `taskId` is `openspec:<change>:<task>`, the id the openspec adapter gives that task; it links when this folder reads the change, and is dropped by the core when it does not. `lane` is the change.
- `machine` of an agent: where it runs, when that is not the machine that reads it. The page shows it there, in its chips and its filter.
- `lastSignAt` of an attempt is the last sync of its machine: the machine, not the agent, says it is alive. A machine that stops syncing leaves its attempts quiet, then unknown, never done. No `startedAt` is known.
- It reads this file only. The page and `runline --json` start, stop and move nothing; only `runline work` does.

## Machines

`src/hosts`, exported as `runline/hosts`. The core part, `src/core/machines.js`, is pure and runs in the page too.

- `runline.hosts.json` in the root, or `--hosts <file>`: a list of `{ name, local }` or `{ name, ssh, root, runline, node?, every? }` (`config.js`). Unknown fields are refused. Without a file: this machine alone, named by its hostname.
- Another machine is read with `ssh -o BatchMode=yes -o ConnectTimeout=8 -- <ssh> <node> <runline> --json --metrics --root <root>`, spawned with an argument list (`ssh.js`). Cut after 25 s and 64 MB. A failure gives words for the page: the first line of what ssh or runline wrote there, redacted.
- `runline --json --metrics [--root <folder>]` prints one line: `{ schema, kind: 'machine', now, metrics, snapshots }`, the snapshots of its adapters as read, redacted. It never reads a hosts file. It reads `runline.projects.json` of its root as the page does, so what it sends carries its project, and ids and `taskId` are those of the hub when the project has the same id there.
- Metrics (`readMetrics` takes any input and keeps what is valid): `hostname`, `os`, `cores`, `load` (1, 5, 15 min), `cpu` (0 to 1, between two readings), `ram { total, available, pressure }` (`normal`, `warn`, `critical`: macOS level, Linux PSI some avg10 at 5 and 20), `swap { total, used }`, `disk { total, available }` of the root's volume, `processes { claude, tests }`, `uptime` in seconds, `readAt`.
- `machineLook({ reachable, metrics })` gives `{ look, why }`: `saturated` and `busy` from `LIMITS`, `ok`, `unreachable`, or `reading` before the first answer. `nextMachine(machines)` gives `{ name, why }`: among machines that answer and are not saturated, the most `headroom` (the scarcer of `1 - loadPerCore / 1.5` and `(ramFree - 0.10) / 0.90`), then more free cores, then the name; `name: null` when none.
- The fleet (`fleet.js`) reads this machine every 5 s and the others every `every` s, only while a page is open; after a failure twice as late each time, 5 minutes at most. It keeps the last 60 samples `{ readAt, cpu, ram, load }` of each.
- Joining (`join.js`): this machine keeps its ids. Another machine's ids, `agentId` and `runId` get `<name>--` in front (`forge--claude:x`), so two machines never give the same id; `taskId` stays. Its plans and tasks keep their ids and join the snapshot of the same adapter here, their `place` becoming `<machine>: <place>`: the core's rule of worktrees then counts a tick once. Every source carries `machine`. A machine that does not answer keeps its last snapshots, in `error`: nobody of it is at work. What it sends that is not a snapshot becomes a source `<name>--unreadable-n` in error; it can never replace a source of here. A machine that sends no project (no `runline.projects.json` there) while this one reads projects: when its plans are of one project here and of no other, its folder is taken as that project, its ids and entries moved as runline does with the file; else it stays without a project, seen under all projects only.
- A machine of a fleet that runs `runline work machine` reads itself every 30 seconds, its sources kept warm, and sends that reading (what `--json --metrics` prints) with its next sync, once. Sync writes it to `.runline/machines/<machine>.json` beside the state (mode 600) and keeps it out of the inbox. The page of that folder shows a reading under a minute old instead of asking the machine over ssh: `via: 'sync'` (`syncedReading` of `fleet.js`, checked by the same `readAnswer` as an ssh answer). So a large folder is read in time, and a laptop that takes no inbound ssh shows with its agents. A reading above 3 MB is not sent; the page asks over ssh.
- When there is no such reading, a machine that ssh does not reach, or has not read yet, while the work source here says it synced within the lease with its load (`status.json`, `machines[].metrics`), shows that load: `reachable`, `via: 'sync-load'`, `lastReadAt` its last sync (`withSynced` of `join.js`); its agents do not.
- The state carries `machines`: `{ id, name, rank, local, ssh, look, why, reachable, downSince, error, failures, lastReadAt, nextAt, skew, metrics, history, via? }`, in the order of the file (`rank`). `diff` and `patch` treat it as the other lists.
- `/api/attempts/:id/activity` of an agent of another machine gives `{ available: false, machine }`.

## Projects

`src/projects/`. `readProjects` reads `runline.projects.json` (or `--projects`), `listStores` asks `openspec store list --json` (`execFile`, its arguments, 10 s, no telemetry) and else reads `stores/registry.yaml` of the command. `projectSources` makes one set of adapters per folder of each project, and joins what one kind of adapter gives in all the folders of a project into one source `<adapter>-<project>`: its ids begin with it (`openspec-crm:maps:1.2`), links between adapters too (`taskId`), every entry and the source carry `project`. Runs, agents, attempts, needs and events told by two folders are kept once. A folder that cannot be read is counted in `skipped`; when none can, the source is in error. `activity` and `entry` go to the folder that knows the attempt, with its own id. The needs of the folder runline runs in stay the source `needs`, so that answers work as before.

The page filters every list by `project` (`src/web/model/projects.js`); an attempt and an interruption follow their agent.

## status.json

What `runline work coordinator` writes for the page, schema 1, at `.runline/status.json` beside its state (`<root>/.runline/state.db`). It is written at the first tick and then every 15 seconds, to a temporary file renamed into place, so a reader always reads a whole file. It holds words machines and agents wrote, redacted where they leave a machine, and is written in mode 600: the page reads it when it runs as the coordinator's user. The value is `statusOf` of `src/work/core/status.js`, pure; `test/work/status.test.js` checks that every field below is written and that nothing else is. A file older than 60 seconds (`STATUS_STALE_MS`) means the coordinator is not answering.

| Field | What it holds |
| --- | --- |
| `schema` | 1 |
| `kind` | `work-status` |
| `at` | when the coordinator wrote it, ms |
| `coordinator.machine` | the machine of fleet.yaml it runs on |
| `coordinator.pid` | its process |
| `coordinator.startedAt` | when it started, ms; leases run from here after a restart |
| `machines[].name` | each machine of fleet.yaml, in its order |
| `machines[].account` | the label of its account of the default runner (`claude`), else of the first account it holds, or null |
| `machines[].slots` | its slots; 0 for a machine shown only |
| `machines[].running` | its live attempts (ordered or running) |
| `machines[].free` | how many more attempts it would take now: `headroom` of placement, 0 when it does not answer |
| `machines[].answering` | it synced within the lease (3 minutes) |
| `machines[].lastSyncAt` | its last sync, ms, or null |
| `machines[].metrics` | its load as its last sync told it (the shape of `--json --metrics`), or null. The page shows it for a machine it cannot reach over ssh |
| `machines[].away` | its own word for taking nothing (`on battery`), or null |
| `machines[].drained` | null, or who drained it and why: |
| `machines[].drained.by` | a person's name, or `runline` |
| `machines[].drained.why` | in words |
| `machines[].pace` | the pace of its account: `{ kind: free \| unread }`, `{ kind: half, percent, window }`, `{ kind: none, percent, window, resetAt }`, `{ kind: paused, resetAt }` |
| `machines[].items[]` | the items of its live attempts |
| `machines[].leases[].attempt` | one live attempt |
| `machines[].leases[].item` | its item |
| `machines[].leases[].expiresAt` | when it is lost without a sync, ms |
| `items[].id` | each open item, `<project>/<change>/<task>`, in queue order |
| `items[].project` | |
| `items[].change` | |
| `items[].task` | `2.2` |
| `items[].title` | the words of the task |
| `items[].state` | `waiting`, `ready`, `running`, `merge-queued`, `merging`, `merged`, `held`, `stopped` (docs/work-architecture.md) |
| `items[].cause` | why: for `waiting` the wait (`order`, `depends`, `owner`), for `ready` why it was not started (`slots`, `machine`, `usage`, `owner`, `runner`: no machine holds an account of its agent's runner, `person`, `head`), for `running` the kind of attempt, for `stopped` and `held` the reason |
| `items[].wait` | null, or `{ kind: order \| depends, after }`, `{ kind: owner, busy, folder }` |
| `items[].machine` | the machine of its live attempt, or null |
| `items[].attempt` | its live attempt, or the one being merged, or null |
| `items[].failures` | its failed attempts |
| `items[].evidence[].command` | what ran last to prove it, in order: the records of its newest attempt that ran a command, or of that attempt's merge when it ran after (its full suite); [] when nothing ran yet. A test or check command |
| `items[].evidence[].code` | its exit code |
| `items[].evidence[].ms` | how long it ran, ms |
| `items[].evidence[].head` | the commit it ran on |
| `items[].evidence[].tree` | that commit's tree when the worktree held exactly it, else null |
| `items[].evidence[].tail` | its last 20 lines, redacted, 2 KB at most |
| `persons[].project` | a task left out because it waits for a person |
| `persons[].change` | |
| `persons[].task` | |
| `persons[].title` | |
| `persons[].reason` | why it waits for a person |
| `refused[].project` | a listed change none of whose items is placed |
| `refused[].change` | |
| `refused[].reason` | |
| `warned[].project` | a listed change that runs, but not as its work file says: an open group `owners` does not name makes it one line |
| `warned[].change` | |
| `warned[].reason` | |
| `stalled[].project` | a project where nothing runs or merges while open tasks remain |
| `stalled[].since` | since when, ms |
| `stalled[].why[]` | in words, one line for each kind of wait |
| `merged[].item` | the newest 100 merged items, newest first |
| `merged[].project` | |
| `merged[].commit` | its merge commit on the integration branch |
| `merged[].at` | when it merged, ms. The items of one batch (`merge.batch`) land in one push: their times are a millisecond apart, in the order of the branch, the top one last |
| `merged[].live` | the furthest stage whose live commit holds it, or null |
| `merged[].evidence[].command` | what proved it, as its merge commit's `Tested:` trailers say: the records of the attempt merged, then the merge's full suite, which a batch records on its top commit only; [] for a merge from before evidence. Without the lines, which stay in the state |
| `merged[].evidence[].code` | |
| `merged[].evidence[].ms` | |
| `merged[].evidence[].head` | the commit it ran on: the attempt's head, or the merge commit for the merge's suite (the top commit of a batch) |
| `merged[].evidence[].tree` | |
| `stages[].project` | each stage of each project's `release` |
| `stages[].stage` | |
| `stages[].state` | `open`, `busy`, `stopped`, `broken` |
| `stages[].live` | the commit live there, or null |
| `stages[].awaiting` | the commit that waits for a person's approval there, or null |
| `usage[].account` | each account of fleet.yaml |
| `usage[].kind` | `subscription` or `api-key` |
| `usage[].day` | used this UTC day, in `unit` |
| `usage[].week` | this ISO week |
| `usage[].month` | this month |
| `usage[].unit` | `usd` when a cost is reported, else `tokens` |
| `usage[].pace` | as `machines[].pace` |

## The server

`runline [--demo] [--port n] [--no-open] [--json] [--read-only] [--hosts file] [--projects file] [--root folder]`. 127.0.0.1 only, port 4180, or any free one when it is taken and `--port` is not given. `serve()` in `src/server/index.js`.

The address in the terminal, `/?token=...`, gives a cookie and goes to `/`. The browser is opened with another one, `/?once=...`, which works once and for 20 seconds, because arguments of a process can be read by other users. The cookie is a third value. Every other request needs the cookie, the exact host `127.0.0.1:port`, no foreign `Origin` or `Sec-Fetch-Site`, GET, no body. Refusals: 400, 401, 403, 405 in plain text. The one exception is `POST /api/answer`, below.

| Address | Answer |
| --- | --- |
| `/`, `/*` | Files of `src/web` (html, js, css, svg), and `src/core` under `/core/`. Read once at start. |
| `/api/stream` | Server-sent events, below. 503 above 16 pages. |
| `/api/agents/:agentId` | `{ schema, agent, attempts }`, attempts whole. |
| `/api/attempts/:attemptId/activity` | `{ schema, available, entries, earlier, skipped }`: the last 50 entries, oldest first. `earlier` is an entry id or null: ask again with `?before=` it for the 50 before. `available: false`: the source keeps no log for it. |
| `/api/attempts/:attemptId/entries/:entryId` | `{ schema, input, output }`, only for an entry already given in a list. |

| `GET /api/token` | `{ token }`: a new token for this page, which it sends with its answers. `null` with `--read-only` or `--demo`: the page then shows no form. The last 64 tokens are kept. |
| `POST /api/answer` | Appends one answer to `runline.answers.md`, gives `{ answer: { id, question, text, at } }`. |

Ids go through `encodeURIComponent`. 404: unknown, or gone. 502: the source could not be read.

### Answers

The only write. `POST /api/answer` is taken only when all of this holds, else nothing is written:

| Check | Refusal |
| --- | --- |
| answers are on: not `--read-only`, not `--demo` | 405, as any POST |
| the exact address, no query | 405 |
| the exact host, an `Origin` of `http://127.0.0.1:port` (required here), `Sec-Fetch-Site` absent or `same-origin` | 403 |
| `X-Runline-Token`: a token given to a page by `/api/token` | 403 |
| `Content-Type: application/json` (charset utf-8 allowed) | 415 |
| `Content-Length` given, 8192 bytes at most, no `Transfer-Encoding` | 411, 413, 400 |
| the cookie | 401 |
| JSON, an object of exactly `{ id, question, choice }` or `{ id, question, text }`, `id` and `question` texts | 400 |
| `id` is a need of `runline.needs.md` as it is now, read again for the answer | 404 |
| `question` is the question of that need now, the one the page showed | 409 |
| `choice` is one of its choices as the page shows them | 422 |
| `text`, trimmed: not empty, under 2000 characters, no control characters, line breaks, separators or direction marks | 422 |

Answers are written one at a time, so blocks never mix. The file is opened to append only, never through a link (`O_NOFOLLOW`), never a pipe, and created with mode 600; a new file gets a heading first. An existing file is never rewritten, chmodded or truncated. The block:

```
## <title of the need>
- id: needs:<opaque>-<n>
- question: <opaque>
- choice: <the choice>        or   - answer: <the words>
- at: 2026-12-02T10:00:00.000Z
```

The last block of a question is its answer; older ones stay. A block without `question` is counted in `skipped`, not believed. After an answer the needs source is read again at once.

Events of the stream:

- `state`: `{ schema, rev, pending, title, projects?, state }` (`title`: the name of the folder), first, and again after each reconnection. `pending`: ids of the sources not read yet. `projects`: `{ list: [{ id, label }], people }` when several projects are read.
- `change`: `{ schema, rev, pending, change }`, for `patch(state, change)`. `rev` goes up by one.
- `beat`: `{ schema, now }`, every 10 seconds. Without any event for 25 seconds, say that the reading stopped.

A source is told 50 ms after it is read. In the stream, attempts have no `asked`, no `files`, and evidence has no `summary` and no `sections`: they come with the agent. Sources are read only while a page is open, and 30 seconds after.

The policy of the page (CSP): own files only, no inline script or style, no `style` attribute in HTML (`element.style.x = ...` works), no `innerHTML` (trusted types), no `data:` image.

## The page

`src/web`, plain modules, no build. One direction: `model/` (pure: state -> board, lanes, pixels, words) -> `views/` (pure: board -> description) -> `lib/h.js` (makes the page match it, keeping nodes). `main.js` joins them; `connection.js`, `detail.js`, `actions.js`, `gestures.js`, `keys.js`, `address.js` each do one thing, `dom.js` alone touches sizes and focus.

- The page adds one look to the states: `ended`, for reason `no-outcome`. It is pale grey, never the grey of done. A phase of such agents is `ended` too.
- When the reading stops, nobody is shown at work. A step whose live agents are all quiet is `quiet`.
- An empty list is stated as a fact only when every source was read.
- `Stopped, not resumed`: agents whose last attempt is cut, partial, blocked, or silent for more than an hour. An earlier cut is drawn paler.
- Only what opens from the timeline moves the page. Counts in the legend are of the period, then of all.
- The board, in this order: header (switcher, `Updated`), summary, plans, what waits beside the machines, agents at work (all, stuck, or one machine), then `Stopped` and the timeline, folded. A need seen on several machines (same title and detail) is one, with the machines it was seen on; the copy of `runline.needs.md` here stands for it, so it can be answered.
- Machines: a row each when the state has machines, chips and the machine filter only when there are several. Agents of two machines never share a lane. The name of a machine finds its agents in the search when there are several.
- The address keeps `p` (the project), `agent`, `attempt`, `plan`, `machine` (open in the drawer), `q`, `show`, `run`, `only` (the machine filter), `span`, `end` after `#`, and `open` (the sections opened: plans, needs, agents, stopped, timeline) and `agents=stuck`.
- A need of `runline.needs.md` has a form when the page got a token: a radio per choice, `In my words` with a field (or the field alone without choices), Apply. Writing in the field picks `In my words`. Enter in the field applies. Esc in it leaves it. A live line says `Saving…`, `Saved in runline.answers.md: …` or `Not saved: <why>`. `answered: <text> at <time>` shows the newest of the file and of what this page just sent for the same question. When the stream is late or lost, the form stays with what is written in it and the focus; its line says `Not connected, your answer is kept.` and Apply still tries. Needs of agents have no form: their answer would reach nobody. Needs without a time keep the order of their file.
- The work of a fleet (`source.work`, see above): `model/work.js` reads it, `views/work.js` shows it. With a coordinator that answers, the machine table has a `Work` column (`1 of 3 slots`, `drained by maya`, `half pace`, `shown only` for a machine with no slot) and the machine in the drawer says its slots, account, pace, who drained it, its items and its leases. A `Work` section, between the machines and the agents, lists the open items (8 of them, then a count) with their state and why, and the newest merges with the stage each is live in. The agents of the work are in the agents at work, on their machine (`agents[].machine`), their `doing` naming the item and the attempt. Under `Finishes`, `limited by usage: main is at half pace: 85 % of its week used` when an account is at half pace, has no room left or is paused (a machine with no account or no slot is not an account). A status older than 60 seconds, or never written where fleet.yaml makes this machine the coordinator, gives `The coordinator is not answering. Its last status is from 10:42:03, 5 min ago.` under the machines, no column, no section, and machines and agents of the other adapters as before. Nothing of it is a control: no button, form or field starts, stops or moves work, and a test looks for any.
- `test/web/page.test.js` drives a real Chrome (`CHROME_PATH`, or the usual places) and is skipped without one.
