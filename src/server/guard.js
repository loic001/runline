// Who may ask. Every request passes here before anything else.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const INVITED = 20_000; // how long the browser may take to open
export const BODY = 8 * 1024; // bytes of an answer, at most
const PAGES = 64; // tokens of pages kept; the oldest is forgotten first

export const newToken = () => randomBytes(32).toString('base64url');

/**
 * `token`: in the address shown in the terminal, for its owner. `session`: in the
 * cookie. `invite()`: for the browser, whose arguments other users may read, so it
 * works once and for some seconds. `nonce`: the path below which everything is.
 * `writes`: one route, `api/answer`, takes a POST; `pageToken()` gives each page the
 * token it must send with it. Without `writes`, everything is GET only.
 */
export function createGuard({ port, token, session = newToken(), nonce = newToken(), now = Date.now, writes = false }) {
  const host = `127.0.0.1:${port}`;
  const origin = `http://${host}`;
  // Cookies of 127.0.0.1 are shared by all its ports: the path, which no other server
  // has, keeps this one from them, and the name keeps two runlines apart.
  const base = `/${nonce}/`;
  const name = `runline-${port}`;
  const same = (text, right) => timingSafeEqual(digest(text), digest(right));
  let invited = null;
  const pages = new Set(); // tokens given to pages, oldest first
  const answerUrl = `${base}api/answer`;

  const is = (req, header, ...allowed) => {
    const given = req.headersDistinct[header];
    return given?.length === 1 && allowed.includes(given[0]);
  };
  const isOr = (req, header, ...allowed) => !req.headersDistinct[header] || is(req, header, ...allowed);

  const hasCookie = (req) => (req.headersDistinct.cookie ?? []).join(';').split(';')
    .map((part) => part.trim()).some((part) => part.startsWith(`${name}=`) && same(part.slice(name.length + 1), session));

  const isPage = (key) => typeof key === 'string' && [...pages].some((one) => same(key, one));

  /** A POST of an answer: its own origin always, the token of a page, a small JSON body. */
  function foreignAnswer(req) {
    if (!is(req, 'host', host)) return { status: 403, why: 'Wrong host.' };
    if (!is(req, 'origin', origin)) return { status: 403, why: 'Wrong origin.' };
    if (!isOr(req, 'sec-fetch-site', 'same-origin')) return { status: 403, why: 'Sent from another site.' };
    const [key] = req.headersDistinct['x-runline-token']?.length === 1 ? req.headersDistinct['x-runline-token'] : [];
    if (!isPage(key)) return { status: 403, why: 'This page is too old to answer. Reload it.' };
    const types = req.headersDistinct['content-type'] ?? [];
    if (types.length !== 1 || !/^application\/json\s*(;\s*charset=utf-8\s*)?$/i.test(types[0])) return { status: 415, why: 'Only JSON.' };
    if (req.headersDistinct['transfer-encoding']) return { status: 400, why: 'Give the length of the body.' };
    const lengths = req.headersDistinct['content-length'];
    if (!lengths) return { status: 411, why: 'Give the length of the body.' };
    if (lengths.length !== 1 || !/^\d{1,12}$/.test(lengths[0])) return { status: 400, why: 'Wrong length.' };
    if (Number(lengths[0]) > BODY) return { status: 413, why: 'The answer is too long.' };
    return null;
  }

  /** Wrong whoever asks: `{ status, why }`, or null. */
  function foreign(req) {
    if (writes && req.method === 'POST' && req.url === answerUrl) return foreignAnswer(req);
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
    /** A token for one page, which it sends with its answers. Null when nothing may be written. */
    pageToken() {
      if (!writes) return null;
      const key = newToken();
      pages.add(key);
      if (pages.size > PAGES) pages.delete(pages.values().next().value);
      return key;
    },
    invite() {
      invited = { key: newToken(), until: now() + INVITED };
      return invited.key;
    },
    /** The two addresses that give the cookie. */
    opens(req) {
      if (req.method !== 'GET' || foreign(req)) return false;
      const [, way, key] = req.url.match(/^\/\?(token|once)=(.*)$/) ?? [];
      return way === 'token' ? same(key, token) : way === 'once' && isInvited(key);
    },
  };
}

const digest = (text) => createHash('sha256').update(text).digest();
