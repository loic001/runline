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
export const CLASSES = ['ok', 'no', 'only', 'yaml'];

/** `[{ name, kind, text, expected: [{ line, key, words }] }]` of `work` or `fleet`. */
export function fixtures(file) {
  return readdirSync(join(TOP, file)).filter((name) => name.endsWith('.yaml')).sort().map((name) => {
    const text = readFileSync(join(TOP, file, name), 'utf8');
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
