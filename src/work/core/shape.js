// Reading a config file strictly: every problem gets the file, the line, the key and,
// for a key that is not known, the nearest known one. All of them are gathered, none
// stops the reading, and none ever carries a value: a value may be a secret.

import { SECRET_MESSAGE, looksSecret, shown } from './secret.js';
import { UNITS } from './units.js';
import { nearest } from './words.js';
import { parseYaml } from './yaml.js';

const SAID = '(a key)'; // in place of a key that has the shape of a secret
const what = (node) => (node.kind === 'map' ? 'a map' : node.kind === 'list' ? 'a list'
  : node.value === null ? 'nothing' : typeof node.value === 'string' ? 'words' : typeof node.value === 'number' ? 'a number' : 'true or false');

export const under = (key, name) => (key ? `${key}.${name}` : name);

/** One line for the terminal: `file:line  key: message`. */
export const formatProblem = ({ file, line, key, message }) => `${file}:${line}  ${key ? `${key}: ` : ''}${message}`;

/**
 * Opens a file whose first key is `version: 1`.
 * Gives the tools to read it, and `top`: its keys, or null when nothing more can be read.
 * `spec`: `{ known, required, elsewhere }` of the top of the file.
 */
export function open(text, file, spec) {
  const yaml = parseYaml(text);
  const problems = yaml.problems.map((p) => ({ file, ...p }));
  const say = (line, key, message, near = null) => {
    problems.push({ file, line, key, message, ...(near && { nearest: near }) });
  };
  const wrong = (node, key, takes) => {
    const empty = node.kind === 'scalar' && node.value === null;
    // Below a key, lines that were not read leave it empty: that was said already.
    if (!empty || yaml.complete) say(node.line, key, empty ? `is empty: it takes ${takes}` : `takes ${takes}, not ${what(node)}`);
  };
  const unread = (node) => !node || node.kind === 'bad';

  /** Words that match, or undefined after saying why not. */
  function words(node, key, pattern, takes) {
    if (unread(node)) return undefined;
    if (node.kind !== 'scalar' || typeof node.value !== 'string') return void wrong(node, key, takes);
    if (looksSecret(node.value)) return void say(node.line, key, SECRET_MESSAGE);
    if (!pattern.test(node.value)) return void say(node.line, key, `takes ${takes}`);
    return node.value;
  }

  /** One of the words, or undefined after saying which are known. */
  function oneOf(node, key, known, takes) {
    if (unread(node)) return undefined;
    if (node.kind !== 'scalar' || typeof node.value !== 'string') return void wrong(node, key, takes);
    if (looksSecret(node.value)) return void say(node.line, key, SECRET_MESSAGE);
    if (known.includes(node.value)) return node.value;
    const near = nearest(node.value, known);
    return void say(node.line, key, `takes ${takes}${near ? `, did you mean ${near}?` : ''}`, near);
  }

  /** A value with its unit, read; a bare number is told which units it takes. */
  function unit(node, key, kind) {
    const { source, takes, units, read } = UNITS[kind];
    if (unread(node)) return undefined;
    if (node.kind === 'scalar' && typeof node.value === 'number') return void say(node.line, key, `takes ${takes}: a number alone has no unit (${units})`);
    const text = words(node, key, new RegExp(source, 'u'), takes);
    return text === undefined ? undefined : read(text);
  }

  /** A number from `least` to `most`, whole unless `whole` is false. */
  function number(node, key, { least, most, whole = true }, takes) {
    if (unread(node)) return undefined;
    if (node.kind !== 'scalar' || typeof node.value !== 'number') {
      if (node.kind === 'scalar' && looksSecret(node.value)) return void say(node.line, key, SECRET_MESSAGE);
      return void wrong(node, key, takes);
    }
    if ((whole && !Number.isInteger(node.value)) || node.value < least || node.value > most) return void say(node.line, key, `takes ${takes}`);
    return node.value;
  }

  function truth(node, key, takes) {
    if (unread(node)) return undefined;
    if (node.kind !== 'scalar' || typeof node.value !== 'boolean') {
      if (node.kind === 'scalar' && looksSecret(node.value)) return void say(node.line, key, SECRET_MESSAGE);
      return void wrong(node, key, takes);
    }
    return node.value;
  }

  /**
   * The keys of a map that takes known keys only. `line` is where the map is named.
   * Gives `{ get(name), line(name), has(name) }`, or null when it is not a map.
   */
  function map(node, key, line, { known, required = [], elsewhere = {}, takes = 'a map' }) {
    if (unread(node)) return null;
    if (node.kind !== 'map') return void wrong(node, key, `${takes} (\`key: value\` lines)`) ?? null;
    for (const entry of node.entries) {
      if (known.includes(entry.key)) continue;
      const name = shown(entry.key) ?? SAID;
      const near = name === SAID ? null : nearest(entry.key, known);
      say(entry.line, under(key, name), Object.hasOwn(elsewhere, entry.key) ? elsewhere[entry.key]
        : `runline does not know this key${near ? `, did you mean ${near}?` : `: here it reads ${known.join(', ')}`}`, near);
    }
    const find = (name) => node.entries.find((entry) => entry.key === name);
    // What is missing can only be told of a file read whole.
    if (yaml.complete) for (const name of required) if (!find(name)) say(line, under(key, name), typeof required === 'object' && !Array.isArray(required) ? required[name] : 'is missing');
    return { get: (name) => find(name)?.value, line: (name) => find(name)?.line ?? line, has: (name) => Boolean(find(name)) };
  }

  /** The entries of a map whose keys are names the person chose, each checked. Null when it is not a map. */
  function free(node, key, pattern, isNot, takes = 'a map') {
    if (unread(node)) return null;
    if (node.kind !== 'map') return void wrong(node, key, `${takes} (\`key: value\` lines)`) ?? null;
    return node.entries.filter((entry) => {
      if (looksSecret(entry.key)) say(entry.line, under(key, SAID), SECRET_MESSAGE);
      else if (!pattern.test(entry.key)) say(entry.line, under(key, shown(entry.key)), `is not ${isNot}`);
      else return true;
      return false;
    });
  }

  /** The items of a list, or null when it is not one. */
  function list(node, key, takes) {
    if (unread(node)) return null;
    if (node.kind !== 'list') return void wrong(node, key, takes) ?? null;
    return node.items;
  }

  /** A list of words that match: `[{ value, line, key }]`, or null. */
  function wordList(node, key, takes, pattern, each) {
    const items = list(node, key, takes);
    return items && items.map((item, i) => ({ value: words(item, `${key}[${i + 1}]`, pattern, each), line: item.line, key: `${key}[${i + 1}]` })).filter((item) => item.value !== undefined);
  }

  const tools = { say, wrong, words, oneOf, unit, number, truth, map, free, list, wordList, count: () => problems.length };
  /** `{ problems }` in the order of the file, with `value` when there is none. */
  const done = (value) => {
    problems.sort((a, b) => a.line - b.line);
    return { value: problems.length ? null : value, problems };
  };

  const root = yaml.root;
  if (root === null) say(1, null, `the file is empty: it begins with version: 1`);
  else if (root.kind === 'bad') ; // already said
  else if (root.kind !== 'map') say(root.line, null, `the file takes \`key: value\` lines, beginning with version: 1, not ${what(root)}`);
  else {
    const version = root.entries.find((entry) => entry.key === 'version');
    if (!version) {
      if (yaml.complete) say(root.line, 'version', 'is missing: the file begins with version: 1');
    } else if (version.value.kind !== 'bad') {
      const { kind, value, quoted } = version.value;
      // Another version may have other keys: nothing more is judged.
      if (kind !== 'scalar' || value !== 1 || quoted) {
        say(version.line, 'version', 'runline reads version 1 of this file, not the version written here');
        return { ...tools, done, top: null };
      }
      if (root.entries[0] !== version) say(version.line, 'version', 'comes first: the file begins with version: 1');
    }
    return { ...tools, done, top: map(root, '', root.line, spec) };
  }
  return { ...tools, done, top: null };
}
