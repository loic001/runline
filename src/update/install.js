// Install one commit of main under ~/.runline, as docs/update.md says: fetch into <rev>.part, prove it,
// rename it, switch `current` with one rename. A failure leaves `current` as it was.

import { execFile } from 'node:child_process';
import { chmodSync, mkdirSync, readdirSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { git as runGit } from '../work/git.js';
import { BRANCH } from './check.js';
import { isRevision, short } from './version.js';

const run = promisify(execFile);
export const LAUNCHER = '#!/bin/sh\nexec node "$HOME/.runline/current/bin/runline.js" "$@"\n';
const KEPT = 2;
const NAME = /^[0-9a-f]{12}$/;

/** The places of an install, under an injected home. */
export function layout(home) {
  const root = join(home, '.runline');
  return { root, versions: join(root, 'versions'), current: join(root, 'current'), launcher: join(root, 'bin', 'runline') };
}

/** The commits in place (folders of 12 hex digits), the newest install first. */
export function versionsIn(versions) {
  try {
    return readdirSync(versions).filter((name) => NAME.test(name))
      .map((name) => [name, statSync(join(versions, name)).mtimeMs]).sort((a, b) => b[1] - a[1]).map(([name]) => name);
  } catch {
    return [];
  }
}

/** The folder name `current` points to, or null. */
export function currentOf(home) {
  try {
    const name = basename(readlinkSync(layout(home).current));
    return NAME.test(name) ? name : null;
  } catch {
    return null;
  }
}

/** `node dir/bin/runline.js --version` must end well and say a version; `name` is what a failure names. */
export async function prove(dir, node = process.execPath, name = basename(dir)) {
  try {
    const { stdout } = await run(node, [join(dir, 'bin', 'runline.js'), '--version'], { timeout: 30_000, env: { PATH: process.env.PATH, RUNLINE_UPDATE_CHECK: 'off' } });
    if (/^\d+\.\d+\.\d+\s*$/.test(stdout)) return;
  } catch {
    // said below, the same way
  }
  throw new Error(`${name} does not run`);
}

/**
 * Gives `{ revision, name, dir, fetched, previous, removed }`. `revision`: the commit to install, or null for
 * the head of main now. Throws with words for the person, after removing its .part. `git` and `node` are
 * replaced by the tests.
 */
export async function install({ home, source, revision = null, git = runGit, node = process.execPath }) {
  if (revision !== null && !isRevision(revision)) throw new Error(`${String(revision).slice(0, 40)} is not a commit (40 hex digits)`);
  const { root, versions, current, launcher } = layout(home);
  const previous = currentOf(home);
  mkdirSync(versions, { recursive: true });
  for (const stale of readdirSync(versions).filter((name) => name.endsWith('.part'))) rmSync(join(versions, stale), { recursive: true, force: true });
  rmSync(join(root, 'current.part'), { force: true });

  const part = join(versions, `${process.pid}.part`);
  let got = revision;
  let fetched = false;
  try {
    if (!(got && versionsIn(versions).includes(short(got)))) {
      const step = async (args, what) => {
        const done = await git(part, args);
        if (done.code !== 0) throw new Error(`could not ${what}: ${done.err.trim().split('\n').at(-1) || `git exited ${done.code}`}`);
        return done.out;
      };
      mkdirSync(part);
      await step(['init', '-q'], 'start a folder');
      await step(['fetch', '-q', '--depth', '1', '--', source, revision ?? BRANCH], `fetch ${revision ? short(revision) : BRANCH} from ${source}`);
      await step(['checkout', '-q', 'FETCH_HEAD'], 'check it out');
      got = (await step(['rev-parse', 'HEAD'], 'read its commit')).trim();
      if (revision && got !== revision) throw new Error(`asked ${short(revision)}, got ${short(got)}`);
      rmSync(join(part, '.git'), { recursive: true, force: true });
      writeFileSync(join(part, 'REVISION'), `${got}\n`);
      await prove(part, node, short(got));
      if (versionsIn(versions).includes(short(got))) rmSync(part, { recursive: true, force: true });
      else {
        renameSync(part, join(versions, short(got)));
        fetched = true;
      }
    }
    mkdirSync(join(root, 'bin'), { recursive: true });
    writeFileSync(`${launcher}.part`, LAUNCHER);
    chmodSync(`${launcher}.part`, 0o755);
    renameSync(`${launcher}.part`, launcher);
    symlinkSync(join('versions', short(got)), join(root, 'current.part'));
    renameSync(join(root, 'current.part'), current);
  } catch (error) {
    for (const leftover of [part, join(root, 'current.part'), `${launcher}.part`]) rmSync(leftover, { recursive: true, force: true });
    throw error;
  }
  const name = short(got);
  return { revision: got, name, dir: join(versions, name), fetched, previous, removed: prune(versions, name, previous) };
}

/** Keep this one and the one it replaced (the way back), else the newest other; the rest goes. */
function prune(versions, now, previous) {
  const keep = new Set([now, ...(previous && previous !== now ? [previous] : [])]);
  for (const name of versionsIn(versions)) if (keep.size < KEPT) keep.add(name);
  const removed = versionsIn(versions).filter((name) => !keep.has(name));
  for (const name of removed) rmSync(join(versions, name), { recursive: true, force: true });
  // what an older runline installed by version number (0.1.0) goes too: a commit replaces it
  for (const name of readdirSync(versions).filter((n) => /^\d+\.\d+\.\d+$/.test(n))) {
    rmSync(join(versions, name), { recursive: true, force: true });
    removed.push(name);
  }
  return removed;
}
