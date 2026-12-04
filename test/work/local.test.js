// `runline work local` refuses, before it starts anything, a fleet it cannot run on this machine,
// and says why in one sentence. What it runs is proven end to end in test/work/e2e.test.js (7.1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { workMain } from '../../src/work/cli.js';
import { workplace } from '../places.js';

async function local(root, fleet, ...args) {
  if (fleet !== null) {
    mkdirSync(join(root, '.runline'), { recursive: true });
    writeFileSync(join(root, '.runline/fleet.yaml'), fleet);
  }
  const out = [];
  const code = await workMain(['local', ...args], { print: (text) => out.push(text), complain: (text) => out.push(text), cwd: root, hostname: 'laptop' });
  return { code, out: out.join('') };
}

const fleet = (lines) => `version: 1\n${lines}`;
const REFUSED = [
  [null, 'no .runline/fleet.yaml here: runline work init writes one for this machine\n'],
  [fleet('machines:\n  alpha:\n    ssh: dev@10.0.0.11\n    root: /srv/atlas\n'), '.runline/fleet.yaml names no machine with local: true: runline work local runs the one that is this machine. Nothing was started.\n'],
  [fleet('accounts:\n  main: subscription\nmachines:\n  laptop:\n    local: true\n    account: main\n    slots: 2\n'), '.runline/fleet.yaml names no coordinator: write coordinator: laptop. Nothing was started.\n'],
  [fleet('coordinator: laptop\nmachines:\n  laptop:\n    local: true\n'), '.runline/fleet.yaml gives laptop no slots: write slots: 2 under it. Nothing was started.\n'],
];

test('runline work local refuses a fleet it cannot run here, says why, and starts nothing', async (t) => {
  const { folder } = workplace(t);
  for (const [i, [text, said]] of REFUSED.entries()) {
    const root = folder(`case-${i}`);
    assert.deepEqual(await local(root, text), { code: 1, out: said });
    assert.equal(existsSync(join(root, '.runline/state.db')), false, said);
  }
  const refused = await local(folder('refused'), fleet('machines: [laptop]\n'));
  assert.equal(refused.code, 1);
  assert.match(refused.out, /^\.runline\/fleet\.yaml is refused:\n  .*\nrunline work check says the same\. Nothing was started\.\n$/);
});

test('runline work local --help says what it runs and how it ends', async (t) => {
  const got = await local(workplace(t).folder('help'), null, '--help');
  assert.equal(got.code, 0);
  assert.match(got.out, /^runline work local: the coordinator and this machine in one process, with no ssh\./);
  assert.match(got.out, /Ctrl-C stops the attempts under way/);
});
