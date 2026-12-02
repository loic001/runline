// The one route that writes: POST api/answer, into runline.answers.md only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { needsAdapter } from '../src/adapters/needs.js';
import { patch } from '../src/core/index.js';
import { serve } from '../src/server/index.js';
import { workplace } from './places.js';

const { folder } = workplace(test);
const NEEDS = '# Needs\n\n- Lamp\n  Green or white.\n  ? Green | White\n- Pier\n';
let n = 0;

async function setup(t, { readOnly = false, needs = NEEDS } = {}) {
  const root = folder(`root-${(n += 1)}`);
  writeFileSync(join(root, 'runline.needs.md'), needs);
  const server = await serve({ adapters: [needsAdapter()], ctx: { root, home: root, now: Date.now }, files: new Map(), port: 0, every: 20, tick: 10, readOnly });
  t.after(() => server.close());
  const port = server.port;
  const token = new URL(server.address).searchParams.get('token');
  const [cookie, base] = await new Promise((resolve, reject) => request({ host: '127.0.0.1', port, path: `/?token=${token}`, agent: false }, (res) => {
    res.resume();
    resolve([res.headers['set-cookie'][0].split(';')[0], res.headers.location.replace(/web\/$/, '')]);
  }).on('error', reject).end());
  const call = (method, path, headers = {}, body = null) => new Promise((resolve, reject) => {
    const all = Object.fromEntries(Object.entries({ cookie, ...headers }).filter(([, v]) => v !== undefined));
    const req = request({ host: '127.0.0.1', port, method, path: base + path, headers: all, agent: false }, async (res) => {
      let text = '';
      for await (const part of res) text += part;
      resolve({ status: res.statusCode, text, json: () => JSON.parse(text) });
    });
    req.on('error', reject);
    req.end(body);
  });
  const page = (await call('GET', 'api/token')).json().token;
  // The question of the need as it is now, unless the test gives one: what the page sends.
  const questionOf = async (id) => (await needsAdapter().read({ root, home: root, now: Date.now })).needs.find((x) => x.id === id)?.question ?? 'none';
  const post = async (body, headers = {}) => {
    const full = typeof body === 'string' || 'question' in body || !('id' in body) ? body : { ...body, question: await questionOf(body.id) };
    const text = typeof full === 'string' ? full : JSON.stringify(full);
    return call('POST', 'api/answer', { origin: `http://127.0.0.1:${port}`, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(text)), 'x-runline-token': page, ...headers }, text);
  };
  const ids = async () => {
    const { needs: found } = await needsAdapter().read({ root, home: root, now: Date.now });
    return found.map((x) => x.id);
  };
  return { root, port, base, cookie, page, call, post, ids, answers: join(root, 'runline.answers.md') };
}

const digest = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

test('a page gets a token of its own; a read-only server gives none', async (t) => {
  const { page, call } = await setup(t);
  assert.match(page, /^[\w-]{43}$/);
  assert.notEqual((await call('GET', 'api/token')).json().token, page);
  const off = await setup(t, { readOnly: true });
  assert.equal(off.page, null);
});

test('a choice is appended to runline.answers.md, created for its owner only, and nothing else is touched', async (t) => {
  const { root, post, ids, answers } = await setup(t);
  const before = digest(join(root, 'runline.needs.md'));
  const [lamp] = await ids();
  const got = await post({ id: lamp, choice: 'White' });
  assert.equal(got.status, 200, got.text);
  const { answer } = got.json();
  assert.deepEqual([answer.id, answer.text], [lamp, 'White']);
  assert.match(answer.question, /^[0-9a-f]{16}$/);
  assert.equal(statSync(answers).mode & 0o777, 0o600);
  const text = readFileSync(answers, 'utf8');
  assert.match(text, /^# Answers\n/);
  assert.ok(text.endsWith(`\n## Lamp\n- id: ${lamp}\n- question: ${answer.question}\n- choice: White\n- at: ${new Date(answer.at).toISOString()}\n`), text);
  assert.equal(digest(join(root, 'runline.needs.md')), before);
});

test('free words too, and the newest answer wins while the older stays', async (t) => {
  const { post, ids, answers } = await setup(t);
  const [lamp, pier] = await ids();
  assert.equal((await post({ id: lamp, choice: 'Green' })).status, 200);
  assert.equal((await post({ id: pier, text: '  The north pier, by the old crane ' })).status, 200);
  assert.equal((await post({ id: lamp, text: 'Neither: blue' })).status, 200);
  const text = readFileSync(answers, 'utf8');
  assert.equal(text.match(/^## /gm).length, 3);
  assert.match(text, /- answer: The north pier, by the old crane\n/);
  const { needs } = await needsAdapter().read({ root: join(answers, '..'), home: '/', now: Date.now });
  assert.deepEqual(needs.map((x) => x.answer?.text), ['Neither: blue', 'The north pier, by the old crane']);
});

test('answers sent together are written one after the other, whole', async (t) => {
  const { post, ids, answers } = await setup(t);
  const [lamp] = await ids();
  const all = await Promise.all(Array.from({ length: 20 }, (_, i) => post({ id: lamp, text: `answer ${i} ${'x'.repeat(300)}` })));
  assert.deepEqual(all.map((r) => r.status), Array(20).fill(200));
  const text = readFileSync(answers, 'utf8');
  assert.equal(text.match(/^# Answers/gm).length, 1);
  const blocks = text.split('\n## ').slice(1);
  assert.equal(blocks.length, 20);
  for (const block of blocks) assert.match(block, /^Lamp\n- id: \S+\n- question: \S+\n- answer: answer \d+ x{300}\n- at: \S+Z\n\n?$/);
});

test('the page sees the answer in the stream', async (t) => {
  const { port, post, ids, base, cookie } = await setup(t);
  const [lamp] = await ids();
  const res = await new Promise((resolve, reject) => request({ host: '127.0.0.1', port, path: `${base}api/stream`, headers: { cookie }, agent: false }, resolve).on('error', reject).end());
  t.after(() => res.destroy());
  let state;
  let text = '';
  let sent = false;
  for await (const part of res) {
    text += part;
    for (let at; (at = text.indexOf('\n\n')) >= 0; text = text.slice(at + 2)) {
      const [, event, data] = text.slice(0, at).match(/^event: (\w+)\ndata: (.*)$/);
      if (event === 'state') state = JSON.parse(data).state;
      else if (event === 'change') state = patch(state, JSON.parse(data).change);
    }
    const need = state?.needs.find((x) => x.id === lamp);
    if (need && !sent) {
      assert.deepEqual([need.choices, need.answer], [['Green', 'White'], null]);
      sent = true;
      assert.equal((await post({ id: lamp, choice: 'Green' })).status, 200);
    }
    if (need?.answer) {
      assert.equal(need.answer.text, 'Green');
      return;
    }
  }
});

test('every refusal leaves the files as they were', async (t) => {
  const { root, port, page, post, ids, answers } = await setup(t);
  const [lamp] = await ids();
  const before = digest(join(root, 'runline.needs.md'));
  const cases = [
    ['no cookie', post({ id: lamp, choice: 'Green' }, { cookie: undefined }), 401],
    ['wrong origin', post({ id: lamp, choice: 'Green' }, { origin: 'http://evil.test' }), 403],
    ['no origin', post({ id: lamp, choice: 'Green' }, { origin: undefined }), 403],
    ['another port', post({ id: lamp, choice: 'Green' }, { origin: `http://127.0.0.1:${port + 1}` }), 403],
    ['no token', post({ id: lamp, choice: 'Green' }, { 'x-runline-token': undefined }), 403],
    ['wrong token', post({ id: lamp, choice: 'Green' }, { 'x-runline-token': `${page.slice(0, -1)}x` }), 403],
    ['not JSON', post({ id: lamp, choice: 'Green' }, { 'content-type': 'text/plain' }), 415],
    ['big body', post({ id: lamp, text: 'x'.repeat(8200) }), 413],
    ['broken JSON', post('{"id":'), 400],
    ['not an object', post('["x"]'), 400],
    ['unknown id', post({ id: 'needs:0000000000000000-1', choice: 'Green' }), 404],
    ['id of another source', post({ id: 'claude:x', text: 'yes' }), 404],
    ['unknown choice', post({ id: lamp, choice: 'Blue' }), 422],
    ['choice and words', post({ id: lamp, choice: 'Green', text: 'x' }), 400],
    ['neither', post({ id: lamp }), 400],
    ['more fields', post({ id: lamp, choice: 'Green', path: '/etc/passwd' }), 400],
    ['no question', post(JSON.stringify({ id: lamp, choice: 'Green' })), 400],
    ['a question that is not a text', post({ id: lamp, question: 7, choice: 'Green' }), 400],
    ['the words of another question', post({ id: lamp, question: '0000000000000000', choice: 'Green' }), 409],
    ['control characters', post({ id: lamp, text: 'yes\u001b[31m' }), 422],
    ['a line break', post({ id: lamp, text: 'yes\nno' }), 422],
    ['empty words', post({ id: lamp, text: '   ' }), 422],
    ['long words', post({ id: lamp, text: 'é'.repeat(2000) }), 422],
  ];
  for (const [name, asked, status] of cases) {
    const got = await asked;
    assert.equal(got.status, status, `${name}: ${got.text}`);
    assert.ok(got.text.length < 120 && !got.text.includes(root), got.text);
  }
  assert.equal(existsSync(answers), false);
  assert.equal(digest(join(root, 'runline.needs.md')), before);
});

test('read only: the route is off', async (t) => {
  const { post, call, ids, answers } = await setup(t, { readOnly: true });
  const [lamp] = await ids();
  const got = await post({ id: lamp, choice: 'Green' }, { 'x-runline-token': 'x'.repeat(43) });
  assert.equal(got.status, 405);
  assert.equal((await call('GET', 'api/token')).json().token, null);
  assert.equal(existsSync(answers), false);
});

test('a link in the place of the answers is not followed', async (t) => {
  const { root, post, ids, answers } = await setup(t);
  const other = join(root, 'elsewhere.md');
  writeFileSync(other, 'mine\n');
  symlinkSync(other, answers);
  const [lamp] = await ids();
  assert.equal((await post({ id: lamp, choice: 'Green' })).status, 500);
  assert.equal(readFileSync(other, 'utf8'), 'mine\n');
});

test('an existing file is only appended to', async (t) => {
  const { post, ids, answers } = await setup(t);
  writeFileSync(answers, '# Mine\n\nkept\n', { mode: 0o600 });
  const [lamp] = await ids();
  assert.equal((await post({ id: lamp, choice: 'Green' })).status, 200);
  assert.match(readFileSync(answers, 'utf8'), /^# Mine\n\nkept\n\n## Lamp\n/);
});

test('an answer to words that changed under the same id is refused', async (t) => {
  const { root, post, ids, answers } = await setup(t, { needs: '- Deploy?\n  ? Yes | No\n- Deploy?\n  ? Yes | No\n' });
  const [first] = await ids();
  const seen = (await needsAdapter().read({ root, home: root, now: Date.now })).needs[0].question;
  writeFileSync(join(root, 'runline.needs.md'), '- Deploy?\n  ? Yes | No\n');
  assert.equal((await ids())[0], first);
  const got = await post({ id: first, question: seen, choice: 'Yes' });
  assert.equal(got.status, 409, got.text);
  assert.equal(existsSync(answers), false);
});
