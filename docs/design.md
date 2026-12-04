# runline (working name): design

## Why

People run several coding agents on written plans. They cannot see in five seconds where the work is, what stopped, and what waits for them. Loïc chose the timeline on 2026-12-01 ("beaucoup mieux, garde cette logique") and asked for clean, decoupled, modular, very ergonomic, interactive, logs on click, reusable by others, light.

## Goals

- `npx runline` in a folder, nothing to configure. Node 22 or later, no runtime dependency, no build step for the user.
- One screen: current step, agents at work, what waits for a person, real timeline, plans.
- Click an agent: what it was asked, what it does now, its activity, its result, its files, its interruptions.
- Works with any part missing. Says "unknown" instead of inventing a state.

## Non-goals and anti-goals

It never starts, stops or edits anything. It reads other machines only by asking them over ssh, with the person's own keys. It writes one file, `runline.answers.md`, by appending, and only when a person presses Apply on the page (2026-12-02); `--read-only` turns that off. No account, no telemetry, no access from outside, no database. A false green is the worst bug.

## Architecture

```
 sources (adapters)  -->  core (pure)  -->  server (SSE, localhost)  -->  web (plain modules)
 openspec | git | claude | pstack | superpowers        one versioned JSON schema between each
```

- **core**: pure functions, no file or network. Types: Run, Agent, Attempt, Plan, Task, Need, Event, Source. `merge(snapshots) -> State`, `diff(a, b)`. Schema version in every message.
- **adapter**: `{ id, detect(root), read(ctx), watch(ctx, onChange) }`, all optional but `detect` and `read`. An adapter that fails is shown as a source with an error and changes no other source. A conformance kit (`runline/testing`) any contributor can run on theirs.
  - openspec: `openspec list/status --json`, worktrees merged by task id so nothing counts twice.
  - git: worktrees, last commits, dirty count. Read commands only.
  - claude: workflow journals and agent transcripts. Undocumented format: one reader, versioned fixtures, unknown lines counted and reported.
  - pstack (the default method): the checklist `todo.md` or `.audit/*.todo.md`. superpowers (on request, `--plans`): `.superpowers/sdd/*/progress.md`.
  - needs: `runline.needs.md` plus blockers found by adapters.
- **server**: 127.0.0.1 only, random token in the opened address then a cookie, Host and Origin checks, strict CSP, GET only but for `POST /api/answer` (cookie, own origin, token of the page, small JSON), no path from the client ever reaches the disk (agents are addressed by opaque ids, answers by the id of a need read again from the file). SSE with snapshots and diffs.
- **web**: plain ES modules, CSS, no framework. A store, small views (timeline, live list, needs, plans, drawer), each testable alone.

## Logs and secrets

Transcripts can hold secrets. The default activity shows time, tool, its own description, duration and success. Commands and outputs open on demand, per entry, after redaction on the server: known key formats, bearer headers, `NAME=value` where the name looks secret, private key blocks, long random strings. Never read `.env*`. Redaction has its own tests and is stated as best effort in the README.

## Interactions

Click or Enter opens the drawer, arrows move between agents, `/` filters, `f` follows now, drag or wheel with Ctrl zooms, presets 30 min, 2 h, all. Hover gives exact times. Interruption lines across lanes at the same second are drawn as one event with its cause when known, "cause unknown" otherwise. Address keeps the selection. Keyboard and screen reader complete, reduced motion, light and dark from the system, down to 360 px.

## Machines (2026-12-02)

Loïc runs agents on his Mac and on a dedicated server, more machines later. One page shows every machine, which machine each agent runs on, how full each is, and where to send the next task. Other machines are pulled over ssh by the page's runline, never by a port opened there: the only access is the one ssh already has. A machine that does not answer stays on the page. Details in the contract and in decisions.

## Look

The prototype's: white, hairlines, one strong colour for work in progress, grey for done, amber for partial, hatched red for cut. Dense and calm. No decoration. Tabular figures.

## Demo

`npx runline --demo` with fictional data, also the source of tests and screenshots. No data of a real project in the repository.

## Approaches considered

Core with adapters (chosen); a page reading everything directly (fast, breaks with each update); extending OpenSpec UI (Rust, specs only).

## Order

1 schema, core, demo, conformance kit. 2 adapters. 3 server. 4 web. 5 reviews. Publishing on GitHub and npm, and the final name, wait for Loïc.
