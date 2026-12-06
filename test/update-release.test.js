// The version of package.json has its section on top of CHANGELOG.md: what --version says, with its notes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sections } from '../src/update/version.js';

const ROOT = join(import.meta.dirname, '..');
const PACKAGE = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const LOG = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8');

test('the version of package.json has its section on top of CHANGELOG.md, with a date', () => {
  assert.match(PACKAGE.version, /^\d+\.\d+\.\d+$/);
  assert.equal(sections(LOG)[0].version, PACKAGE.version);
  assert.match(LOG, new RegExp(`^## ${PACKAGE.version.replaceAll('.', '\\.')} \\(\\d{4}-\\d{2}-\\d{2}\\)$`, 'm'));
});

test('the sections are in order, newest first, each version once', () => {
  const versions = sections(LOG).map((s) => s.version);
  assert.deepEqual(versions, [...new Set(versions)]);
  const sorted = [...versions].sort((a, b) => a.split('.').map(Number).reduce((d, n, i) => d || b.split('.').map(Number)[i] - n, 0));
  assert.deepEqual(versions, sorted);
});

test('the source of the check is the repository of package.json', () => {
  assert.deepEqual(PACKAGE.repository, { type: 'git', url: 'https://github.com/loic001/runline.git' });
});

test('the README says the one exception to "sends nothing": the check of main, and how to turn it off', () => {
  const README = readFileSync(join(ROOT, 'README.md'), 'utf8');
  assert.equal(/sends nothing (outside|anywhere)\b[^.]*\./.test(README.replace(/sends nothing about your work/g, '')), false, 'an unqualified claim is left');
  assert.equal(README.split('RUNLINE_UPDATE_CHECK=off').length - 1 >= 3, true);
  assert.match(README, /## Update/);
  assert.match(README, /docs\/update\.md/);
});
