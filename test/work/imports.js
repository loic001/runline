// Reads the imports of a tree of sources and follows them, for test/work/boundary.test.js.
//
// What it is for: to stop a coupling made by accident, in an honest change. It is not a
// wall against code written to get through. It is no parser of JavaScript: a small scanner
// sets comments, strings and patterns apart, then looks for the forms an import can take.
// What it cannot read as a plain word is a fault, and where it cannot be sure of its place
// in a file, that file is a fault: never a pass.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

/** Sources: .js, .mjs, .cjs, .jsx, .html, and files with no ending at all. */
const isSource = (name) => /\.(?:js|mjs|cjs|jsx|html)$/.test(name) || !name.includes('.');
const ENDINGS = ['', '.js', '.mjs', '.cjs', '.jsx', '/index.js', '/index.mjs', '/index.cjs'];
const BEFORE_A_PATTERN = new Set([...'(,=:[!&|?{};+-*%<>~^']);
const WORDS_BEFORE_A_PATTERN = /(?:^|[^\w$.])(?:return|typeof|case|in|of|void|delete|do|else|yield|await|throw)$/;
const UNSURE = 'the scanner cannot tell its place in this file';
const CLOSES = { ')': '(', ']': '[', '}': '{' };

/**
 * The code without its comments, each string replaced by `'#n'` and each pattern by `/#/`.
 * Gives `{ code, strings, unsure }`; a string is `{ text, plain }`, `plain` false for a
 * template with a hole or a string with an escape. `unsure` is true when a string, a
 * comment or a pattern does not end where it must, or when brackets do not pair up:
 * the scanner then lost its place somewhere, and nothing it read can be believed.
 */
export function mask(source) {
  const strings = [];
  let code = '';
  let unsure = false;
  let i = 0;
  const significant = () => code.trimEnd().at(-1);

  /** Reads code up to the end, or up to the brace that closes the hole of a template. */
  function read(inHole) {
    let depth = 0;
    while (i < source.length) {
      const c = source[i];
      const next = source[i + 1];
      if (inHole && c === '}' && depth === 0) return true;
      if (c === '{') depth += 1;
      if (c === '}') depth -= 1;
      if (c === '/' && next === '/') {
        while (i < source.length && source[i] !== '\n') i += 1;
      } else if (c === '/' && next === '*') {
        const end = source.indexOf('*/', i + 2);
        if (end < 0) unsure = true;
        code += ' ';
        i = end < 0 ? source.length : end + 2;
      } else if (c === '"' || c === "'") {
        let text = '';
        let plain = true;
        i += 1;
        while (i < source.length && source[i] !== c && source[i] !== '\n') {
          if (source[i] === '\\') {
            plain = false; // an escape is not a plain word: a path has none
            i += 1;
          }
          text += source[i] ?? '';
          i += 1;
        }
        if (source[i] !== c) unsure = true; // a quote that does not close on its line
        i += 1;
        strings.push({ text, plain });
        code += `'#${strings.length - 1}'`;
      } else if (c === '`') {
        let text = '';
        let plain = true;
        const at = strings.length;
        strings.push(null);
        i += 1;
        while (i < source.length && source[i] !== '`') {
          if (source[i] === '\\') {
            plain = false;
            i += 2;
          } else if (source[i] === '$' && source[i + 1] === '{') {
            // the hole holds code: it is read as code, and may hold an import
            plain = false;
            i += 2;
            code += ' (';
            if (!read(true)) unsure = true;
            code += ') ';
            i += 1;
          } else {
            text += source[i];
            i += 1;
          }
        }
        if (source[i] !== '`') unsure = true;
        i += 1;
        strings[at] = { text, plain };
        code += `'#${at}'`;
      } else if (c === '/' && (significant() === undefined || BEFORE_A_PATTERN.has(significant()) || WORDS_BEFORE_A_PATTERN.test(code.trimEnd()))) {
        let inClass = false;
        i += 1;
        while (i < source.length && source[i] !== '\n' && (inClass || source[i] !== '/')) {
          if (source[i] === '\\') i += 1;
          else if (source[i] === '[') inClass = true;
          else if (source[i] === ']') inClass = false;
          i += 1;
        }
        if (source[i] !== '/') unsure = true; // a pattern ends on its line
        i += 1;
        code += '/#/';
      } else {
        code += c;
        i += 1;
      }
    }
    return false;
  }
  read(false);

  // Brackets that do not pair up: a quote, a pattern or a division was taken for another.
  const open = [];
  for (const c of code) {
    if (c === '(' || c === '[' || c === '{') open.push(c);
    else if (c in CLOSES && open.pop() !== CLOSES[c]) unsure = true;
  }
  if (open.length) unsure = true;
  return { code, strings, unsure };
}

const STRING = "'#(\\d+)'";
const NOT_A_MEMBER = '(?<![\\w$.])';
/** Ways to load or make code that a scanner cannot follow: faults in the page, and in the core. */
const USES = [
  ['eval', /\beval\b/],
  ['Function', /\bFunction\b/],
  ['getBuiltinModule', /\bgetBuiltinModule\b/],
  ['Worker', /\bnew\s+(?:Shared)?Worker\b/],
];
/** Globals that act: faults in the core, which is pure. */
const ACTS = [['process', new RegExp(`${NOT_A_MEMBER}process\\b`)], ['fetch', new RegExp(`${NOT_A_MEMBER}fetch\\s*\\(`)], ['globalThis', /\bglobalThis\b/]];

/**
 * What a source imports. Gives `{ edges, faults, uses, acts, dynamic }`: `edges` are
 * specifiers written as plain words, `{ specifier, dynamic }`; `faults` are words for what
 * cannot be followed; `uses` and `acts` name what a strict reading refuses.
 */
export function importsOf(source, { html = false } = {}) {
  if (html) {
    const edges = [...source.matchAll(/<script\b[^>]*\bsrc\s*=\s*(["'])([^"']*)\1/gi)].map((m) => ({ specifier: m[2], dynamic: false }));
    const inline = [...source.matchAll(/<script\b[^>]*>([^]*?)<\/script>/gi)].map((m) => importsOf(m[1]));
    const all = (key) => inline.flatMap((one) => one[key]);
    return { edges: [...edges, ...all('edges')], faults: all('faults'), uses: all('uses'), acts: all('acts'), dynamic: inline.some((one) => one.dynamic) };
  }
  const { code, strings, unsure } = mask(source);
  const edges = [];
  const faults = unsure ? [UNSURE] : [];
  const add = (index, dynamic, what) => {
    const { text, plain } = strings[Number(index)];
    if (!plain) faults.push(`${what} whose specifier is not a plain word`);
    else if (text.startsWith('#')) faults.push(`a specifier that begins with #, ${text.slice(0, 40)}: the imports of package.json are not followed`);
    else if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !text.startsWith('node:')) faults.push('a specifier that is an address: it is not followed');
    else edges.push({ specifier: text, dynamic });
  };
  // import x from '...', export { x } from '...', export * from '...', import '...'
  for (const m of code.matchAll(new RegExp(`\\bfrom\\s*${STRING}`, 'g'))) add(m[1], false, 'an import');
  for (const m of code.matchAll(new RegExp(`${NOT_A_MEMBER}import\\s*${STRING}`, 'g'))) add(m[1], false, 'an import');
  // import(...), require(...): a plain word and nothing else, or a fault
  let plainRequires = 0;
  for (const [call, what] of [['import', 'a dynamic import'], ['require', 'a require']]) {
    for (const m of code.matchAll(new RegExp(`${NOT_A_MEMBER}${call}\\s*\\(\\s*(?:${STRING}\\s*[,)])?`, 'g'))) {
      if (m[1] === undefined) faults.push(`${what} whose specifier is not a plain word`);
      else {
        add(m[1], true, what);
        if (call === 'require') plainRequires += 1;
      }
    }
  }
  if (/\bcreateRequire\b/.test(code)) faults.push('createRequire');
  const uses = USES.filter(([, shape]) => shape.test(code)).map(([name]) => name);
  // require as a value, module.require, require.resolve: every mention that is not require('a plain word')
  if ((code.match(/\brequire\b/g) ?? []).length > plainRequires) uses.push('require other than with a plain word');
  const acts = ACTS.filter(([, shape]) => shape.test(code)).map(([name]) => name);
  return { edges, faults, uses, acts, dynamic: new RegExp(`${NOT_A_MEMBER}(?:import|require)\\s*\\(`).test(code) };
}

const inside = (path, dir) => path === dir || path.startsWith(dir + sep);
const isFile = (path) => existsSync(path) && statSync(path).isFile();

/** Every file and every link below a folder: `{ files, links }`. A link is not followed. */
function walk(dir, found = { files: [], links: [] }) {
  if (!existsSync(dir)) return found;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink()) found.links.push(path);
    else if (entry.isDirectory()) walk(path, found);
    else if (entry.isFile()) found.files.push(path);
  }
  return found;
}
const sources = (dir) => walk(dir).files.filter((path) => isSource(path.split(sep).at(-1)));

/** Every string an entry of `exports` may lead to, whatever its conditions. */
const targets = (entry) => (typeof entry === 'string' ? [entry] : Array.isArray(entry) ? entry.flatMap(targets) : entry && typeof entry === 'object' ? Object.values(entry).flatMap(targets) : []);

/** Where a specifier leads from a file: `{ paths }` in the tree, or `{ builtin }`, or `{ outside }` for another package. */
function resolveFrom(root, file, specifier) {
  const found = (base) => ENDINGS.map((ending) => base + ending).find(isFile) ?? base;
  if (specifier.startsWith('.') || specifier.startsWith('/')) return { paths: [found(resolve(dirname(file), specifier))] };
  if (specifier === 'runline' || specifier.startsWith('runline/')) {
    // the package by its own name: a door of its exports, whatever its conditions, or a path in it
    const rest = specifier.slice('runline'.length);
    let exported = [];
    try {
      const { exports } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
      exported = targets(typeof exports === 'string' ? (rest ? null : exports) : exports?.[`.${rest}`]);
    } catch {
      exported = [];
    }
    return { paths: (exported.length ? exported : [`.${rest || '/src/core/index.js'}`]).map((to) => found(resolve(root, to))) };
  }
  return specifier.startsWith('node:') || !specifier.includes('/') || /^(?:fs|path|util|stream|dns|timers|readline|worker_threads)\//.test(specifier) ? { builtin: specifier } : { outside: specifier };
}

/**
 * Every road from a file of src/server or src/web to src/work outside src/work/core, every
 * import on those roads that cannot be followed, every way of the page to load code that
 * cannot be followed, and every link in src.
 * `["src/server/a.js > src/hosts/index.js > src/work/cli.js", ...]`.
 */
export function violations(root) {
  const src = join(root, 'src');
  const work = join(src, 'work');
  const core = join(work, 'core');
  const page = [join(src, 'server'), join(src, 'web')];
  const name = (path) => relative(root, path).split(sep).join('/');
  const found = walk(src).links.map((link) => `${name(link)} is a link: what it leads to is not followed, a file of src is a file`);
  const seen = new Set();
  const queue = page.flatMap(sources).map((file) => ({ file, road: [file] }));
  for (const { file } of queue) seen.add(file);
  for (let at = 0; at < queue.length; at += 1) {
    const { file, road } = queue[at];
    const told = road.map(name).join(' > ');
    const { edges, faults, uses } = importsOf(readFileSync(file, 'utf8'), { html: file.endsWith('.html') });
    for (const fault of faults) found.push(`${told}: ${fault}`);
    if (page.some((dir) => inside(file, dir))) for (const use of uses) found.push(`${told}: uses ${use}`);
    for (const { specifier } of edges) {
      for (const path of resolveFrom(root, file, specifier).paths ?? []) {
        if (inside(path, work) && !inside(path, core)) found.push(`${told} > ${name(path)}`);
        else if (isFile(path) && isSource(path.split(sep).at(-1)) && !seen.has(path)) {
          seen.add(path);
          queue.push({ file: path, road: [...road, path] });
        }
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
    const { edges, faults, uses, acts, dynamic } = importsOf(readFileSync(file, 'utf8'));
    for (const fault of faults) found.push(`${name(file)}: ${fault}`);
    if (dynamic) found.push(`${name(file)}: a dynamic import or a require, which the core never needs`);
    for (const use of [...uses, ...acts]) found.push(`${name(file)} uses ${use}`);
    for (const { specifier } of edges) {
      const { paths, builtin } = resolveFrom(root, file, specifier);
      if (builtin !== undefined) {
        if (!CORE_BUILTINS.includes(builtin)) found.push(`${name(file)} imports ${builtin}`);
      } else if (!paths || !specifier.startsWith('.')) found.push(`${name(file)} imports ${specifier}`);
      else if (!paths.every((path) => inside(path, core))) found.push(`${name(file)} imports ${specifier}, outside the core`);
    }
  }
  return found;
}
