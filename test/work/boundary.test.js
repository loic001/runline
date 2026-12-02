// The page is a witness: its code never loads the half that acts.
// From every file of src/server and src/web, the imports are followed as far as they go:
// none may reach src/work outside src/work/core, by any road. And src/work/core is pure:
// it imports nothing but itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { impurities, violations } from './imports.js';

const ROOT = join(import.meta.dirname, '../..');

/** A tree with an innocent page, an acting half and a pure core, plus the files given. */
function planted(files) {
  const root = mkdtempSync(join(tmpdir(), 'runline-boundary-'));
  const all = {
    'src/server/index.js': "import { join } from 'node:path';\nexport const a = join('a', 'b');\n",
    'src/web/main.js': "import './views/list.js';\n",
    'src/web/views/list.js': 'export const list = [];\n',
    'src/web/index.html': '<script type="module" src="main.js"></script>\n',
    'src/hosts/index.js': "export { nearest } from '../work/core/index.js';\n",
    'src/work/cli.js': "import { spawn } from 'node:child_process';\nexport const act = () => spawn('true');\n",
    'src/work/core/index.js': "export { nearest } from './words.js';\n",
    'src/work/core/words.js': 'export const nearest = () => null;\n',
    ...files,
  };
  for (const [file, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
}
const found = (files) => violations(planted(files));

test('the page of this repository reaches nothing of src/work but its core, and the core is pure', () => {
  assert.deepEqual(violations(ROOT), []);
  assert.deepEqual(impurities(ROOT), []);
});

test('a tree without fault is found without fault: the core may be imported, straight or through another folder', () => {
  assert.deepEqual(found({}), []);
  assert.deepEqual(impurities(planted({})), []);
  assert.deepEqual(found({
    'src/server/a.js': "import { nearest } from '../work/core/index.js';\nimport { merge } from '../hosts/index.js';\nconst words = await import('../work/core/words.js');\n",
    'src/web/b.mjs': 'import { nearest } from "../work/core/words.js";\nimport x from \'./workshop.js\';\nimport y from "../workers/x.js";\n',
    'src/web/workshop.js': 'export default 1;\n',
    'src/workers/x.js': 'export default 1;\n',
    // words that look like imports, in a string, a comment and a pattern, are no imports
    'src/web/c.js': "const said = \"import x from '../work/cli.js'\";\n// import y from '../work/cli.js';\n/* await import('../work/cli.js') */\nconst quote = /[\"'`]/;\nconst half = 4 / 2; // a division, then '../work/cli.js'\nexport { said, quote, half };\n",
  }), []);
});

const EVASIONS = {
  'a static import': ["import { act } from '../work/cli.js';\n", /src\/server\/x\.js > src\/work\/cli\.js/],
  'double quotes': ['import { act } from "../work/cli.js";\n', /> src\/work\/cli\.js/],
  'a side effect import': ["import '../work/cli.js';\n", /> src\/work\/cli\.js/],
  'over several lines': ["import {\n  act,\n} from\n  '../work/cli.js';\n", /> src\/work\/cli\.js/],
  'a re-export': ["export { act } from '../work/cli.js';\n", /> src\/work\/cli\.js/],
  'a re-export of all': ["export * from '../work/cli.js';\n", /> src\/work\/cli\.js/],
  'a dynamic import of a plain word': ["const { act } = await import('../work/cli.js');\n", /> src\/work\/cli\.js/],
  'a dynamic import in backticks': ['const { act } = await import(`../work/cli.js`);\n', /> src\/work\/cli\.js/],
  'a comment before the specifier': ["const { act } = await import(/* the core */ '../work/cli.js');\nimport x from /* core */ '../work/cli.js';\n", /> src\/work\/cli\.js/],
  'a comment that names the core, above': ["// import { nearest } from '../work/core/index.js';\nimport { act } from '../work/cli.js';\n", /> src\/work\/cli\.js/],
  'a pattern with a quote, above': ["const quote = /[\"'`]/;\nimport { act } from '../work/cli.js';\n", /> src\/work\/cli\.js/],
  'a variable specifier': ["const where = '../work/cli.js';\nconst { act } = await import(where);\n", /src\/server\/x\.js: a dynamic import whose specifier is not a plain word/],
  'import(new URL())': ["const { act } = await import(new URL('../work/cli.js', import.meta.url));\n", /a dynamic import whose specifier is not a plain word/],
  'a joined path': ["const { act } = await import('../wo' + 'rk/cli.js');\n", /a dynamic import whose specifier is not a plain word/],
  'a template with a hole': ["const part = 'work';\nconst { act } = await import(`../${part}/cli.js`);\n", /a dynamic import whose specifier is not a plain word/],
  'require of a variable': ["const where = '../work/cli.js';\nconst { act } = require(where);\n", /a require whose specifier is not a plain word/],
  'require of a plain word': ["const { act } = require('../work/cli.js');\n", /> src\/work\/cli\.js/],
  'createRequire': ["import { createRequire } from 'node:module';\nconst load = createRequire(import.meta.url);\nconst { act } = load('../work/cli.js');\n", /src\/server\/x\.js: createRequire/],
  'through the core and back': ["import { act } from '../work/core/../cli.js';\n", /> src\/work\/cli\.js/],
  'the folder of the acting half': ["import x from '../work';\n", /> src\/work/],
  'without its ending': ["import { act } from '../work/cli';\n", /> src\/work\/cli/],
  'the package by its own name': ["import { act } from 'runline/src/work/cli.js';\n", /> src\/work\/cli\.js/],
  'the package by its own name, by a door of its exports': ["import { act } from 'runline/acting';\n", /> src\/work\/cli\.js/],
};

test('every way to reach the acting half from the page is found', () => {
  for (const [name, [text, said]] of Object.entries(EVASIONS)) {
    for (const file of ['src/server/x.js', 'src/web/views/x.js', 'src/web/x.mjs', 'src/server/x.cjs']) {
      const got = found({ [file]: text.replaceAll("'../work", file.includes('views') ? "'../../work" : "'../work").replaceAll('"../work', file.includes('views') ? '"../../work' : '"../work').replaceAll('`../', file.includes('views') ? '`../../' : '`../'), 'package.json': '{ "name": "runline", "exports": { ".": "./src/core/index.js", "./acting": "./src/work/cli.js" } }' });
      assert.equal(got.length, 1, `${name} in ${file}: ${JSON.stringify(got)}`);
      assert.match(got[0], new RegExp(said.source.replace('src\\/server\\/x\\.js', file.replaceAll('/', '\\/').replaceAll('.', '\\.'))), `${name} in ${file}`);
    }
  }
  // in the page itself
  assert.match(found({ 'src/web/index.html': '<script type="module" src="../work/cli.js"></script>\n' }).join(), /src\/web\/index\.html > src\/work\/cli\.js/);
  assert.match(found({ 'src/web/index.html': "<script type=\"module\">\nimport { act } from '../work/cli.js';\n</script>\n" }).join(), /src\/web\/index\.html > src\/work\/cli\.js/);
});

test('a road through other folders is followed to its end, and told whole', () => {
  // a re-export through src/hosts/index.js
  assert.deepEqual(found({ 'src/server/x.js': "import { act } from '../hosts/index.js';\n", 'src/hosts/index.js': "export { act } from '../work/cli.js';\n" }), ['src/server/x.js > src/hosts/index.js > src/work/cli.js']);
  // the index of the core re-exporting the acting half
  assert.deepEqual(found({ 'src/web/x.js': "import { act } from '../work/core/index.js';\n", 'src/work/core/index.js': "export { nearest } from './words.js';\nexport * from '../cli.js';\n" }), ['src/web/x.js > src/work/core/index.js > src/work/cli.js']);
  // three steps, the last one dynamic
  assert.deepEqual(found({
    'src/web/main.js': "import './views/list.js';\n",
    'src/web/views/list.js': "import '../../hosts/index.js';\n",
    'src/hosts/index.js': "export * from './deep.js';\n",
    'src/hosts/deep.js': "export const later = () => import('../work/cli.js');\n",
  }), ['src/web/views/list.js > src/hosts/index.js > src/hosts/deep.js > src/work/cli.js'], 'from the nearest file of the page');
  // on the road too, a specifier that is not a plain word is a fault
  assert.match(found({ 'src/server/x.js': "import '../hosts/index.js';\n", 'src/hosts/index.js': "const where = './x.js';\nexport const later = () => import(where);\n" }).join(), /src\/server\/x\.js > src\/hosts\/index\.js: a dynamic import whose specifier is not a plain word/);
  // a circle of imports ends
  assert.deepEqual(found({ 'src/server/x.js': "import './y.js';\n", 'src/server/y.js': "import './x.js';\n" }), []);
});

test('the core imports nothing but itself: no builtin that acts, no other folder, nothing dynamic', () => {
  const impure = (text) => impurities(planted({ 'src/work/core/x.js': text }));
  assert.deepEqual(impure("import { nearest } from './words.js';\nexport { nearest } from './index.js';\n"), []);
  assert.match(impure("import { spawn } from 'node:child_process';\n").join(), /src\/work\/core\/x\.js imports node:child_process/);
  assert.match(impure("import { writeFile } from 'node:fs/promises';\n").join(), /imports node:fs\/promises/);
  assert.match(impure("import { readFileSync } from 'fs';\n").join(), /imports fs/);
  assert.match(impure("import { act } from '../cli.js';\n").join(), /imports \.\.\/cli\.js, outside the core/);
  assert.match(impure("export * from '../../hosts/index.js';\n").join(), /outside the core/);
  assert.match(impure("import x from 'runline/hosts';\n").join(), /imports runline\/hosts/);
  assert.match(impure("export const later = () => import('./words.js');\n").join(), /a dynamic import/);
  assert.match(impure("const where = 'node:fs';\nexport const later = () => import(where);\n").join(), /a dynamic import/);
  assert.match(impure("const fs = require('node:fs');\n").join(), /a require/);
  assert.match(impure("import { createRequire } from './words.js';\n").join(), /createRequire/);
  assert.match(impure('export const env = () => process.env.HOME;\n').join(), /uses process/);
  assert.match(impure("export const get = () => fetch('http://127.0.0.1');\n").join(), /uses fetch/);
  assert.match(impure("export const run = (text) => eval(text);\n").join(), /uses eval/);
  assert.deepEqual(impure("// process.env, fetch(), require('fs') in a comment\nexport const words = 'process.exit and import(\"node:fs\")';\n"), []);
});
