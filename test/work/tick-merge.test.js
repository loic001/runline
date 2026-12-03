// A conflict that is only ticks in a tasks.md (src/work/core/tick-merge.js): the union of the
// ticks; any other conflict stays a conflict.
import test from 'node:test';
import assert from 'node:assert/strict';
import { unionOfTicks } from '../../src/work/core/tick-merge.js';

const hunk = (ours, base, theirs) => ['<<<<<<< HEAD', ...ours, '||||||| base', ...base, '=======', ...theirs, '>>>>>>> run/billing/1.2/a1'];
const file = (...middle) => ['# Tasks', '', '## 1. Store', '', ...middle, '', '## 2. Page', ''].join('\n');

test('two ticks on adjacent lines: both are kept, nothing else changes', () => {
  const text = file(...hunk(['- [x] 1.1 Add the table', '- [ ] 1.2 Fill it'], ['- [ ] 1.1 Add the table', '- [ ] 1.2 Fill it'], ['- [ ] 1.1 Add the table', '- [x] 1.2 Fill it']));
  assert.equal(unionOfTicks(text), file('- [x] 1.1 Add the table', '- [x] 1.2 Fill it'));
});

test('the same line ticked on both sides, and a side that changed nothing in the hunk', () => {
  const text = file(...hunk(['- [x] 1.1 Add the table'], ['- [ ] 1.1 Add the table'], ['- [x] 1.1 Add the table']));
  assert.equal(unionOfTicks(text), file('- [x] 1.1 Add the table'));
});

test('anything but a tick in a conflicting hunk leaves it a conflict', () => {
  const base = ['- [ ] 1.1 Add the table', '- [ ] 1.2 Fill it'];
  const cases = {
    'a title changed': hunk(['- [x] 1.1 Add the table'], ['- [ ] 1.1 Add the table'], ['- [ ] 1.1 Add the big table']),
    'a line added': hunk(['- [x] 1.1 Add the table', '- [ ] 1.2 Fill it', '  - Note: done'], base, ['- [ ] 1.1 Add the table', '- [x] 1.2 Fill it']),
    'a tick taken back': hunk(['- [ ] 1.1 Add the table'], ['- [x] 1.1 Add the table'], ['- [x] 1.1 Add the table ']),
    'not a task line': hunk(['Some words'], ['Other words'], ['More words']),
  };
  for (const [name, lines] of Object.entries(cases)) assert.equal(unionOfTicks(file(...lines)), null, name);
});

test('a file with no conflict, or a conflict written without its base, is not resolved', () => {
  assert.equal(unionOfTicks(file('- [ ] 1.1 Add the table')), null);
  const twoWay = ['<<<<<<< HEAD', '- [x] 1.1 Add the table', '=======', '- [ ] 1.1 Add the table', '>>>>>>> other'];
  assert.equal(unionOfTicks(file(...twoWay)), null);
});

test('several hunks: resolved only when every one is ticks only', () => {
  const good = hunk(['- [x] 1.1 A'], ['- [ ] 1.1 A'], ['- [ ] 1.1 A']);
  const bad = hunk(['- [x] 2.1 B'], ['- [ ] 2.1 B'], ['- [ ] 2.1 C']);
  assert.equal(unionOfTicks([...good, 'between', ...good].join('\n')), ['- [x] 1.1 A', 'between', '- [x] 1.1 A'].join('\n'));
  assert.equal(unionOfTicks([...good, 'between', ...bad].join('\n')), null);
});
