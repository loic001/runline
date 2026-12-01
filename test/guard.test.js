import test from 'node:test';
import assert from 'node:assert/strict';
import { createGuard, newToken } from '../src/server/guard.js';

const TOKEN = newToken();
const SESSION = newToken();
let now = 0;
const guard = createGuard({ port: 5000, token: TOKEN, session: SESSION, nonce: 'nonce', now: () => now });
const request = (headers = {}, more = {}) => {
  const all = { host: '127.0.0.1:5000', cookie: `runline-5000=${SESSION}`, ...headers };
  const headersDistinct = Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined).map(([k, v]) => [k, [v].flat()]));
  return { method: 'GET', url: '/nonce/web/', headersDistinct, ...more };
};
const status = (...args) => guard.refusal(request(...args))?.status ?? 'allowed';

test('a request of the page itself is allowed', () => {
  assert.equal(status(), 'allowed');
  assert.equal(status({ origin: 'http://127.0.0.1:5000', 'sec-fetch-site': 'same-origin' }), 'allowed');
  assert.equal(status({ 'sec-fetch-site': 'none' }), 'allowed');
});

test('only GET', () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'TRACE', 'get']) assert.equal(status({}, { method }), 405, method);
});

test('a request with a body is refused', () => {
  assert.equal(status({ 'content-length': '5' }), 400);
  assert.equal(status({ 'transfer-encoding': 'chunked' }), 400);
});

test('only the exact host', () => {
  for (const host of [undefined, '', 'localhost:5000', '127.0.0.1', '127.0.0.1:5001', '127.0.0.1:50000', 'evil.test', 'evil.test:5000', '127.0.0.1:5000.evil.test', '[::1]:5000', '0.0.0.0:5000', ['127.0.0.1:5000', 'evil.test']]) {
    assert.equal(status({ host }), 403, String(host));
  }
});

test('only its own origin', () => {
  for (const origin of ['null', 'http://evil.test', 'http://localhost:5000', 'http://127.0.0.1:5001', 'https://127.0.0.1:5000', 'http://127.0.0.1:5000.evil.test', ['http://127.0.0.1:5000', 'http://evil.test']]) {
    assert.equal(status({ origin }), 403, String(origin));
  }
});

test('another site or another port of this machine is refused even with the cookie', () => {
  for (const site of ['cross-site', 'same-site', 'other']) assert.equal(status({ 'sec-fetch-site': site }), 403, site);
});

test('no cookie, a wrong, short, long, other or empty one', () => {
  for (const cookie of [undefined, '', 'runline-5000=', 'runline-5000=x', `runline-5000=${SESSION}x`, `runline-5000=${SESSION.slice(1)}`, `runline-5001=${SESSION}`, `xrunline-5000=${SESSION}`, `a="runline-5000=${SESSION}"`]) {
    assert.equal(status({ cookie }), 401, String(cookie));
  }
});

test('the cookie is found among others, and a wrong one of the same name does not hide it', () => {
  assert.equal(status({ cookie: `a=1; runline-5000=${SESSION}; b=2` }), 'allowed');
  assert.equal(status({ cookie: `runline-5000=old; runline-5000=${SESSION}` }), 'allowed');
});

test('the opened address asks for the cookie only with the right token, on / only', () => {
  const opens = (url, headers) => guard.opens(request({ cookie: undefined, ...headers }, { url }));
  assert.equal(opens(`/?token=${TOKEN}`), true);
  for (const url of ['/', '/?token=', '/?token=x', `/?token=${TOKEN}x`, `/other?token=${TOKEN}`, `/?x=1&token=${TOKEN}`, `//evil.test/?token=${TOKEN}`]) assert.equal(opens(url), false, url);
});

test('an address that is not a plain path is refused', () => {
  for (const url of ['http://evil.test/', 'http://127.0.0.1:5000/', '//evil.test/', '*', '']) assert.equal(status({}, { url }), 400, url);
});

test('the cookie cannot be read by a page, nor sent by another site, nor to another port', () => {
  assert.equal(guard.cookie, `runline-5000=${SESSION}; Path=/nonce/; HttpOnly; SameSite=Strict`);
  const own = createGuard({ port: 5000, token: TOKEN });
  assert.match(own.base, /^\/[\w-]{43}\/$/);
  assert.ok(own.cookie.includes(`; Path=${own.base};`) && !own.base.includes(TOKEN));
  assert.notEqual(own.base, createGuard({ port: 5000, token: TOKEN }).base);
});

test('nothing is given outside of the own path, even with the cookie', () => {
  for (const url of ['/', '/web/', '/nonce', '/nonc/web/', '/NONCE/web/', '/other/nonce/']) assert.equal(status({}, { url }), 401, url);
});

test('each token is new and long', () => {
  assert.notEqual(newToken(), newToken());
  assert.match(newToken(), /^[A-Za-z0-9_-]{43}$/);
});

test('the token of the address is not the cookie, nor the other way round', () => {
  assert.equal(status({ cookie: `runline-5000=${TOKEN}` }), 401);
  assert.equal(guard.opens(request({ cookie: undefined }, { url: `/?token=${SESSION}` })), false);
});

test('what opens the browser works once, and for some seconds only', () => {
  const opens = (key) => guard.opens(request({ cookie: undefined }, { url: `/?once=${key}` }));
  const key = guard.invite();
  assert.notEqual(key, TOKEN);
  assert.deepEqual([opens(''), opens('x'), opens(TOKEN), opens(key), opens(key)], [false, false, false, true, false]);
  const late = guard.invite();
  now += 20_001;
  assert.equal(opens(late), false);
  const again = guard.invite();
  assert.equal(guard.opens(request({ cookie: undefined, 'sec-fetch-site': 'cross-site' }, { url: `/?once=${again}` })), false);
  assert.equal(opens(again), true);
});
