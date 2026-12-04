#!/usr/bin/env node
// A runner's command for the end-to-end test: `claude` and `codex` on the path of the world with
// two runners are shell scripts that run this file with their own name first. It records the
// argument list it was given (the instructions text as {text}) in E2E_DIR/argv, then runs the
// scripted agent on the instructions file. When E2E_DIR/limit-<name> exists, it prints that file's
// line instead, as the runner says a limit, removes the file and ends with 1.
const { appendFileSync, existsSync, readFileSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');

const file = process.env.RUNLINE_INSTRUCTIONS;
const text = readFileSync(file, 'utf8');
const [name, ...given] = process.argv.slice(2);
const args = given.map((arg) => (arg === text ? '{text}' : arg));
appendFileSync(join(process.env.E2E_DIR, 'argv'), `${JSON.stringify({ attempt: process.env.RUNLINE_ATTEMPT, argv: [name, ...args] })}\n`);
const limit = join(process.env.E2E_DIR, `limit-${name}`);
if (existsSync(limit)) {
  process.stdout.write(readFileSync(limit, 'utf8'));
  rmSync(limit);
  process.exit(1);
}
const run = spawnSync(process.execPath, [join(__dirname, 'agent.mjs'), file], { stdio: 'inherit' });
process.exit(run.status ?? 1);
