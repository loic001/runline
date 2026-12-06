// A runline repository in a temporary folder, with the commits on main a test makes: the source of an update.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { git } from './places.js';

const ROOT = join(import.meta.dirname, '..');

/**
 * A bare repository `source` (a local path, no network) whose main has `count` commits, each a copy of this
 * runline's bin/, src/ and package.json. `broken`: the indexes of commits whose bin/runline.js prints nonsense,
 * for the proof to refuse. `commit()` pushes one more. Gives `{ source, commits, commit }`, commits oldest first.
 */
export function branch(top, count = 1, { broken = [] } = {}) {
  const work = join(top, `main-work-${Math.random().toString(36).slice(2, 8)}`);
  const source = `${work}.git`;
  mkdirSync(work, { recursive: true });
  git(work, ['init', '-q', '-b', 'main']);
  git(top, ['init', '-q', '--bare', '-b', 'main', source]);
  const commits = [];
  const commit = ({ broken: bad = false } = {}) => {
    for (const part of ['bin', 'src']) {
      rmSync(join(work, part), { recursive: true, force: true });
      cpSync(join(ROOT, part), join(work, part), { recursive: true });
    }
    cpSync(join(ROOT, 'package.json'), join(work, 'package.json'));
    writeFileSync(join(work, 'NOTE'), `commit ${commits.length}\n`);
    if (bad) writeFileSync(join(work, 'bin/runline.js'), '#!/usr/bin/env node\nconsole.log("nonsense");\n');
    git(work, ['add', '-A']);
    git(work, ['commit', '-q', '-m', `Commit ${commits.length}`]);
    git(work, ['push', '-q', source, 'main', 'main:stable']);
    const id = git(work, ['rev-parse', 'HEAD']).trim();
    commits.push(id);
    return id;
  };
  for (let i = 0; i < count; i += 1) commit({ broken: broken.includes(i) });
  return { source, commits, commit };
}

/** 12 hex digits: the folder name of a commit. */
export const short = (id) => id.slice(0, 12);
