// Who may ask. Every request passes here before anything else.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const newToken = () => randomBytes(32).toString('base64url');

export function createGuard({ port, token }) {
  const host = `127.0.0.1:${port}`;
  const origin = `http://${host}`;
  // Cookies of 127.0.0.1 are shared by all its ports, so the name holds the port.
  const name = `runline-${port}`;
  const right = digest(token);
  const isToken = (text) => timingSafeEqual(digest(text), right);

  const is = (req, header, ...allowed) => {
    const given = req.headersDistinct[header];
    return given?.length === 1 && allowed.includes(given[0]);
  };
  const isOr = (req, header, ...allowed) => !req.headersDistinct[header] || is(req, header, ...allowed);

  const hasCookie = (req) => (req.headersDistinct.cookie ?? []).join(';').split(';')
    .map((part) => part.trim()).some((part) => part.startsWith(`${name}=`) && isToken(part.slice(name.length + 1)));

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

  return {
    cookie: `${name}=${token}; Path=/; HttpOnly; SameSite=Strict`,
    refusal: (req) => foreign(req) ?? (hasCookie(req) ? null : { status: 401, why: 'Open the address shown in the terminal.' }),
    /** The address shown in the terminal, which gives the cookie. */
    opens: (req) => !foreign(req) && req.url.startsWith('/?token=') && isToken(req.url.slice('/?token='.length)),
  };
}

const digest = (text) => createHash('sha256').update(text).digest();
