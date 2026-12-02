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

// Writing an answer: one route, POST only there, and only when it is on.
const writer = createGuard({ port: 5000, token: TOKEN, session: SESSION, nonce: 'nonce', writes: true });
const page = writer.pageToken();
const answer = (headers = {}, more = {}) => writer.refusal(request({
  origin: 'http://127.0.0.1:5000', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', 'content-length': '40', 'x-runline-token': page, ...headers,
}, { method: 'POST', url: '/nonce/api/answer', ...more }))?.status ?? 'allowed';

test('an answer is posted with the cookie, its own origin, the token of the page, JSON and a small body', () => {
  assert.equal(answer(), 'allowed');
  assert.equal(answer({ 'content-type': 'application/json; charset=utf-8', 'sec-fetch-site': undefined }), 'allowed');
  assert.equal(answer({ 'content-length': '8192' }), 'allowed');
});

test('an answer without the cookie, or with a wrong one, is refused', () => {
  for (const cookie of [undefined, '', `runline-5000=${SESSION}x`, `runline-5000=${TOKEN}`]) assert.equal(answer({ cookie }), 401, String(cookie));
});

test('an answer from another origin, another site or without an origin is refused', () => {
  for (const origin of [undefined, 'null', 'http://evil.test', 'http://localhost:5000', 'http://127.0.0.1:5001', 'https://127.0.0.1:5000', ['http://127.0.0.1:5000', 'http://127.0.0.1:5000']]) assert.equal(answer({ origin }), 403, String(origin));
  for (const site of ['cross-site', 'same-site', 'none']) assert.equal(answer({ 'sec-fetch-site': site }), 403, site);
  assert.equal(answer({ host: 'evil.test' }), 403);
});

test('an answer without the token of a page, or with a wrong one, is refused', () => {
  for (const given of [undefined, '', 'x', `${page}x`, page.slice(1), TOKEN, SESSION, [page, page]]) assert.equal(answer({ 'x-runline-token': given }), 403, String(given));
  const other = createGuard({ port: 5000, token: TOKEN, session: SESSION, nonce: 'nonce', writes: true });
  assert.equal(other.refusal(request({ origin: 'http://127.0.0.1:5000', 'content-type': 'application/json', 'content-length': '2', 'x-runline-token': page }, { method: 'POST', url: '/nonce/api/answer' }))?.status, 403);
});

test('each page has its own token, and the oldest are forgotten', () => {
  const g = createGuard({ port: 5000, token: TOKEN, session: SESSION, nonce: 'nonce', writes: true });
  const first = g.pageToken();
  assert.notEqual(first, g.pageToken());
  for (let i = 0; i < 70; i += 1) g.pageToken();
  const asks = (key) => g.refusal(request({ origin: 'http://127.0.0.1:5000', 'content-type': 'application/json', 'content-length': '2', 'x-runline-token': key }, { method: 'POST', url: '/nonce/api/answer' }))?.status ?? 'allowed';
  assert.deepEqual([asks(first), asks(g.pageToken())], [403, 'allowed']);
});

test('an answer that is not JSON, too big, without a length, or chunked is refused', () => {
  for (const type of [undefined, '', 'text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data', 'application/jsonx', ['application/json', 'application/json']]) assert.equal(answer({ 'content-type': type }), 415, String(type));
  assert.equal(answer({ 'content-length': '8193' }), 413);
  assert.equal(answer({ 'content-length': '99999999999' }), 413);
  assert.equal(answer({ 'content-length': undefined }), 411);
  assert.equal(answer({ 'content-length': 'x' }), 400);
  assert.equal(answer({ 'transfer-encoding': 'chunked' }), 400);
});

test('POST anywhere else, or any other method there, is refused as before', () => {
  for (const url of ['/nonce/api/answer/', '/nonce/api/answer?x=1', '/nonce/api/stream', '/nonce/web/', '/api/answer']) assert.equal(answer({}, { url }), 405, url);
  for (const method of ['PUT', 'PATCH', 'DELETE', 'post']) assert.equal(answer({}, { method }), 405, method);
});

test('read only: no route takes a POST, and no page gets a token', () => {
  assert.equal(guard.pageToken(), null);
  assert.equal(guard.refusal(request({ origin: 'http://127.0.0.1:5000', 'content-type': 'application/json', 'content-length': '2', 'x-runline-token': page }, { method: 'POST', url: '/nonce/api/answer' }))?.status, 405);
});
