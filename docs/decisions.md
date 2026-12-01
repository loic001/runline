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
