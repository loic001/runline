// Which commit of the branch main is the latest, asked of the source and kept in ~/.runline/update.json.
// It never throws and never stops a command: a failed check keeps the last known answer and is tried again.

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { git as runGit } from '../work/git.js';
import { isRevision, short } from './version.js';

/** How often a command that runs long asks again: a push to main reaches the fleet within this. */
export const EVERY = 5 * 60 * 1000;
/** The branch the CI moves to a commit of main once its tests pass (.github/workflows/test.yml): what installs follow. */
export const BRANCH = 'stable';
const ROOT = join(import.meta.dirname, '../..');
const PACKAGE = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

export const currentVersion = () => PACKAGE.version;

/**
 * The commit this runline was installed from: the file REVISION that an install writes. Null in a clone
 * someone works in, which never updates itself (git pull is theirs).
 */
export function currentRevision(root = ROOT) {
  try {
    const text = readFileSync(join(root, 'REVISION'), 'utf8').trim();
    return isRevision(text) ? text : null;
  } catch {
    return null;
  }
}

export const cachePath = (home) => join(home, '.runline', 'update.json');
/** RUNLINE_SOURCE, else the repository of package.json. */
export const sourceOf = (env = process.env) => env.RUNLINE_SOURCE || PACKAGE.repository.url;
/** RUNLINE_UPDATE_CHECK=off: no check, no install, no restart, on every command. */
export const isOff = (env = process.env) => env.RUNLINE_UPDATE_CHECK === 'off';

/** The commit at the head of BRANCH (stable) of the source. Throws with what git said. */
export async function latestOf(source, { git = runGit, timeoutMs = 15_000 } = {}) {
  const { code, out, err } = await git(tmpdir(), ['ls-remote', '--', source, `refs/heads/${BRANCH}`], { timeoutMs });
  if (code !== 0) throw new Error(err.trim().split('\n').at(-1) || `git ls-remote exited ${code}`);
  const found = /^([0-9a-f]{40})\trefs\/heads\//m.exec(out)?.[1];
  if (!found) throw new Error(`${source} has no branch ${BRANCH}`);
  return found;
}

/** `{ current, latest }` (12 digits each) when main moved past this install, else null. */
export const noticeOf = (cache, current) => (current && cache?.latest && cache.latest !== current ? { current: short(current), latest: short(cache.latest) } : null);

/** The cache as written by `refresh`, or null: a file that is not exactly that is no cache. */
export function readCache(home) {
  let raw;
  try {
    raw = JSON.parse(readFileSync(cachePath(home), 'utf8'));
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || !Number.isFinite(raw.checkedAt)) return null;
  if (raw.latest !== null && !isRevision(raw.latest)) return null;
  return { checkedAt: raw.checkedAt, latest: raw.latest, ...(raw.failed === true && { failed: true }) };
}

/** What a one-shot command does: read the cache, nothing else. */
export const readNotice = ({ home, env = process.env, current = currentRevision() }) => (isOff(env) ? null : noticeOf(readCache(home), current));

function writeCache(home, cache) {
  const path = cachePath(home);
  const part = `${path}.${process.pid}.part`;
  try {
    mkdirSync(join(home, '.runline'), { recursive: true });
    writeFileSync(part, `${JSON.stringify(cache)}\n`);
    renameSync(part, path);
  } catch {
    try {
      rmSync(part, { force: true });
    } catch {
      // nothing was written, and the check goes on
    }
  }
}

/**
 * Ask the source unless it was asked within `every`. Gives `{ notice, latest, error? }` and never throws:
 * `error` is what a failed check said; the cache keeps the last known answer and the time of this try.
 * `force`: ask now, whatever the time and the switch (a check the person asked for).
 */
export async function refresh({ home, env = process.env, now = Date.now, current = currentRevision(), source = sourceOf(env), git = runGit, force = false, every = EVERY }) {
  try {
    if (isOff(env) && !force) return { notice: null, latest: null };
    const before = readCache(home);
    const at = now();
    if (!force && before && before.checkedAt <= at && at - before.checkedAt < every) return { notice: noticeOf(before, current), latest: before.latest };
    try {
      const latest = await latestOf(source, { git });
      writeCache(home, { checkedAt: at, latest });
      return { notice: noticeOf({ latest }, current), latest };
    } catch (error) {
      writeCache(home, { checkedAt: at, latest: before?.latest ?? null, failed: true });
      return { notice: noticeOf(before, current), latest: before?.latest ?? null, error: `the check for a new version failed: ${String(error.message).slice(0, 200)}` };
    }
  } catch (error) {
    return { notice: null, latest: null, error: String(error?.message ?? error).slice(0, 200) };
  }
}
