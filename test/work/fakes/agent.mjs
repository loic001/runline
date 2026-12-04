#!/usr/bin/env node
// A scripted agent with the contract of `agents.command`: the instructions file as its last
// argument (or RUNLINE_INSTRUCTIONS), work committed in its folder, an exit code. What it does is
// told by FAKE_AGENT, a JSON object of these, all optional:
//   commit: true     write a file in its first owned folder and commit
//   tick: true       tick its task in openspec/changes/<change>/tasks.md in that commit
//   exit: 0          its exit code
//   sleepMs: 0       wait before acting
//   stream: []       lines printed on stdout first, as a stream-json agent would
//   stderr: []       lines printed on stderr after them, as a command prints its own errors
//   report: path     write { stdin, env, args } there: what it got
//   leave: name      after its commit, leave a file of that name in its folder, not committed
// It reads `change:`, `task:` and `folders:` from the head of the instructions file.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const plan = JSON.parse(process.env.FAKE_AGENT ?? '{}');
const file = process.env.RUNLINE_INSTRUCTIONS ?? process.argv.at(-1);
const head = Object.fromEntries(readFileSync(file, 'utf8').split('\n\n')[0].split('\n').map((line) => line.split(/: (.*)/s).slice(0, 2)));
const stdin = (() => {
  try {
    return readFileSync(0, 'utf8');
  } catch {
    return null;
  }
})();
if (plan.report) writeFileSync(plan.report, JSON.stringify({ stdin, env: process.env, args: process.argv.slice(2) }));
for (const line of plan.stream ?? []) process.stdout.write(`${typeof line === 'string' ? line : JSON.stringify(line)}\n`);
for (const line of plan.stderr ?? []) process.stderr.write(`${line}\n`);
if (plan.sleepMs) await new Promise((resolve) => setTimeout(resolve, plan.sleepMs));
if (plan.commit) {
  const folder = (head.folders ?? '').split(', ')[0] || 'work';
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `task-${head.task}.txt`), `${head.change} ${head.task}\n`);
  const tasks = join('openspec/changes', head.change ?? '', 'tasks.md');
  if (plan.tick && existsSync(tasks)) {
    const escaped = (head.task ?? '').replaceAll('.', '\\.');
    writeFileSync(tasks, readFileSync(tasks, 'utf8').replace(new RegExp(`- \\[ \\] ${escaped} `), `- [x] ${head.task} `));
  }
  execFileSync('git', ['add', '-A']);
  execFileSync('git', ['-c', 'user.name=agent', '-c', 'user.email=agent@atlas.example', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', `${head.change} ${head.task}`]);
}
if (plan.leave) writeFileSync(plan.leave, 'left behind\n');
process.exit(plan.exit ?? 0);
