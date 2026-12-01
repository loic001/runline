// Who may ask. Every request passes here before anything else.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const INVITED = 20_000; // how long the browser may take to open

export const newToken = () => randomBytes(32).toString('base64url');

/**
 * `token`: in the address shown in the terminal, for its owner. `session`: in the
 * cookie. `invite()`: for the browser, whose arguments other users may read, so it
 * works once and for some seconds. `nonce`: the path below which everything is.
 */
export function createGuard({ port, token, session = newToken(), nonce = newToken(), now = Date.now }) {
  const host = `127.0.0.1:${port}`;
  const origin = `http://${host}`;
  // Cookies of 127.0.0.1 are shared by all its ports: the path, which no other server
  // has, keeps this one from them, and the name keeps two runlines apart.
  const base = `/${nonce}/`;
  const name = `runline-${port}`;
  const same = (text, right) => timingSafeEqual(digest(text), digest(right));
  let invited = null;

  const is = (req, header, ...allowed) => {
    const given = req.headersDistinct[header];
    return given?.length === 1 && allowed.includes(given[0]);
  };
  const isOr = (req, header, ...allowed) => !req.headersDistinct[header] || is(req, header, ...allowed);

  const hasCookie = (req) => (req.headersDistinct.cookie ?? []).join(';').split(';')
    .map((part) => part.trim()).some((part) => part.startsWith(`${name}=`) && same(part.slice(name.length + 1), session));

  /** Wrong whoever asks: `{ status, why }`, or null. */
  function foreign(req) {
    if (req.method !== 'GET') return { status: 405, why: 'Only GET.' };
    if (!is(req, 'host', host)) return { status: 403, why: 'Wrong host.' };
    if (!isOr(req, 'origin', origin)) return { status: 403, why: 'Wrong origin.' };
    if (!isOr(req, 'sec-fetch-site', 'same-origin', 'none')) return { status: 403, why: 'Opened from another site. Open the address shown in the terminal.' };
    if (!isOr(req, 'content-length', '0') || req.headersDistinct['transfer-encoding']) return { status: 400, why: 'No body.' };
    if (!/^\/(?!\/)/.test(req.url)) return { status: 400, why: 'Wrong address.' };
    return null;
  }

  function isInvited(key) {
    if (!invited || now() > invited.until || !same(key, invited.key)) return false;
    invited = null;
    return true;
  }

  return {
    base,
    cookie: `${name}=${session}; Path=${base}; HttpOnly; SameSite=Strict`,
    refusal: (req) => foreign(req) ?? (req.url.startsWith(base) && hasCookie(req) ? null : { status: 401, why: 'Open the address shown in the terminal.' }),
    invite() {
      invited = { key: newToken(), until: now() + INVITED };
      return invited.key;
    },
    /** The two addresses that give the cookie. */
    opens(req) {
      if (foreign(req)) return false;
      const [, way, key] = req.url.match(/^\/\?(token|once)=(.*)$/) ?? [];
      return way === 'token' ? same(key, token) : way === 'once' && isInvited(key);
    },
  };
}

const digest = (text) => createHash('sha256').update(text).digest();
