import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOSTS_FILE, aloneHosts, loadHosts, nameOf, readHosts } from '../src/hosts/config.js';

const FORGE = { name: 'forge', ssh: 'ubuntu@10.0.0.11', root: '/home/ubuntu/atlas/app', runline: '/home/ubuntu/runline/bin/runline.js' };
const MAC = { name: 'mac', local: true };

test('the example of the README is read, with its defaults', () => {
  assert.deepEqual(readHosts([MAC, FORGE], 'x'), [
    { name: 'mac', local: true },
    { ...FORGE, local: false, node: 'node', every: 15 },
  ]);
  assert.deepEqual(readHosts({ machines: [MAC] }, 'x'), [{ name: 'mac', local: true }]);
  const tuned = readHosts([MAC, { ...FORGE, node: '/home/ubuntu/.nvm/versions/node/v24.1.0/bin/node', every: 30 }], 'x')[1];
  assert.deepEqual([tuned.node, tuned.every], ['/home/ubuntu/.nvm/versions/node/v24.1.0/bin/node', 30]);
  assert.equal(readHosts([MAC, { ...FORGE, ssh: 'forge' }], 'x')[1].ssh, 'forge'); // a name of ~/.ssh/config
  assert.equal(readHosts([MAC, { ...FORGE, ssh: 'me@[fd7a:115c::1]' }], 'x')[1].ssh, 'me@[fd7a:115c::1]');
});

test('without a local machine, this one is added, named by its hostname', () => {
  assert.deepEqual(readHosts([FORGE], 'Lolos-MacBook-Pro.local').map((h) => [h.name, h.local]), [['lolos-macbook-pr', true], ['forge', false]]);
  assert.equal(readHosts([{ ...FORGE, name: 'forge' }], 'forge.example.com')[0].name, 'here');
  assert.deepEqual(aloneHosts('MAC.local'), [{ name: 'mac', local: true }]);
  assert.equal(nameOf('1234'), 'this-machine');
  assert.equal(nameOf('a very long host name with spaces'), 'a-very-long-host');
  assert.equal(nameOf('x--y'), 'x-y');
});

test('names and paths that a shell would read differently are refused', () => {
  const refused = [
    [{ ...FORGE, name: 'my forge' }, /name/],
    [{ ...FORGE, name: 'Forge' }, /name/],
    [{ ...FORGE, name: 'forge;rm' }, /name/],
    [{ ...FORGE, name: 'a--b' }, /two dashes/],
    [{ ...FORGE, name: 'a-very-long-machine-name' }, /name/],
    [{ ...FORGE, name: '' }, /name/],
    [{ ...FORGE, name: 7 }, /name/],
    [{ ...FORGE, ssh: '-oProxyCommand=touch /tmp/x' }, /ssh/],
    [{ ...FORGE, ssh: 'ubuntu@host; reboot' }, /ssh/],
    [{ ...FORGE, ssh: 'ubuntu@host name' }, /ssh/],
    [{ ...FORGE, ssh: 'ubuntu@$(id)' }, /ssh/],
    [{ ...FORGE, ssh: "ubuntu@'host'" }, /ssh/],
    [{ ...FORGE, ssh: 'u@-host' }, /ssh/],
    [{ ...FORGE, root: 'home/ubuntu/app' }, /root/],
    [{ ...FORGE, root: '/home/ubuntu/my app' }, /root/],
    [{ ...FORGE, root: '/home/ubuntu/app;reboot' }, /root/],
    [{ ...FORGE, root: '/home/`id`' }, /root/],
    [{ ...FORGE, root: '/home/$HOME' }, /root/],
    [{ ...FORGE, root: '/home/"x"' }, /root/],
    [{ ...FORGE, root: '/home/x|y' }, /root/],
    [{ ...FORGE, root: '/home/../etc' }, /root/],
    [{ ...FORGE, root: '~/app' }, /root/],
    [{ ...FORGE, runline: 'runline' }, /runline/],
    [{ ...FORGE, runline: '/x/runline.js --hosts /tmp/x' }, /runline/],
    [{ ...FORGE, node: 'node --eval x' }, /node/],
    [{ ...FORGE, node: 'nodejs' }, /node/],
    [{ ...FORGE, ssh: undefined }, /ssh/],
    [{ ...FORGE, every: 1 }, /every/],
    [{ ...FORGE, every: '15' }, /every/],
    [{ ...FORGE, password: 'x' }, /field "password"/],
    [{ ...MAC, ssh: 'ubuntu@host' }, /local machine is read here/],
    [{ ...MAC, local: 'yes' }, /local/],
    ['forge', /not an object/],
  ];
  for (const [entry, why] of refused) assert.throws(() => readHosts([MAC, entry], 'x'), why, JSON.stringify(entry));
});

test('the list as a whole: not empty, names once, one local machine at most', () => {
  assert.throws(() => readHosts([], 'x'), /no machine/);
  assert.throws(() => readHosts({}, 'x'), /list of machines/);
  assert.throws(() => readHosts([MAC, FORGE, FORGE], 'x'), /two machines are called forge/);
  assert.throws(() => readHosts([MAC, { name: 'other', local: true }], 'x'), /only one machine can be local/);
  assert.throws(() => readHosts(Array.from({ length: 33 }, (_, i) => ({ ...FORGE, name: `m${i}` })), 'x'), /32 at most/);
});

test('the file: next to the project, or given; a broken one stops runline with its reason', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'runline-hosts-'));
  assert.deepEqual(await loadHosts({ root: dir, hostname: 'box' }), { hosts: [{ name: 'box', local: true }], file: null });
  await assert.rejects(loadHosts({ root: dir, file: join(dir, 'none.json'), hostname: 'box' }), /--hosts cannot be read \(ENOENT\)/);
  writeFileSync(join(dir, HOSTS_FILE), JSON.stringify([MAC, FORGE]));
  const found = await loadHosts({ root: dir, hostname: 'box' });
  assert.deepEqual([found.file, found.hosts.map((h) => h.name)], [join(dir, HOSTS_FILE), ['mac', 'forge']]);
  writeFileSync(join(dir, 'bad.json'), '[{"name"');
  await assert.rejects(loadHosts({ root: dir, file: join(dir, 'bad.json'), hostname: 'box' }), /is not JSON/);
  writeFileSync(join(dir, 'odd.json'), JSON.stringify([{ ...FORGE, root: '/a b' }]));
  await assert.rejects(loadHosts({ root: dir, file: join(dir, 'odd.json'), hostname: 'box' }), /odd\.json: forge: root/);
});
