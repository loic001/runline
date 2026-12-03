// Records a run of the end-to-end world (test/work/e2e/world.js) for the report's tests: the real
// coordinator, machines, merger and stages on the invented project atlas, a red merge on billing
// 1.1 and a review with a finding on search 1.1, every production run approved by maya. Writes the
// tables the report reads to run.json beside this file. Rerun: node test/fixtures/work-run/record.js
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ITEMS, world } from '../../work/e2e/world.js';
import { recordOf } from '../../../src/work/proof.js';

const w = world({ plan: { 'billing/1.1 work 1': { poison: true }, 'search/1.1 review 1': { findings: ['the index misses the accounts'] } } });
try {
  await w.until(() => w.mergesOnBranch().length === ITEMS.length && w.runsOf('production').some((r) => r.commit === w.integrationHead() && r.life.state === 'passed'), {
    each: async () => {
      for (const run of w.runsOf('production').filter((r) => r.life.state === 'awaiting-approval')) {
        await w.ctl(['approve', '--project', 'atlas', '--stage', 'production', '--commit', run.commit], 'maya');
      }
    },
  });
  writeFileSync(join(import.meta.dirname, 'run.json'), `${JSON.stringify(recordOf(w.state), null, 1)}\n`);
} finally {
  w.cleanup();
}
