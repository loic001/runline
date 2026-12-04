// Which version is the latest, asked at most once a day and kept in ~/.runline/update.json.
// It never throws and never stops a command: a failed check is kept as failed and tried again tomorrow.

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { git as runGit } from '../work/git.js';
import { compare, newest, parse } from './version.js';

export const DAY = 24 * 60 * 60 * 1000;
const PACKAGE = JSON.parse(readFileSync(join(import.meta.dirname, '../../package.json'), 'utf8'));

export const currentVersion = () => PACKAGE.version;
export const cachePath = (home) => join(home, '.runline', 'update.json');
/** RUNLINE_SOURCE, else the repository of package.json. */
export const sourceOf = (env = process.env) => env.RUNLINE_SOURCE || PACKAGE.repository.url;
/** The automatic check, turned off for every command. */
export const isOff = (env = process.env) => env.RUNLINE_UPDATE_CHECK === 'off';

/** The greatest tag vX.Y.Z of the source, as 'X.Y.Z', or null when it has none. Throws with what git said. */
export async function latestOf(source, { git = runGit, timeoutMs = 15_000 } = {}) {
  const { code, out, err } = await git(tmpdir(), ['ls-remote', '--tags', '--refs', '--', source], { timeoutMs });
  if (code !== 0) throw new Error(err.trim().split('\n').at(-1) || `git ls-remote exited ${code}`);
  return newest(out.split('\n').map((line) => /\trefs\/tags\/(\S+)$/.exec(line)?.[1]).filter(Boolean));
}

/** `{ current, latest }` when the latest is newer, else null. */
export const noticeOf = (cache, current) => (cache?.latest && compare(cache.latest, current) > 0 ? { current, latest: cache.latest } : null);

/** The cache as written by `refresh`, or null: a file that is not exactly that is no cache. */
export function readCache(home) {
  let raw;
  try {
    raw = JSON.parse(readFileSync(cachePath(home), 'utf8'));
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || !Number.isFinite(raw.checkedAt)) return null;
  if (raw.latest !== null && !parse(raw.latest)) return null;
  if (raw.latest === undefined) return null;
  return { checkedAt: raw.checkedAt, latest: raw.latest, ...(raw.failed === true && { failed: true }) };
}

/** What a one-shot command does: read the cache, nothing else. */
export const readNotice = ({ home, env = process.env, current = currentVersion() }) => (isOff(env) ? null : noticeOf(readCache(home), current));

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
 * Ask the source unless it was asked within a day. Gives `{ notice, error? }` and never throws:
 * `error` is what a failed check said, the cache keeps the last known answer and the time of this try.
 * `force`: ask now, whatever the day and the switch (a check the person asked for).
 */
export async function refresh({ home, env = process.env, now = Date.now, current = currentVersion(), source = sourceOf(env), git = runGit, force = false }) {
  try {
    if (isOff(env) && !force) return { notice: null };
    const before = readCache(home);
    const at = now();
    if (!force && before && before.checkedAt <= at && at - before.checkedAt < DAY) return { notice: noticeOf(before, current) };
    try {
      const latest = await latestOf(source, { git });
      writeCache(home, { checkedAt: at, latest });
      return { notice: noticeOf({ latest }, current) };
    } catch (error) {
      writeCache(home, { checkedAt: at, latest: before?.latest ?? null, failed: true });
      return { notice: noticeOf(before, current), error: `the check for a new version failed: ${String(error.message).slice(0, 200)}` };
    }
  } catch (error) {
    return { notice: null, error: String(error?.message ?? error).slice(0, 200) };
  }
}
