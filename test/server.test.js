import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { patch } from '../src/core/index.js';
import { demoAdapters } from '../src/demo/index.js';
import { serve } from '../src/server/index.js';
import { workplace } from './places.js';

const KEY = `sk_live_${'a1B2'.repeat(6)}`;

function acme() {
  const read = (c) => ({
    schema: 1, source: { id: 'acme', label: 'Acme', status: 'ok', readAt: c.now() },
    agents: [{ id: 'acme:a', label: `agent ${KEY}` }],
    attempts: [{ id: 'acme:t', agentId: 'acme:a', startedAt: c.now() - 9, lastSignAt: c.now(), asked: `use ${KEY}`, doing: 'x', files: ['a.js'] }],
  });
  return {
    id: 'acme', label: 'Acme', detect: () => true, read: async (c) => read(c),
    activity: async () => [{ id: 'acme:e1', title: `t ${KEY}`, more: true }, { id: 'acme:e2', title: 'broken', more: true }],
    entry: async (c, t, e) => { if (e === 'acme:e2') throw new Error(`cannot open /private/place ${KEY}`); return { input: `curl ${KEY}`, output: 'fine' }; },
  };
}

async function setup(t, { adapters = [acme()], files = new Map(), ...options } = {}) {
  const ctx = { root: '/', home: '/', now: Date.now };
  const server = await serve({ adapters, ctx, files, port: 0, every: 20, tick: 10, ...options });
  t.after(() => server.close());
  const base = { host: '127.0.0.1', port: server.port, agent: false };
  const token = new URL(server.address).searchParams.get('token');
  const [cookie, root] = await new Promise((resolve, reject) => request({ ...base, path: `/?token=${token}` }, (res) => { res.resume(); resolve([res.headers['set-cookie'][0].split(';')[0], res.headers.location.replace(/web\/$/, '')]); }).on('error', reject).end());
  // Below the own path of the server, unless `bare`.
  const open = (path, headers = {}, { bare = false, ...more } = {}) => new Promise((resolve, reject) => {
    const req = request({ ...base, path: bare ? path : root.slice(0, -1) + path, headers: { cookie, ...headers }, ...more }, resolve);
    req.on('error', reject);
    req.end();
  });
  const get = async (path, headers, more) => {
    const res = await open(path, headers, more);
    let body = '';
    for await (const part of res) body += part;
    return { status: res.statusCode, headers: res.headers, body, json: () => JSON.parse(body) };
  };
  return { server, token, cookie, root, open, get };
}

/** Messages of a stream, as they come. */
async function* messages(res) {
  let text = '';
  for await (const part of res) {
    text += part;
    for (let at; (at = text.indexOf('\n\n')) >= 0; text = text.slice(at + 2)) {
      const [, event, data] = text.slice(0, at).match(/^event: (\w+)\ndata: (.*)$/);
      yield { event, data: JSON.parse(data) };
    }
  }
}

/** Wait until the board knows the agent; the stream stays open. */
async function ready(t, open, agentId = 'acme:a') {
  const res = await open('/api/stream');
  t.after(() => res.destroy());
  let state;
  for await (const { event, data } of messages(res)) {
    if (event === 'state') state = data.state;
    else if (event === 'change') state = patch(state, data.change);
    if (state?.agents.some((a) => a.id === agentId)) return state;
  }
}

const API = ['/', '/api/stream', '/api/agents/acme%3Aa', '/api/attempts/acme%3At/activity', '/api/attempts/acme%3At/entries/acme%3Ae1', '/nothing'];

test('it listens on this machine only', async (t) => {
  const { server } = await setup(t);
  const others = Object.values(networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address);
  for (const host of [...others, '::1']) {
    await assert.rejects(new Promise((resolve, reject) => {
      const socket = connect({ host, port: server.port, timeout: 500 }, resolve).on('error', reject);
      socket.on('timeout', () => socket.destroy(new Error('no answer')));
    }), undefined, host);
  }
});

test('the opened address gives the cookie and goes to the page without the token', async (t) => {
  const { server, token, cookie, root, get } = await setup(t);
  assert.match(server.address, /^http:\/\/127\.0\.0\.1:\d+\/\?token=[\w-]{43}$/);
  const got = await get(`/?token=${token}`, { cookie: '' }, { bare: true });
  assert.match(root, /^\/[\w-]{43}\/$/);
  assert.deepEqual([got.status, got.headers.location, got.headers['set-cookie']], [303, `${root}web/`, [`${cookie}; Path=${root}; HttpOnly; SameSite=Strict`]]);
  assert.ok(!cookie.includes(token) && !root.includes(token) && !cookie.includes(root.slice(1, -1)));
});

test('the address given to the browser holds no token, and works once', async (t) => {
  const { server, token, cookie, get } = await setup(t);
  const path = server.invite().replace(/^http:\/\/127\.0\.0\.1:\d+/, '');
  assert.match(path, /^\/\?once=[\w-]{43}$/);
  assert.ok(!path.includes(token) && !path.includes(cookie.split('=')[1]));
  assert.deepEqual([(await get(path, { cookie: '' }, { bare: true })).status, (await get(path, { cookie: '' }, { bare: true })).status], [303, 401]);
});

test('every place refuses who has no cookie, a foreign host, origin or site, and what is not GET', async (t) => {
  const { get, open } = await setup(t);
  await ready(t, open);
  for (const path of API) {
    const refused = async (expected, headers, more) => {
      const got = await get(path, headers, more);
      assert.equal(got.status, expected, `${path} ${JSON.stringify(headers ?? more)}`);
      assert.ok(got.body.length < 100 && !/acme|agent/i.test(got.body), got.body);
      assert.equal(got.headers['set-cookie'], undefined);
      assert.equal(got.headers['access-control-allow-origin'], undefined);
    };
    await refused(401, { cookie: '' });
    await refused(401, { cookie: 'runline-1=x' });
    await refused(403, { host: 'evil.test' });
    await refused(403, { host: 'localhost' });
    await refused(403, { origin: 'http://evil.test' });
    await refused(403, { origin: 'null' });
    await refused(403, { 'sec-fetch-site': 'cross-site' });
    await refused(403, { 'sec-fetch-site': 'same-site' });
    await refused(405, {}, { method: 'POST' });
    await refused(405, {}, { method: 'DELETE' });
    await refused(405, {}, { method: 'OPTIONS' });
  }
  assert.equal((await get('/?token=wrong', { cookie: '' }, { bare: true })).status, 401);
  for (const path of ['/', '/web/', '/api/stream', '/api/agents/acme%3Aa', '/core/index.js']) assert.equal((await get(path, {}, { bare: true })).status, 401, 'with the cookie, without the own path');
  assert.equal((await get('/api/stream?token=wrong', { cookie: '' })).status, 401);
});

test('the right token does not help a foreign host or site', async (t) => {
  const { token, get } = await setup(t);
  for (const headers of [{ host: 'evil.test' }, { origin: 'http://evil.test' }, { 'sec-fetch-site': 'cross-site' }]) {
    const got = await get(`/?token=${token}`, { cookie: '', ...headers }, { bare: true });
    assert.deepEqual([got.status, got.headers['set-cookie']], [403, undefined]);
  }
  assert.equal((await get(`/api/agents/acme%3Aa?token=${token}`, { cookie: '' })).status, 401);
});

test('every answer, also a refusal, forbids scripts of others, frames, guessing and keeping', async (t) => {
  const { token, get } = await setup(t, { files: new Map([['/web/', { type: 'text/html; charset=utf-8', body: 'page' }]]) });
  for (const [path, headers, more] of [['/web/', {}], ['/web/', { cookie: '' }], [`/?token=${token}`, {}, { bare: true }], ['/nothing', {}], ['/web/', { host: 'evil.test' }]]) {
    const got = (await get(path, headers, more)).headers;
    assert.equal(got['content-security-policy'], "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'");
    assert.deepEqual([got['x-content-type-options'], got['referrer-policy'], got['cache-control'], got['cross-origin-resource-policy'], got['cross-origin-opener-policy'], got['x-frame-options']], ['nosniff', 'no-referrer', 'no-store', 'same-origin', 'same-origin', 'DENY']);
  }
});

test('only the listed files are served, whatever the path', async (t) => {
  const { folder } = workplace(t);
  const web = folder('web');
  const { loadFiles } = await import('../src/server/files.js');
  mkdirSync(join(web, 'views'));
  for (const name of ['index.html', 'app.js', 'views/a.css', 'notes.txt', '.env', '.hidden.js']) writeFileSync(join(web, name), name);
  writeFileSync(join(folder('other'), 'secret.js'), 'secret');
  symlinkSync(join(folder('other'), 'secret.js'), join(web, 'link.js'));
  symlinkSync(folder('other'), join(web, 'linked'));
  const { get } = await setup(t, { files: loadFiles([['/web/', web], ['/core/', join(import.meta.dirname, '../src/core')]]) });

  const page = await get('/web/');
  assert.deepEqual([page.status, page.body, page.headers['content-type']], [200, 'index.html', 'text/html; charset=utf-8']);
  assert.equal((await get('/web/app.js?v=1')).headers['content-type'], 'text/javascript; charset=utf-8');
  assert.equal((await get('/web/views/a.css')).headers['content-type'], 'text/css; charset=utf-8');
  assert.match((await get('/core/index.js')).body, /export/);
  for (const path of ['/web/notes.txt', '/web/.env', '/web/.hidden.js', '/web/link.js', '/web/linked/secret.js', '/web/../other/secret.js', '/web/%2e%2e/other/secret.js', '/web/views/../app.js', '/core/..%2fredact.js', '/core/../redact.js', '/web/views', '/web/views/', '/web/app.js/', '/web/app.js%00', '/__proto__', '/constructor', '/web/%', '//web/app.js', '/', '/web', '/index.html']) {
    assert.ok([400, 404].includes((await get(path)).status), path);
  }
});

test('an address in full is refused', async (t) => {
  const { server, cookie } = await setup(t);
  const answer = await new Promise((resolve, reject) => {
    const socket = connect(server.port, '127.0.0.1', () => socket.write(`GET http://evil.test/ HTTP/1.1\r\nHost: 127.0.0.1:${server.port}\r\nCookie: ${cookie}\r\nConnection: close\r\n\r\n`));
    let text = '';
    socket.on('data', (d) => { text += d; }).on('end', () => resolve(text)).on('error', reject);
  });
  assert.match(answer, /^HTTP\/1\.1 400 /);
});

test('the stream gives the whole state, then changes that rebuild it, redacted and light', async (t) => {
  const { open } = await setup(t);
  const res = await open('/api/stream');
  t.after(() => res.destroy());
  assert.equal(res.headers['content-type'], 'text/event-stream; charset=utf-8');
  const got = [];
  for await (const message of messages(res)) if (got.push(message) === 3) break;
  assert.deepEqual(got.map((m) => m.event), ['state', 'change', 'change']);
  assert.deepEqual(got.map((m) => m.data.rev), [0, 1, 2]);
  assert.deepEqual([got[0].data.schema, got[0].data.pending, got[1].data.pending], [1, ['acme'], []]);
  const state = got.slice(1).reduce((s, m) => patch(s, m.data.change), got[0].data.state);
  assert.equal(state.agents[0].label, 'agent [hidden]');
  assert.equal(state.attempts[0].doing, 'x');
  assert.equal('asked' in state.attempts[0], false);
  assert.equal(JSON.stringify(got).includes(KEY), false);
});

test('who comes later gets the whole state redacted and light too', async (t) => {
  const { open } = await setup(t);
  await ready(t, open);
  const res = await open('/api/stream');
  t.after(() => res.destroy());
  for await (const { data } of messages(res)) {
    assert.deepEqual([data.state.agents[0].label, 'asked' in data.state.attempts[0]], ['agent [hidden]', false]);
    assert.equal(JSON.stringify(data).includes(KEY), false);
    break;
  }
});

test('a quiet stream still shows that it is alive', async (t) => {
  const { open } = await setup(t, { adapters: [], beat: 10 });
  const res = await open('/api/stream');
  t.after(() => res.destroy());
  const got = [];
  for await (const message of messages(res)) if (got.push(message) === 2) break;
  assert.equal(got[1].event, 'beat');
  assert.deepEqual(Object.keys(got[1].data), ['schema', 'now']);
});

test('more than 16 streams are refused, and a closed one gives its place back', async (t) => {
  const { open, get } = await setup(t);
  const streams = [];
  for (let i = 0; i < 16; i += 1) streams.push(await open('/api/stream'));
  assert.equal((await get('/api/stream')).status, 503);
  streams[0].destroy();
  for (let i = 0; i < 100; i += 1) {
    const res = await open('/api/stream');
    res.destroy();
    if (res.statusCode === 200) return;
  }
  assert.fail('no place');
});

test('an agent, its activity and one entry', async (t) => {
  const { open, get } = await setup(t);
  await ready(t, open);
  const agent = (await get('/api/agents/acme%3Aa')).json();
  assert.deepEqual([agent.agent.id, agent.attempts[0].asked, agent.attempts[0].files], ['acme:a', 'use [hidden]', ['a.js']]);
  assert.equal((await get('/api/agents/acme:a')).status, 200);
  const list = await get('/api/attempts/acme%3At/activity');
  assert.deepEqual(list.json().entries[0].title, 't [hidden]');
  assert.equal((await get('/api/attempts/acme%3At/activity?before=acme%3Ae2')).json().entries.length, 1);
  assert.equal((await get('/api/attempts/acme%3At/activity?before=acme%3Ae9')).status, 404);
  const entry = await get('/api/attempts/acme%3At/entries/acme%3Ae1');
  assert.deepEqual(entry.json(), { schema: 1, input: 'curl [hidden]', output: 'fine' });
  assert.equal(entry.headers['content-type'], 'application/json; charset=utf-8');
});

test('unknown ids and places are not found', async (t) => {
  const { open, get } = await setup(t);
  await ready(t, open);
  for (const path of ['/api', '/api/', '/api/agents', '/api/agents/', '/api/agents/acme%3At', '/api/agents/acme%3Aa/', '/api/agents/%', '/api/agents/..%2f..%2fetc%2fpasswd', '/api/attempts/acme%3Aa/activity', '/api/attempts/acme%3At', '/api/attempts/acme%3At/entries/', '/api/attempts/acme%3At/entries/acme%3Ae1', '/api/attempts/acme%3At/entries/..%2fx', '/api/attempts/__proto__/activity']) {
    assert.equal((await get(path)).status, 404, path);
  }
});

test('a source that fails answers 502 without its words', async (t) => {
  const { open, get } = await setup(t);
  await ready(t, open);
  await get('/api/attempts/acme%3At/activity');
  const got = await get('/api/attempts/acme%3At/entries/acme%3Ae2');
  assert.deepEqual([got.status, got.body], [502, 'The source could not be read.']);
});

test('the demo can be followed from the stream to an entry', async (t) => {
  const { open, get } = await setup(t, { adapters: demoAdapters(Date.now()) });
  const state = await ready(t, open, 'demo-agents:assemble');
  const { attempts } = (await get('/api/agents/demo-agents%3Aassemble')).json();
  assert.equal(state.agents.length, 13);
  const { entries } = (await get(`/api/attempts/${attempts[0].id}/activity`)).json();
  assert.equal((await get(`/api/attempts/${attempts[0].id}/entries/${entries[0].id}`)).json().input, 'docs/plan.md');
});

test('a port already taken is an error, unless any will do', async (t) => {
  const { server } = await setup(t);
  await assert.rejects(setup(t, { port: server.port }), { code: 'EADDRINUSE' });
  const other = await setup(t, { port: server.port, anyPort: true });
  assert.notEqual(other.server.port, server.port);
});

test('closing ends the streams', async (t) => {
  const { server, open } = await setup(t);
  const res = await open('/api/stream');
  const ended = new Promise((resolve) => res.on('close', resolve).on('error', () => {}));
  res.resume();
  await server.close();
  await ended;
});

test('the first message says which folder it is; its name is redacted like any text', async (t) => {
  const { open } = await setup(t, { title: `harbour ${KEY}` });
  const res = await open('/api/stream');
  t.after(() => res.destroy());
  for await (const { event, data } of messages(res)) {
    assert.equal(event, 'state');
    assert.match(data.title, /^harbour /);
    assert.ok(!data.title.includes(KEY));
    break;
  }
});
