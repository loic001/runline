// Reads the imports of a tree of sources and follows them, for test/work/boundary.test.js.
// No parser of JavaScript: a small scanner that sets comments, strings and patterns apart,
// then looks for the forms an import can take. What it cannot read as a plain word is a
// fault, never a pass.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const SOURCES = /\.(?:js|mjs|cjs|html)$/;
const ENDINGS = ['', '.js', '.mjs', '.cjs', '/index.js', '/index.mjs', '/index.cjs'];
const BEFORE_A_PATTERN = new Set([...'(,=:[!&|?{};+-*%<>~^']);
const WORDS_BEFORE_A_PATTERN = /(?:^|[^\w$.])(?:return|typeof|case|in|of|void|delete|do|else|yield|await|throw)$/;

/**
 * The code without its comments, each string replaced by `'#n'` and each pattern by `/#/`.
 * Gives `{ code, strings }`; a string is `{ text, plain }`, `plain` false for a template with a hole.
 */
export function mask(source) {
  const strings = [];
  let code = '';
  let i = 0;
  const significant = () => code.trimEnd().at(-1);
  while (i < source.length) {
    const c = source[i];
    const next = source[i + 1];
    if (c === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i += 1;
    } else if (c === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2);
      code += ' ';
      i = end < 0 ? source.length : end + 2;
    } else if (c === '"' || c === "'" || c === '`') {
      let text = '';
      let plain = true;
      i += 1;
      while (i < source.length && source[i] !== c) {
        if (source[i] === '\\') {
          plain = false; // an escape is not a plain word: a path has none
          text += source[i + 1] ?? '';
          i += 2;
        } else if (c === '`' && source[i] === '$' && source[i + 1] === '{') {
          plain = false;
          let depth = 1;
          i += 2;
          while (i < source.length && depth) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') depth -= 1;
            i += 1;
          }
        } else if (c !== '`' && source[i] === '\n') break; // a quote that does not close on its line
        else {
          text += source[i];
          i += 1;
        }
      }
      i += 1;
      strings.push({ text, plain });
      code += `'#${strings.length - 1}'`;
    } else if (c === '/' && (significant() === undefined || BEFORE_A_PATTERN.has(significant()) || WORDS_BEFORE_A_PATTERN.test(code.trimEnd()))) {
      let inClass = false;
      i += 1;
      while (i < source.length && source[i] !== '\n' && (inClass || source[i] !== '/')) {
        if (source[i] === '\\') i += 1;
        else if (source[i] === '[') inClass = true;
        else if (source[i] === ']') inClass = false;
        i += 1;
      }
      i += 1;
      code += '/#/';
    } else {
      code += c;
      i += 1;
    }
  }
  return { code, strings };
}

const STRING = "'#(\\d+)'";
/**
 * What a source imports. Gives `{ edges, faults, uses }`: `edges` are specifiers written as
 * plain words, `{ specifier, dynamic }`; `faults` are words for what cannot be followed.
 */
export function importsOf(source, { html = false } = {}) {
  if (html) {
    const edges = [...source.matchAll(/<script\b[^>]*\bsrc\s*=\s*(["'])([^"']*)\1/gi)].map((m) => ({ specifier: m[2], dynamic: false }));
    const inline = [...source.matchAll(/<script\b[^>]*>([^]*?)<\/script>/gi)].map((m) => importsOf(m[1]));
    return { edges: [...edges, ...inline.flatMap((one) => one.edges)], faults: inline.flatMap((one) => one.faults), uses: inline.flatMap((one) => one.uses) };
  }
  const { code, strings } = mask(source);
  const edges = [];
  const faults = [];
  const add = (index, dynamic, what) => {
    const { text, plain } = strings[Number(index)];
    if (plain) edges.push({ specifier: text, dynamic });
    else faults.push(`${what} whose specifier is not a plain word`);
  };
  // import x from '...', export { x } from '...', export * from '...', import '...'
  for (const m of code.matchAll(new RegExp(`\\bfrom\\s*${STRING}`, 'g'))) add(m[1], false, 'an import');
  for (const m of code.matchAll(new RegExp(`\\bimport\\s*${STRING}`, 'g'))) add(m[1], false, 'an import');
  // import(...), require(...): a plain word and nothing else, or a fault
  for (const [call, what] of [['import', 'a dynamic import'], ['require', 'a require']]) {
    for (const m of code.matchAll(new RegExp(`(?<![\\w$.])${call}\\s*\\(\\s*(?:${STRING}\\s*[,)])?`, 'g'))) {
      if (m[1] === undefined) faults.push(`${what} whose specifier is not a plain word`);
      else add(m[1], true, what);
    }
  }
  if (/\bcreateRequire\b/.test(code)) faults.push('createRequire');
  const uses = [['process', /(?<![\w$.])process\b/], ['fetch', /(?<![\w$.])fetch\s*\(/], ['eval', /(?<![\w$.])eval\s*\(/], ['Function', /\bnew\s+Function\b/], ['globalThis', /\bglobalThis\b/]]
    .filter(([, shape]) => shape.test(code)).map(([name]) => name);
  return { edges, faults, uses, dynamic: /(?<![\w$.])(?:import|require)\s*\(/.test(code) };
}

const sources = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  return entry.isDirectory() ? sources(path) : SOURCES.test(entry.name) ? [path] : [];
}) : []);
const inside = (path, dir) => path === dir || path.startsWith(dir + sep);
const isFile = (path) => existsSync(path) && statSync(path).isFile();

/** Where a specifier leads from a file: `{ path }` in the tree, `{ builtin }`, or `{ outside }` for another package. */
function resolveFrom(root, file, specifier) {
  const found = (base) => ENDINGS.map((ending) => base + ending).find(isFile) ?? base;
  if (specifier.startsWith('.') || specifier.startsWith('/')) return { path: found(resolve(dirname(file), specifier)) };
  if (specifier === 'runline' || specifier.startsWith('runline/')) {
    // the package by its own name: a door of its exports, or a path in it
    const rest = specifier.slice('runline'.length);
    let exported = null;
    try {
      exported = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).exports?.[`.${rest}`] ?? null;
    } catch {
      exported = null;
    }
    return { path: found(resolve(root, typeof exported === 'string' ? exported : `.${rest || '/src/core/index.js'}`)) };
  }
  return specifier.startsWith('node:') || !specifier.includes('/') || /^(?:fs|path|util|stream|dns|timers|readline|worker_threads)\//.test(specifier) ? { builtin: specifier } : { outside: specifier };
}

/**
 * Every road from a file of src/server or src/web to src/work outside src/work/core, and
 * every import on those roads that cannot be followed. `["src/server/a.js > src/hosts/index.js > src/work/cli.js", ...]`.
 */
export function violations(root) {
  const src = join(root, 'src');
  const work = join(src, 'work');
  const core = join(work, 'core');
  const name = (path) => relative(root, path).split(sep).join('/');
  const found = [];
  const seen = new Set();
  const queue = [...sources(join(src, 'server')), ...sources(join(src, 'web'))].map((file) => ({ file, road: [file] }));
  for (const { file } of queue) seen.add(file);
  for (let at = 0; at < queue.length; at += 1) {
    const { file, road } = queue[at];
    const told = road.map(name).join(' > ');
    const { edges, faults } = importsOf(readFileSync(file, 'utf8'), { html: file.endsWith('.html') });
    for (const fault of faults) found.push(`${told}: ${fault}`);
    for (const { specifier } of edges) {
      const { path } = resolveFrom(root, file, specifier);
      if (!path) continue;
      if (inside(path, work) && !inside(path, core)) found.push(`${told} > ${name(path)}`);
      else if (isFile(path) && SOURCES.test(path) && !seen.has(path)) {
        seen.add(path);
        queue.push({ file: path, road: [...road, path] });
      }
    }
  }
  return [...new Set(found)];
}

/** The builtins of Node that src/work/core may import: none today. It reads no file and starts nothing. */
export const CORE_BUILTINS = [];

/** What makes src/work/core less than pure: an import of anything but itself, anything dynamic, a global that acts. */
export function impurities(root) {
  const core = join(root, 'src/work/core');
  const name = (path) => relative(root, path).split(sep).join('/');
  const found = [];
  for (const file of sources(core)) {
    const { edges, faults, uses, dynamic } = importsOf(readFileSync(file, 'utf8'));
    for (const fault of faults) found.push(`${name(file)}: ${fault}`);
    if (dynamic) found.push(`${name(file)}: a dynamic import or a require, which the core never needs`);
    for (const use of uses) found.push(`${name(file)} uses ${use}`);
    for (const { specifier } of edges) {
      const { path, builtin } = resolveFrom(root, file, specifier);
      if (builtin !== undefined) {
        if (!CORE_BUILTINS.includes(builtin)) found.push(`${name(file)} imports ${builtin}`);
      } else if (!path || !specifier.startsWith('.')) found.push(`${name(file)} imports ${specifier}`);
      else if (!inside(path, core)) found.push(`${name(file)} imports ${specifier}, outside the core`);
    }
  }
  return found;
}
