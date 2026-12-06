// Versions are tags vX.Y.Z; what changed is the sections of CHANGELOG.md. Pure.

const VERSION = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** `[x, y, z]` of 'X.Y.Z' or 'vX.Y.Z', else null. */
export function parse(text) {
  const found = typeof text === 'string' ? VERSION.exec(text) : null;
  return found && [Number(found[1]), Number(found[2]), Number(found[3])];
}

/** Negative, zero or positive, as numbers: 0.10.0 is after 0.9.0. Both must be versions. */
export const compare = (a, b) => {
  const [x, y] = [parse(a), parse(b)];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

/** 'X.Y.Z' of a valid version, with or without its v. */
export const plain = (text) => parse(text)?.join('.') ?? null;

/** The greatest version among tag names, as 'X.Y.Z'; null when none is a version. Other tags are ignored. */
export function newest(tags) {
  const versions = tags.filter((tag) => parse(tag)).map(plain);
  return versions.length ? versions.reduce((a, b) => (compare(a, b) >= 0 ? a : b)) : null;
}

/** The sections `## X.Y.Z (...)` of a changelog, in the order written: `{ version, text }`. */
export function sections(log) {
  const found = [];
  for (const line of String(log).split('\n')) {
    const head = /^## (\S+)/.exec(line);
    if (head) found.push({ version: plain(head[1]), lines: [line] });
    else if (/^## /.test(line)) found.push({ version: null, lines: [line] });
    else found.at(-1)?.lines.push(line);
  }
  return found.filter((s) => s.version).map((s) => ({ version: s.version, text: s.lines.join('\n').trim() }));
}

/** The sections after the older of the two versions up to the newer one, newest first: what an update brings, or a way back leaves. */
export function between(log, a, b) {
  const [low, high] = compare(a, b) <= 0 ? [a, b] : [b, a];
  return sections(log).filter((s) => compare(s.version, low) > 0 && compare(s.version, high) <= 0).sort((x, y) => compare(y.version, x.version));
}

// Since 2026-12-06 an installed runline follows the branch main: its version there is a commit.
const REVISION = /^[0-9a-f]{40}$/;

/** True for a full commit id, 40 lower-case hex digits. */
export const isRevision = (text) => typeof text === 'string' && REVISION.test(text);

/** The 12 first digits: the name of its folder under ~/.runline/versions and what a person reads. */
export const short = (revision) => revision.slice(0, 12);
