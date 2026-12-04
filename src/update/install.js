// Install one version under ~/.runline, as docs/update.md says: fetch into X.part, prove it,
// rename it, switch `current` with one rename. A failure leaves `current` as it was.

import { execFile } from 'node:child_process';
import { chmodSync, mkdirSync, readdirSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { git as runGit } from '../work/git.js';
import { compare, parse, plain } from './version.js';

const run = promisify(execFile);
export const LAUNCHER = '#!/bin/sh\nexec node "$HOME/.runline/current/bin/runline.js" "$@"\n';
const KEPT = 2;

/** The places of an install, under an injected home. */
export function layout(home) {
  const root = join(home, '.runline');
  return { root, versions: join(root, 'versions'), current: join(root, 'current'), launcher: join(root, 'bin', 'runline') };
}

/** The versions in place (names X.Y.Z only), newest first. */
export function versionsIn(versions) {
  try {
    return readdirSync(versions).filter((name) => parse(name)).sort((a, b) => compare(b, a));
  } catch {
    return [];
  }
}

/** The version `current` points to, or null. */
export function currentOf(home) {
  try {
    const name = basename(readlinkSync(layout(home).current));
    return parse(name) ? name : null;
  } catch {
    return null;
  }
}

/** `node dir/bin/runline.js --version` must say `version`. */
export async function prove(dir, version, node = process.execPath) {
  try {
    const { stdout } = await run(node, [join(dir, 'bin', 'runline.js'), '--version'], { timeout: 30_000, env: { PATH: process.env.PATH, RUNLINE_UPDATE_CHECK: 'off' } });
    if (stdout.trim() === version) return;
  } catch {
    // said below, the same way
  }
  throw new Error(`${basename(dir)} does not run as ${version}`);
}

/**
 * Gives `{ version, fetched, previous, removed }`. `version` is X.Y.Z; throws with words for the person,
 * after removing its .part. `git` and `node` are replaced by the tests.
 */
export async function install({ home, source, version, git = runGit, node = process.execPath }) {
  const X = plain(version);
  if (!X) throw new Error(`${String(version).slice(0, 40)} is not a version (X.Y.Z)`);
  const { root, versions, current, launcher } = layout(home);
  const part = join(versions, `${X}.part`);
  const there = join(versions, X);
  const previous = currentOf(home);
  mkdirSync(versions, { recursive: true });
  for (const stale of readdirSync(versions).filter((name) => name.endsWith('.part'))) rmSync(join(versions, stale), { recursive: true, force: true });
  rmSync(join(root, 'current.part'), { force: true });

  let fetched = false;
  try {
    if (!versionsIn(versions).includes(X)) {
      const got = await git(versions, ['clone', '--quiet', '--depth', '1', '--branch', `v${X}`, '--', source, `${X}.part`]);
      if (got.code !== 0) throw new Error(`could not fetch ${X}: ${got.err.trim().split('\n').at(-1) || `git exited ${got.code}`}`);
      rmSync(join(part, '.git'), { recursive: true, force: true });
      await prove(part, X, node);
      renameSync(part, there);
      fetched = true;
    }
    mkdirSync(join(root, 'bin'), { recursive: true });
    writeFileSync(`${launcher}.part`, LAUNCHER);
    chmodSync(`${launcher}.part`, 0o755);
    renameSync(`${launcher}.part`, launcher);
    symlinkSync(join('versions', X), join(root, 'current.part'));
    renameSync(join(root, 'current.part'), current);
  } catch (error) {
    for (const leftover of [part, join(root, 'current.part'), `${launcher}.part`]) rmSync(leftover, { recursive: true, force: true });
    throw error;
  }
  return { version: X, fetched, previous, removed: prune(versions, X, previous) };
}

/** Keep this version and the one it replaced (the way back), else the newest other; the rest goes. */
function prune(versions, now, previous) {
  const keep = new Set([now, ...(previous && previous !== now ? [previous] : [])]);
  for (const name of versionsIn(versions)) if (keep.size < KEPT) keep.add(name);
  const removed = versionsIn(versions).filter((name) => !keep.has(name));
  for (const name of removed) rmSync(join(versions, name), { recursive: true, force: true });
  return removed;
}
