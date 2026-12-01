// Hides what looks like a secret. Best effort: it reads shapes, not meaning, and
// prefers to hide too much. The server applies it to whatever leaves the machine's files.

const HIDDEN = '[hidden]';

const SHAPES = [
  // private key blocks, also cut ones
  /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY-----(?:(?!-----BEGIN )[^])*?(?:-----END [A-Z0-9 ]{0,40}PRIVATE KEY-----|(?=-----BEGIN )|$)/g,
  // known key formats
  /\b(?:sk|pk|rk)[-_](?:live|test|ant|proj|or)[-_][\w-]{8,}/g,
  /\bsk-[\w-]{20,}/g,
  /\b(?:gh[oprsu]_|github_pat_|glpat-|npm_|hf_|whsec_|shp(?:at|ss|ca|pa)_|dop_v1_|SG\.|ya29\.)[\w.-]{8,}/g,
  /\bxox[a-z]-[\w-]{8,}/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
  /\bAIza[\w-]{20,}/g,
  /\bre_(?=[\w-]{0,60}\d)[\w-]{16,}/g,
  /\bhooks\.slack\.com\/[a-z]{1,20}\/[\w/-]{4,}/g,
  /\beyJ[\w-]{5,}\.[\w-]{5,}(?:\.[\w-]*)?/g,
];

const QUOTE = String.raw`\\{0,3}["'\x60]`;
const WORD = String.raw`(?:secret|token|passw(?:or)?d|passphrase|pwd|api[_.-]?key|access[_.-]?key|private[_.-]?key|secret[_.-]?key|signing[_.-]?key|encryption[_.-]?key|credentials?|authorization)`;
const TYPE = String.raw`(?:\??\s{0,2}:\s{0,2}(?:string|str|&?str|any|unknown|bytes|Buffer|Optional\[str\])(?:\s{0,2}\|\s{0,2}(?:null|undefined|None))?\s{0,2}(?==))?`;
const SPACE = String.raw`(?:\s{0,40}(?=${QUOTE})|\s{0,4}(?![ \t])|[ \t]{0,40})`; // a value on the next line has quotes
const IS = String.raw`(?:${QUOTE}[\])]?)?${TYPE}\s{0,40}(?:[!=]==?|:=|\+=|=>|[:=])${SPACE}`;
const NAME = String.raw`[\w.-]{0,60}${WORD}[\w.-]{0,30}`;
const ORDINARY = String.raw`(?!(?:primary|foreign|sort|row|partition|unique)[_-]?[Kk]ey)`;

// What comes just before a secret. The value itself is found by `valueEnd`.
const BEFORE = [
  // NAME=value, "name": "value", name := value, name: string = value, name => value
  new RegExp(String.raw`(?<![\w-])${NAME}${IS}`, 'gi'),
  new RegExp(String.raw`(?<![\w-])(?:[\w.-]{0,60}[_.-])?(?:pass|pw)${IS}(?!\d{1,4}(?!\w))`, 'gi'),
  new RegExp(String.raw`(?<![\w-])${ORDINARY}[\w.-]{0,60}[_-]key${IS}`, 'gi'),
  new RegExp(String.raw`(?<![\w-])${ORDINARY}[\w.-]{0,60}[a-z0-9](?:Key|Pass|Pw)${IS}`, 'g'),
  new RegExp(String.raw`(?<!\w)[A-Z0-9_]{0,60}_(?:PASS|PW|AUTH|SALT|DSN)${IS}`, 'g'),
  // X-Auth: value, ?sig=value
  new RegExp(String.raw`(?<![\w-])x-(?:[\w-]{1,40}-)?auth(?:-[\w-]{1,20})?${IS}`, 'gi'),
  /[?&][\w-]{0,30}(?<![a-z])(?:sig|signature)=/gi,
  // set('API_TOKEN', 'value'), ["authorization", "value"]
  new RegExp(String.raw`${QUOTE}${NAME}${QUOTE}\s{0,20},\s{0,40}(?=${QUOTE})(?!${QUOTE}[\w.-]{0,60}${QUOTE}\s{0,4}:)`, 'gi'),
  // {"name": "API_TOKEN", "value": "..."}, also with something between
  new RegExp(String.raw`(?<!\w)(?:name|key)(?:${QUOTE})?\s{0,4}[:=]\s{0,4}(?:${QUOTE})?${NAME}(?:${QUOTE})?[^{}\w][^{}]{0,200}?(?<!\w)value(?:${QUOTE})?\s{0,4}[:=]\s{0,4}`, 'gi'),
  // ENV API_TOKEN value, gh secret set NAME --body value
  new RegExp(String.raw`(?<![\w-])(?:ENV|setx|setenv)\s{1,10}${NAME}\s{1,10}`, 'gi'),
  /\bsecret\s{1,4}set\b[^\n;|&]{0,200}?\s(?:--body|-b)[\s=]{1,4}/gi,
  // "--password", "...", --password ..., sshpass -p ..., docker login -p ..., .netrc
  new RegExp(String.raw`${QUOTE}--?[\w-]{0,30}(?:${WORD}|pass)[\w-]{0,20}${QUOTE}\s{0,4},\s{0,20}`, 'gi'),
  new RegExp(String.raw`--[\w-]{0,30}${WORD}[\w-]{0,20}\s{1,4}(?![-\[])`, 'gi'),
  /\blogin\b[^\n;|&]{0,200}?\s-p\s{1,4}/g,
  /\b(?:machine|login|default)\s{1,20}\S{1,100}\s{1,20}(?:login\s{1,20}\S{1,100}\s{1,20})?password\s{1,20}/gi,
  /\bsshpass\s{1,4}-p\s{0,4}/g,
];

const PAIRS = [
  // Authorization headers, the scheme is kept
  [/\b(authorization\\{0,3}["']?\s{0,4}[:=]\s{0,4}\\{0,3}["']?(?:[a-z]{3,12}\s{1,4})?)(?!\[hidden\])[^\s"'\\,;]+/gi, `$1${HIDDEN}`],
  [/\b(bearer\s{1,4})(?!\[hidden\])[\w.~+/=-]{6,}/gi, `$1${HIDDEN}`],
  // user:password@ in an address, up to its last @; a port and a path are not a password
  [/([a-z][a-z0-9+.-]{0,20}:\/\/[^\s:@/"']{0,100}:)(?!\[hidden\]|\d{1,5}\/)[^\s"'<>]{1,200}@/gi, `$1${HIDDEN}@`],
  // -u user:password, "-u", "user:password", -psecret
  [/((?:^|\s)(?:-u|--user)\s{0,4}["']?[^\s:"']{1,100}:)(?!\[hidden\])[^\s"']+/g, `$1${HIDDEN}`],
  [/(["'](?:-u|--user)["']\s{0,4},\s{0,20}["'][^\s:"']{1,100}:)(?!\[hidden\])[^\s"']+/g, `$1${HIDDEN}`],
  [/((?:^|\s)-p)(?=\S{0,60}[A-Za-z])(?=\S{0,60}\d)(?!\S{0,60}:)[^\s"']{6,}/g, `$1${HIDDEN}`],
  // <password>value</password>
  [new RegExp(String.raw`(<[\w:.-]{0,40}(?:${WORD}|pass)[\w:.-]{0,30}(?:\s[^<>]{0,200})?>)(?!\[hidden\]|\s*<)[^<]+`, 'gi'), `$1${HIDDEN}`],
];

const MOST = 4000; // characters of one value over several lines
const BARE = /(?:\\.|,(?=[^\s"'\x60{[])|[^\s"'\x60,;&<>})\]\\])*/y;
const CELL = new RegExp(String.raw`^[ \t|]{0,20}${NAME}[ \t]{0,40}\|[ \t]{0,40}`, 'gim'); // | API_TOKEN | value |
const CELL_BARE = /[^\s|]*(?: [^\s|]+)*/y;
const COOKIE = /\b(?:set-)?cookie(?:\\{0,3}["'])?\s{0,4}[:=]\s{0,4}/gi;
const COOKIE_BARE = /[^\n"']*/y;
const OPENS = /(?:[$frbu]{0,2}(?=["']))?(?:(\\{1,3})"|("{3}|'{3})|(["'\x60]))/iy;
const BLOCK = /[|>][-+\d]{0,2}[ \t]*(?=\n)/y;

const from = (re, text, at) => {
  re.lastIndex = at;
  return re.exec(text);
};

/** Where a value ends: a quoted one, a list or an object, a YAML block, else a word. */
function valueEnd(text, at, bare) {
  const opens = from(OPENS, text, at);
  if (opens) return quoteEnd(text, at + opens[0].length, opens);
  if (text[at] === '[' || text[at] === '{') return bracketEnd(text, at);
  const block = from(BLOCK, text, at);
  if (block) return blockEnd(text, at, at + block[0].length);
  return at + from(bare, text, at)[0].length;
}

function quoteEnd(text, start, [, escaped, triple, quote]) {
  if (triple) {
    const end = text.indexOf(triple, start);
    return end < 0 ? text.length : end + 3;
  }
  const last = Math.min(text.length, start + MOST);
  for (let i = start; i < last; i += 1) {
    if (text[i] === (quote ?? '"')) return i + 1;
    if (!escaped && text[i] === '\\') i += 1;
  }
  // Never closed: to the end of the line.
  const line = text.indexOf('\n', start);
  return line < 0 ? text.length : line;
}

function bracketEnd(text, start) {
  let depth = 0;
  const last = Math.min(text.length, start + MOST);
  for (let i = start; i < last; i += 1) {
    if (text[i] === '[' || text[i] === '{') depth += 1;
    else if ((text[i] === ']' || text[i] === '}') && (depth -= 1) === 0) return i + 1;
  }
  return last;
}

/** The lines more indented than the one of the name. */
function blockEnd(text, at, start) {
  const line = text.slice(Math.max(0, at - 300), at).split('\n').at(-1);
  const indent = line.match(/^\s*/)[0].length;
  const next = /\n(?:[ \t]*(?=\n|$)|([ \t]+)[^\n]*)/y;
  let end = start;
  for (let m; end < start + MOST && (m = from(next, text, end)) && (m[1] === undefined || m[1].length > indent); ) end += m[0].length;
  return end;
}

/** Hides the value after each match. */
function hideAfter(text, before, bare = BARE) {
  let out = '';
  let done = 0;
  before.lastIndex = 0;
  for (let m; (m = before.exec(text)); ) {
    const at = m.index + m[0].length;
    const end = text.startsWith(HIDDEN, at) ? at : valueEnd(text, at, bare);
    if (end > at) {
      out += text.slice(done, at) + HIDDEN;
      done = end;
    }
    before.lastIndex = end;
  }
  return out + text.slice(done);
}

const kind = (c) => (c >= '0' && c <= '9' ? 0 : c >= 'a' && c <= 'z' ? 1 : c >= 'A' && c <= 'Z' ? 2 : 3);

function looksRandom(text) {
  if (/^[0-9a-f]{32,}$/i.test(text)) return /\d/.test(text) && /[a-f]/i.test(text);
  if (/^[A-Z2-7]{26,}$/.test(text) && /\d.*\d/.test(text)) return true; // base32
  let changes = 0;
  let digitChanges = 0; // between a digit and a letter
  const seen = [0, 0, 0, 0];
  for (let i = 0; i < text.length; i += 1) {
    const [here, before] = [kind(text[i]), i ? kind(text[i - 1]) : null];
    seen[here] += 1;
    if (!i || here === before) continue;
    changes += 1;
    if (here === 0 || before === 0) digitChanges += 1;
  }
  if (seen[0] > 1 && seen[1] > 0 && seen[2] > 0 && changes >= text.length / 3) return true;
  if (text.length < 24 || seen[3]) return false;
  return digitChanges >= Math.max(3, text.length / 10) || (seen[1] > 0 && seen[2] > 0 && changes >= text.length * 0.4);
}

function hideRandom(run) {
  if (run.length >= 32 && looksRandom(run)) return HIDDEN;
  return run.replace(/[A-Za-z0-9]{20,}/g, (part) => (looksRandom(part) ? HIDDEN : part));
}

/** The same text without what looks like a secret. */
export function redact(text) {
  let out = text;
  for (const shape of SHAPES) out = out.replace(shape, HIDDEN);
  out = hideAfter(out, COOKIE, COOKIE_BARE);
  for (const [pair, by] of PAIRS) out = out.replace(pair, by);
  for (const before of BEFORE) out = hideAfter(out, before);
  out = hideAfter(out, CELL, CELL_BARE);
  return out.replace(/[A-Za-z0-9+/_=-]{20,}/g, hideRandom);
}
