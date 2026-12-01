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
  /\beyJ[\w-]{5,}\.[\w-]{5,}(?:\.[\w-]*)?/g,
];

const QUOTE = String.raw`(?:\\{0,3}["'\x60])`;
const VALUE = String.raw`(?:\$?\\{1,3}"(?:(?!\\{0,3}")[^\n])*(?:\\{1,3}")?|\$?"(?:\\.|[^"\\\n])*"?|\$?'[^'\n]*'?|(?:\\.|[^\s"',;&<>})\]\\])+)`;
const WORD = String.raw`(?:secret|token|passw(?:or)?d|passphrase|pwd|api[_.-]?key|access[_.-]?key|private[_.-]?key|secret[_.-]?key|signing[_.-]?key|encryption[_.-]?key|credentials?|authorization)`;

const PAIRS = [
  // Cookie and Authorization headers: the rest of the line or of the quotes
  [/\b((?:set-)?cookie["']?\s{0,4}[:=](?!\s{0,4}\[hidden\])\s{0,4})[^\n"']+/gi, `$1${HIDDEN}`],
  [/\b(authorization\\{0,3}["']?\s{0,4}[:=]\s{0,4}\\{0,3}["']?(?:[a-z]{3,12}\s{1,4})?)(?!\[hidden\])[^\s"'\\,;]+/gi, `$1${HIDDEN}`],
  [/\b(bearer\s{1,4})(?!\[hidden\])[\w.~+/=-]{6,}/gi, `$1${HIDDEN}`],
  // user:password@ in an address
  [/([a-z][a-z0-9+.-]{0,20}:\/\/[^\s:@/"']{0,100}:)(?!\[hidden\])[^\s@/"']{1,200}@/gi, `$1${HIDDEN}@`],
  // NAME=value, "name": "value", name: value, name => value
  [new RegExp(String.raw`((?<![\w-])[\w.-]{0,60}${WORD}[\w.-]{0,30}${QUOTE}?\s{0,4}(?:=>|[:=])\s{0,4})(?!\[hidden\])${VALUE}`, 'gi'), `$1${HIDDEN}`],
  [new RegExp(String.raw`((?<!\w)(?:[A-Z0-9_]{0,60}_)(?:KEY|PASS|PW|AUTH|SALT|DSN)${QUOTE}?\s{0,4}[:=]\s{0,4})(?!\[hidden\])${VALUE}`, 'g'), `$1${HIDDEN}`],
  // --password value, -u user:password
  [new RegExp(String.raw`(--[\w-]{0,30}${WORD}[\w-]{0,20}\s{1,4})(?![-\[])${VALUE}`, 'gi'), `$1${HIDDEN}`],
  [/((?:^|\s)(?:-u|--user)\s{1,4}["']?[^\s:"']{1,100}:)(?!\[hidden\])[^\s"']+/g, `$1${HIDDEN}`],
];

const kind = (c) => (c >= '0' && c <= '9' ? 0 : c >= 'a' && c <= 'z' ? 1 : c >= 'A' && c <= 'Z' ? 2 : 3);

function looksRandom(text) {
  if (/^[0-9a-f]{32,}$/i.test(text)) return /\d/.test(text) && /[a-f]/i.test(text);
  let changes = 0;
  const seen = [0, 0, 0, 0];
  for (let i = 0; i < text.length; i += 1) {
    seen[kind(text[i])] += 1;
    if (i && kind(text[i]) !== kind(text[i - 1])) changes += 1;
  }
  return seen[0] > 1 && seen[1] > 0 && seen[2] > 0 && changes >= text.length / 3;
}

function hideRandom(run) {
  if (run.length >= 32 && looksRandom(run)) return HIDDEN;
  return run.replace(/[A-Za-z0-9]{20,}/g, (part) => (looksRandom(part) ? HIDDEN : part));
}

/** The same text without what looks like a secret. */
export function redact(text) {
  let out = text;
  for (const shape of SHAPES) out = out.replace(shape, HIDDEN);
  for (const [pair, by] of PAIRS) out = out.replace(pair, by);
  return out.replace(/[A-Za-z0-9+/_=-]{20,}/g, hideRandom);
}
