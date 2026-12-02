// A small YAML reader for the two config files, and nothing more: maps, lists, words,
// numbers, true and false, comments, quoted words, and maps and lists on one line.
// Anchors, aliases, tags, text over several lines, a second document, tabs: refused
// with their line, never guessed. Every node keeps its line and every key its own,
// so that a later problem can name them. A problem never carries a value.

import { shown } from './secret.js';

/** The longest file that is read. */
export const MAX_FILE = 256 * 1024;
const MAX_LINE = 1024;
const DEEP = 20;
const NUMBER = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/;
// What some readers of YAML take for a number, a time or a truth, and others for words.
const ODD_NUMBER = /^[-+]?(?:\.?[0-9][0-9_]*(?:\.[0-9_]*)?(?:e[-+]?[0-9]+)?|0x[0-9a-f_]+|0o[0-7_]+|0b[01_]+|\.(?:inf|nan)|[0-9]+(?::[0-9]+)+(?:\.[0-9_]*)?)$/i;
const DATE = /^[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}(?:[Tt ][0-9:.+Zz -]*)?$/;
// Characters that begin something else than words: a key or a value that begins with one is quoted.
const MARKS = '?,[]{}&*!|>%@`';
const NO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const LINE_BREAK = /\r(?!\n)|[\x85\u2028\u2029]/;
const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/;
// What is not seen, or turns the text around: zero width, direction marks, a byte order mark inside the file.
const UNSEEN = /[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/;
// Only the plain space is trimmed. Another one at an edge would be dropped by some readers and kept by others.
const tidy = (text) => text.replace(/^ +| +$/g, '');
const ODD_EDGE = /^\s|\s$/;
const ODD_WORD = /^(?:y|n|yes|no|on|off|true|false|null)$/i;
const BLOCK_TEXT = /^[|>][-+0-9]{0,2}$/;

const REFUSED = {
  anchor: 'anchors (&name) are not read: write the value where it is used',
  alias: 'aliases (*name) are not read: write the value where it is used, or quote a word that begins with *',
  tag: 'tags (!name) are not read',
  text: 'text over several lines (| or >) is not read: write it on one line, or name a file',
  more: 'a value that goes on over several lines is not read: write it on one line',
  merge: 'merge keys (<<) are not read: write the keys where they are used',
  ask: 'keys over several lines (? ) are not read',
  line: 'this line is not `key: value`',
  colon: 'a colon followed by a space inside a value: quote the value',
  truth: 'write true or false, or quote the word',
  number: 'a number written this way is not read: write it plainly, or quote it',
  date: 'a date written this way is not read: quote it',
  begin: 'a value cannot begin with this character: quote it',
  key: 'a key cannot begin with this character: quote it',
  bracket: 'a bracket or a brace inside words on one line: quote the words',
  escape: 'an escape that is not read: \\\\, \\", \\n, \\t, \\xNN and \\uNNNN are',
  noKey: 'a key cannot be named __proto__, constructor or prototype',
  noValue: 'a key without a value: write `key: value`',
  typed: 'a key that readers of YAML take for a number, true, false or nothing: quote it',
  edge: 'a space that is not a plain space at the edge of a key or of a value: remove it, or quote it',
  unseen: 'a character that is not seen, or that changes the direction of the text: the line is not read',
  quote: 'a quoted text that does not end on its line',
  list: 'a list begins on its own line, or is written [a, b]',
  empty: 'an empty item between two commas',
  deep: 'nested too deep',
};

class Refused extends Error {}
const refuse = (message) => {
  throw new Refused(message);
};

const isItem = (text) => text === '-' || text.startsWith('- ');
const spaces = (s, p) => {
  while (s[p] === ' ') p += 1;
  return p;
};
/** The end of the line for a reader: its end, or a comment. */
const ended = (s, p) => p >= s.length || (s[p] === '#' && (p === 0 || s[p - 1] === ' '));

/** `{ value, end }` of the quoted text that begins at `p`. */
function quoted(s, p) {
  const mark = s[p];
  let value = '';
  for (let i = p + 1; i < s.length; i += 1) {
    const c = s[i];
    if (mark === "'") {
      if (c !== "'") value += c;
      else if (s[i + 1] === "'") value += s[(i += 1)];
      else return { value, end: i + 1 };
    } else if (c === '\\') {
      const next = s[(i += 1)];
      if (next === undefined) refuse(REFUSED.quote);
      const digits = { x: 2, u: 4 }[next];
      if (digits) {
        const code = s.slice(i + 1, i + 1 + digits);
        if (!new RegExp(`^[0-9a-fA-F]{${digits}}$`).test(code)) refuse(REFUSED.escape);
        value += String.fromCharCode(Number.parseInt(code, 16));
        i += digits;
        continue;
      }
      const known = { '\\': '\\', '"': '"', n: '\n', t: '\t', '/': '/' }[next];
      if (known === undefined) refuse(REFUSED.escape);
      value += known;
    } else if (c === '"') return { value, end: i + 1 };
    else value += c;
  }
  return refuse(REFUSED.quote);
}

/** Where the colon of a key is, from `p`: followed by a space or the end, before any comment. -1 without one. */
function colonAt(s, p, flow) {
  for (let i = p; i < s.length; i += 1) {
    if (s[i] === '#' && i > 0 && s[i - 1] === ' ') return -1;
    if (flow && (s[i] === ',' || s[i] === '}' || s[i] === ']')) return -1;
    if (s[i] === ':' && (i + 1 >= s.length || s[i + 1] === ' ')) return i;
  }
  return -1;
}

/** `{ key, rest }` when the line is `key: ...`, else null. A quoted key is taken as written. */
function splitKey(text) {
  if (text[0] === '"' || text[0] === "'") {
    let read;
    try {
      read = quoted(text, 0);
    } catch {
      return null;
    }
    const after = spaces(text, read.end);
    return text[after] === ':' && (after + 1 >= text.length || text[after + 1] === ' ') ? { key: read.value, rest: text.slice(after + 1), plain: false } : null;
  }
  if (text[0] === '[' || text[0] === '{') return null;
  const at = colonAt(text, 0, false);
  return at < 0 ? null : { key: tidy(text.slice(0, at)), rest: text.slice(at + 1), plain: true };
}

/** The value of words written without quotes, or a refusal. */
function plain(text) {
  const c = text[0];
  if (c === '&') refuse(REFUSED.anchor);
  if (c === '*') refuse(REFUSED.alias);
  if (c === '!') refuse(REFUSED.tag);
  if (BLOCK_TEXT.test(text)) refuse(REFUSED.text);
  if (isItem(text)) refuse(REFUSED.list);
  if (text === '?' || text.startsWith('? ')) refuse(REFUSED.ask);
  if (MARKS.includes(c)) refuse(REFUSED.begin);
  if (/:(?: |$)/.test(text)) refuse(REFUSED.colon);
  if (text === 'true') return true;
  if (text === 'false') return false;
  if (text === 'null' || text === '~') return null;
  if (ODD_WORD.test(text)) refuse(REFUSED.truth);
  if (NUMBER.test(text)) return Number(text);
  if (ODD_NUMBER.test(text)) refuse(REFUSED.number);
  if (DATE.test(text)) refuse(REFUSED.date);
  return text;
}

/** Why a key written without quotes is not read, or null: a mark first, an odd space, or what is no word for every reader. */
function keyRefusal(key) {
  if (key === '?' || key.startsWith('? ')) return REFUSED.ask;
  if (MARKS.includes(key[0])) return REFUSED.key;
  if (ODD_EDGE.test(key)) return REFUSED.edge;
  try {
    return typeof plain(key) === 'string' ? null : REFUSED.typed;
  } catch (error) {
    if (error instanceof Refused) return error.message;
    throw error;
  }
}

/**
 * Reads the text. Gives `{ root, problems, complete }`.
 * `root` is null for an empty file, else a node: `{ kind: 'map', line, entries: [{ key, line, value }] }`,
 * `{ kind: 'list', line, items }`, `{ kind: 'scalar', line, value, quoted }`, or `{ kind: 'bad', line }`
 * where a value was refused. `problems` are `{ line, key, message }`. `complete` is false when
 * whole lines were left out: then nobody can tell what is missing from what was not read.
 */
export function parseYaml(text) {
  const problems = [];
  let complete = true;
  const problem = (line, message, key = null) => problems.push({ line, key: key === null ? null : shown(key), message });
  const drop = (line, message, key = null) => {
    complete = false;
    problem(line, message, key);
  };

  const source = String(text).replace(/^\uFEFF/, '');
  const unread = (line, message) => ({ root: null, problems: [{ line, key: null, message }], complete: false });
  if (source.length > MAX_FILE) return unread(1, 'the file is longer than 256 KB: it is not read');
  // Some readers end a line there and others do not: what the file says cannot be told.
  const odd = LINE_BREAK.exec(source);
  if (odd) return unread(source.slice(0, odd.index).split('\n').length, 'a line break that is not a line feed (a lone carriage return, U+0085, U+2028 or U+2029): the file is not read');

  const L = [];
  let begun = false;
  let marked = false;
  const all = source.split(/\r?\n/);
  for (let n = 1; n <= all.length; n += 1) {
    if (all[n - 1].length > MAX_LINE) {
      drop(n, `a line longer than ${MAX_LINE} characters is not read`);
      continue;
    }
    const whole = all[n - 1].replace(/[ \t]+$/, '');
    const lead = /^[ \t]*/.exec(whole)[0];
    const content = whole.slice(lead.length);
    if (content === '') continue;
    if (CONTROL.test(content)) {
      drop(n, 'a control character: the line is not read');
      continue;
    }
    if (UNSEEN.test(content)) {
      drop(n, REFUSED.unseen);
      continue;
    }
    if (content[0] === '#') continue;
    if (lead.includes('\t')) drop(n, 'a tab: indent with spaces');
    else if (content.replace(/"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'/g, '').includes('\t')) drop(n, 'a tab: write spaces');
    else if (!lead && /^(?:---|\.\.\.)(?: |$)/.test(content)) {
      if (!begun && !marked && content.startsWith('---') && ended(content, spaces(content, 3))) {
        marked = true;
        continue;
      }
      if (!begun && !marked && content.startsWith('---')) {
        drop(n, 'a document begins on the line below ---, not on it');
        continue;
      }
      problem(n, `a second document (${content.slice(0, 3)}) is not read: one file, one document`);
      break;
    } else if (!lead && !begun && content[0] === '%') problem(n, 'directives (%) are not read');
    else {
      begun = true;
      L.push({ n, indent: lead.length, text: content });
    }
  }

  let i = 0;
  const bad = (line) => ({ kind: 'bad', line });
  const scalar = (line, value, isQuoted = false) => ({ kind: 'scalar', line, value, quoted: isQuoted });
  const skipDeeper = (indent) => {
    while (i < L.length && L[i].indent > indent) i += 1;
  };
  const lines = new WeakMap(); // by map, the line of each of its keys: a key is looked up, never searched
  const mapAt = (line) => {
    const node = { kind: 'map', line, entries: [] };
    lines.set(node.entries, new Map());
    return node;
  };
  const add = (node, key, line, value) => {
    const known = lines.get(node.entries);
    if (NO_KEYS.has(key)) drop(line, REFUSED.noKey);
    else if (known.has(key)) problem(line, `written twice, first on line ${known.get(key)}`, key);
    else {
      known.set(key, line);
      node.entries.push({ key, line, value });
    }
  };

  /** `{ node, end }` of the value that begins at `p`, on one line. */
  function value(s, p, n, flow, depth) {
    if (depth > DEEP) refuse(REFUSED.deep);
    if (s[p] === '[') return flowList(s, p, n, depth);
    if (s[p] === '{') return flowMap(s, p, n, depth);
    if (s[p] === '"' || s[p] === "'") {
      const read = quoted(s, p);
      return { node: scalar(n, read.value, true), end: read.end };
    }
    let end = p;
    while (end < s.length && !ended(s, end) && !(flow && ',]}'.includes(s[end]))) {
      if (flow && end > p && (s[end] === '[' || s[end] === '{')) refuse(REFUSED.bracket);
      end += 1;
    }
    const words = tidy(s.slice(p, end));
    if (words === '') refuse(REFUSED.empty);
    if (ODD_EDGE.test(words)) refuse(REFUSED.edge);
    const read = plain(words);
    return { node: { ...scalar(n, read), ...(typeof read === 'number' && words.includes('.') && { decimal: true }) }, end };
  }

  function flowList(s, start, n, depth) {
    const node = { kind: 'list', line: n, items: [] };
    const open = () => refuse('a list on one line that does not close: ] is missing');
    let p = spaces(s, start + 1);
    if (s[p] === ']') return { node, end: p + 1 };
    for (;;) {
      if (ended(s, p)) open();
      if (s[p] === ',' || s[p] === ']') refuse(REFUSED.empty);
      const item = value(s, p, n, true, depth + 1);
      node.items.push(item.node);
      p = spaces(s, item.end);
      if (s[p] === ']') return { node, end: p + 1 };
      if (ended(s, p)) open();
      if (s[p] !== ',') refuse('a comma or ] is missing after an item');
      p = spaces(s, p + 1);
    }
  }

  function flowMap(s, start, n, depth) {
    const node = mapAt(n);
    const open = () => refuse('a map on one line that does not close: } is missing');
    let p = spaces(s, start + 1);
    if (s[p] === '}') return { node, end: p + 1 };
    for (;;) {
      if (ended(s, p)) open();
      if (s[p] === ',' || s[p] === '}') refuse(REFUSED.empty);
      let key;
      let colon;
      const bare = s[p] !== '"' && s[p] !== "'";
      if (!bare) {
        const read = quoted(s, p);
        key = read.value;
        colon = spaces(s, read.end);
        if (s[colon] !== ':') colon = -1;
      } else {
        colon = colonAt(s, p, true);
        key = tidy(s.slice(p, colon < 0 ? s.length : colon).split(/[,}\]]| #/)[0]);
        if (key === '<<' && colon >= 0) refuse(REFUSED.merge);
        if (/[[{]/.test(key.slice(1))) refuse(REFUSED.bracket);
        if (key !== '' && colon >= 0 && keyRefusal(key)) refuse(keyRefusal(key));
        if (key === '?' || key.startsWith('? ')) refuse(REFUSED.ask);
        if (key !== '' && MARKS.includes(key[0])) refuse(REFUSED.key);
        if (ODD_EDGE.test(key)) refuse(REFUSED.edge);
      }
      if (colon < 0 && key.includes(':')) refuse('a space is missing after a colon');
      if (colon < 0) refuse(ended(s, spaces(s, p + key.length)) && !/[,}]/.test(s.slice(p)) ? 'a map on one line that does not close: } is missing' : REFUSED.noValue);
      if (key === '' && bare) refuse(REFUSED.line);
      if (NO_KEYS.has(key)) refuse(REFUSED.noKey);
      p = spaces(s, colon + 1);
      let item = { node: scalar(n, null), end: p };
      if (!ended(s, p) && s[p] !== ',' && s[p] !== '}') item = value(s, p, n, true, depth + 1);
      add(node, key, n, item.node);
      p = spaces(s, item.end);
      if (s[p] === '}') return { node, end: p + 1 };
      if (ended(s, p)) open();
      if (s[p] !== ',') refuse('a comma or } is missing after a value');
      p = spaces(s, p + 1);
    }
  }

  /** The value written after a key or a dash, on its line: a node, or null when there is none. */
  function inline(rest, n, key) {
    const p = spaces(rest, 0);
    if (ended(rest, p)) return null;
    try {
      const read = value(rest, p, n, false, 0);
      if (!ended(rest, spaces(rest, read.end))) refuse(`words after the closing ${read.node.kind === 'list' ? ']' : read.node.kind === 'map' ? '}' : 'quote'}`);
      return read.node;
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      problem(n, error.message, key);
      return bad(n);
    }
  }

  /** The value of a key or of a dash: on its line, or the block below it. */
  function valueAfter(rest, n, key, indent, depth, underKey) {
    const here = inline(rest, n, key);
    const next = L[i];
    if (here === null) {
      // A map or a list below its key is at the line of the key: that is where a person looks.
      if (next && next.indent > indent) return { ...block(next.indent, depth + 1), line: n };
      if (underKey && next && next.indent === indent && isItem(next.text)) return { ...list(indent, depth + 1, true), line: n };
      return scalar(n, null);
    }
    if (next && next.indent > indent) {
      // The lines below a refused value belong to it; below a read one, they are a value that goes on.
      if (here.kind !== 'bad') drop(next.n, REFUSED.more);
      skipDeeper(indent);
    }
    return here;
  }

  function block(indent, depth) {
    const first = L[i];
    if (depth > DEEP) {
      drop(first.n, REFUSED.deep);
      i += 1;
      skipDeeper(indent - 1);
      return bad(first.n);
    }
    return isItem(first.text) ? list(indent, depth, false) : map(indent, depth);
  }

  const LESS = 'indented less than the lines above it, more than their parent';

  function map(indent, depth) {
    const node = mapAt(L[i].n);
    while (i < L.length && L[i].indent >= indent) {
      const { n, text: words, indent: at } = L[i];
      i += 1;
      const split = at === indent && !isItem(words) ? splitKey(words) : null;
      if (at > indent) drop(n, LESS);
      else if (isItem(words)) drop(n, 'a list item among the keys of a map');
      else if (!split || split.key === '') drop(n, words === '?' || words.startsWith('? ') ? REFUSED.ask : REFUSED.line);
      else if (split.plain && split.key === '<<') drop(n, REFUSED.merge, '<<');
      else if (split.plain && keyRefusal(split.key)) drop(n, keyRefusal(split.key));
      else {
        add(node, split.key, n, valueAfter(split.rest, n, split.key, indent, depth, true));
        continue;
      }
      if (at === indent) skipDeeper(indent);
    }
    return node;
  }

  function list(indent, depth, underKey) {
    const node = { kind: 'list', line: L[i].n, items: [] };
    while (i < L.length && L[i].indent >= indent) {
      const { n, text: words, indent: at } = L[i];
      if (at > indent) {
        drop(n, LESS);
        i += 1;
      } else if (!isItem(words)) {
        if (underKey) break;
        drop(n, 'a key among the items of a list');
        i += 1;
        skipDeeper(indent);
      } else {
        const body = words.slice(1).replace(/^ +/, '');
        if (body && body[0] !== '#' && (isItem(body) || splitKey(body))) {
          // a map or a list that begins on the line of its dash
          const column = indent + words.length - body.length;
          L[i] = { n, indent: column, text: body };
          node.items.push(block(column, depth + 1));
        } else {
          i += 1;
          node.items.push(valueAfter(body, n, null, indent, depth, false));
        }
      }
    }
    return node;
  }

  let root = null;
  if (L.length) {
    const first = L[0];
    if (first.indent === 0 && !isItem(first.text) && !splitKey(first.text)) {
      // a whole file on one line, [a, b] or { a: 1 }, or words that are no key
      i = 1;
      if ('[{'.includes(first.text[0])) root = inline(first.text, first.n, null);
      else {
        drop(first.n, first.text === '?' || first.text.startsWith('? ') ? REFUSED.ask : REFUSED.line);
        root = L.length > 1 && L[1].indent === 0 ? block(0, 0) : bad(first.n);
      }
    } else root = block(first.indent, 0);
    for (; i < L.length; i += 1) drop(L[i].n, L[i].indent > 0 ? LESS : REFUSED.line);
  }
  return { root, problems: problems.sort((a, b) => a.line - b.line), complete };
}

/** The plain value of a node. Throws on a value that was not read. */
export function toPlain(node) {
  if (node === null) return null;
  if (node.kind === 'map') {
    const plain = Object.create(null);
    for (const entry of node.entries) plain[entry.key] = toPlain(entry.value);
    return plain;
  }
  if (node.kind === 'list') return node.items.map(toPlain);
  if (node.kind === 'scalar') return node.value;
  throw new Error(`line ${node.line}: a value that was not read`);
}
