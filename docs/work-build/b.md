# Part B: the state, the coordinator and the machines

Goal: one coordinator per fleet holds the state and decides; machines pull work over ssh with a forced command; a lost machine's items resume elsewhere. Tasks 3.1 to 3.6. Specs: `specs/work-placement/spec.md`, and the tables of `docs/work-architecture.md`.

## Files you own

- `src/work/state.js`, `src/work/lock.js`, `src/work/coordinator.js`, `src/work/sync.js`, `src/work/machine.js`
- `src/work/core/placement.js`
- `src/core/machines.js`: `headroom` and `nextMachine` move to read `src/work/core/placement.js` (3.4), and the page's tests stay green
- `test/work/state.test.js`, `test/work/lock.test.js`, `test/work/coordinator.test.js`, `test/work/sync.test.js`, `test/work/machine.test.js`, `test/work/placement.test.js`

## Files you read only

`src/work/core/types.js`, `src/work/core/protocol.js`, `src/hosts/config.js` (`readFleet`, `loadHosts`), `src/hosts/metrics.js` (`measure`), `src/hosts/ssh.js` (`sshCommand`), every skeleton of the other parts, `test/work/fakes/*`.

## Functions you fill

| Function | Task |
| --- | --- |
| `openState(path)`, `rebuild(state, input)` | 3.1 |
| `takeLock(path, me)` | 3.2 |
| `createCoordinator(deps)`, `runCoordinator(args, io)` | 3.1, 3.2, 3.6 |
| `handleSync(state, machine, line, now)`, `runSync(args, io)` | 3.3 |
| `createMachine(deps)`, `runMachine(args, io)` | 3.3 |
| `headroom(machine)`, `leaseOf(machine, attempt, startedAt)`, `place(view)` | 3.4, 3.5, 3.6 |

`state.js` is the only file that imports `node:sqlite`. Import it in `openState`, not at the top, if `runline work check` would otherwise load it.

## What you call of the others

Fake each in your tests; the fakes in `test/work/fakes/cores.js` and `fakes/runner.js` already meet the contracts.

| Part | Call | Signature |
| --- | --- | --- |
| A | `readProject` | `(folder, { git }) => Promise<ProjectSnapshot>` |
| A | `buildQueue` | `({ work, tasks, active }) => Queue` |
| A | `foldersOverlap` | `(a: string[], b: string[]) => string \| null` |
| A | `reserve`, `highestPresent`, `numberedName` | see `src/work/core/numbers.js` |
| C | `nextRun` | `({ attempts, control, allowed }) => run \| wait \| merge \| stopped` |
| C | `specOf` | `({ item, run, project, numbers, account }) => AttemptSpec` |
| C | `pace`, `totals`, `wrongAccounts` | see `src/work/core/usage.js` |
| C | `storeLogs`, `pruneLogs` | `(state, machine, chunks, now) => acks`, `(state, now) => number` |
| C | `createRunner` | `(deps) => Runner`, for `runMachine` only |
| D | `applyRequests` | `(state, viewAt, now) => void` |
| D | `createMerger` | `(deps) => { step(now) }` |
| E | `createStageRunner` | `(deps) => { step(now) }` |
| 6.1 | `statusOf` | `(rows) => WorkStatus`; until 6.1 is built, write no `status.json` |

## Who calls you

- C's runner is held by your machine agent through the `Runner` interface in `src/work/attempt.js`.
- D's ctl and merger, and E's stage runner, use your `State`.

## The contracts

`test/work/contracts/state.test.js`, `sync.test.js` and `placement.test.js` run against your code as soon as it stops throwing. `protocol.test.js` holds both sides of sync.

## For the integrator

1. `src/work/cli.js`: drop `group: 3` from `coordinator`, `machine` and `sync`. Update the "Not built yet" part of `docs/work.md` with it. In `test/work/cli.test.js`, "a subcommand that is not built yet says so" now fails on `coordinator`, which runs: line 33 becomes `for (const name of ['ctl', 'report']) {` and line 39 `const real = run('work', 'report');`. This is the one red test of this branch.
2. `docs/work.md`: show the `authorized_keys` line of `docs/work-architecture.md` ("The sync protocol") where the machines are set up. Then point `DOC` in `test/work/sync.test.js` at `docs/work.md`, so task 3.3 is verified against the line its text names.
3. Task 3.4, the page reads placement's headroom. Four changes, in files B does not own:
   - `src/core/machines.js`: apply the patch below. It is ready and tested (with it, `test/machines.test.js`, `test/web/machines.test.js` and `test/work/placement.test.js` pass, the shared pick included).
   - `test/core.test.js`, line 10: `assert.match(from, /^(?:\.\/[a-z]+|\.\.\/work\/core\/[a-z-]+)\.js$/, name);` so `src/core` may import the pure core and nothing else of `src/work`.
   - `src/start.js`, line 22: `const files = loadFiles([['/web/', here('web')], ['/core/', here('core')], ['/work/core/', here('work/core')]]);` so the browser can load `/work/core/placement.js` and what it imports.
   - `test/web/page.test.js`, line 16: `const files = () => loadFiles([['/web/', join(SRC, 'web')], ['/core/', join(SRC, 'core')], ['/work/core/', join(SRC, 'work/core')]]);` (the browser test serves its own list).
   - Verified in this session: with these four changes and the patch, `test/web/page.test.js` (in Chrome), `test/core.test.js`, `test/server.test.js`, `test/machines.test.js`, `test/web/machines.test.js` and `test/work/placement.test.js` pass, 78 of 78.
   - Then drop the `todo` option of "the page and the coordinator pick the same machine on the same input" in `test/work/placement.test.js`.
4. Task 6.1: give `createCoordinator` a `writeStatus(rows)` dep. `rows` holds `now`, `coordinator`, `queues`, `machines`, `attempts`, `controls`, `stageRuns`, `usage`; it is called at most every 15 s. With none, no `status.json` is written.
5. Part D: a pause is the meta row `paused:<project>`, or `paused:*` for all, as `{ name, paused: boolean, by, at }`. The coordinator places nothing for a paused project and stops nothing. A control `stop` requeues the item's live attempt with why `person`.
6. Part C: an attempt row carries `pushed`, the last commit its machine reported. When `nextRun` gives `from: null` and the item's last attempt was requeued, the coordinator starts the new `work` attempt from that `pushed` commit, else from the integration head.

<details><summary>The patch of src/core/machines.js</summary>

```diff
diff --git a/src/core/machines.js b/src/core/machines.js
index ad4da4f..b2e2b07 100644
--- a/src/core/machines.js
+++ b/src/core/machines.js
@@ -1,17 +1,13 @@
 // Machines: what a reading of one says, how full it is, and where the next task
-// should go. Pure: runs in Node and in the page.
+// should go. Pure: runs in Node and in the page. The limits, the headroom and the order
+// of machines are the ones placement uses (src/work/core/placement.js), so the page and
+// the coordinator pick the same machine.
 
-/**
- * A machine is saturated from the first of these that holds, busy from the
- * first of the second list. The load is the one of the last minute, by core.
- */
-export const LIMITS = {
-  saturated: { loadPerCore: 1.5, ramFree: 0.10, diskFree: 0.05, pressure: 'critical' },
-  busy: { loadPerCore: 0.8, ramFree: 0.25, diskFree: 0.10, pressure: 'warn' },
-};
+import { LIMITS, PER_ATTEMPT, PRESSURES, byRoom, diskFree, headroom as attemptsRoom, loadPerCore, overLimits, ramFree, roomShare } from '../work/core/placement.js';
+
+export { LIMITS, PRESSURES, diskFree, loadPerCore, ramFree };
 export const MACHINE_LOOKS = ['ok', 'busy', 'saturated', 'unreachable', 'reading'];
 export const HISTORY = 60;
-export const PRESSURES = ['normal', 'warn', 'critical'];
 
 const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
 const number = (v, min = 0, max = Number.MAX_SAFE_INTEGER) => (Number.isFinite(v) && v >= min && v <= max ? v : null);
@@ -43,74 +39,59 @@ export function readMetrics(raw) {
   };
 }
 
-/** Load of the last minute by core, or null. */
-export const loadPerCore = (m) => (m?.load && m.cores ? m.load[0] / m.cores : null);
-/** The part of the RAM that is available, 0 to 1, or null. */
-export const ramFree = (m) => (m?.ram?.total ? m.ram.available / m.ram.total : null);
-export const diskFree = (m) => (m?.disk?.total ? m.disk.available / m.disk.total : null);
-
 const percent = (part) => `${Math.round(part * 100)} %`;
-const RULES = [
-  ['loadPerCore', loadPerCore, (v, limit) => v > limit, (v, m) => `load ${round(m.load[0])} for ${m.cores} cores`],
-  ['ramFree', ramFree, (v, limit) => v < limit, (v) => `${percent(v)} of the RAM available`],
-  ['pressure', (m) => m?.ram?.pressure ?? null, (v, limit) => PRESSURES.indexOf(v) >= PRESSURES.indexOf(limit), (v) => `memory pressure ${v}`],
-  ['diskFree', diskFree, (v, limit) => v < limit, (v) => `${percent(v)} of the disk free`],
-];
+const SAY = {
+  loadPerCore: (m) => `load ${round(m.load[0])} for ${m.cores} cores`,
+  ramFree: (m) => `${percent(ramFree(m))} of the RAM available`,
+  pressure: (m) => `memory pressure ${m.ram.pressure}`,
+  diskFree: (m) => `${percent(diskFree(m))} of the disk free`,
+};
 
 /** `{ look, why }`: ok, busy, saturated, unreachable, or reading before the first answer. */
 export function machineLook({ reachable, metrics }) {
   if (!reachable) return { look: 'unreachable', why: 'It does not answer.' };
   if (!metrics) return { look: 'reading', why: 'Not read yet.' };
   for (const look of ['saturated', 'busy']) {
-    const over = overLimits(metrics, look);
+    const over = saidOver(metrics, look);
     if (over.length) return { look, why: `${capital(over.join(', '))}.` };
   }
   return { look: 'ok', why: 'Below every limit.' };
 }
 
-const overLimits = (metrics, look) => RULES.flatMap(([name, of, beyond, say]) => {
-  const v = of(metrics);
-  return v !== null && beyond(v, LIMITS[look][name]) ? [say(v, metrics)] : [];
-});
+const saidOver = (metrics, look) => overLimits(metrics, look).map((name) => SAY[name](metrics));
 
-/**
- * Room left, 0 to 1: the scarcer of the processor and the memory, each measured
- * up to its saturation. Null when it cannot be told.
- */
-export function headroom(metrics) {
-  const load = loadPerCore(metrics);
-  const ram = ramFree(metrics);
-  if (load === null || ram === null) return null;
-  const cpuRoom = 1 - load / LIMITS.saturated.loadPerCore;
-  const ramRoom = (ram - LIMITS.saturated.ramFree) / (1 - LIMITS.saturated.ramFree);
-  return Math.max(0, Math.min(1, cpuRoom, ramRoom));
-}
+/** Room left, 0 to 1, the scarcer of processor and memory: placement's `roomShare`. */
+export const headroom = roomShare;
+
+/** How many attempts the page would see a machine take: placement's headroom, with no slot limit. */
+const pageRoom = (metrics) => attemptsRoom({
+  slots: Infinity, running: 0, limits: null, metrics, measured: { loadPerAttempt: PER_ATTEMPT.load, memoryPerAttempt: PER_ATTEMPT.memory },
+  pace: { kind: 'free' }, drained: false, away: false, reachable: true,
+});
 
 /**
- * Where to send the next task: the reachable machine, not saturated, ok before
- * busy (room counts only the processor and the memory, not the disk nor the
- * pressure that make a machine busy), then with the most room.
+ * Where to send the next task: the reachable machine, not saturated, with room for one more
+ * attempt, in placement's order (ok before busy, then the most attempts' room, then the name).
+ * The page knows no slot of a machine: room counts the processor and the memory.
  * `machines`: `{ name, reachable, metrics }`. Gives `{ name, why }`, or `{ name: null, why }`.
  */
 export function nextMachine(machines) {
-  const told = machines.map((m) => ({ ...m, ...machineLook(m), room: headroom(m.metrics) }));
-  const open = told.filter((m) => m.look === 'ok' || m.look === 'busy').filter((m) => m.room !== null);
+  const told = machines.map((m) => ({ ...m, ...machineLook(m), room: m.metrics ? pageRoom(m.metrics) : 0 }));
+  const open = told.filter((m) => (m.look === 'ok' || m.look === 'busy') && m.room > 0);
   if (!machines.length) return { name: null, why: 'No machine is known.' };
   if (!open.length) {
     const reached = told.filter((m) => m.look !== 'unreachable' && m.look !== 'reading');
     if (!reached.length) return { name: null, why: 'No machine answers yet.' };
     return { name: null, why: 'Every machine that answers is saturated: wait, or free one.' };
   }
-  const busy = (m) => (m.look === 'busy' ? 1 : 0);
-  const best = open.toSorted((a, b) => busy(a) - busy(b) || b.room - a.room || freeCores(b.metrics) - freeCores(a.metrics) || a.name.localeCompare(b.name))[0];
+  const best = open.map((m) => ({ ...m, busy: m.look === 'busy' })).toSorted(byRoom(null))[0];
   const m = best.metrics;
   const ram = m.ram.available >= 1e9 ? `${round(m.ram.available / 1e9)} GB of RAM available` : `${percent(ramFree(m))} of the RAM available`;
   const most = open.length > 1 ? 'has the most room' : 'is the only one with room';
-  const though = best.look === 'busy' ? `, though it is busy (${overLimits(m, 'busy').join(', ')})` : '';
+  const though = best.busy ? `, though it is busy (${saidOver(m, 'busy').join(', ')})` : '';
   return { name: best.name, why: `${best.name} ${most}${though}: load ${round(m.load[0])} for ${m.cores} cores, ${ram}.` };
 }
 
-const freeCores = (m) => m.cores - m.load[0];
 const round = (v) => (v >= 10 ? String(Math.round(v)) : String(Math.round(v * 10) / 10));
 const capital = (text) => text[0].toUpperCase() + text.slice(1);
 
```

</details>

## Choices

- **Where the state lives.** `<root>/.runline/state.db` and `<root>/.runline/coordinator.lock`, beside `fleet.yaml`. Sync runs in the coordinator user's home through the forced command, so its root is the current folder unless `--root` is given.
- **Schema.** `PRAGMA user_version` holds the schema, 1. A file of another version is refused, never migrated. Append tables use `AUTOINCREMENT`, so a pruned seq is never given again. Transactions are `BEGIN IMMEDIATE`; one inside another joins it.
- **Rebuild.** When the state holds no `branches` meta row, the first tick that reads every project lists `run/*` on each remote and writes `meta.branches`: per item, its newest attempt number and head. A reported attempt with no row is adopted only if it is that newest branch, running or done, and no row of its item has a higher number; it gets its spec again from `specOf`. Any other reported attempt is told to stop (`lost`). New attempts are numbered above every row and every branch. Until every project is read once, nothing is placed.
- **A machine the coordinator has not read.** While a coordinator holds the state (meta `startedAt`), sync answers a machine with no orders row with a refusal: its attempts go on and its report is kept. Empty orders would stop all it runs before the coordinator could adopt any. Orders are written only for machines that reported once.
- **Report application.** A final attempt row is never moved by a report: a machine back after its lease cannot revive its attempt, so it can never be `done` and never merged. An `ordered` attempt that ends before a report saw it run moves through `running`. A report about an attempt of another machine is ignored. Usage is kept once per machine by its `at` (`usageUpTo`, acked as `ack.usage`); results are acked by id once applied.
- **Headroom.** Free slots (all for `free` and `unread`, half for `half`, none for `none` and `paused`), load room over load per attempt, memory room over memory per attempt, the smallest, floored. The maximum load is fleet.yaml's `limits.load`, else 1.5 per core; the memory floor is `limits.freeMemory`, else 10 % of the RAM; a critical pressure or the disk under `limits.freeDisk` (else 5 %) gives 0. These are the page's saturation limits, moved.
- **Order of machines.** Not busy before busy (the page's busy limits), then the most headroom, then the coordinator, then the name. The page uses the same order without a coordinator, its room counted with unlimited slots, so a big loaded machine now goes before a small idle one on the page too.
- **Memory floor.** Under the floor a machine stops its youngest attempt (latest `startedAt`, else `orderedAt`), one for each reading: the machine row keeps `running`, the count of its last report, and placement stops until one fewer than that is live. A machine still under the floor at its next report stops one more.
- **Lease.** Lost when `now > max(lastSyncAt, coordinator start) + 3 minutes`; at exactly 3 minutes it still holds. `lastSyncAt` is the coordinator's clock when sync received the report, never the machine's `sentAt`.
- **Paused account.** Its machines' live attempts are requeued with why `usage`, as work-usage asks at a limit.
- **Wrong account.** C's `wrongAccounts` gives the machines; the coordinator writes `drained: { by: 'runline', why }`. `place` never gives the `drain` kind of Placement.
- **Live attempt of an item no longer open** (ticked, a person wait, a refused change): requeued with why `person`.
- **Folder overlap within a tick** uses A's `foldersOverlap`, passed to `place` as an optional second argument so placement tests run before A is built. Overlap with live attempts is A's queue (`active`).
- **Machine agent.** It keeps no file of its own: the runner keeps one per attempt and never starts an id twice (C). It sends at most 2 MB of log text a report; the rest goes next time. It reaches the coordinator with `ssh -T` to `fleet.yaml`'s coordinator `ssh`, or `--coordinator`. On a machine whose `only` holds `on-power`, it reads `pmset -g ps` (macOS) or `/sys/class/power_supply` (Linux) and says `on battery`.
- **The merger's review.** `runCoordinator` gives each merger `reviewer(runner, clock)`: C's runner on the coordinator, under `<root>/.runline/reviews`, polled every 2 s.
- **Pruning.** Once an hour: logs through C's `pruneLogs`, requests after 90 days, usage after 32 days, the inbox after a day (a result not applied is sent again until acked).
- **Ticking tasks.md.** The brief of this build allows ticking a task whose whole line was verified; the architecture said builders do not tick. B ticks only its own fully verified lines, none adjacent to another part's.
- **Node.** Tests ran on Node 24.22.2. `node:sqlite` is loaded with `createRequire` inside `openState`, so `check`, `init` and the page never load it.

## Asked of the integrator

- **Shapes in `types.js`.** The attempt row holds two fields the typedef lacks: `pushed: Sha | null` (last pushed commit) and `spec: AttemptSpec | null` (what the orders carry; null for an adopted attempt until the tick fills it). `MachineRow` holds `running`, `reported`, `ackAttempts`, `usageUpTo` and `logAcks`. Smallest change: add them to `Attempt` and `MachineRow` as optional.
- **`Placement` `drain`.** Never given (see Choices). Drop it from the union, or route wrong accounts through `place` if a person prefers one writer of drains.
- **`src/core` importing `src/work/core`.** Task 3.4 asks for one headroom used by the page and placement. `test/core.test.js` forbids `src/core` from importing outside itself, and `src/start.js` does not serve `src/work/core` to the browser. The four changes of "For the integrator" 3 are the smallest way; until they land, the page keeps its own share of room.
- **Sync's refusal of an unread machine** extends the protocol's meaning of a refusal: "nothing to follow yet", not only "your line is wrong". The machine already treats both the same: it changes nothing.
