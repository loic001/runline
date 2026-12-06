// What still runs from an attempt's folder when the attempt ends (src/work/attempt.js leftIn). Pure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { leftIn } from '../../src/work/attempt.js';

const DIR = '/w/.runline/attempts/atlas_billing_2.2_a1';

test('a process whose command or working folder is in the attempt folder is left; another attempt, and this process, are not', () => {
  const ps = [
    `  101 /w/.runline/attempts/atlas_billing_2.2_a1/tree/node_modules/.bin/workerd serve`,
    `  102 node /w/.runline/attempts/atlas_billing_2.2_a10/tree/server.mjs`,
    `  103 node server.mjs`,
    `  104 node /w/.runline/attempts/atlas_billing_2.2_a1/tree/x.mjs`,
    `  105 bash`,
  ].join('\n');
  const cwdOf = (pid) => ({ 103: `${DIR}/tree`, 105: '/home/x' }[pid] ?? null);
  assert.deepEqual(leftIn(ps, DIR, { self: 104, cwdOf }), [101, 103]);
  assert.deepEqual(leftIn('', DIR), []);
});
