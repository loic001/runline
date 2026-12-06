# Decisions

## 2026-12-01, first review

Twenty findings. All were right, and each had a failing test before its fix, but for one part: a file deleted between its listing and its opening was not reproduced, the opening is only made tolerant. What follows is what was done, and where it differs from what was proposed.

| Finding | Done | Differs |
| --- | --- | --- |
| Steps done too early | A run carries its outcome. A step is done only when the run completed and all its agents are done. Killed and failed runs say so by their name and in the agent. | The schema stays 1: the field is optional and nothing is published. Between two steps, the current one is the last that began. |
| Done kept after more work | The time of the last recorded result is kept; work after it cancels any outcome, and its needs. A transcript that does not confirm the journal takes the proof away (`no-proof`). A stop after more work is a cut. | |
| Ledger of Superpowers | Any later line opens the task again. Unknown forms are counted. | Two complete lines are believed, not one: the skill itself writes `review clean` and, after its last round, `N parked`. Its own notes (`minor (deferred)`, `Ruling`, `parked`) say nothing of the state, so they do not open a task. |
| Env files | Input and output withheld, all the forms given, and globs. From a heading that names an env file, the rest of an output is withheld. | `process.env` and the like are not files. For Write, Edit, Read, Grep, Glob, Agent and Skill only the path decides: a document that mentions `.env` stays readable. |
| Redaction | All the forms given. Values are found by a small reader instead of one pattern. | `pass: 24` is kept, it is a count of tests. `primaryKey`, `sortKey` and a few more are kept. |
| Token in an argument | The browser gets an address that works once, for 20 seconds. The cookie is another value. | Who reads it faster than the browser gets in, and the browser is then refused, which is seen. The 0600 file was not chosen: a page opened from a file comes to the server as another site, which the guard refuses, and some Linux browsers cannot read it. |
| Git filters | Emptied for each configured driver. Checked with a filter that writes, and by hand with Git LFS. | Given in the environment, because `-c` cannot carry every name. A file that only a filter changes may count as changed. Git older than 2.31 ignores this. |
| Unreadable transcript | Counted for its own attempt. A fault elsewhere is ignored. Error texts of the system keep their code only. | |
| Agents of another folder | The folder of each agent decides; the name only when no agent tells. | A run that lost agents this way has no outcome, so that the rest never looks complete. |
| False calm | Pending and failed sources reach both lists and the timeline. A source is told 50 ms after it is read. | Any failed source counts: none declares what it would have given. |
| What stopped | Third list, pale cut when it was resumed, words in the hover. | |
| Legend | The period goes to the matches, and the chip says `0 of 16`. | |
| Content of results | Sections and a note. | `interfaces` is not shown: it speaks to other agents. |
| Log titles | As proposed, in `claude/command.js`. `Open all` opens four at a time. | Files written by the shell are not guessed: the drawer says they are not recorded. |
| Third party adapter | `runline/start`. | No `--adapter`: a script of three lines does the same. |
| README | Written, its example is run by a test. | |
| Quiet | Counted apart everywhere, one colour, a hollow step. | Not amber: amber is partial and blocked. |
| Page thrown away | Moves only from the timeline, `Show in timeline`, scroll restored. | A link to an agent from the address moves the period, as before. |
| What waits | The question is the title, one need each, two lines of detail at sight. | A partial result with `missing` and no question is not a need: nobody is asked anything. It is in `Stopped, not resumed`. |
| Marks | Buttons in one tab stop, opened in the drawer, with links. | |

## 2026-12-01, second review

Fifteen findings. All were right. Each has a test that fails on the code before, the timing ones aside: there the old code was timed by hand on 20 KB. Where the fix differs from what was proposed, it is said.

| Finding | Done | Differs |
| --- | --- | --- |
| An entry that freezes the server | `adapters/lib/env.js`: the output is cut first, then looked at line by line. Timed on 120 KB of many pieces, and on 8 MB. | |
| Tasks joined by number | A tick counts for the same title only. A plan of Superpowers is known by its folder, its file and its title. | Only ticks that are not believed are counted. Counting every other title gave hundreds on a real folder with reworded tasks, and they change nothing. |
| At work under a run that ended | Killed and failed: stopped at the end of the run. Completed: stopped, `the run ended without its result`. | Completed, and the transcript ends on a result: ended, result not stated. A journal with a line not understood may hold the result: unknown. A try started again keeps its own end. |
| Lines of env files | All the forms given, colours and links of a terminal gone first. A glob counts when it can stand for a name that begins with `.env`. | Not every glob with a dot: `jq '.[0]'` and `sed 's/.*//'` cannot name one. A Grep for `.*word` is made of words. |
| Cookie sent to other ports | Everything is below a random path, the cookie too. Checked in Chrome with another server. | The page is at `/<path>/web/`, so that its imports are the ones of the folders. The opened address stays `/?token=`. |
| Redaction | All the forms given. A value on the next line only when it is quoted. | A 20 digit hexadecimal string, UUIDs and the rest of the random ones stay out, in the README: they are mostly ids of commits and objects. |
| One unreadable file | Caught by place, change and ledger. The plan keeps an open task. | When the changes of a whole place cannot be listed, every plan keeps an open task. |
| Agents by the folder they start in | `claude/work.js`: files written, `cd` and `git -C`, where commands run; then what is read; then the start. On a real folder, the ten agents that had worked there are shown, and none of them in the folder they started in. | Half of the evidence or more decides. The first reading of a home with a thousand transcripts takes about two seconds instead of one; the next ones as before. The number of agents started elsewhere is not said: they are shown where they work. |
| Not resumed | `Stopped`, `no later try found in their run`. A later agent of the same name in the run, or of the same task, is told and folded. | `same name ran later`, not `tried again`: a name does not prove it is the same work. An agent beside it is not a later one. Folded as older: 12 hours before the last activity of the board. `Before the last activity of their run` would hide a blocked agent as soon as another one works. |
| A dead run in the strip | Live runs first, also without steps. Else `Last run, ended 21:00, killed`, without a current step. | |
| Titles of commands | The most telling command, keywords never, what `$( )` runs left out. | A program whose name cannot be shown keeps its rank: what only reads beside it does not take its place. |
| Show in timeline, small screen | The drawer closes, the bar is shown and has the focus. | A filter that hides the bar is cleared, on every screen. |
| Focus, small screen | Always in on opening, back on closing. A live region says what opened on a wide page. | Also when the address opens the drawer. |
| Words out of the left edge | Before the bar only when it fits; else the side with more room, without the note, then with an ellipsis. | |
| A run filter nobody sees | A chip with its name, and `Clear the filters` whenever a filter is on. | |

## 2026-12-02, answers from the page

Loïc: "que ce soit interactif et que je puisse répondre en 2, 3 questions ou un champ ouvert, et puis apply". The first write of runline, kept narrow.

| Decision | Why |
| --- | --- |
| Choices are lines `? A \| B \| C` below the item, several lines add up, duplicates once. Without `? ` lines nothing changes: `parseNotes` gives `choices` only when there are some. | Written by hand in the same file, readable as Markdown. A `?` without a space stays text, so old files read the same. |
| Answers go to `runline.answers.md` beside `runline.needs.md`, appended, never to the needs file. | The person's file stays theirs; an agent can read the answers without a parser of ours. Ticking the item was not done: that edits a file written by hand. |
| One block per answer; the last block of an id wins; older ones stay. `choice:` or `answer:` tells which. | History for free, and a block cannot mix with another: writes are serialized and each is one `write`. |
| The id of a need is checked against the file as it is now, read again for each answer. | The board may be older than the file, or not read at all when no page streams. |
| A choice must equal a choice as shown (cleaned, redacted). | That is what the person clicked. |
| Free words: one line, trimmed, under 2000 characters, no control characters, no line or paragraph separators, no direction marks. | A line break would let words forge a block. Direction marks hide what is written. |
| `POST /api/answer` requires the cookie, an `Origin` (not optional, unlike GET), `Sec-Fetch-Site` same-origin or absent, a token of the page in `X-Runline-Token`, `application/json`, a length of 8 KB at most. | A form of another site cannot send JSON with a custom header without a preflight, which nobody answers; the token and the origin each stop it alone. |
| Tokens of pages: one per `GET /api/token`, the last 64 kept, not single use. | A page answers several times; old tabs end by being refused with `Reload it`. |
| Opened with `O_APPEND \| O_CREAT \| O_NOFOLLOW \| O_NONBLOCK`, mode 600, a regular file only. | Never written through a link to another file, never stuck on a pipe. An existing file keeps its mode: changing it would be a second write. |
| `--read-only` and `--demo` turn the route off (405 as any POST) and `/api/token` gives `null`, so the page shows no form. | The demo may run in any folder. |
| Only needs of `runline.needs.md` have a form. | An answer to a blocked agent would reach nobody: Claude does not read the file. |
| Needs carry `rank`, their place in the file, and the page sorts needs without a time by it. | Ids are hashes: without it the questions came in a random order. |
| The free option is labelled `In my words`, not `Other`. | Questions often have a choice `Autre`. |
| Esc in a field other than the search only leaves it. | Before, Esc in any field emptied the search filter. |

## 2026-12-02, review of the answers

| Finding | Done | Why, and what is left |
| --- | --- | --- |
| An old answer lands on another question: ids are the title and its rank among equal titles, so removing the first of two `Deploy?` gave its `Yes` to the second; a new `Merge to main?` looked answered. Reproduced by `test/needs.test.js`. | Fixed. Each block carries `- question: <hash>` of the title, detail and choices as shown, and of the place among needs that say exactly the same and their number. Answers are read back by that hash, not by id. `POST /api/answer` requires `question` and refuses with 409 when the need of that id now says other words. The page keeps what it sent with its question. | Blocks written before, without `question`, are counted in `skipped` and not believed: they were written today only, and one of them may be the wrong one. Reordering two items of the same title now forgets their answers: a question shown unanswered is asked again, one shown answered by mistake is acted on. |
| (rest of it) The same item, word for word, written again later, alone in the file: still answered. | Rejected. | A text file has no identity but its words: runline cannot tell a question asked again from the same question, and keeps no memory between reads. To ask again, change a word (a date in the detail is enough), as the README says. An agent reading `runline.answers.md` should match `question:` and the title, not only `id:`. |
| The form is removed whenever the stream is not live (`late`, `lost`, a reconnection): typed words, the picked radio and the focus are lost, Apply does nothing. Reproduced by `test/web/page.test.js` (`a late or lost stream keeps the form`). | Fixed. The form is shown whenever the page has a token, with the same keys, so `render` keeps its nodes. Its line says `Not connected, your answer is kept.`; a sending or a refusal is said first. | Apply is not disabled: a late stream does not mean the server is gone, and the server checks every answer again. When it cannot be reached, `Not saved: the server cannot be reached` is said and the words stay. |

## 2026-12-02, machines

Loïc: "est-ce que c'est sur mon Mac ou est-ce que non, c'est en remote ? Il faudrait avoir la performance aussi (RAM, CPU) ... voir où est-ce qu'on peut dispatcher les tâches". One page for every machine, its load, its agents, and where to send the next task.

| Decision | Why |
| --- | --- |
| Other machines are pulled over ssh by the runline of the page, `BatchMode`, a timeout of 8 s to connect and 25 s in all. Nothing listens on them. | No port, no token, no agent to install but runline itself: the access is the one ssh already gives. `BatchMode` never waits on a password prompt. |
| The command is an argument list, and `--` comes before the host. Names, hosts and paths of the config take letters, digits, dots, dashes, slashes, `@` only. | ssh joins the command for the shell of the other machine: an argument list only protects this side. A host that begins with a dash would be read as an option. |
| `--json --metrics` prints the snapshots of the adapters, not the merged state, and never reads a hosts file. | The page merges every machine itself with one `now`, and the plans need their places to count a tick once. A machine never asks a third one. |
| This machine keeps its ids; the others get `name--` in front. Plans and tasks keep theirs on every machine, and their place says the machine. | Links, logs and answers of here work as before; two machines never collide; a task ticked on forge counts once, as a task ticked in a worktree. `--` cannot be in a name, nor in a built in adapter. |
| A machine that does not answer keeps its last state, greyed, `unreachable since`, its sources in error. Asked again twice as late each time, 5 minutes at most. | Never removed silently. Its agents are not said at work: the core already says that of a source in error. |
| Thresholds: saturated above 1.5 of load per core, under 10 % of memory available, critical pressure, under 5 % of disk free; busy above 0.8, under 25 %, warn, under 10 %. | The load of the last minute is what fills now; memory available (MemAvailable, or the free percentage of macOS) is what the system can still give without swapping. The disk counts: a full disk stops agents as surely. |
| Next task: among machines that answer and are not saturated, the scarcer of processor room and memory room, both measured to saturation. | One sentence, with its numbers. A busy machine can still be chosen when it is the one with room. |
| CPU use from the processor times of Node, between two readings. | Same on macOS and Linux, no `top`. A one shot `--metrics` waits half a second for it. |
| Processes are counted from `ps -A -o args=`, and only counted. | Command lines can hold secrets; none leaves the machine. |
| The log of an agent of another machine is not read. | It would take a second ssh command per click, with more to allow on that machine. Its result, files and asked text come with the snapshot. |
| Chips and the machine filter only when there are several machines; the strip shows this machine alone without a file. | One machine is today's page with its load; a chip saying the same name everywhere says nothing. |
| A card opens the machine; its own `Only its agents` filters; `m` goes through the machines. | Opening and filtering are two gestures: one click doing both would hide agents behind a drawer. |

Not done: reading Windows memory (it gives the free memory of Node), the history across restarts, sending a task from the page (runline stays read only).

## 2026-12-02, review of the machines

| Finding | Done | Why, and what is left |
| --- | --- | --- |
| Answers of other machines are not limited in size: up to 64 MB each, any number of entries, joined, merged and diffed in full every 2 s. Reproduced by `test/hosts-ssh.test.js`: 31 machines of 2,000 agents each took 19 s to publish. | Fixed. An answer is 8 MB at most (a real one is about 1 MB for 200 agents). `readAnswer` keeps at most 1,000 entries of each kind per machine, all its snapshots together; what it drops is added to `skipped` of the snapshot's source. The merge no longer scans every attempt for each agent, every agent for each run, every task for each plan: grouped once, it was the square of the entries. | 31 machines at the cap publish in about 300 to 600 ms on this Mac, depending on its load; the test checks that the time grows as the number of machines (31 machines under 16 times 4), not as its square, since a fixed bound fails on a busy machine. A machine with more than 1,000 agents shows only the first 1,000 and says so under Sources. The 32 buffers of 8 MB can still be held at once, 256 MB at worst. |
| The next task could go to a busy machine rather than an ok one: the room counts only load and RAM, so a machine busy by its disk (under 10 % free) or by memory pressure warn won, and its reason hid it. Reproduced by `test/machines.test.js`. | Fixed. An ok machine goes before a busy one, then the most room. A busy machine chosen says why: `a has the most room, though it is busy (6 % of the disk free): ...`. | Disk and pressure still do not enter the room itself: between two busy machines, the one with more processor and memory wins. |
## 2026-12-02, projects and the time to finish

Loïc: several projects from OpenSpec, and a time to finish that is reliable and honest. "Plus tard, peut-être": run the agent in CI after each deploy on dev of the team plans. Not done here.

| Decision | Why |
| --- | --- |
| A project is a store of `openspec store list --json`, or a folder, listed in `runline.projects.json`. Without the file nothing changes. | The stores are where the plans are; the code of a store lives elsewhere, so `code` adds folders. The command is asked with arguments and a time limit; its registry file is read when it is not installed. |
| Each folder of a project gets its own adapters; one source per kind of adapter and project, `<adapter>-<project>`, ids rewritten, `project` on every entry. | The adapters, the core and the merge stay as they were: they already keep sources apart and join tasks across places. A source per project tells which project cannot be read. |
| `project`, `tickedAt`, `laneAt`, `blocked` are left out of a state when not known, instead of null. | The state of one folder stays the same, and so do its tests and `--json`. |
| The needs of the folder runline runs in stay the source `needs`. | Answers are written beside it; a project source renames ids, and a need of another folder must not be answered into this one. |
| The estimate is computed in the page from the state (`src/core/eta.js`, pure, seeded), not by the server. | The page already has the state; the project chosen and the minute change it, not the sources. A fixed seed keeps the words still between two draws. |
| A tick is found by one `git log -p -U0` over `openspec/changes`, not one `git log -S` per task. | Hundreds of tasks would be hundreds of commands every few seconds. The answer is the same: the commit that added the `[x]` line; it is read again only when a head moves. |
| A task is linked to an agent by `Task <n> of <change>` in what it was asked. | That is what the lane runners write, and the label of a lane already used it. |
| Lane files: a start needs a time of day; a block is a line under `## Blocked` or a line that says `blocked`. | The progress lines of the lanes have a date only: a duration from midnight would be a lie. |
| Waits for a person: by words of the title, and by the lane file. Never in the estimate, listed apart with why. | A person answers on their own time. Words can be wrong both ways, so what is found is shown. |
| Pools from 8 durations (change, then project), all from 3; outliers above the 95th percentile from 20; confidence by count. | As asked. The threshold of 8 for the project too keeps the order change, project, all honest when the project has few. |
| Agents at work: a sign in the last 5 minutes. Nobody: one agent, and it is said. | An estimate on zero agents is never; saying "one" keeps a number and tells the limit. |

## 2026-12-02, review of the time to finish

| Finding | Done | Why, and what is left |
| --- | --- | --- |
| A finished task that waited for a person (a title naming Loïc, a block in its lane file) still gave a duration: three days next to ten-minute tasks made the P90 of one task 72 h. Reproduced by `test/eta.test.js`. | Fixed. `durationsOf` leaves out done tasks for which `waitsFor` says something; the estimate says `N finished tasks waited for a person: their durations are left out`. | A task blocked and unblocked without the lane file keeping the line is not known to have waited. |
| A tick added again without being taken back (a lane branch, then a squash merge or a re-commit on main) took the later time. Reproduced by `test/ticks.test.js` with two branches. | Fixed. A tick already known keeps its time; only a tick taken back and given again takes the new one. | A lane branch deleted after a squash merge is not in `--branches`: then only the merge is seen, and the duration is longer. |
| A plan counted the agents on its tasks, a project and all every running agent: chats and reviewers made a project finish before its one plan; two agents on one task were two lanes. Reproduced by `test/eta.test.js`. | Fixed. Everywhere a lane is a distinct task of the scope that a running agent took. Agents on no task are left out and counted in the limits of the project and of all. | An agent working without `Task <n> of <change>` in what it was asked is not counted, even when it does a task. |
| A plan whose tasks cannot be read said `all done`. Reproduced by `test/eta.test.js`. | Fixed. It says `its tasks cannot be read`, or `done as far as can be read` when some were read and done. | |
| A folder listed in two projects (a monorepo as `code` of two stores) gave each of its agents twice, as `claude-a:` and `claude-b:`, and doubled the count at work in `All projects`. Reproduced by `test/projects.test.js`. | Fixed. A folder belongs to the first project that names it; the next ones leave it out, with a problem line `<folder> is already in <project>: left out of <other>`. A project left with no folder is dropped. | Attaching the agents of a shared folder to the project of the change their task names was not done: it needs the adapters to know the projects, and agents without a task would still need one home. The order of the file chooses. |

## 2026-12-02, machines and projects together

| Decision | Why |
| --- | --- |
| One page: the project switcher, then the machine cards. The cards show every machine whatever the project; their agents and the lists below follow the project chosen. The address keeps `p`, `only` and `machine` together. | A machine is shared by projects; hiding a card because of a project would hide its load. |
| `--json --metrics` reads `runline.projects.json` of its root. Its problems are not printed: the hub reads stdout only. | Entries of another machine then carry their project, and their `taskId` is the one of the hub, so the time to finish counts the agents of every machine. A machine without that file sends entries without a project: they show under `All projects` only, and their tasks do not join those of a project. |
| The demo shows two projects, `harbour` and `ferry`, and forge tells the project of what it sends. | The page with both features can be seen and tested without a setup. |

## 2026-12-02, the two work files

Asked for: a framework with very clean config files. Group 1 of the change `runline-work`: `.runline/work.yaml` and `.runline/fleet.yaml`, their readers, `runline work check` and `init`, their schemas. Nothing is started by any of it. The shape of both files is decision 9 of `openspec/changes/runline-work/design.md`; what follows is what that plan did not say.

| Decision | Why |
| --- | --- |
| `runline work` is routed by `bin/runline.js` before the options of the board are read, and its code is loaded only then. `src/server` and `src/web` may import `src/work/core` only: `test/work/boundary.test.js` reads their imports, also `import()`, `require` and the `src` of a page. | The page stays a witness. `src/hosts` is not held by that rule: it reads `fleet.yaml` with the YAML reader of the core, which is pure. |
| The YAML reader refuses also what two readers of YAML read differently: `yes`, `no`, `on`, `off`, `True`, and numbers written `0015`, `0x1F`, `1e5`, `1_000`, `.5`, `1:30`. A key written twice is refused. | "Refused, never guessed". A migration number `0015` read as 15, or as 13 in octal, is the kind of surprise these files must not have. Quoted, they are words. |
| A first `---` is read; a second one, `...` and directives are not. A list may sit at the indentation of its key. | Both are what formatters write. |
| A value that the YAML reader refused takes its place in the tree as not read, and the rest of the file is still read. When whole lines were left out (a tab, a line that is no key), nothing is said missing or empty. | Every problem at once, without a second wave of false ones caused by the first. |
| A map or a list written below its key carries the line of the key. | That is where a person looks; "takes a map, not a list" on the line below was one line off. |
| A problem is `{ file, line, key, message, nearest? }`, the key as a path (`guard.blockHost`, `machines.alpha.limits.freeMemory`, `run[2].waits.4.2`, items counted from 1). A problem of the YAML itself carries the last key only. | The path tells the place without opening the file. The YAML reader does not know paths, and its line is enough. |
| No problem ever carries a value. A key is printed unless it has the shape of a secret, then `(a key)`. | The value may be the secret, also when it is refused for another reason. |
| The shapes of a secret are a list of patterns in `src/work/core/secret.js`, the same list in both schemas: known key formats, a private key, a password in an address, `NAME=value` where the name says secret, token, password or key and the value is not a `$NAME`, 32 hexadecimal characters, 40 random characters with digits and both cases. | Patterns, so that a schema can say them and an editor underlines what the reader refuses. `src/redact.js` was not reused: it finds a secret by what comes before it in a text, which a schema cannot say. A commit id of 40 characters is refused as a secret: a branch is named, not a commit. |
| An unknown version is refused alone, and nothing more of the file is judged. `version` must be the first key. | Another version may have other keys. Decision 9 says "`version: 1` first". |
| The nearest known key: one letter away for a word under four letters, two from four letters, a third of a long word. Nothing near: the known keys are listed. | `gaurd` is two letters from `guard`; `run` must not be proposed for any three letters. |
| Units: a time is `m` or `h`; a memory `MB` or `GB`; a disk a share in `%`, 1 to 99; a cap in `USD` only. Whole numbers. | Narrow on purpose: widening later breaks no file, narrowing would. Usage is counted in USD by what Claude Code prints; another currency would need a rate. A memory floor is an amount (decision 6), a disk floor a share (the thresholds of the page). `slots`, `attempts` and `load` are counts and have no unit. |
| Defaults of `work.yaml`: `agents.timeLimit` 2h, `agents.attempts` 3, `guard.protect` `.runline/`, everything else empty. A section written empty is not a default and is not told as one. | 2h is the example of decision 9, 3 the "three failed attempts" of the spec. `.runline/` protected by default so that an agent cannot change the rules it is given: the plan asks for safe defaults and names none. To be confirmed when the merge enforces it. |
| `run: []` is read. `waits` is one task for one task (`"4.2": billing 2.4`); a change is listed once; `waits` and `owners` name changes that `run` lists. Whether a change exists in `openspec/changes` is not checked. | The queue reads the changes on the integration branch (group 2), not in the folder `check` runs in. |
| `fleet.yaml`: only `version` and `machines` are required. Without `coordinator` or `accounts` the machines are shown and nothing is placed. `slots` needs `account`; `slots: 0` is read and gives no work. `monthlyCap` goes with `api-key` only. `only` takes `on-power` and `awake`. An account is a label of lower case letters, so a login written there is refused. | A fleet file can replace `runline.hosts.json` for someone who only looks. |
| A machine takes `runline` and `node` besides the keys of decision 9, as in the old file and as safe. Without `runline`, the machine is asked with its own `runline` command (`src/hosts/ssh.js`). `every` is not a key: every machine is read every 15 seconds. | The example of decision 9 has no path to runline, and the page cannot ask a machine without one. Reported as a point the plan left open. `every` would need a unit and nobody asked for it; `init` says when an old file had another value. |
| `loadHosts` reads `.runline/fleet.yaml` of the folder first; refused, it stops runline with every problem and the old file beside it is not read instead. `--hosts <file>` still takes the old JSON only. The page gets the same list as before; the fleet as read comes beside it (`fleet`), the old file is flagged (`old`). | A wrong fleet must not silently become another fleet. The board is unchanged: same hosts, same command over ssh when `runline` is written. |
| The old format is said on the terminal when the board starts, and by `runline work check`. | The page is not touched in this group (other work is in `src/web`); it will say it with the rest of what it shows of the work (group 6). |
| `check` prints what was read on the standard output and the problems on the error output, and ends with 0 only when both files are valid, 1 otherwise, 2 for a command it does not understand. A file that is not there is a problem. | A script can tell. |
| `init` writes `integration: integ/main`, and an empty `tests.full` when it finds no test script; it says both. It does not ask git for a branch. An old machines file that cannot be read is not converted and `fleet.yaml` is not written. Files are created with `wx`: never over a file, never through a link. | It writes what it found and says what is left; it does not guess a branch or a command. Machines a person listed are not replaced by a guess. |
| The schemas are files written once from the shapes of the readers, then kept equal by tests: every fixture, every valid fixture changed in one place (about 2,800 changes), and the patterns compared one by one. The checker of the tests (`test/work/json-schema.js`) refuses any keyword it does not know. | No build step. A checker that passed what it does not understand would prove nothing. Checked once by hand against the `jsonschema` package of Python on the 64 fixtures a schema can be given: same verdicts. |
| Fixtures say what they expect on the line itself, `#! key \| words`, and are of four kinds: `ok-`, `no-`, `only-`, `yaml-`. | The line cannot drift from the file. |

Not done, and why:

- The reader and the schema do not say the same of everything. A JSON Schema cannot say a rule between two places of a file, nor the order of its keys: `version` first, a change listed once, `waits`, `owners`, `coordinator` and `account` naming something the file lists, one local machine at most. Those are refused by the reader alone. The fixtures `only-*` hold one each, and the test fails if the reader refuses alone for any other reason. YAML that the small reader refuses (`yaml-*`) cannot be given to a schema at all. Task 1.4c is left open for that.
- `runline work check` does not list the items that would be queued, nor which machine would take which: the queue and the placement are groups 2 and 3. It prints the changes in order and the machines with slots. Task 1.4b is left open for that.
- The page does not say that `runline.hosts.json` is the old format; the terminal does.
- `package.json` does not list `schemas/` in `files`: `test/cli.test.js` holds that list to `bin` and `src`. To change with the publishing (group 8).
- `runline work` does not ask for Node 24 yet: nothing here needs it.
- The README and two older tests still name a real machine and project. They were there before; the release check is task 8.1.

## 2026-12-02, review of the two work files

An independent review reproduced each of these. Each has a test that was seen failing on the code before, but the two said otherwise. Where a line of the section above says the contrary, this one holds.

| Finding | Done | Why, and what is left |
| --- | --- | --- |
| `init` wrote files that `check` refused: a project `yes`, a change `0015` or `42`, a workspace `@scope/pkg`, a host `10`. | Fixed. Every word and key init writes goes through `yamlWord`: written plainly only when the reader reads it back as the same word, in the place of a value and, for a key, of a key; else in double quotes. `test/work/init.test.js`: "whatever the names found, what init writes is read back with the same values, and passes check". | A key is quoted also when it would only be misread as a value (`yes:`): other readers of YAML take it for `true`. |
| Ordinary test commands were refused as secrets (`TOKEN="$CI_TOKEN" npm test`, `--keyspace=test`, a digest after `sha256:`). | Fixed. A secret is a known key format anywhere (provider prefixes, a signed token in three parts, a private key, credentials in an address or an `Authorization:` header), or a long random token that is the whole value of a field that is not a command. Commands are checked for known formats only. `NAME=value` by the name, and hexadecimal strings, are no longer shapes: a commit id and a digest are read. `test/work/rules.test.js`. | Best effort, and `docs/work.md` says what it does not catch: a password given by its place (`-u user:pass`, `--password x`, `PASSWORD=x cmd`), an unknown format in a command. The prefixes were tightened to the lengths the providers use, so that `npm_config_cache` is a name. The reader and both schemas hold the same two lists. |
| A problem could carry a value: `{ npm test; }` printed the command as a key without a value. | Fixed. No message holds a value or a part of a line; an escape, a first character, a change listed twice are said without quoting them. A key is named only when it is a plain name of 60 characters at most, else `(a key)`. A change or a folder named by another place is said by its place (`item 1 of run`), not by its name. Tests feed values with no shape of a secret through every refusal: `yaml.test.js` "no problem carries a value, nor any part of a line", `rules.test.js` "no problem carries a value: through every key of both files". | Names of machines and accounts are still said (`did you mean alpha?`): they are keys of the file. The nearest change is no longer proposed for `waits` and `owners`: it is a value. |
| Time grew as the square of the file: 25,000 keys took 1.3 s, 5,000 unknown waits 10 s. | Fixed. A file is read up to 256 KB (by `readCapped` before it is in memory, and again by the reader), a line up to 1024 characters, a value up to 512 and a key a person names up to 128, each before any pattern runs. Keys are looked up in a map, changes in a map, circles of waits found in one pass. `yaml.test.js` and `rules.test.js` read 250 KB of fifteen and nine shapes, each in at most 3.2 times the time of its half (four times would be the square). | The schemas carry the same lengths. More than 32 machines are counted and not looked at. |
| The boundary test read one level of imports with one pattern. | Fixed. `test/work/imports.js` sets comments, strings and patterns apart, then follows every import from every file of `src/server` and `src/web`, through any folder, to its end. A road that reaches `src/work` outside its core fails with the road. A dynamic import or a `require` whose specifier is not a plain word, and `createRequire`, are faults anywhere on a road. `src/work/core` may import nothing but itself, nothing dynamic, and uses no `process`, `fetch`, `eval`. Proved on a planted tree with 23 ways to cheat, each in four kinds of file. | It is a scanner, not a parser of JavaScript: what it cannot read as a plain word is a fault, never a pass. The real road it follows today: `src/server/board.js > src/hosts/join.js > src/hosts/config.js > src/work/core`. |
| Terminal escapes in a value reached the terminal. | Fixed. C0, DEL, C1, U+2028 and U+2029 are refused in every string and key of both files, tab and line feed included; a raw one refuses its line, and a line break that is not a line feed refuses the file. `report.js` and `formatProblem` clean what they print all the same. | |
| `__proto__`, `constructor`, `prototype` as keys. | Refused with their line, wherever they are. Every map that is read has no prototype. | Tests compare through JSON for that reason. |
| `--hosts other.json` said `runline.hosts.json`, and proposed `init`. | Fixed: the file given is named, and init, which converts another file, is not proposed. | |
| `init`: a link named `.runline`, a `--root` that is not there, `.runline` as a file, `{"machines":5}`. | Each is refused with a sentence, and nothing is written or created. | |
| YAML let through what readers read differently. | Refused now: `? key`, a key that begins with a mark, a bracket or a brace in unquoted words of a one-line list or map, a second `---` even before any key, `0b101`, `1:30:00`, `2026-12-02`, `[a,]`. Read now: `\xNN` and `\uNNNN` in double quotes, a quoted `'<<'` as a key. A whole number written `3.0` is refused where a whole number goes (`version`, `attempts`, `slots`). | A schema sees `3.0` as `3`: that refusal is the reader's alone, and is named with the rules between two places. |

Decided with the review:

| Decision | Why |
| --- | --- |
| A refused or empty `fleet.yaml` does not stop the page. `loadHosts` gives this machine alone with `problems`, words for the terminal; the old file beside it is never read in its place. | The page is a witness and must come up; a wrong fleet must still never become another fleet silently. This replaces "a refused fleet stops runline" of the section above. |
| `slots: 0` needs no account. A coordinator is a machine of the file, with or without slots. | A machine that only holds the queue runs no agent. |
| No leading dash in a folder, a file, a glob, the name of numbered files or a branch. `integration` is a name git takes: not `HEAD`, no `..` or `//`, no part that begins with a dot or a dash or ends in `.lock`, no `/` or dot at the end. | These end in commands of git and of the shell: a leading dash is read as an option. |
| `waits`: a task may wait for a task of a change listed later. It may not wait for itself, nor in a circle. A task is taken to come after the tasks before it in its change, by number (`1.9` before `1.10`). | Two changes may wait for each other on different tasks without a deadlock, so the circle is looked for among tasks, not changes. The order inside a change is the queue's rule today (group 2); if independent groups loosen it, this check refuses a little too much and is to loosen with it. |
| `owners`: `./a`, `a/` and `a` are one folder, kept as `a`; the same folder twice in a group is refused. | Two ways to write a folder would be two owners. |
| `guard.protect: []` is read, and `check` says that `.runline/` is then not protected. It says so of any list that leaves `.runline/` out. | The person may want it; they are told what it means. |
| `fleet.yaml` holds addresses: init writes that in its first line; `check` prints a note, not an error, when git tracks the file in a repository with a remote. It asks git two things (`ls-files --error-unmatch`, `remote`) with the reader of `src/adapters/lib/run.js`: no lock, no hook, no fsmonitor. | "check starts nothing" is about work. Parsing the index of git by hand would be wrong on its newer formats. Without git, or outside a repository, no note. |
| Machines named as this machine and `here`: refused with words, in both files. | Before, this machine took the name `here` twice over. |
| The fake keys of the fixtures are put together at test time (`test/work/fixtures.js`, `__SK__` and the like in the files). | A scanner of secrets stops on them. One is left, in a refused example of `docs/work.md`, sixteen zeros after `sk-live-`: an example must be read as it is written. An older test, `test/hosts-ssh.test.js`, still holds a fake `ghp_` token; it was there before. |

## 2026-12-02, second review of the two work files

An independent recheck confirmed eight of the ten fixes and found what follows. Each has a test seen failing first; the pipes were seen as a suite that never ended.

| Finding | Done | Why, and what is left |
| --- | --- | --- |
| The boundary test could be got through (eval, `Function`, `module.require`, a worker, a link, a file the scanner misread). | Its header now says what it is for: to stop a coupling made by accident in an honest change, not code written to get through. The cheap ways are closed all the same. In `src/server` and `src/web`: `eval`, `Function` with or without `new`, any `require` that is not `require('a plain word')`, `getBuiltinModule`, `new Worker`, `createRequire` are faults. `.jsx` files and files with no ending are read. A specifier that begins with `#`, or that is an address (`data:`, `http:`), is a fault. Conditional exports are followed to every target. A link anywhere in `src` is a fault. A quote, a template, a comment or a pattern that does not end where it must, or brackets that do not pair up, fail the file, on the page and on every road from it. The core: `Function` and `eval` in any form. | Not seen, and not looked for: a clock or a timer that starts something later, `x.constructor.constructor('...')`, an import map in a page, WebAssembly, `import.meta.resolve`, a name put together letter by letter. The scanner still decides between a pattern and a division by what stands before the slash; when it is wrong, a quote or a bracket ends up unpaired and the file fails. |
| `init` wrote a key twice for overlapping workspaces, a folder named `constructor`, a line over 1024 characters. | A workspace is written once however it is listed (`packages/*`, `packages/a`, `./packages/a/`). Each change, workspace, project name and machine is first written alone and read back by the reader; what it refuses is left out with a note that counts them and names the plain ones. | An old machines file whose every machine is refused is not converted. |
| A named pipe as one of the files made the board and `check` wait for ever. | `readCapped` looks at the file first (a regular file, or a link to one), opens it without waiting, looks again once open, reads up to its bound, and refuses bytes that are not UTF-8. Every config file goes through it: `fleet.yaml`, `work.yaml`, `runline.hosts.json`, and the `package.json` that init reads. Whether the old machines file or a `tasks.md` is there is asked of its name, never by opening it. | A link to a regular file is still read, as before. |
| Keys written without quotes were read as words where a standard reader types them otherwise. | Refused unless quoted, with the sentence of values where there is one: `on`, `012`, `2026-01-01`; and `2`, `1.10`, `null`, `true` with one of their own. So `"2":` and `"4.2":` are quoted in `owners` and `waits`, as decision 9 writes them. init already quoted them. | |
| Ordinary commands were still refused: a database address with its password, any word beginning `sk-`. | In a command, credentials in an address are read. The `sk-` family is matched by the real shapes of the keys: `sk_live_` and its kin with 24 letters and digits, `sk-ant-`, `sk-proj-`, `sk-or-v1-`, and `sk-` with 48, each with digits and capitals where the real keys have them. | Reader and schemas hold three lists now: known formats (everywhere), an address with credentials and a random token alone (fields that are no command). `docs/work.md` lists what is not known: an AWS secret key, an Azure AccountKey, SendGrid, Twilio, Shopify, DigitalOcean, a Slack webhook, `PASSWORD=x`, `curl -u`. |
| Long keys, and keys of the shape of a secret, were printed through `tests.folders` and `owners`. | Every key a person chooses enters the key of a problem through `named`, the one rule: a plain name of 60 characters at most, else `(a key)`. | |
| Characters that are not seen. | Zero width (U+200B to U+200F), direction marks (U+202A to U+202E, U+2066 to U+2069), a byte order mark inside the file and half of a surrogate pair are refused in every string and key; written raw, they refuse their line, a comment included. `printable` strips them from whatever is printed. | A byte order mark first in the file is no part of it, as before. |
| A space that is not the plain one was trimmed at the edges. | Only the plain space is trimmed. Another one at the edge of a key or of a value is refused, in quotes too. | Inside a name it is a character of the name. |
| `04.2` and `4.2` were two tasks, so a wait for itself could hide. | A number has one spelling: no zero in front, in `waits`, in what a wait names and in the groups of `owners`. | |
| Owners. | No part of a path begins with a dash, so the check holds after `./` is taken away. A folder has one owner in the file: the same folder in two groups, or under two changes, is refused, naming the first place. | `Db` and `db` are two folders: some disks tell them apart, and runline does not ask the disk. A folder and a folder inside it may still have two owners; that is the queue's to judge (group 2). |
| Messages. | Paths printed by `loadHosts` and by init are cleaned of control characters. init on a folder it cannot write, and with a package name that is no word, says a sentence. `slots: 0.0` is one problem. A file that is not UTF-8 is refused. | |

The time tests take the best of three readings and compare nothing under 300 ms: on a machine busy with other work, 61 ms where 60 were allowed, then 184 where 150 were, failed for no fault of the code. The square of 250 KB is seconds, and is still caught.

## 2026-12-04, pstack is the default method

| Choice | Done | Why |
| --- | --- | --- |
| pstack read as plans | `todo.md` and `.audit/*.todo.md`: one plan per file, a step done when ticked or settled with `skip:`. The decision log is not read. | The skill writes exactly these two forms. A skipped step is a decision, not unfinished work. |
| `--plans pstack\|superpowers\|all`, `pstack` by default | Only the chosen method is read. OpenSpec, git, Claude Code and needs always are. | Loïc's rule: pstack by default, Superpowers on request. A machine asked over ssh reads the default, as `--plans` is not sent to it. |

## 2026-12-04, a source not read is said, and big folders are read in time

Seen on a real fleet (atlas: 2,400 commits, 118 branches, 115 worktrees; 9.4 GB of Claude Code logs on a Mac).

| Choice | Done | Why |
| --- | --- | --- |
| A first read has six times as long | `readSource` gives 20 s, 2 minutes when the source has no good snapshot yet. `--read-timeout` sets the 20 s. | The Claude Code logs took 25.8 s cold and 0.6 s after; at 20 s the first read never ended, so its caches never filled. |
| The OpenSpec adapter keeps what does not change | A lane file is parsed again only when its size or time changes, the same text once per read, a task title cleaned once. The names of changes in a lane are counted in one pass over its words. | 7,134 lane files (100 MB, 430 distinct) were read and parsed every 3 seconds: 11 s a read. Now 2.1 s after the first. The history of ticks was 0.2 s: caching it would not have helped. |
| A source not read is never a zero | The project switcher says `N sources not read`; a project with such a source is never `all done`; a project of several folders with one not read says so in `error`. | atlas showed `0 open` with about 90 open tasks. |
| A machine without inbound ssh shows | status.json carries each machine's load as its sync told it; the page uses it for a machine ssh does not reach. | A laptop with Remote Login off syncs out to the coordinator: its load was already there. Its agents still travel only over ssh. |

## 2026-12-06, runline is the process of its agents

| Choice | Done | Why |
| --- | --- | --- |
| Every agent of `runline work` is told to start no process of its own | A paragraph in every instructions file (work, fix, review, plan), before the rules of the project: work directly, no workflow or planning skill (pstack, Superpowers) unless the rules ask, no todo or plan file, no subagent, no worktree. | Loïc found work through OpenSpec and pstack far slower than a direct prompt. Runline already plans, splits, reviews, fixes, tests and merges; pstack's feature playbook adds a design sketch, a checklist, a mandatory subagent in its own worktree and a review to every task. Said by runline, it holds on every machine and for everyone who runs runline, whatever plugins a machine has. |
| `--plans` keeps pstack as the default | Unchanged. | It chooses which plan files the page reads, for the sessions a person runs by hand. |


## 2026-12-06, runline follows main

| Choice | Done | Why |
| --- | --- | --- |
| A version is a commit of `main`, not a tag | The check is `git ls-remote <source> refs/heads/main`, every 5 minutes for what runs long; an install is named by the commit's first 12 digits and holds `REVISION`. | Loïc: the projects that use runline kept an old copy, and every fix needed a hand on every machine. |
| What runs long follows by itself | From an install under `~/.runline`, the coordinator installs a new head and becomes it with `process.execve` (same pid, so tmux, a loop or systemd see nothing stop); a machine first reports itself away and waits until it runs no attempt. The page and `work local` install and say to restart. | A restart that loses an attempt, or a page whose address changes under the person, is worse than waiting. A clone someone works in never updates itself. |
| The repository is public | Its history was rewritten first: a machine's address, project and machine names became examples, the author address a GitHub noreply one; the git-ai notes were removed from it and git-ai excludes it. No secret was ever in it. | Machines read `main` without credentials, and others can install runline. |
| `main` must stay green | `--version` proves an install before it switches; `runline update --to <commit>` and `RUNLINE_UPDATE_CHECK=off` are the way back. | A push to `main` reaches the fleet within minutes. |
