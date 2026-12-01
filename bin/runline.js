#!/usr/bin/env node
import { main } from '../src/cli/index.js';

const write = (out) => (text) => new Promise((done) => out.write(text, done));
// The reader of a pipe may leave before the end.
for (const out of [process.stdout, process.stderr]) out.on('error', () => process.exit(1));

const onStop = (stop) => {
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop().then(() => process.exit(0)));
};
const code = await main(process.argv.slice(2), { print: write(process.stdout), complain: write(process.stderr), onStop });
if (code !== null) process.exit(code);
