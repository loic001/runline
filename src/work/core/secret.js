// What has the shape of a secret. The two config files hold names (of accounts, of
// environment variables, of files), never a secret: a value of these shapes is refused,
// and nothing that prints a problem ever prints it. Best effort: shapes, not meaning.
// The same sources are in schemas/*.json, so an editor underlines what the reader refuses.

export const SECRET_SHAPES = [
  // a private key
  '-----BEGIN [A-Z0-9 ]*PRIVATE KEY',
  // known key formats
  '\\b(?:sk|pk|rk)[-_](?:live|test|ant|proj|or)[-_][A-Za-z0-9_-]{8,}',
  '\\bsk-[A-Za-z0-9_-]{20,}',
  '\\b(?:gh[oprsu]_|github_pat_|glpat-|npm_|hf_|whsec_|shp(?:at|ss|ca|pa)_|dop_v1_|SG\\.|ya29\\.)[A-Za-z0-9_.-]{8,}',
  '\\bxox[a-z]-[A-Za-z0-9-]{8,}',
  '\\b(?:AKIA|ASIA)[A-Z0-9]{16}\\b',
  '\\bAIza[A-Za-z0-9_-]{20,}',
  '\\beyJ[A-Za-z0-9_-]{5,}\\.[A-Za-z0-9_-]{5,}',
  // a password in an address: scheme://user:password@host
  '[a-z][a-z0-9+.-]*://[^\\s:@/]*:[^\\s@/]+@',
  // NAME=value where the name says secret, token, password or key, and the value is not a $NAME
  '(?:[Ss][Ee][Cc][Rr][Ee][Tt]|[Tt][Oo][Kk][Ee][Nn]|[Pp][Aa][Ss][Ss][Ww](?:[Oo][Rr])?[Dd]|[Kk][Ee][Yy])[A-Za-z0-9_]*=[^\\s$]',
  // long random strings: 32 hexadecimal characters, or 40 with digits and both cases
  '\\b[0-9a-fA-F]{32,}\\b',
  '(?=[A-Za-z0-9+_=-]*[0-9])(?=[A-Za-z0-9+_=-]*[a-z])(?=[A-Za-z0-9+_=-]*[A-Z])[A-Za-z0-9+_=-]{40,}',
];

const SHAPES = SECRET_SHAPES.map((source) => new RegExp(source, 'u'));

export const SECRET_MESSAGE = 'this has the shape of a secret (a key, a token, a password): no secret goes in this file, name the environment variable or the file that holds it';

/** True when the text has the shape of a key, a token or a password. */
export const looksSecret = (text) => typeof text === 'string' && SHAPES.some((shape) => shape.test(text));

/** A key as it may be printed: cut, or null when it has the shape of a secret. */
export const shown = (key) => (looksSecret(key) ? null : String(key).replace(/[^\x20-\x7e]/g, '?').slice(0, 60));
