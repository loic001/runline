// The fixtures of the two config files, shared by the tests of the readers and of the schemas.
// A fixture says what it expects on the line itself: `#! key | words of the message`.
//   ok-    read by the reader, accepted by the schema
//   no-    refused by both
//   only-  refused by the reader alone: a rule between two places of the file, or the
//          order of its keys, which a JSON Schema cannot say
//   yaml-  YAML that the small reader refuses: there is nothing to give to a schema
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const TOP = join(import.meta.dirname, '../fixtures/config');

// Values with the shape of a key, put together here so that no file of the repository holds
// one: a scanner of secrets would stop on them. A fixture names them `__SK__`, `__GH__`, ...
const whole = (...parts) => parts.join('');
export const SECRETS = {
  __SK__: whole('sk', '_live_', '4f9a8b7c6d5e', '4f3a2b1c0d9e'),
  __GH__: whole('gh', 'p_', 'a1B2c3D4e5F6g7H8', 'i9J0k1L2m3N4'),
  __AWS__: whole('AK', 'IA', 'ABCDEFGH', 'IJKLMNOP'),
  __ANT__: whole('sk', '-ant-', 'api03-', '4f9a8b7c6d5eA4f3a2b1c', '0d9e8f7a6b5c4d3e2f1a0b9c'),
  __RANDOM__: whole('q7Zp2', 'Lm9Xw4Tn', '8Rb3Kd6Vf1Hs', '5Jc0Gy2Ua7Ee'),
  __URL__: whole('https://ada:', 'hunter2hunter2', '@api.payments.example'),
};
/** Parts of them that no output may show. */
export const SECRET_PARTS = ['4f9a8b7c', 'a1B2c3D4', 'ABCDEFGH', 'q7Zp2', 'Lm9Xw4', 'hunter2'];
const filled = (text) => text.replace(/__[A-Z]+__/g, (name) => SECRETS[name] ?? name);
/** Any value without its prototypes, to compare with a value written in a test. */
export const plain = (value) => JSON.parse(JSON.stringify(value));
export const CLASSES = ['ok', 'no', 'only', 'yaml'];

/** `[{ name, kind, text, expected: [{ line, key, words }] }]` of `work` or `fleet`. */
export function fixtures(file) {
  return readdirSync(join(TOP, file)).filter((name) => name.endsWith('.yaml')).sort().map((name) => {
    const text = filled(readFileSync(join(TOP, file, name), 'utf8'));
    const expected = text.split('\n').flatMap((line, i) => line.split('#! ').slice(1).map((mark) => {
      const [, key, words] = /^(.*?)\s*\| (.*)$/.exec(mark);
      return { line: i + 1, key: key.trim(), words: words.trim() };
    }));
    return { name, kind: name.split('-')[0], text, expected };
  });
}

/** Fails unless the problems are exactly the ones the fixture marks: same lines, same keys, their words. */
export function assertMarked(assert, fixture, problems) {
  const got = problems.map((p) => `${p.line} ${p.key ?? ''}`).sort();
  assert.deepEqual(got, fixture.expected.map((e) => `${e.line} ${e.key}`).sort(), `${fixture.name}: ${JSON.stringify(problems, null, 1)}`);
  for (const e of fixture.expected) {
    const said = problems.filter((p) => p.line === e.line && (p.key ?? '') === e.key).map((p) => p.message + (p.nearest ? ` [nearest ${p.nearest}]` : ''));
    assert.ok(said.some((message) => message.includes(e.words)), `${fixture.name}:${e.line} ${e.key}: ${JSON.stringify(said)} does not say ${JSON.stringify(e.words)}`);
  }
}

/** A value as YAML that the small reader reads: one key or item a line, every word quoted. */
export function toYaml(value, indent = '') {
  // every character that is not plain ASCII goes as an escape: the file itself holds none
  const quote = (v) => JSON.stringify(v).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const inline = (v) => (v === null || typeof v !== 'object' ? quote(v) : Array.isArray(v) ? (v.length ? null : '[]') : Object.keys(v).length ? null : '{}');
  const below = (v, lead) => (inline(v) !== null ? ` ${inline(v)}\n` : `\n${toYaml(v, lead)}`);
  if (Array.isArray(value)) return value.map((item) => `${indent}-${below(item, `${indent}  `)}`).join('');
  return Object.entries(value).map(([key, item]) => `${indent}${quote(key)}:${below(item, `${indent}  `)}`).join('');
}
