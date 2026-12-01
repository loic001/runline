// What a command and its output have of env files. Each line is looked at alone, so
// the time follows the size of the text.

// `.env` after anything but the name of an object of a program.
const NAME = String.raw`(?<!\b(?:process|meta|Deno|Bun|globalThis))\.env(?:rc)?(?![A-Za-z0-9])`;
const ANY = new RegExp(NAME, 'i');
const SOME_GLOB = /(?<![\w\])])\.e(?:nv?)?[*?[{]/i;
// The name, then what a search puts before the line it found.
const FOUND = new RegExp(String.raw`${NAME}[\w.]{0,60}[-:|\t\0]`, 'i');
// A line that begins a file: of a diff, of head, or the path alone, also with spaces.
const BEGINS = /^[\s|*\\/_]{0,20}(?:[-+*]{3}|diff|==>|Index:|Only in)(?=\s)/;
const PATH = new RegExp(String.raw`^[^=(){};,"'\x60]*?${NAME}[\w.-]{0,60}[^\w;,]{0,40}$`, 'i');
const LONGEST_PATH = 4096;

const HIDDEN = { rest: 'Not shown: what follows the name of an env file.', line: 'Not shown: a line of an env file.' };

/** `globs`: whether `.*` may stand for names of files. */
export function touchesEnv(text, { globs = true } = {}) {
  const bare = text.replace(/\\\r?\n|["'\\]/g, '');
  if ([text, bare].some((t) => ANY.test(t) || SOME_GLOB.test(t))) return true;
  return globs && [...bare.matchAll(/[^\s/;|&<>=:@()]+/g)].some((m) => bare[m.index + m[0].length] !== '/' && beginnings(m[0]).some(mayBeEnv));
}

/** A name, and what each of its braces may begin with. */
const beginnings = (name) => [name, ...name.split(/[{,]/).slice(1)];

/** Whether a shell glob that begins with a dot can stand for a name that begins with `.env`. */
function mayBeEnv(glob) {
  if (glob[0] !== '.' || glob.length > 200 || !/[*?[{]/.test(glob)) return false;
  let at = 1;
  for (const letter of 'env') {
    const c = glob[at];
    if (c === '*' || c === '{') return true;
    const set = c === '[' && glob.slice(at).match(/^\[([!^]?)([^\]]+)\]/);
    if (set) {
      if (inSet(letter, set[2]) === Boolean(set[1])) return false;
      at += set[0].length;
    } else if (c === '?' || c === letter) at += 1;
    else return false;
  }
  return true;
}

function inSet(letter, set) {
  const ranges = [...set.matchAll(/(.)-(.)/g)];
  return set.includes(letter) || ranges.some(([, a, b]) => a <= letter && letter <= b);
}

/** An output without the lines of env files. Colours must be gone already. */
export function withoutEnv(text) {
  const out = [];
  for (const line of text.split(/\r\n|\r|\n/)) {
    const start = line.slice(0, LONGEST_PATH);
    if ((line.length <= LONGEST_PATH && PATH.test(line)) || (BEGINS.test(start) && ANY.test(start))) return [...out, HIDDEN.rest].join('\n');
    out.push(FOUND.test(line) ? HIDDEN.line : line);
  }
  return out.join('\n');
}
