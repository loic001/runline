// The small YAML reader of the two config files. What it does not read is refused with its line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_FILE, parseYaml, toPlain } from '../../src/work/core/index.js';

const read = (text) => {
  const got = parseYaml(text);
  assert.deepEqual(got.problems, [], text);
  return JSON.parse(JSON.stringify(toPlain(got.root)));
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
  assert.deepEqual(refused('a: @home\n'), ['1: a: a value cannot begin with this character: quote it']);
  assert.deepEqual(refused('a: `x`\n'), ['1: a: a value cannot begin with this character: quote it']);
  assert.deepEqual(refused('a: "bad \\q escape"\n'), ['1: a: an escape that is not read: \\\\, \\", \\n, \\t, \\xNN and \\uNNNN are']);
  assert.deepEqual(refused('a: "x" y\n'), ['1: a: words after the closing quote']);
});

test('one-line lists and maps end on their line and say what is wrong inside', () => {
  assert.deepEqual(refused('a: [1, 2\nb: 3\n'), ['1: a: a list on one line that does not close: ] is missing']);
  assert.deepEqual(refused('a: { b: 1\n'), ['1: a: a map on one line that does not close: } is missing']);
  assert.deepEqual(refused('a: [1, 2] 3\n'), ['1: a: words after the closing ]']);
  assert.deepEqual(refused('a: [1,, 2]\n'), ['1: a: an empty item between two commas']);
  assert.deepEqual(refused('a: [1, 2,]\n'), ['1: a: an empty item between two commas']);
  assert.deepEqual(refused('a: { b }\n'), ['1: a: a key without a value: write `key: value`']);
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

test('no problem carries a value, nor any part of a line: file, line and key only', () => {
  // values that have no shape of a secret, through every way a line can be refused
  const lines = (v) => [
    `a: &${v} 1`, `a: *${v}`, `a: !${v} x`, `a: !!${v}`, `a: "${v}`, `a: '${v}`, `a: "x" ${v}`, `a: "\\q${v}"`, `a: [${v}`, `a: [1, ${v}] ${v}`, `a: [${v},, 2]`, `a: [x ${v}[y]]`,
    `a: { ${v} }`, `a: { ${v} words; }`, `a: { ${v}:1 }`, `a: { b: 1 ${v}: 2 }`, `a: { b: ${v}`, `a: { "${v}" 1 }`, `a: ${v}: b`, `a: @${v}`, `a: \`${v}\``, `a: %${v}`, `a: |${v}`, `a: - ${v}`,
    `a: one\n  ${v}`, `${v} words`, `- a\n${v} words`, `a:\n    b: 1\n  ${v}: 2`, `\ta: ${v}`, `a: ${v}\tb`, `a: 1\n---\n${v}: 2`, `--- ${v}`, `? ${v}`, `a: ${v}\x1b[2J`, `a: ${v}\x85b`, `a: ${v}\rb`,
    `a: ${'x'.repeat(1100)}${v}`, `{ ${v} }`, `[${v}`, `a: 1\n  ${v}: 2`, `a: yes # ${v}`, `a: 0x1F # ${v}`, `a: 2026-12-02 ${v}`.replace(` ${v}`, 'T10:00:00Z'), `%${v}`, `a: ${'['.repeat(40)}${v}`,
  ];
  let count = 0;
  for (const value of ['zqxjvalue', 'npm test', 'hunter2', 'Ada Lovelace', '/srv/zqxj']) {
    for (const text of lines(value)) {
      const got = parseYaml(`${text}\n`);
      assert.ok(got.problems.length, `refused: ${JSON.stringify(text)}`);
      const said = JSON.stringify(got.problems);
      for (const part of [value, ...value.split(/[ /]/).filter((word) => word.length > 2)]) assert.ok(!said.includes(part), `${JSON.stringify(text)} says ${said}`);
      count += 1;
    }
  }
  assert.ok(count > 200);
  // a key is named only when it is a plain name
  assert.deepEqual(refused('{ a b: 1, a b: 2 }\n'), ['1: written twice, first on line 1']);
  assert.deepEqual(refused('a-b.c: 1\na-b.c: 2\n'), ['2: a-b.c: written twice, first on line 1']);
});

test('line breaks that are not line feeds refuse the file; other control characters, their line', () => {
  for (const [name, char] of [['a lone carriage return', '\r'], ['U+0085', '\x85'], ['U+2028', '\u2028'], ['U+2029', '\u2029']]) {
    const got = parseYaml(`a: 1\nb: x${char}c: 2\nd: 3\n`);
    assert.deepEqual([got.root, got.complete, got.problems.length, got.problems[0].line], [null, false, 1, 2], name);
    assert.match(got.problems[0].message, /^a line break that is not a line feed .*: the file is not read$/, name);
  }
  assert.deepEqual(read('a: 1\r\nb: 2\r\n'), { a: 1, b: 2 });
  for (const char of ['\x00', '\x07', '\x1b', '\x7f', '\x9b', '\x0c']) {
    const got = parseYaml(`a: 1\nb: "x${char}y"\nc: 3\n`);
    assert.deepEqual(got.problems.map((p) => [p.line, p.message]), [[2, 'a control character: the line is not read']], JSON.stringify(char));
    assert.equal(got.complete, false);
  }
});

test('__proto__, constructor and prototype are no keys, and a map has no prototype', () => {
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    assert.deepEqual(refused(`a: 1\n${key}: { polluted: true }\n`), ['2: a key cannot be named __proto__, constructor or prototype'], key);
    assert.deepEqual(refused(`a: { "${key}": 1 }\n`), ['1: a: a key cannot be named __proto__, constructor or prototype'], key);
    assert.deepEqual(refused(`a:\n  - '${key}': 1\n`), ['2: a key cannot be named __proto__, constructor or prototype'], key);
  }
  const plain = toPlain(parseYaml('a: { b: 1 }\ntoString: 2\n').root);
  assert.deepEqual([Object.getPrototypeOf(plain), Object.getPrototypeOf(plain.a), plain.toString, {}.polluted], [null, null, 2, undefined]);
});

test('stricter: keys with a mark, stray brackets, a second ---, numbers and dates that readers read differently', () => {
  const KEY = 'a key cannot begin with this character: quote it';
  for (const mark of ['}', ']', ',', '*', '!', '|', '%', '@', '&', '>', '`']) {
    assert.deepEqual(refused(`a: 1\n${mark}b: 2\n`), [`2: ${KEY}`], mark);
    assert.deepEqual(refused(`a: { ${mark}b: 2 }\n`).length, 1, `in a one-line map: ${mark}`);
  }
  assert.deepEqual(refused('? a: 1\n'), ['1: keys over several lines (? ) are not read']);
  assert.deepEqual(refused('a: { ? b: 1 }\n'), ['1: a: keys over several lines (? ) are not read']);
  assert.deepEqual(refused('a: [? b]\n'), ['1: a: keys over several lines (? ) are not read']);
  const BRACKET = 'a bracket or a brace inside words on one line: quote the words';
  assert.deepEqual(refused('a: [b[c], d]\n'), [`1: a: ${BRACKET}`]);
  assert.deepEqual(refused('a: [b{c]\n'), [`1: a: ${BRACKET}`]);
  assert.deepEqual(refused('a: { b: c{d }\n'), [`1: a: ${BRACKET}`]);
  assert.deepEqual(refused('a: { b[c: d }\n'), [`1: a: ${BRACKET}`]);
  assert.equal(refused('a: [b}c]\n').length, 1);
  assert.equal(refused('a: { b: c]d }\n').length, 1);
  assert.deepEqual(read('a: b[c]{d}\n'), { a: 'b[c]{d}' }, 'outside a one-line list or map, they are words');
  assert.deepEqual(refused('a: [b,]\n'), ['1: a: an empty item between two commas']);
  assert.deepEqual(refused('---\n---\na: 1\n'), ['2: a second document (---) is not read: one file, one document']);
  assert.deepEqual(refused('---\na: 1\n---\n'), ['3: a second document (---) is not read: one file, one document']);
  for (const number of ['0b101', '-0b1', '1:30:00', '-1:30', '190:20:30.15']) assert.deepEqual(refused(`a: ${number}\n`), ['1: a: a number written this way is not read: write it plainly, or quote it'], number);
  for (const date of ['2026-12-02', '2026-12-02T10:00:00Z', '2026-12-02 10:00:00', '2026-1-2t1:2:3.5+01:00']) assert.deepEqual(refused(`a: ${date}\n`), ['1: a: a date written this way is not read: quote it'], date);
  assert.deepEqual(read('a: "2026-12-02"\nb: 2026-12-02-old\nc: "0b101"\nd: v1:30\n'), { a: '2026-12-02', b: '2026-12-02-old', c: '0b101', d: 'v1:30' });
});

test('\\x and \\u in double quotes are read, and a quoted << is a key as any other', () => {
  assert.deepEqual(read('a: "\\x41\\u00e9\\u2014b"\n'), { a: 'A\u00e9\u2014b' });
  assert.equal(refused('a: "\\x4"\n').length, 1);
  assert.equal(refused('a: "\\u12G4"\n').length, 1);
  assert.deepEqual(read(`'<<': 1\nb: { "<<": 2 }\n`), { '<<': 1, b: { '<<': 2 } });
  assert.deepEqual(refused('b: { <<: 2 }\n'), ['1: b: merge keys (<<) are not read: write the keys where they are used']);
});

test('a number keeps whether it was written with a decimal point', () => {
  const { root } = parseYaml('a: 1\nb: 1.0\nc: 2.5\nd: "1.0"\n');
  assert.deepEqual(root.entries.map((entry) => [entry.value.value, Boolean(entry.value.decimal)]), [[1, false], [1, true], [2.5, true], ['1.0', false]]);
});

test('a file over 256 KB and a line over 1024 characters are not read', () => {
  const long = parseYaml(`a: 1\n${'# x\n'.repeat(MAX_FILE / 4)}`);
  assert.deepEqual([long.root, long.complete, long.problems], [null, false, [{ line: 1, key: null, message: 'the file is longer than 256 KB: it is not read' }]]);
  assert.equal(MAX_FILE, 256 * 1024);
  assert.deepEqual(refused(`a: 1\nb: ${'x'.repeat(1024)}\nc: 2\n`), ['2: a line longer than 1024 characters is not read']);
});

test('250 KB of anything is read in a time that grows as the file, not as its square', () => {
  const fill = (unit, tail = '') => unit.repeat(Math.floor(250_000 / unit.length)) + tail;
  let n = 0;
  const cases = {
    'many keys': Array.from({ length: 25_000 }, (_, i) => `k${i}: v\n`).join(''),
    'one key, written again and again': fill('same: 1\n'),
    'many items': fill('- a\n'),
    'many maps in a list': fill('- a: 1\n  b: [x, y]\n'),
    'lines of one-line lists': fill(`a${n}: [${'x, '.repeat(300)}x]\n`.replace('a0', 'k')).replace(/^k/gm, () => `k${(n += 1)}`),
    'lines of one-line maps': fill(`- { ${Array.from({ length: 100 }, (_, i) => `k${i}: v`).join(', ')} }\n`),
    'deeper and deeper': Array.from({ length: 700 }, (_, i) => `${' '.repeat(i)}k:\n`).join(''),
    'dashes on dashes': fill(`${'- '.repeat(400)}x\n`),
    'nothing that is read': fill('just words\n'),
    'quotes that do not close': fill('a: "x\n'),
    'colons': fill('a: b: c: d: e\n'),
    'tabs': fill('\ta: 1\n'),
    'refused values': fill('k: &a *b !c\n'),
    'comments': fill('# c\n'),
    'long lines': fill(`a: ${'x'.repeat(1000)}\n`),
  };
  for (const [name, text] of Object.entries(cases)) {
    assert.ok(text.length > 200_000 && text.length <= MAX_FILE, `${name}: ${text.length}`);
    const half = text.slice(0, text.length / 2);
    // the CPU time of this process, not the wall clock: other work on the machine does not count
    const time = (input) => {
      const start = process.cpuUsage();
      parseYaml(input);
      const { user, system } = process.cpuUsage(start);
      return (user + system) / 1000;
    };
    time(half);
    // the best of three each, alternated, against what is left of the noise (caches, the collector)
    const runs = [0, 1, 2].map(() => [time(half), time(text)]);
    const [small, whole] = [Math.min(...runs.map(([h]) => h)), Math.min(...runs.map(([, w]) => w))];
    assert.ok(whole < 1500, `${name}: ${Math.round(whole)} ms of CPU`);
    // twice the file in about twice the time: four times would be the square
    assert.ok(whole < Math.max(300, small * 3.2), `${name}: ${Math.round(small)} ms for half, ${Math.round(whole)} ms for all`);
  }
});

test('a key that a reader of YAML would take for a number, a truth, nothing or a date is refused unless quoted', () => {
  const TYPED = 'a key that readers of YAML take for a number, true, false or nothing: quote it';
  for (const [key, why] of [['1.10', TYPED], ['2', TYPED], ['42', TYPED], ['-1', TYPED], ['true', TYPED], ['false', TYPED], ['null', TYPED], ['~', TYPED],
    ['on', 'write true or false, or quote the word'], ['No', 'write true or false, or quote the word'], ['y', 'write true or false, or quote the word'],
    ['012', 'a number written this way is not read: write it plainly, or quote it'], ['0x1F', 'a number written this way is not read: write it plainly, or quote it'], ['1e5', 'a number written this way is not read: write it plainly, or quote it'],
    ['2026-01-01', 'a date written this way is not read: quote it']]) {
    assert.deepEqual(refused(`a: 1\n${key}: x\n`), [`2: ${why}`], key);
    assert.deepEqual(refused(`a: { ${key}: x }\n`), [`1: a: ${why}`], `${key} in a one-line map`);
    assert.deepEqual(refused(`- ${key}: x\n`), [`1: ${why}`], `${key} after a dash`);
    assert.deepEqual(read(`"${key}": x\nb: { '${key}': z }\n`), { [key]: 'x', b: { [key]: 'z' } }, `${key} quoted`);
  }
  assert.deepEqual(read('v1.10: a\non-power: b\nnullable: c\n4.2.1: d\n2h: e\n'), { 'v1.10': 'a', 'on-power': 'b', nullable: 'c', '4.2.1': 'd', '2h': 'e' });
});

test('invisible characters and those that change the direction of the text refuse their line, also in a comment', () => {
  for (const code of [0x200b, 0x200c, 0x200d, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069, 0xfeff]) {
    const char = String.fromCharCode(code);
    for (const text of [`a: 1\nb: x${char}y\n`, `a: 1\nb${char}c: 2\n`, `a: 1\nb: 2 # hidden${char}\n`, `a: 1\n# ${char}\n`, `a: 1\nb: "x${char}"\n`]) {
      assert.deepEqual(refused(text), ['2: a character that is not seen, or that changes the direction of the text: the line is not read'], `U+${code.toString(16)} in ${JSON.stringify(text)}`);
    }
  }
  assert.deepEqual(read('﻿a: 1\n'), { a: 1 }, 'the mark of the byte order, first in the file, is no part of it');
});

test('a space that is not a plain space, at the edge of a key or of a value, is refused and never trimmed', () => {
  const EDGE = 'a space that is not a plain space at the edge of a key or of a value: remove it, or quote it';
  for (const code of [0xa0, 0x1680, 0x2000, 0x2003, 0x2009, 0x202f, 0x205f, 0x3000]) {
    const sp = String.fromCharCode(code);
    assert.deepEqual(refused(`a: ${sp}x\n`), [`1: a: ${EDGE}`], `before a value, U+${code.toString(16)}`);
    assert.deepEqual(refused(`a: x${sp}\n`), [`1: a: ${EDGE}`], 'after a value');
    assert.deepEqual(refused(`a: [x${sp}, y]\n`), [`1: a: ${EDGE}`], 'in a one-line list');
    assert.deepEqual(refused(`a: { b${sp}: 1 }\n`), [`1: a: ${EDGE}`], 'a key of a one-line map');
    assert.deepEqual(refused(`a: 1\nb${sp}: 2\n`), [`2: ${EDGE}`], 'after a key');
    assert.deepEqual(refused(`a: 1\n${sp}b: 2\n`), [`2: ${EDGE}`], 'before a key');
    assert.deepEqual(refused(`- ${sp}x\n`), [`1: ${EDGE}`], 'an item');
    assert.deepEqual(read(`a: x${sp}y\nb: "${sp}z"\n`), { a: `x${sp}y`, b: `${sp}z` }, 'inside words, or in quotes, it is read as it is');
  }
});
