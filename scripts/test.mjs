// `npm test`: every test file but the end-to-end ones, in a few minutes. `npm run test:full` runs them all;
// GitHub runs the full suite on every push, and only a green one moves `stable` (docs/update.md).
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
/** Real repositories, processes, merges and a browser: minutes each, measured 2026-12-06. */
export const SLOW = [
  'test/work/e2e.test.js', 'test/work/e2e-kinds.test.js', 'test/work/docs.test.js',
  'test/work/merge.test.js', 'test/work/release.test.js', 'test/web/page.test.js',
];

const files = readdirSync(join(ROOT, 'test'), { recursive: true })
  .map((name) => relative(ROOT, join(ROOT, 'test', name)))
  .filter((path) => path.endsWith('.test.js') && !SLOW.includes(path))
  .sort();
const run = spawnSync(process.execPath, ['--test', ...process.argv.slice(2), ...files], { cwd: ROOT, stdio: 'inherit' });
process.exit(run.status ?? 1);
