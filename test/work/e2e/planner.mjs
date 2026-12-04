#!/usr/bin/env node
// The scripted planning agent: `node planner.mjs {file}`, or agent.mjs for a `kind: plan`. It reads
// the head of its instructions, keeps a copy of them in PLANNER_DIR (instructions-<n>.md, n from 1),
// and writes a prepared change of ./plans into openspec/changes/<change>/, by PLANNER:
//   good      the prepared plan, which passes every check (the default)
//   bad       a plan with a problem on several lines
//   outside   the good plan, and package.json and README.md changed beside it
//   commit    the good plan, committed by the agent itself
//   fail      nothing, and an exit code of 3
//   hang      nothing: it writes its pid in PLANNER_DIR/pid and waits to be stopped
// Asked again (its instructions hold "## Asked again"), it follows PLANNER_AGAIN, good by default.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const file = process.argv.at(-1);
const text = readFileSync(file, 'utf8');
const head = Object.fromEntries(text.split('\n\n')[0].split('\n').map((line) => line.split(/: ?(.*)/s).slice(0, 2)));
const dir = process.env.PLANNER_DIR;
if (dir) {
  mkdirSync(dir, { recursive: true });
  const n = readdirSync(dir).filter((name) => name.startsWith('instructions-')).length + 1;
  writeFileSync(join(dir, `instructions-${n}.md`), text);
}
const mode = text.includes('\n## Asked again\n') ? process.env.PLANNER_AGAIN ?? 'good' : process.env.PLANNER ?? 'good';
if (head.kind !== 'plan') throw new Error(`planner.mjs plans only, not ${head.kind}`);
if (mode === 'fail') process.exit(3);
if (mode === 'hang') {
  writeFileSync(join(dir, 'pid'), String(process.pid));
  setInterval(() => {}, 1_000);
} else {
  const folder = join('openspec/changes', head.change);
  cpSync(join(import.meta.dirname, 'plans', mode === 'bad' ? 'bad' : 'good'), folder, { recursive: true });
  if (mode === 'outside') {
    writeFileSync('package.json', '{ "name": "atlas", "scripts": { "export": "node export.js" } }\n');
    if (existsSync('README.md')) writeFileSync('README.md', `${readFileSync('README.md', 'utf8')}\nExport: npm run export\n`);
  }
  if (mode === 'commit') {
    const git = (...args) => execFileSync('git', ['-c', 'user.name=planner', '-c', 'user.email=planner@atlas.example', '-c', 'commit.gpgsign=false', ...args]);
    git('add', '-A');
    git('commit', '-q', '-m', `plan ${head.change}`);
  }
  process.exit(0);
}
