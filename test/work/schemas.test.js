// The schemas of schemas/ and the readers say the same of every fixture. An editor that
// follows the schema underlines what `runline work check` refuses, and nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACCOUNT_KINDS, FLEET_SHAPES, ONLY, readFleet } from '../../src/hosts/config.js';
import { CONTROL, MAX_KEY, MAX_WORDS, ODD_EDGE, SECRET_ADDRESS, SECRET_ALONE, SECRET_SHAPES, UNSEEN, UNITS, WORK_SHAPES, parseYaml, readWork, toPlain } from '../../src/work/core/index.js';
import { SECRETS, fixtures, toYaml } from './fixtures.js';
import { patternsOf, validate } from './json-schema.js';

const ROOT = join(import.meta.dirname, '../..');
const schemaOf = (name) => JSON.parse(readFileSync(join(ROOT, 'schemas', `${name}.schema.json`), 'utf8'));
const FILES = {
  work: { schema: schemaOf('work'), read: (text) => readWork(text), value: (got) => got.work },
  fleet: { schema: schemaOf('fleet'), read: (text) => readFleet(text), value: (got) => got.fleet },
};

// What only the reader can refuse: a rule between two places of the file, the order of its
// keys, or how a number is written. A JSON Schema cannot say them; the fixtures named only-* hold them.
const BETWEEN = [
  /^comes first: the file begins with version: 1$/,
  /^is listed twice: it is already item \d+ of run$/,
  /^waits for a change that run does not list$/,
  /^waits for itself$/,
  /^is in a circle of waits: /,
  /^is not a change that run lists$/,
  /^is the same folder as owners\./,
  /^is not a machine of this file/,
  /^is not an account of this file/,
  /^is a second account of runner \w+ on this machine: /,
  /^only one machine can be local, /,
  // the release (5b.1): stages between themselves and the people of the file
  /^is listed twice: it is already stage \d+ of release\.stages$/,
  /^is not a stage of release\.stages$/,
  /^is in a cycle of stages: /,
  /^names a stage written after it: /,
  /^is not a person of people: /,
  // the agents (runline-runners 1.1): a name of agents.use, and what kind of agent it is
  /^is not an agent of agents\.use/,
  /^is a script agent: a script runs a command and cannot review$/,
  // how a number is written is lost before a schema sees it: 3.0 is 3
  /^takes a whole number written without a decimal point: /,
];
const between = (problem) => BETWEEN.some((rule) => rule.test(problem.message));

/** `{ reader, schema }`: true when accepted. `schema` is null when the YAML itself is refused. */
function verdicts(file, text) {
  const { schema, read, value } = FILES[file];
  const yaml = parseYaml(text);
  const got = read(text);
  return {
    reader: value(got) !== null,
    schema: yaml.problems.length ? null : validate(schema, toPlain(yaml.root)).length === 0,
    errors: yaml.problems.length ? [] : validate(schema, toPlain(yaml.root)),
    problems: got.problems,
  };
}

for (const file of ['work', 'fleet']) {
  test(`${file}: every fixture gets the same verdict from the reader and from the schema`, () => {
    const seen = { ok: 0, no: 0, only: 0, yaml: 0 };
    for (const f of fixtures(file)) {
      const v = verdicts(file, f.text);
      const told = `${file}/${f.name}: reader ${JSON.stringify(v.problems.map((p) => `${p.line} ${p.key} ${p.message}`))}, schema ${JSON.stringify(v.errors)}`;
      seen[f.kind] += 1;
      if (v.schema === null) {
        // YAML that the small reader refuses: nothing can be given to a schema
        assert.equal(f.kind, 'yaml', told);
        assert.equal(v.reader, false, told);
      } else if (f.kind === 'only') {
        assert.deepEqual([v.reader, v.schema], [false, true], told);
        assert.ok(v.problems.every(between), `${told}: an only- fixture holds nothing but rules between two places`);
      } else {
        assert.equal(v.reader, v.schema, told);
        assert.equal(v.reader, f.kind === 'ok', told);
        assert.ok(!v.problems.some(between) || f.kind !== 'ok', told);
      }
    }
    assert.ok(seen.ok >= 4 && seen.no >= 20 && seen.only >= 4 && seen.yaml >= 3, JSON.stringify(seen));
  });
}

// Beyond the fixtures: every valid fixture, changed in one place at a time.
const WRONG = [2, 0, -1, 2.5, true, null, 'x y;', 'Aa', '', '2h', [], {}, ['x y;'], { 'x y;': 1 }, SECRETS.__SK__, SECRETS.__RANDOM__, 'a\tb', 'x'.repeat(600), 3.5, '-x', './a', 'HEAD', 'a\u202eb', '\u00a0a', '01', 'a/-b', SECRETS.__URL__];
function* changed(value, path = []) {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      yield [[...path, i], value.toSpliced(i, 1)];
      for (const [where, inner] of changed(value[i], [...path, i])) yield [where, value.with(i, inner)];
    }
    yield [[...path, '+'], [...value, value[0] ?? 'x y;']];
  } else if (value !== null && typeof value === 'object') {
    for (const [key, inner] of Object.entries(value)) {
      const { [key]: gone, ...rest } = value;
      yield [[...path, `-${key}`], rest];
      for (const [where, into] of changed(inner, [...path, key])) yield [where, { ...value, [key]: into }];
    }
    yield [[...path, '+colour'], { ...value, colour: 'blue' }];
    yield [[...path, '+project'], { ...value, project: 'atlas' }];
    yield [[...path, '+machines'], { ...value, machines: {} }];
  }
  if (path.length) for (const wrong of WRONG) if (JSON.stringify(wrong) !== JSON.stringify(value)) yield [[...path, `=${JSON.stringify(wrong)}`], wrong];
}

for (const file of ['work', 'fleet']) {
  test(`${file}: a valid file changed in one place gets the same verdict from both, hundreds of times`, () => {
    let count = 0;
    let refused = 0;
    let alone = 0;
    for (const f of fixtures(file).filter((one) => one.kind === 'ok')) {
      const start = JSON.parse(JSON.stringify(toPlain(parseYaml(f.text).root)));
      for (const [where, value] of changed(start)) {
        const text = toYaml(value);
        const v = verdicts(file, text);
        const told = `${file}/${f.name} at ${where.join('.')}: ${text}reader ${JSON.stringify(v.problems.map((p) => `${p.key} ${p.message}`))}, schema ${JSON.stringify(v.errors)}`;
        assert.notEqual(v.schema, null, told);
        count += 1;
        if (!v.reader) refused += 1;
        if (v.reader === v.schema) continue;
        // the one difference allowed: the reader refuses for a rule between two places, and for nothing else
        assert.deepEqual([v.reader, v.schema], [false, true], told);
        assert.ok(v.problems.every(between), told);
        alone += 1;
      }
    }
    if (process.env.RUNLINE_TEST_COUNTS) console.log(`${file}: ${count} changes, ${refused} refused, ${alone} by the reader alone`);
    assert.ok(count > 1000 && refused > count / 2 && refused < count && alone < count / 10, `${count} changes, ${refused} refused, ${alone} by the reader alone`);
  });
}

test('the schemas carry the very shapes of the readers: secrets, control characters, lengths, units, names', () => {
  const refused = (shape) => shape.not.anyOf.map((one) => one.pattern);
  for (const { schema } of Object.values(FILES)) {
    assert.deepEqual(refused(schema.$defs.words), [CONTROL, UNSEEN, ODD_EDGE, ...SECRET_SHAPES, SECRET_ADDRESS, SECRET_ALONE]);
    assert.equal(schema.$defs.words.maxLength, MAX_WORDS);
    assert.equal(schema.$defs.key.maxLength, MAX_KEY);
  }
  // a command is checked for known key formats only: not for credentials in an address, not for a random token
  assert.deepEqual(refused(FILES.work.schema.$defs.commandWords), [CONTROL, UNSEEN, ODD_EDGE, ...SECRET_SHAPES]);
  const work = patternsOf(FILES.work.schema);
  const fleet = patternsOf(FILES.fleet.schema);
  for (const [name, source] of Object.entries(WORK_SHAPES)) assert.ok(work.includes(source), `work.schema.json has the shape of ${name}`);
  for (const [name, source] of Object.entries(FLEET_SHAPES)) assert.ok(fleet.includes(source), `fleet.schema.json has the shape of ${name}`);
  assert.ok(work.includes(UNITS.time.source));
  for (const unit of ['memory', 'share', 'money']) assert.ok(fleet.includes(UNITS[unit].source), unit);
  // and no shape of their own
  const known = [CONTROL, UNSEEN, ODD_EDGE, SECRET_ADDRESS, SECRET_ALONE, ...SECRET_SHAPES, ...Object.values(WORK_SHAPES), ...Object.values(FLEET_SHAPES), ...Object.values(UNITS).map((unit) => unit.source)];
  assert.deepEqual([...work, ...fleet].filter((source) => !known.includes(source)), []);
  assert.deepEqual(FILES.fleet.schema.$defs.only.items.enum, ONLY);
  assert.deepEqual(FILES.fleet.schema.$defs.kind.enum, ACCOUNT_KINDS);
});

// They are in the repository, so a copy of the folder has them. The `files` of package.json
// do not list schemas/ yet: test/cli.test.js holds that list to bin and src, and nothing is published.
test('the schemas say which draft they follow, and describe every key for the editor', () => {
  for (const { schema } of Object.values(FILES)) {
    assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
    assert.ok(schema.title && schema.description);
    // every key a person may write is described, by itself or by the shape it names
    const undescribed = [];
    const described = (sub) => Boolean(sub.description ?? (sub.$ref && schema.$defs[sub.$ref.replace('#/$defs/', '')].description));
    const walk = (node, path) => {
      if (node === null || typeof node !== 'object') return;
      for (const [key, sub] of Object.entries(node)) {
        if (key === 'oneOf' || key === 'not' || key === 'allOf') continue; // conditions between keys, not keys
        if (key === 'properties') for (const [name, shape] of Object.entries(sub)) if (!described(shape)) undescribed.push([...path, name].join('.'));
        walk(sub, [...path, key]);
      }
    };
    walk(schema, []);
    assert.deepEqual(undescribed, []);
  }
});
