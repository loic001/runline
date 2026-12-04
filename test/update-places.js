// A runline repository in a temporary folder, with the tags a test makes: the source of an update.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { git } from './places.js';

const ROOT = join(import.meta.dirname, '..');

/**
 * A bare repository `source` (a local path, no network) with one tag vX.Y.Z per version. Each version
 * is a copy of this runline with its own package.json version and a CHANGELOG section.
 * `broken`: versions whose bin/runline.js prints nothing sensible, for the proof to refuse.
 */
export function release(top, versions, { broken = [] } = {}) {
  const work = join(top, 'release-work');
  const source = join(top, 'release-source.git');
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  git(work, ['init', '-q', '-b', 'main']);
  git(top, ['init', '-q', '--bare', '-b', 'main', source]);
  for (const version of versions) {
    for (const part of ['bin', 'src']) {
      rmSync(join(work, part), { recursive: true, force: true });
      cpSync(join(ROOT, part), join(work, part), { recursive: true });
    }
    writeFileSync(join(work, 'package.json'), JSON.stringify({ name: 'runline', version, type: 'module' }));
    const before = versions.slice(0, versions.indexOf(version) + 1).reverse().map((v) => `## ${v} (2027-01-0${versions.indexOf(v) + 1})\n\nChanges of ${v}.\n`);
    writeFileSync(join(work, 'CHANGELOG.md'), `# Changelog\n\n${before.join('\n')}`);
    if (broken.includes(version)) writeFileSync(join(work, 'bin/runline.js'), '#!/usr/bin/env node\nconsole.log("nonsense");\n');
    git(work, ['add', '-A']);
    git(work, ['commit', '-q', '-m', `Release ${version}`]);
    git(work, ['tag', `v${version}`]);
  }
  git(work, ['push', '-q', source, 'main', '--tags']);
  return { source, work };
}
