// Rules that hold for both files: what a secret is, that no problem carries a value,
// control characters, keys that are no keys, whole numbers, and time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFleet } from '../../src/hosts/config.js';
import { MAX_FILE, SECRET_ALONE, SECRET_SHAPES, formatProblem, looksSecret, parseYaml, readWork, toPlain } from '../../src/work/core/index.js';
import { SECRETS, fixtures, toYaml } from './fixtures.js';

const WORK = 'version: 1\nproject: atlas\nintegration: integ/main\nrun: [billing, search]\n';
const work = (rest) => readWork(`${WORK}${rest}`);
const withTests = (rest = '') => work(`tests: { full: npm test }\n${rest}`);
const command = (text) => work(`tests: { full: ${JSON.stringify(text)} }\n`);
const digest = '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08';
const commit = '2fd4e1c67a2d28fced849ee1bb76e7391b93eb12';

test('ordinary test commands are no secrets', () => {
  for (const text of [
    'TOKEN="$CI_TOKEN" npm test', 'TOKENIZERS_PARALLELISM=false pytest', 'KEYCLOAK_URL=https://sso.atlas.example npm test', 'pytest --keyspace=test', 'make test KEYBOARD=us',
    'pytest -k "not monkey=1"', `docker run img@sha256:${digest} npm test`, `git checkout ${commit} && npm test`, 'PASSWORD_MIN_LENGTH=12 SECRET_SANTA=yes npm test',
    'curl -H "Authorization: Bearer $API_TOKEN" https://ada:$PASS@api.atlas.example', 'npm_config_cache=.cache npm test', 'npm test -- --grep task-skip-basic-keys',
    `TEST_SEED=${SECRETS.__RANDOM__} npm test`, 'API_KEY=local PASSWORD=test TOKEN=abc123 npm test',
    'DATABASE_URL=postgres://postgres:postgres@localhost:5432/test npm test', 'redis-cli -u redis://default:devpass@127.0.0.1:6379 ping',
    'npm run sk-something-long-enough-name-here', 'make sk-proj-builds-the-whole-project-and-then-tests-it', 'vitest run sk-ant-colony-simulation-with-a-very-long-kebab-name-of-a-test', 'pnpm sk-abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuv',
  ]) {
    assert.deepEqual(command(text).problems, [], text);
    assert.equal(looksSecret(text, { command: true }), false, text);
  }
});

test('a known key format is a secret wherever it is, in a command too', () => {
  const j = (...parts) => parts.join('');
  const known = [
    SECRETS.__SK__, SECRETS.__GH__, SECRETS.__AWS__, SECRETS.__ANT__,
    j('sk', '-proj-', 'Ab1Cd2Ef3Gh4Ij5Kl6Mn7Op8Qr9St0Uv1Wx2Yz3Ab4Cd5'), j('sk', '-', 'Ab1Cd2Ef3Gh4Ij5Kl6Mn7Op8Qr9St0Uv1Wx2Yz3Ab4Cd5Ef6Gh'.slice(0, 48)), j('sk', '-or-v1-', '0123456789abcdef'.repeat(4)), j('rk', '_test_', 'Ab1Cd2Ef3Gh4Ij5Kl6Mn7Op8'),
    j('-----BEGIN RSA ', 'PRIVATE KEY-----'), j('github', '_pat_', '11AAAAAAA0abcdefghijkl_mnop'), j('gl', 'pat-', 'abcdefghij0123456789'), j('xox', 'b-', '123456789012-abcdefgh'),
    j('eyJ', 'hbGciOiJIUzI1NiJ9', '.eyJzdWIiOiIxMjM0NTY3ODkwIn0', '.abc'), j('Authorization: Bearer ', 'abcdef0123456789'), j('Authorization: Basic ', 'YWRhOmh1bnRlcjI='),
  ];
  for (const key of known) {
    assert.equal(looksSecret(key), true, 'alone');
    assert.equal(looksSecret(`curl ${key} x`, { command: true }), true, 'in a command');
    const inCommand = command(`deploy ${key} now`);
    assert.deepEqual(inCommand.problems.map((p) => [p.key, /shape of a secret/.test(p.message)]), [['tests.full', true]]);
    assert.ok(!JSON.stringify(inCommand).includes(key.slice(0, 12)));
    const inList = withTests(`people: [${JSON.stringify(`x ${key}`)}]\n`);
    assert.deepEqual(inList.problems.map((p) => p.key), ['people[1]']);
  }
  assert.ok(SECRET_SHAPES.length >= 12);
  // credentials in an address: a secret in a field, not in a command, where a local database has them
  assert.equal(looksSecret(SECRETS.__URL__), true);
  assert.equal(looksSecret(SECRETS.__URL__, { command: true }), false);
  assert.deepEqual(withTests(`guard: { blockHosts: ["${SECRETS.__URL__}"] }\n`).problems.map((p) => [p.key, /shape of a secret/.test(p.message)]), [['guard.blockHosts[1]', true]]);
  assert.deepEqual(command(`curl ${SECRETS.__URL__}`).problems, []);
});

test('a long random token is a secret only when it is the whole value of a field that is not a command', () => {
  const token = SECRETS.__RANDOM__;
  assert.match(token, new RegExp(SECRET_ALONE, 'u'));
  assert.deepEqual(withTests(`agents: { rules: ${token} }\n`).problems.map((p) => [p.key, /shape of a secret/.test(p.message)]), [['agents.rules', true]]);
  assert.deepEqual(withTests(`people: [${token}]\n`).problems.map((p) => p.key), ['people[1]']);
  assert.deepEqual(withTests(`agents: { rules: docs/${token}.md }\n`).problems, [], 'part of a path is not the whole value');
  assert.deepEqual(command(token).problems, [], 'a command is checked for known formats only');
  // a digest and a commit id are no secrets, anywhere
  for (const hex of [commit, digest, `sha256:${digest}`]) {
    assert.equal(looksSecret(hex), false, hex);
    assert.deepEqual(withTests(`people: ["${hex}"]\n`).problems.map((p) => p.message).filter((m) => /secret/.test(m)), [], hex);
  }
  assert.deepEqual(work(`tests: { full: npm test }\n`).problems, []);
  assert.deepEqual(readWork(`version: 1\nproject: atlas\nintegration: ${commit}\nrun: []\ntests: { full: npm test }\n`).problems, [], 'a branch named as a commit id is a name');
});

// Every scalar of every valid fixture, replaced by values that have no shape of a secret.
const MARKS = ['zqxj words here', 'Zqxj;Mark', '-zqxj', 'zqxj/../mark', 7777777, 'zqxj: mark', '', 'zqxj\u0007mark'];
function* replaced(value, path = []) {
  if (Array.isArray(value)) for (let i = 0; i < value.length; i += 1) for (const [where, inner] of replaced(value[i], [...path, i])) yield [where, value.with(i, inner)];
  else if (value !== null && typeof value === 'object') for (const [key, inner] of Object.entries(value)) for (const [where, into] of replaced(inner, [...path, key])) yield [where, { ...value, [key]: into }];
  else for (const mark of MARKS) yield [path, mark];
}

test('no problem carries a value: through every key of both files, file, line and key only', () => {
  let count = 0;
  for (const [file, read] of [['work', readWork], ['fleet', readFleet]]) {
    for (const f of fixtures(file).filter((one) => one.kind === 'ok')) {
      const start = JSON.parse(JSON.stringify(toPlain(parseYaml(f.text).root)));
      for (const [where, value] of replaced(start)) {
        const got = read(toYaml(value));
        const said = JSON.stringify(got.problems) + got.problems.map(formatProblem).join('\n');
        assert.ok(!/zqxj|7777777|Mark/i.test(said), `${file}/${f.name} at ${where.join('.')}: ${said}`);
        if (got.problems.length) count += 1;
      }
    }
  }
  assert.ok(count > 800, `${count} refusals read`);
  // values of one place said about another: a change listed twice, a wait, an owner, a machine, an account
  const said = [
    work('tests: { full: npm test }\nowners: { zqxjchange: { "1": [zqxjfolder, zqxjfolder] } }\n'),
    readWork('version: 1\nproject: atlas\nintegration: integ/main\nrun: [zqxjone, zqxjone, { change: zqxjtwo, waits: { "1": zqxjthree 2, "2": zqxjtwo 2, "3": zqxjone 1 } }, { change: zqxjfour, waits: { "1": zqxjfour 9 } }]\ntests: { full: npm test }\n'),
    readFleet('version: 1\ncoordinator: zqxjbox\naccounts: { main: zqxjkind }\nmachines: { alpha: { ssh: a, root: /srv, account: zqxjlabel, slots: 1, only: [zqxjwhen] } }\n'),
  ].map((got) => {
    assert.ok(got.problems.length >= 2, JSON.stringify(got.problems));
    return JSON.stringify(got.problems);
  }).join('');
  assert.doesNotMatch(said.replaceAll('owners.zqxjchange', ''), /zqxj/);
});

test('control characters are refused in every string of both files', () => {
  for (const char of ['\\x00', '\\x07', '\\x1b', '\\t', '\\n', '\\x7f', '\\x9b', '\\u2028', '\\u2029']) {
    for (const [got, key] of [
      [work(`tests: { full: "npm test${char}" }\n`), 'tests.full'],
      [withTests(`people: ["Ada${char}"]\n`), 'people[1]'],
      [withTests(`guard: { protect: ["a${char}b"] }\n`), 'guard.protect[1]'],
      [withTests(`owners: { billing: { "1": ["a${char}"] } }\n`), 'owners.billing.1[1]'],
      [withTests(`tests2: 1\n`.replace('tests2: 1', `numbered: { "a${char}": { folder: a, name: NN } }`)), 'numbered.(a key)'],
      [readFleet(`version: 1\nmachines: { alpha: { ssh: "a${char}", root: /srv } }\n`), 'machines.alpha.ssh'],
      [readFleet(`version: 1\naccounts: { main: "subscription${char}" }\nmachines: { alpha: { local: true } }\n`), 'accounts.main'],
    ]) {
      assert.deepEqual(got.problems.map((p) => [p.key, p.message]), [[key, 'holds a control character']], `${char} in ${key}`);
    }
  }
});

test('__proto__, constructor and prototype are refused as keys anywhere, and what is read has no prototype', () => {
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    for (const got of [
      withTests(`${key}: { polluted: true }\n`), withTests(`owners: { ${key}: { "1": [a] } }\n`), withTests(`owners: { billing: { ${key}: [a] } }\n`), withTests(`numbered: { ${key}: { folder: a, name: NN } }\n`),
      work(`tests: { full: npm test, folders: { ${key}: npm test } }\n`), work(`tests: { full: npm test, ${key}: 1 }\n`),
      readFleet(`version: 1\nmachines: { ${key}: { local: true } }\n`), readFleet(`version: 1\naccounts: { ${key}: subscription }\nmachines: { alpha: { local: true } }\n`), readFleet(`version: 1\nmachines: { alpha: { local: true, ${key}: 1 } }\n`),
    ]) {
      assert.equal(got.work ?? got.fleet ?? null, null, key);
      assert.ok(got.problems.some((p) => p.message === 'a key cannot be named __proto__, constructor or prototype'), `${key}: ${JSON.stringify(got.problems)}`);
    }
  }
  assert.equal({}.polluted, undefined);
  const { work: read } = withTests('owners: { billing: { "1": [a] } }\nnumbered: { migrations: { folder: a, name: NN } }\n');
  for (const map of [read.tests.folders, read.owners, read.owners.billing, read.numbered]) assert.equal(Object.getPrototypeOf(map), null);
  assert.equal(Object.getPrototypeOf(readFleet('version: 1\naccounts: { main: subscription }\nmachines: { alpha: { local: true } }\n').fleet.accounts), null);
});

test('a whole number is written without a decimal point', () => {
  const said = (got) => got.problems.map((p) => [p.key, p.message]);
  const whole = 'takes a whole number written without a decimal point';
  assert.deepEqual(said(readWork('version: 1.0\nproject: atlas\nintegration: integ/main\nrun: []\ntests: { full: npm test }\n')), [['version', `${whole}: version: 1`]]);
  assert.deepEqual(said(withTests('agents: { attempts: 3.0 }\n')), [['agents.attempts', `${whole}: a whole number from 1 to 10`]]);
  assert.deepEqual(said(readFleet('version: 1\naccounts: { main: subscription }\nmachines: { alpha: { local: true, account: main, slots: 4.0 } }\n')), [['machines.alpha.slots', `${whole}: a whole number of agents at once, 0 to 256`]]);
  assert.deepEqual(readFleet('version: 1\nmachines: { alpha: { ssh: a, root: /srv, limits: { load: 28.0 } } }\n').problems, [], 'a load is not a whole number');
});

test('waits: no task waits for itself or in a circle; a change listed later may be waited for', () => {
  const run = (text) => readWork(`version: 1\nproject: atlas\nintegration: integ/main\nrun:\n${text}tests: { full: npm test }\n`).problems.map((p) => [p.key, p.message.split(':')[0]]);
  assert.deepEqual(run('  - change: a\n    waits: { "1": b 1 }\n  - b\n'), []);
  assert.deepEqual(run('  - change: a\n    waits: { "2": a 1 }\n'), [], 'an earlier task of the same change: nothing new, and no harm');
  assert.deepEqual(run('  - change: a\n    waits: { "1": a 1 }\n'), [['run[1].waits.1', 'waits for itself']]);
  assert.deepEqual(run('  - change: a\n    waits: { "1": a 2 }\n'), [['run[1].waits.1', 'is in a circle of waits']], 'a task waits for the ones before it in its change');
  assert.deepEqual(run('  - change: a\n    waits: { "1": b 1 }\n  - change: b\n    waits: { "1": c 1 }\n  - change: c\n    waits: { "1": a 1 }\n'), [['run[1].waits.1', 'is in a circle of waits'], ['run[2].waits.1', 'is in a circle of waits'], ['run[3].waits.1', 'is in a circle of waits']]);
  assert.deepEqual(run('  - change: a\n    waits: { "1.10": b 1 }\n  - change: b\n    waits: { "1": a 1.9 }\n'), [], '1.9 comes before 1.10: numbers, not words');
  assert.deepEqual(run('  - change: a\n    waits: { "1": c 1 }\n  - b\n'), [['run[1].waits.1', 'waits for a change that run does not list']]);
  assert.deepEqual(run('  - change: a\n    waits: { "2": b, "x": b 1, "3": B 1 }\n  - b\n'), [['run[1].waits.x', 'is not the number of a task, as 4.2, written without zeros in front'], ['run[1].waits.2', 'takes a change and a task, as billing 2.4'], ['run[1].waits.3', 'takes a change and a task, as billing 2.4']]);
});

test('owners: ./a, a/ and a are one folder, written once in a group', () => {
  const got = withTests('owners: { billing: { "1": [./packages/db, apps/api/], "2": [packages/ui/] } }\n');
  assert.deepEqual(got.problems, []);
  assert.deepEqual(JSON.parse(JSON.stringify(got.work.owners)), { billing: { 1: ['packages/db', 'apps/api'], 2: ['packages/ui'] } });
  assert.deepEqual(withTests('owners: { billing: { "1": [a/b, ./a/b/, a/./b] } }\n').problems.map((p) => [p.key, p.message]), [['owners.billing.1[2]', 'is the same folder as owners.billing.1[1]'], ['owners.billing.1[3]', 'is the same folder as owners.billing.1[1]']]);
});

test('250 KB of a work file or of a fleet file is read, or refused, in a time that grows as the file', () => {
  const n = 5000;
  const names = Array.from({ length: n }, (_, i) => `c${i}`);
  const cases = {
    'many changes': [readWork, `${WORK.replace('[billing, search]', '')}${names.map((name) => `  - ${name}\n`).join('')}tests: { full: npm test }\nowners:\n${names.map((name) => `  ${name}: { "1": [packages/${name}] }\n`).join('')}`],
    'one change, again and again': [readWork, `version: 1\nproject: atlas\nintegration: integ/main\nrun:\n${'  - billing\n'.repeat(20_000)}tests: { full: npm test }\n`],
    'many waits, all unknown': [readWork, `version: 1\nproject: atlas\nintegration: integ/main\nrun:\n${names.map((name, i) => `  - change: ${name}\n    waits: { "1": x${i} 1 }\n`).join('')}tests: { full: npm test }\n`],
    'a long chain of waits': [readWork, `version: 1\nproject: atlas\nintegration: integ/main\nrun:\n${names.map((name, i) => `  - change: ${name}\n    waits: { "1": c${(i + 1) % n} 1 }\n`).join('')}tests: { full: npm test }\n`],
    'many folders in a group': [readWork, `${WORK}tests: { full: npm test }\nowners:\n  billing:\n    "1":\n${'      - packages/db\n'.repeat(12_000)}`],
    'many unknown keys': [readWork, `${WORK}tests: { full: npm test }\n${names.map((name) => `${name}x: 1\n`).join('').repeat(3)}`],
    'many machines': [readFleet, `version: 1\nmachines:\n${names.slice(0, 3500).map((name) => `  ${name}: { ssh: ${name}, root: /srv/atlas, account: a${name}, slots: 1 }\n`).join('')}`],
    'many accounts': [readFleet, `version: 1\naccounts:\n${names.map((name) => `  ${name}: subscripton\n`).join('').repeat(2)}machines: { alpha: { local: true, account: nobody, slots: 1 } }\n`],
    'many local machines': [readFleet, `version: 1\nmachines:\n${names.map((name) => `  ${name}: { local: true }\n`).join('').repeat(2)}`],
  };
  for (const [name, [read, text]] of Object.entries(cases)) {
    assert.ok(text.length > 100_000 && text.length <= MAX_FILE, `${name}: ${text.length}`);
    const time = (input) => {
      const start = performance.now();
      read(input);
      return performance.now() - start;
    };
    const half = text.slice(0, text.lastIndexOf('\n', text.length / 2) + 1);
    time(half);
    // the best of three: this machine may be busy with other work
    const [small, whole] = [Math.min(time(half), time(half), time(half)), Math.min(time(text), time(text), time(text))];
    assert.ok(whole < 2000, `${name}: ${Math.round(whole)} ms`);
    assert.ok(whole < Math.max(300, small * 3.2), `${name}: ${Math.round(small)} ms for half, ${Math.round(whole)} ms for all`);
  }
  const long = `${WORK}tests: { full: npm test }\n${'# x\n'.repeat(MAX_FILE / 4)}`;
  assert.deepEqual(readWork(long).problems.map((p) => [p.line, p.message]), [[1, 'the file is longer than 256 KB: it is not read']]);
  assert.deepEqual(readFleet(long).problems.map((p) => p.message), ['the file is longer than 256 KB: it is not read']);
});

test('a key is printed by one rule everywhere: a plain name of 60 characters at most, else (a key)', () => {
  const long = `packages/${'a'.repeat(80)}`;
  const change = `c${'x'.repeat(62)}`;
  const said = (got) => got.problems.map((p) => p.key);
  assert.deepEqual(said(work(`tests: { full: npm test, folders: { ${long}: "" } }\n`)), ['tests.folders.(a key)']);
  assert.deepEqual(said(withTests(`owners: { ${change}: { "1": [/abs] } }\n`)), ['owners.(a key)', 'owners.(a key).1[1]']);
  assert.deepEqual(said(withTests(`owners: { ${change}: { "x": [a] } }\n`)), ['owners.(a key)', 'owners.(a key).x']);
  assert.deepEqual(said(readWork(`version: 1\nproject: atlas\nintegration: integ/main\nrun: [{ change: ${change}, waits: { "1": nothing } }]\ntests: { full: npm test }\n`)), ['run[1].waits.1']);
  assert.deepEqual(said(withTests(`numbered: { ${'m'.repeat(20)}: { folder: /abs, name: NN } }\n`)), [`numbered.${'m'.repeat(20)}.folder`]);
  for (const got of [work(`tests: { full: npm test, folders: { ${long}: "" } }\n`), withTests(`owners: { ${change}: { "1": [/abs] } }\n`)]) assert.ok(!JSON.stringify(got.problems).includes('aaaa') && !JSON.stringify(got.problems).includes('xxxx'));
});

test('characters that are not seen, or that turn the text around, are refused in every string', () => {
  const UNSEEN = 'holds a character that is not seen, or changes the direction of the text';
  for (const char of ['\\u200b', '\\u200e', '\\u200f', '\\u202a', '\\u202e', '\\u2066', '\\u2069', '\\ufeff', '\\ud800', '\\udfff']) {
    for (const [got, key] of [
      [work(`tests: { full: "npm test ${char}x" }\n`), 'tests.full'],
      [withTests(`people: ["A${char}da"]\n`), 'people[1]'],
      [withTests(`guard: { blockHosts: ["api${char}.example"] }\n`), 'guard.blockHosts[1]'],
      [withTests(`numbered: { "a${char}b": { folder: a, name: NN } }\n`), 'numbered.(a key)'],
      [readFleet(`version: 1\nmachines: { alpha: { ssh: "a${char}b", root: /srv } }\n`), 'machines.alpha.ssh'],
      [readFleet(`version: 1\nmachines: { "al${char}pha": { local: true } }\n`), 'machines.(a key)'],
    ]) assert.deepEqual(got.problems.map((p) => [p.key, p.message]), [[key, UNSEEN]], `${char} in ${key}`);
  }
  // people take one shape, the --as of a key: a free text field of the work file, then
  assert.deepEqual(withTests('guard: { forbid: ["retry \\ud83d\\ude00 Ada"] }\n').problems, [], 'two halves that make one character are a character');
});

test('a space that is not a plain space at the edge of a value or of a key is refused, in quotes too', () => {
  const EDGE = 'begins or ends with a space that is not a plain space';
  for (const char of ['\\u00a0', '\\u2003', '\\u202f', '\\u3000']) {
    assert.deepEqual(withTests(`people: ["${char}Ada"]\n`).problems.map((p) => [p.key, p.message]), [['people[1]', EDGE]], char);
    assert.deepEqual(work(`tests: { full: "npm test${char}" }\n`).problems.map((p) => [p.key, p.message]), [['tests.full', EDGE]], char);
    assert.deepEqual(withTests(`numbered: { "${char}a": { folder: a, name: NN } }\n`).problems.map((p) => [p.key, p.message]), [['numbered.(a key)', EDGE]], char);
    assert.deepEqual(readFleet(`version: 1\ncoordinator: "alpha${char}"\nmachines: { alpha: { local: true } }\n`).problems.map((p) => [p.key, p.message]), [['coordinator', EDGE]], char);
    assert.deepEqual(withTests(`guard: { forbid: ["retry Ada${char}Lovelace"] }\n`).problems, [], 'inside words it is a character of the words');
  }
});

test('the number of a task has one spelling, so a wait cannot hide behind another one', () => {
  const run = (waits) => readWork(`version: 1\nproject: atlas\nintegration: integ/main\nrun:\n  - change: a\n    waits: ${waits}\n  - b\ntests: { full: npm test }\n`).problems.map((p) => [p.key, p.message.split(':')[0]]);
  assert.deepEqual(run('{ "1": a 1 }'), [['run[1].waits.1', 'waits for itself']]);
  for (const [waits, key] of [['{ "01": a 1 }', 'run[1].waits.01'], ['{ "1.0.00": b 1 }', 'run[1].waits.1.0.00'], ['{ "007": b 1 }', 'run[1].waits.007']]) assert.deepEqual(run(waits), [[key, 'is not the number of a task, as 4.2, written without zeros in front']], waits);
  for (const waits of ['{ "1": a 01 }', '{ "1": a 1.00 }', '{ "2": b 02.1 }']) assert.deepEqual(run(waits), [[`run[1].waits.${waits[3]}`, 'takes a change and a task, as billing 2.4']], waits);
  assert.deepEqual(run('{ "10": b 0, "0": b 100.20.3 }'), [], '0, 10, 100 and 20 are numbers as any other');
  assert.deepEqual(withTests('owners: { billing: { "02": [a] } }\n').problems.map((p) => p.key), ['owners.billing.02']);
});

test('owners: a folder has one owner in the file, and a dash never leads a part of a path', () => {
  const said = (got) => got.problems.map((p) => [p.key, p.message]);
  assert.deepEqual(said(withTests('owners: { billing: { "1": [packages/db], "2": [./packages/db/] } }\n')), [['owners.billing.2[1]', 'is the same folder as owners.billing.1[1]']]);
  assert.deepEqual(said(withTests('owners: { billing: { "1": [a] }, search: { "3": [b, a/] } }\n')), [['owners.search.3[2]', 'is the same folder as owners.billing.1[1]']]);
  assert.deepEqual(said(withTests('owners: { billing: { "1": [packages/Db, packages/db] } }\n')), [], 'X and x are two folders: some disks tell them apart');
  for (const folder of ['./-x', 'a/-b', '-a', './././-rf']) assert.deepEqual(said(withTests(`owners: { billing: { "1": ["${folder}"] } }\n`)).map(([key]) => key), ['owners.billing.1[1]'], folder);
  assert.deepEqual(said(withTests('agents: { rules: "docs/-rules.md" }\nguard: { protect: ["a/-b"] }\n')).map(([key]) => key), ['agents.rules', 'guard.protect[1]']);
  assert.deepEqual(said(withTests('owners: { billing: { "1": [a-b/c-d, x/y-] } }\n')), [], 'a dash inside a name is a dash');
});

test('slots written 0.0 is one problem, not two', () => {
  assert.deepEqual(readFleet('version: 1\nmachines: { alpha: { local: true, slots: 0.0 } }\n').problems.map((p) => p.key), ['machines.alpha.slots']);
  assert.deepEqual(readFleet('version: 1\nmachines: { alpha: { local: true, slots: 2.0 } }\n').problems.map((p) => p.key), ['machines.alpha.slots', 'machines.alpha.account']);
});
