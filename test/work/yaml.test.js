// The small YAML reader of the two config files. What it does not read is refused with its line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYaml, toPlain } from '../../src/work/core/index.js';

const read = (text) => {
  const got = parseYaml(text);
  assert.deepEqual(got.problems, [], text);
  return toPlain(got.root);
};
const refused = (text) => parseYaml(text).problems.map(({ line, key, message }) => `${line}: ${key === null ? '' : `${key}: `}${message}`);

const WORK = `version: 1
project: atlas
integration: integ/main

run:                            # what to build, in order
  - billing
  - change: search
    waits: { "4.2": billing 2.4 }   # search 4.2 starts after billing 2.4

people: [Ada, Linus]            # a task that names one of them waits for a person

tests:
  full: npm test
  folders:
    packages/db: npm test -w db

owners:                         # so two agents never touch the same folders
  billing:
    "2": [packages/db, apps/api/src/billing]
numbered:                       # resources numbered in order, reserved per agent
  migrations: { folder: packages/db/migrations, name: "NNNN_*.sql" }

agents:
  rules: .runline/rules.md      # given word for word to every agent
  timeLimit: 2h
  attempts: 3

guard:                          # enforced by the runner and the merge, not only said
  removeEnv: [PAYMENT_*, CLOUD_TOKEN]
  blockHosts: [api.payments.example]
  protect: [.runline/, openspec/config.yaml]
`;

test('the whole work file of the design is read as written', () => {
  assert.deepEqual(read(WORK), {
    version: 1,
    project: 'atlas',
    integration: 'integ/main',
    run: ['billing', { change: 'search', waits: { 4.2: 'billing 2.4' } }],
    people: ['Ada', 'Linus'],
    tests: { full: 'npm test', folders: { 'packages/db': 'npm test -w db' } },
    owners: { billing: { 2: ['packages/db', 'apps/api/src/billing'] } },
    numbered: { migrations: { folder: 'packages/db/migrations', name: 'NNNN_*.sql' } },
    agents: { rules: '.runline/rules.md', timeLimit: '2h', attempts: 3 },
    guard: { removeEnv: ['PAYMENT_*', 'CLOUD_TOKEN'], blockHosts: ['api.payments.example'], protect: ['.runline/', 'openspec/config.yaml'] },
  });
});

test('maps, lists and scalars, in blocks and on one line', () => {
  assert.deepEqual(read('a: 1\nb: -2.5\nc: true\nd: false\ne: null\nf: ~\ng:\nh: words with spaces\n'), { a: 1, b: -2.5, c: true, d: false, e: null, f: null, g: null, h: 'words with spaces' });
  assert.deepEqual(read('- a\n- 2\n-\n  - deep\n- - x\n  - z\n'), ['a', 2, ['deep'], ['x', 'z']]);
  assert.deepEqual(read('list:\n- a\n- b\nnext: 1\n'), { list: ['a', 'b'], next: 1 });
  assert.deepEqual(read('- name: a\n  slots: 2\n- name: b\n  only:\n    - awake\n'), [{ name: 'a', slots: 2 }, { name: 'b', only: ['awake'] }]);
  assert.deepEqual(read('a: { b: [1, 2, { c: d }], e: {}, f: [] }\n'), { a: { b: [1, 2, { c: 'd' }], e: {}, f: [] } });
  assert.deepEqual(read('[a, b]\n'), ['a', 'b']);
  assert.deepEqual(read('{ a: 1 }\n'), { a: 1 });
  assert.deepEqual(read('a:\n    b:\n        c: 1\n    d: 2\n'), { a: { b: { c: 1 }, d: 2 } });
  assert.deepEqual(read('---\na: 1\n'), { a: 1 });
  assert.deepEqual(read('\uFEFFa: 1\r\nb: 2\r\n'), { a: 1, b: 2 });
  assert.equal(read(''), null);
  assert.equal(read('# only a comment\n\n'), null);
});

test('words keep what a shell, an address or a unit needs', () => {
  assert.deepEqual(read('ssh: dev@10.0.0.11\nroot: /srv/atlas\nmemory: 16GB\ndisk: 20%\ncap: 400 USD\ntime: 2h\nurl: http://127.0.0.1:4180/x\nglob: "*.sql"\ncmd: npm test -- --only=a,b\nversion: 1.2.3\n'), {
    ssh: 'dev@10.0.0.11', root: '/srv/atlas', memory: '16GB', disk: '20%', cap: '400 USD', time: '2h', url: 'http://127.0.0.1:4180/x', glob: '*.sql', cmd: 'npm test -- --only=a,b', version: '1.2.3',
  });
  assert.deepEqual(read("a: it's here\nb: c#d\nc: e # f\n"), { a: "it's here", b: 'c#d', c: 'e' });
});

test('quoted strings stay strings, with their escapes', () => {
  assert.deepEqual(read(`a: "1"\nb: 'true'\nc: "x # y"\nd: 'it''s'\ne: "tab\\there \\"q\\" \\\\"\nf: ""\n"g h": 1\n'i: j': 2\nk: "a: b"\n`), {
    a: '1', b: 'true', c: 'x # y', d: "it's", e: 'tab\there "q" \\', f: '', 'g h': 1, 'i: j': 2, k: 'a: b',
  });
  assert.deepEqual(read('[ "a, b", \'c]\' ]\n'), ['a, b', 'c]']);
  assert.deepEqual(read('{ "4.2": billing 2.4, \'x\': "y" }\n'), { 4.2: 'billing 2.4', x: 'y' });
});

test('every node keeps its line, every key the line it is written on', () => {
  const { root } = parseYaml(WORK);
  const at = (...path) => path.reduce((node, key) => (node.kind === 'list' ? node.items[key] : node.entries.find((entry) => entry.key === key).value), root);
  const keyLine = (key, ...path) => at(...path).entries.find((entry) => entry.key === key).line;
  assert.deepEqual([keyLine('version'), keyLine('run'), keyLine('guard'), keyLine('blockHosts', 'guard'), keyLine('timeLimit', 'agents')], [1, 5, 28, 30, 25]);
  assert.deepEqual([at('run', 0).line, at('run', 1).line, keyLine('waits', 'run', 1), keyLine('4.2', 'run', 1, 'waits')], [6, 7, 8, 8]);
  assert.deepEqual([at('people').line, at('people', 1).line, at('owners', 'billing', '2', 1).line], [10, 10, 19]);
  // a map or a list written below its key is at the line of its key
  assert.deepEqual([at('run').line, at('tests').line, at('tests', 'folders').line, at('owners', 'billing').line, root.line], [5, 12, 14, 18, 1]);
  assert.deepEqual([at('agents', 'attempts').kind, at('agents', 'attempts').value, at('agents', 'timeLimit').quoted, at('numbered', 'migrations', 'name').quoted], ['scalar', 3, false, true]);
});

test('anchors, aliases, tags, multi-line scalars and a second document are refused with their line', () => {
  assert.deepEqual(refused('a: 1\nbase: &base\n  b: 2\n'), ['2: base: anchors (&name) are not read: write the value where it is used']);
  assert.deepEqual(refused('a: 1\nb: *base\n'), ['2: b: aliases (*name) are not read: write the value where it is used, or quote a word that begins with *']);
  assert.deepEqual(refused('a:\n  <<: { b: 1 }\n'), ['2: <<: merge keys (<<) are not read: write the keys where they are used']);
  assert.deepEqual(refused('a: !!str 1\n'), ['1: a: tags (!name) are not read']);
  assert.deepEqual(refused('- !secret x\n'), ['1: tags (!name) are not read']);
  assert.deepEqual(refused('a: 1\nrules: |\n  line one\n  line two\nb: 2\n'), ['2: rules: text over several lines (| or >) is not read: write it on one line, or name a file']);
  assert.deepEqual(refused('rules: >-\n  folded\n'), ['1: rules: text over several lines (| or >) is not read: write it on one line, or name a file']);
  assert.deepEqual(refused('a: one\n  two\nb: 2\n'), ['2: a value that goes on over several lines is not read: write it on one line']);
  assert.deepEqual(refused('a: "one\n  two"\n'), ['1: a: a quoted text that does not end on its line']);
  assert.deepEqual(refused('a: 1\n---\nb: 2\n'), ['2: a second document (---) is not read: one file, one document']);
  assert.deepEqual(refused('a: 1\n...\nb: 2\n'), ['2: a second document (...) is not read: one file, one document']);
  assert.deepEqual(refused('%YAML 1.2\n---\na: 1\n'), ['1: directives (%) are not read']);
  assert.deepEqual(refused('? a\n: b\n'), ['1: keys over several lines (? ) are not read', '2: this line is not `key: value`']);
});

test('tabs, odd indentation and keys written twice are refused with their line', () => {
  assert.deepEqual(refused('a:\n\tb: 1\n'), ['2: a tab: indent with spaces']);
  assert.deepEqual(refused('a: 1\tb\n'), ['1: a tab: write spaces']);
  assert.deepEqual(refused('a: 1\n  b: 2\n'), ['2: a value that goes on over several lines is not read: write it on one line']);
  assert.deepEqual(refused('a:\n    b: 1\n  c: 2\n'), ['3: indented less than the lines above it, more than their parent']);
  assert.deepEqual(refused('a: 1\nb: 2\na: 3\n'), ['3: a: written twice, first on line 1']);
  assert.deepEqual(refused('{ a: 1, a: 2 }\n'), ['1: a: written twice, first on line 1']);
  assert.deepEqual(refused('a: 1\n- b\n'), ['2: a list item among the keys of a map']);
  assert.deepEqual(refused('- a\nb: 1\n'), ['2: a key among the items of a list']);
  assert.deepEqual(refused('a: 1\njust words\n'), ['2: this line is not `key: value`']);
  assert.deepEqual(refused('a: - b\n'), ['1: a: a list begins on its own line, or is written [a, b]']);
});

test('what two readers of YAML would read differently is refused, never guessed', () => {
  for (const word of ['yes', 'No', 'on', 'OFF', 'y', 'True', 'FALSE', 'Null']) assert.deepEqual(refused(`a: ${word}\n`), ['1: a: write true or false, or quote the word'], word);
  for (const number of ['0015', '0x1F', '0o17', '1e5', '+1', '1_000', '.5', '1.', '.inf', '.NaN', '1:30']) {
    assert.deepEqual(refused(`a: ${number}\n`), ['1: a: a number written this way is not read: write it plainly, or quote it'], number);
  }
  assert.deepEqual(read('a: "0015"\nb: 0\nc: 10\nd: 0.5\ne: -3\n'), { a: '0015', b: 0, c: 10, d: 0.5, e: -3 });
  assert.deepEqual(refused('a: b: c\n'), ['1: a: a colon followed by a space inside a value: quote the value']);
  assert.deepEqual(refused('a: @home\n'), ['1: a: a value cannot begin with @: quote it']);
  assert.deepEqual(refused('a: `x`\n'), ['1: a: a value cannot begin with `: quote it']);
  assert.deepEqual(refused('a: "bad \\x escape"\n'), ['1: a: the escape \\x is not read: \\\\, \\", \\n and \\t are']);
  assert.deepEqual(refused('a: "x" y\n'), ['1: a: words after the closing quote']);
});

test('one-line lists and maps end on their line and say what is wrong inside', () => {
  assert.deepEqual(refused('a: [1, 2\nb: 3\n'), ['1: a: a list on one line that does not close: ] is missing']);
  assert.deepEqual(refused('a: { b: 1\n'), ['1: a: a map on one line that does not close: } is missing']);
  assert.deepEqual(refused('a: [1, 2] 3\n'), ['1: a: words after the closing ]']);
  assert.deepEqual(refused('a: [1,, 2]\n'), ['1: a: an empty item between two commas']);
  assert.deepEqual(refused('a: [1, 2,]\n'), ['1: a: an empty item between two commas']);
  assert.deepEqual(refused('a: { b }\n'), ['1: a: b has no value: write `b: value`']);
  assert.deepEqual(refused('a: {b:1}\n'), ['1: a: a space is missing after a colon']);
  assert.deepEqual(refused('--- a: 1\nb: 2\n'), ['1: a document begins on the line below ---, not on it']);
  assert.deepEqual(refused('a: [&x 1]\n'), ['1: a: anchors (&name) are not read: write the value where it is used']);
  assert.deepEqual(refused(`a: ${'['.repeat(40)}${']'.repeat(40)}\n`), ['1: a: nested too deep']);
});

test('every problem of a file is given, not only the first, and the rest is still read', () => {
  const got = parseYaml('a: &x 1\nb: yes\nc:\n\td: 1\ne: 5\ne: 6\nf: [1\ng: ok\n');
  assert.deepEqual(got.problems.map((p) => p.line), [1, 2, 4, 6, 7]);
  assert.equal(got.complete, false, 'lines were dropped: what is missing cannot be told');
  assert.deepEqual(got.root.entries.map((entry) => [entry.key, entry.value.kind]), [['a', 'bad'], ['b', 'bad'], ['c', 'scalar'], ['e', 'scalar'], ['f', 'bad'], ['g', 'scalar']]);
  assert.equal(parseYaml('a: &x 1\nb: 2\n').complete, true, 'a value that is not read drops no key');
  assert.throws(() => toPlain(got.root), /not read/);
});

test('a problem never carries the value', () => {
  const secret = 'sk-live-0123456789abcdefghij';
  for (const text of [`a: &${secret} 1\n`, `a: !${secret}\n`, `a: "${secret}\n`, `a: [${secret}\n`, `a: ${secret}: x\n`, `a: { ${secret} }\n`, `${secret}\n`]) {
    assert.ok(!JSON.stringify(parseYaml(text).problems).includes(secret.slice(0, 12)), text);
  }
});
