// The page is a witness: its code never loads the half that acts.
// src/server and src/web may import src/work/core, which is pure, and nothing else of src/work.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';

const SRC = join(import.meta.dirname, '../../src');
const WITNESS = ['server', 'web'];

const scripts = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  return entry.isDirectory() ? scripts(path) : /\.(?:js|mjs|html)$/.test(entry.name) ? [path] : [];
});

// from '...', import '...', import('...'), require('...'), src="..." of a page: read wide rather than narrow.
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*|\bsrc\s*=\s*)(["'`])([^"'`\n]+)\1/g;

/** `["server/x.js imports ../work/cli.js", ...]` for every import of src/work outside src/work/core. */
function forbidden(src) {
  const work = join(src, 'work');
  const core = join(work, 'core');
  const inside = (path, dir) => path === dir || path.startsWith(dir + sep);
  const found = [];
  for (const part of WITNESS) {
    for (const file of scripts(join(src, part))) {
      for (const [, , specifier] of readFileSync(file, 'utf8').matchAll(SPECIFIER)) {
        if (!specifier.startsWith('.') && !specifier.startsWith('/')) {
          // the package by its own name: runline/work/... would be the same door
          if (/^runline\/(?:src\/)?work(?!\/core(?:\/|$))/.test(specifier)) found.push(`${relative(src, file)} imports ${specifier}`);
          continue;
        }
        const target = resolve(dirname(file), specifier);
        if (inside(target, work) && !inside(target, core)) found.push(`${relative(src, file)} imports ${specifier}`);
      }
    }
  }
  return found;
}

function planted(lines) {
  const src = join(mkdtempSync(join(tmpdir(), 'runline-boundary-')), 'src');
  for (const dir of ['server', 'web/views', 'work/core']) mkdirSync(join(src, dir), { recursive: true });
  for (const [file, text] of Object.entries(lines)) writeFileSync(join(src, file), text);
  return src;
}

test('src/server and src/web import nothing of src/work but its core', () => {
  assert.deepEqual(forbidden(SRC), []);
  assert.ok(scripts(join(SRC, 'server')).length > 3 && scripts(join(SRC, 'web')).length > 10, 'the folders of the page are read');
});

test('a planted import of the acting half is found, in every way of writing it', () => {
  const src = planted({
    'server/a.js': "import { workMain } from '../work/cli.js';\n",
    'server/b.js': "const { x } = await import('../work/check.js');\n",
    'web/c.js': 'import "../work/index.js";\n',
    'web/views/d.js': "export { x } from '../../work/machine/run.js';\n",
    'web/e.js': "import x from '../work';\n",
    'web/f.js': "import x from '../work/core/../cli.js';\n",
    'web/g.js': "import x from 'runline/work/cli.js';\n",
    'web/index.html': '<script type="module" src="../work/cli.js"></script>\n',
  });
  assert.deepEqual(forbidden(src).sort(), [
    'server/a.js imports ../work/cli.js',
    'server/b.js imports ../work/check.js',
    'web/c.js imports ../work/index.js',
    'web/e.js imports ../work',
    'web/f.js imports ../work/core/../cli.js',
    'web/g.js imports runline/work/cli.js',
    'web/index.html imports ../work/cli.js',
    'web/views/d.js imports ../../work/machine/run.js',
  ]);
});

test('the core, and everything outside src/work, may be imported', () => {
  const src = planted({
    'server/a.js': "import { nearest } from '../work/core/index.js';\nimport { merge } from '../core/index.js';\nimport { join } from 'node:path';\n",
    'web/b.js': "import { nearest } from '../work/core/words.js';\nimport x from './workshop.js';\nimport y from '../workers/x.js';\n",
    'web/views/c.js': "const x = await import('../../work/core');\n",
  });
  assert.deepEqual(forbidden(src), []);
});
