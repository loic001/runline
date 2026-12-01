// Copies of the fixtures in a temporary folder, for the tests.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const NOW = 1_800_000_000_000; // the clock of the conformance kit
export const MINUTE = 60_000;
export const fixtures = new URL('fixtures/', import.meta.url).pathname;

export function workplace(test) {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'runline-')));
  test.after(() => rmSync(top, { recursive: true, force: true }));
  const folder = (name) => {
    mkdirSync(join(top, name), { recursive: true });
    return join(top, name);
  };
  const copy = (from, name) => {
    cpSync(join(fixtures, from), join(top, name), { recursive: true });
    touch(join(top, name), NOW - 2 * MINUTE);
    return join(top, name);
  };
  const ctx = (root) => ({ root, home: folder('home'), now: () => NOW });
  return { top, folder, copy, ctx, emptyRoot: folder('empty'), home: folder('home') };
}

export function touch(path, at) {
  for (const entry of readdirSync(path, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) utimesSync(join(entry.parentPath, entry.name), at / 1000, at / 1000);
  }
}

const WHO = { GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@example.test', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@example.test' };
export const git = (cwd, args, date = '2027-01-15T07:30:00Z') => execFileSync('git', args, {
  cwd, stdio: 'pipe', encoding: 'utf8', env: { ...process.env, ...WHO, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date, GIT_CONFIG_GLOBAL: '/dev/null' },
});
export function repository(root) {
  git(root, ['init', '-q', '-b', 'main']);
  git(root, ['add', '-f', '.']);
  git(root, ['commit', '-q', '--allow-empty', '-m', 'Start the harbour guide']);
  return root;
}
