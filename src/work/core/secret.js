// What has the shape of a secret. The two config files hold names (of accounts, of
// environment variables, of files), never a secret: a value of these shapes is refused,
// and nothing that prints a problem ever prints it. Best effort: shapes, not meaning.
// The same sources are in schemas/*.json, so an editor underlines what the reader refuses.

/** Known key formats: refused wherever they are in a value, in a command too. */
export const SECRET_SHAPES = [
  // a private key
  '-----BEGIN [A-Z0-9 ]*PRIVATE KEY',
  // the prefixes of providers
  '\\b(?:sk|pk|rk)[-_](?:live|test|ant|proj|or)[-_][A-Za-z0-9_-]{16,}',
  '\\bsk-[A-Za-z0-9_-]{20,}',
  '\\bgh[oprsu]_[A-Za-z0-9]{20,}',
  '\\bgithub_pat_[A-Za-z0-9_]{20,}',
  '\\bglpat-[A-Za-z0-9_-]{20,}',
  '\\bnpm_[A-Za-z0-9]{36}\\b',
  '\\bhf_[A-Za-z0-9]{30,}',
  '\\bwhsec_[A-Za-z0-9+/=]{24,}',
  '\\bxox[a-z]-[A-Za-z0-9-]{10,}',
  '\\b(?:AKIA|ASIA)[A-Z0-9]{16}\\b',
  '\\bAIza[A-Za-z0-9_-]{30,}',
  // a signed token in three parts
  '\\beyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\.',
  // credentials in an address, scheme://user:password@host, and in a header; a $NAME is a name
  '[a-z][a-z0-9+.-]*://[^\\s:@/]*:[^\\s@/$][^\\s@/]*@',
  '[Aa]uthorization: *(?:[Bb]earer|[Bb]asic) +[A-Za-z0-9._~+/=-]{8,}',
];

/**
 * A long random token: 32 characters or more with digits and both cases, and nothing else
 * in the value. Refused only as the whole value of a field that is not a command.
 * A commit id and a digest are in one case, and are not secrets.
 */
export const SECRET_ALONE = '^(?=.*[0-9])(?=.*[a-z])(?=.*[A-Z])[A-Za-z0-9+_=-]{32,}$';

/** Control characters: C0, DEL, C1, and the two separators that some terminals and readers take for line ends. */
export const CONTROL = '[\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029]';

const SHAPES = SECRET_SHAPES.map((source) => new RegExp(source, 'u'));
const ALONE = new RegExp(SECRET_ALONE, 'u');
const CONTROLS = new RegExp(CONTROL, 'gu');

export const SECRET_MESSAGE = 'this has the shape of a secret (a key, a token, a password): no secret goes in this file, name the environment variable or the file that holds it';

/** True when the text has the shape of a secret. In a command, known key formats only. */
export const looksSecret = (text, { command = false } = {}) => typeof text === 'string' && (SHAPES.some((shape) => shape.test(text)) || (!command && ALONE.test(text)));

export const hasControl = (text) => new RegExp(CONTROL, 'u').test(text);
/** The text without what a terminal would obey. */
export const printable = (text) => String(text).replace(CONTROLS, '?');

/**
 * A key as it may be printed, or null. Only a plain name is printed: letters, digits and
 * the marks of names and paths, 60 at most. Words with spaces, or of the shape of a
 * secret, may be a value that slipped into the place of a key.
 */
export const shown = (key) => (typeof key === 'string' && /^[A-Za-z0-9_.@/*<-]{1,60}$/.test(key) && !looksSecret(key) ? key : null);
