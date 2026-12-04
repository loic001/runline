#!/usr/bin/env node
// The scripted agent of the end-to-end test, run as `agents.command`: `node agent.mjs {file}`.
// It reads the head of its instructions file and does the prepared work of its task: a file in
// its owned folder (search/ when it owns none), the migration it was given a number for, its
// task ticked, one commit. A review answers `review: clean`.
//
// E2E_PLAN names a JSON file of faults, by `<change>/<task> <kind> <count>`, count from 1 per
// task and kind, as `"billing/1.1 work 1": { "tick": false }`:
//   tick: false     commit without ticking the task
//   poison: true    also write POISON in its folder: its folder's tests pass, the full suite fails
//   hang: true      commit (a review: nothing), then wait to be stopped (writes E2E_DIR/<attempt>.hang with its pid)
//   findings: []    a review: these findings instead of clean
//   red: true       also write RED in its folder: its folder's tests fail
//   lint: true      also write LINT in its folder: the named check lint fails
//   note: true      also write NOTES.md at the root, its own words: two such branches conflict
//   code: true      research: also write code.js, beside its document
// A research task (`kind: research`) writes the document its text names and ticks its task, nothing else.
// A fix removes RED, LINT and POISON from its folder, and merges the head its instructions name
// (`git merge <sha>`), keeping its own side of each conflict.
// Each run appends `<attempt> <kind>` to E2E_DIR/runs.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const file = process.argv.at(-1);
const head = Object.fromEntries(readFileSync(file, 'utf8').split('\n\n')[0].split('\n').map((line) => line.split(/: (.*)/s).slice(0, 2)));
// a plan attempt (`runline work plan`) is the scripted planner's, which ends the process
if (head.kind === 'plan') await import('./planner.mjs');
const dir = process.env.E2E_DIR;
const attempt = process.env.RUNLINE_ATTEMPT;
const key = `${head.change}/${head.task} ${head.kind}`;
const counts = join(dir, 'counts');
mkdirSync(counts, { recursive: true });
const countFile = join(counts, key.replaceAll('/', '_').replace(' ', '-'));
const count = (existsSync(countFile) ? Number(readFileSync(countFile, 'utf8')) : 0) + 1;
writeFileSync(countFile, String(count));
appendFileSync(join(dir, 'runs'), `${attempt} ${head.kind}\n`);
const plan = (JSON.parse(readFileSync(process.env.E2E_PLAN, 'utf8'))[`${key} ${count}`]) ?? {};

const hang = () => {
  writeFileSync(join(dir, `${attempt.replaceAll('/', '_')}.hang`), String(process.pid));
  setInterval(() => {}, 1_000);
};

if (head.kind === 'research') {
  // its document, named in the text, its task ticked, one commit, and nothing else; code: true also writes code
  const doc = readFileSync(file, 'utf8').match(/the document (\S+\.md)/)[1];
  mkdirSync(doc.replace(/\/[^/]+$/, ''), { recursive: true });
  writeFileSync(doc, `# ${head.change} ${head.task}\n\nAnswered by ${attempt}.\n`);
  if (plan.code) writeFileSync('code.js', 'export {};\n');
  const tasks = join('openspec/changes', head.change, 'tasks.md');
  writeFileSync(tasks, readFileSync(tasks, 'utf8').replace(`- [ ] ${head.task} `, `- [x] ${head.task} `));
  execFileSync('git', ['-c', 'user.name=agent', '-c', 'user.email=agent@atlas.example', '-c', 'commit.gpgsign=false', 'add', '-A']);
  execFileSync('git', ['-c', 'user.name=agent', '-c', 'user.email=agent@atlas.example', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', `${head.change} ${head.task}: research`]);
  process.exit(0);
} else if (head.kind === 'review' && plan.hang) hang();
else if (head.kind === 'review') {
  for (const finding of plan.findings ?? []) process.stdout.write(`finding: ${finding}\n`);
  if (!plan.findings?.length) process.stdout.write('review: clean\n');
  process.exit(0);
} else {
  const folder = (head.folders ?? '').split(', ')[0] || 'search';
  mkdirSync(folder, { recursive: true });
  const git = (...args) => execFileSync('git', ['-c', 'user.name=agent', '-c', 'user.email=agent@atlas.example', '-c', 'commit.gpgsign=false', ...args]);
  if (head.kind === 'fix') {
    for (const fault of ['RED', 'LINT', 'POISON']) rmSync(join(folder, fault), { force: true });
    const onto = readFileSync(file, 'utf8').match(/git merge ([0-9a-f]{40})/)?.[1];
    if (onto) {
      try {
        git('merge', '-q', '--no-edit', onto);
      } catch {
        const conflicted = execFileSync('git', ['diff', '--name-only', '--diff-filter=U'], { encoding: 'utf8' }).split('\n').filter(Boolean);
        git('checkout', '--ours', '--', ...conflicted);
        git('add', '-A');
        git('commit', '-q', '--no-edit');
      }
    }
  }
  writeFileSync(join(folder, `${head.change}-${head.task}.txt`), `${head.change} ${head.task} by ${attempt}\n`);
  for (const [, resource, , name] of (head.numbers ?? '').matchAll(/(\S+) (\d+) \(([^)]+)\)/g)) {
    const where = resource === 'migrations' ? 'db/migrations' : resource;
    mkdirSync(where, { recursive: true });
    writeFileSync(join(where, name.replace('*', `${head.change}-${head.task.replace('.', '-')}`)), `-- ${head.change} ${head.task}\n`);
  }
  if (plan.poison) writeFileSync(join(folder, 'POISON'), 'the full suite refuses this file\n');
  if (plan.red) writeFileSync(join(folder, 'RED'), 'the tests of the folder refuse this file\n');
  if (plan.lint) writeFileSync(join(folder, 'LINT'), 'the check lint refuses this file\n');
  if (plan.note) writeFileSync('NOTES.md', `${head.change} ${head.task} was here\n`);
  if (plan.tick !== false) {
    const tasks = join('openspec/changes', head.change, 'tasks.md');
    writeFileSync(tasks, readFileSync(tasks, 'utf8').replace(`- [ ] ${head.task} `, `- [x] ${head.task} `));
  }
  git('add', '-A');
  git('commit', '-q', '-m', `${head.change} ${head.task}`);
  if (plan.hang) hang();
  else process.exit(0);
}
