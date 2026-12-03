import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

// The web page loads these files as they are.
test('the core imports nothing but itself and reads no clock, file or network', () => {
  const folder = new URL('../src/core/', import.meta.url);
  for (const name of readdirSync(folder)) {
    const code = readFileSync(new URL(name, folder), 'utf8');
    for (const [, from] of code.matchAll(/from '([^']+)'/g)) assert.match(from, /^(?:\.\/[a-z]+|\.\.\/work\/core\/[a-z-]+)\.js$/, name);
    assert.doesNotMatch(code, /Date\.now|new Date|import\(|fetch\(|process\.|require\(|Math\.random/, name);
  }
});
