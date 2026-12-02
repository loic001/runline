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
