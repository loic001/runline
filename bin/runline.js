#!/usr/bin/env node
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';
import { main } from '../src/cli/index.js';
import { noticeLine, watch } from '../src/update/watch.js';

const write = (out) => (text) => new Promise((done) => out.write(text, done));
// The reader of a pipe may leave before the end.
for (const out of [process.stdout, process.stderr]) out.on('error', () => process.exit(1));

const onStop = (stop) => {
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop().then(() => process.exit(0)));
};
const args = process.argv.slice(2);
const io = { print: write(process.stdout), complain: write(process.stderr) };
const update = watch(args, { home: homedir(), say: io.complain });
let code;
if (args[0] === 'update' || args[0] === 'upgrade') {
  code = await (await import('../src/update/cli.js')).updateMain(args.slice(1), { ...io, cwd: process.cwd(), hostname: hostname() });
} else if (args[0] === 'work') {
  // `runline work` is the half that acts: loaded only when asked, never by the page.
  if (update.notice() && !args.includes('--json')) await io.complain(`${noticeLine(update.notice())}\n`);
  update.begin();
  code = await (await import('../src/work/cli.js')).workMain(args.slice(1), { ...io, cwd: process.cwd(), hostname: hostname(), update });
  // the coordinator or the machine ended to run a newer install: the same process becomes it, same pid,
  // so tmux, a while loop or systemd that watch it see nothing stop
  const into = update.signal.aborted && update.ready();
  if (into) {
    await io.complain(`restarting into runline ${into.name}\n`);
    const next = [join(into.dir, 'bin', 'runline.js'), ...args];
    if (typeof process.execve === 'function') process.execve(process.execPath, [process.execPath, ...next], process.env);
    // Node before 22.15 has no execve: the new runline runs as a child, and this process lives as long as it
    const { spawn } = await import('node:child_process');
    const child = spawn(process.execPath, next, { stdio: 'inherit', env: process.env });
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => child.kill(signal));
    code = await new Promise((done) => child.on('exit', (exit, signal) => done(exit ?? (signal ? 1 : 0))));
  }
} else {
  code = await main(args, { ...io, onStop, update });
}
if (code !== null) process.exit(code);
