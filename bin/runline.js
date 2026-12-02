#!/usr/bin/env node
import { hostname } from 'node:os';
import { main } from '../src/cli/index.js';

const write = (out) => (text) => new Promise((done) => out.write(text, done));
// The reader of a pipe may leave before the end.
for (const out of [process.stdout, process.stderr]) out.on('error', () => process.exit(1));

const onStop = (stop) => {
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop().then(() => process.exit(0)));
};
const args = process.argv.slice(2);
const io = { print: write(process.stdout), complain: write(process.stderr) };
// `runline work` is the half that acts: loaded only when asked, never by the page.
const code = args[0] === 'work'
  ? await (await import('../src/work/cli.js')).workMain(args.slice(1), { ...io, cwd: process.cwd(), hostname: hostname() })
  : await main(args, { ...io, onStop });
if (code !== null) process.exit(code);
