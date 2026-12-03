#!/usr/bin/env node
// Two programs for the test of an agent left alive by a crashed machine process.
//   node orphan.mjs agent <pids file>    the agent: starts a child of its own, writes both pids, waits
//   node orphan.mjs machine <spec file> <folder>   the machine's process: a runner that starts the spec, then waits to be killed
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const [role, ...rest] = process.argv.slice(2);
if (role === 'agent') {
  const child = spawn('sleep', ['300'], { stdio: 'ignore' });
  writeFileSync(rest[0], `${process.pid} ${child.pid}\n`);
  setInterval(() => {}, 1_000);
} else {
  const [{ createRunner }, { clock }] = await Promise.all([import('../../../src/work/attempt.js'), import('../../../src/work/clock.js')]);
  const runner = createRunner({ clock, folder: rest[1], env: { PATH: process.env.PATH } });
  runner.start(JSON.parse(readFileSync(rest[0], 'utf8')));
  setInterval(() => {}, 1_000);
}
