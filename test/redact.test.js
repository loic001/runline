import test from 'node:test';
import assert from 'node:assert/strict';
import { redact } from '../src/redact.js';

// Every value is invented, and cut in two so that no key scanner mistakes it for a real one.
const K = (...parts) => parts.join('');
const RANDOM = K('q7Zp2LmX9vRt', '4KcW8nYb3HsD6fGj');

const secrets = {
  'provider keys': ['sk' + '_live_' + 'abc123DEF456ghi7', K('sk-', 'ant-api03-aaaa-bbbb1111'), K('gh', 'p_', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'), K('gl', 'pat-', 'abcd1234efgh5678'), K('xo', 'xb-', '123456-abcdef'), K('AK', 'IA', 'ABCDEFGHIJKLMNOP'), K('AI', 'za', 'SyA1234567890abcdefghijklmnopqrstu'), K('np', 'm_', 'abcdefghij0123456789'), K('who', 'whsec_', 'abcdef123456').slice(3), K('re', '_', 'a1B2-c3_D4e5_F6g7-H8i9'), K('re', '_AbCdEfGh_', '1a2b3c4d5e6f7g8h')],
  'web tokens': [K('ey', 'JhbGciOiJIUzI1NiJ9.ey', 'JzdWIiOiIxIn0.c2lnbmF0dXJl')],
  'long random strings': [RANDOM, '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08', K('Zm9vYmFy/QmF6+XF1eDEy', 'MzQ1Njc4OTBhYmNk/ZWY=')],
};
for (const [name, list] of Object.entries(secrets)) {
  test(`hides ${name}`, () => {
    for (const s of list) {
      const out = redact(`before ${s} after`);
      assert.ok(!out.includes(s), s);
      assert.match(out, /^before .*\[hidden\].* after$/);
    }
  });
}

const named = [
  'DB_PASSWORD=hunter2', 'export API_TOKEN="two words"', "client_secret: 'abc'", '{"password":"abc\\"hunter2"}', '{\\"apiKey\\":\\"hunter2\\"}',
  'curl -H "Authorization: Bearer hunter2"', 'authorization: Basic aHVudGVyMg', 'curl -u me:hunter2 http://x', '--password hunter2', '--token=hunter2',
  'postgres://me:hunter2@db/x', 'https://x.test/?a=1&access_token=hunter2&b=2', 'Cookie: sid=hunter2; other=abc', 'Set-Cookie: abc=hunter2', 'STRIPE_KEY=hunter2',
  '{"Cookie":"sid=hunter2"}', '{"Cookie": "sid=hunter2; a=b"}', "headers: { cookie: 'sid=hunter2' }", '{\\"Cookie\\": \\"sid=hunter2\\"}', '"set-cookie": ["sid=hunter2"]',
  'const apiKey: string = "hunter2"', 'token := "hunter2"', 'TOKEN+=hunter2', '"token": ["hunter2"]', 'token = [\n  "a",\n  "hunter2"\n]', 'password = """hunter2"""', "password = '''a\nhunter2'''", 'token = f"hunter2"', 'token = rb\'hunter2\'',
  'CREDENTIALS={"x":"hunter2"}', 'credentials: { a: { b: 1 }, c: "hunter2" }', 'password: |\n  hunter2\n  hunter2', 'a:\n  token: >-\n    hunter2', 'PASSWORD=abc,hunter2', 'if (token === "hunter2")',
  "auth: { user, pass: 'hunter2' }", 'db_pass=hunter2', 'smtp_pass: hunter2', 'pass = "hunter2"', 'pw: hunter2', 'dbPass: "hunter2"', "stripeKey: 'hunter2'", 'AccountName=a;AccountKey=hunter2;x', 'stripe_key = "hunter2"',
  'mysql -uroot -phunter2 db', '-phunter2', 'sshpass -p hunter2 ssh x', "sshpass -p 'hunter2' ssh x", 'curl -ume:hunter2 x', '["--password","hunter2"]', "['curl', '-u', 'me:hunter2']", '["--api-key", "hunter2"]', '<password>hunter2</password>', '<db:Password type="x">hunter2</db:Password>',
  '{"name":"API_TOKEN","value":"hunter2"}', '- name: API_TOKEN\n  value: hunter2', '{ key: "db_password", value: "hunter2" }', 'postgres://me:a/hunter2@db/x', 'postgres://me:a@hunter2@db/x', 'postgres://me:hunter2/a@b@db:5432/x',
  'X-Api-Key: hunter2', 'MY_PRIVATE_KEY = hunter2', 'secretKey => "hunter2"', 'PASSPHRASE=hunter2', 'DB_PASSWORD=$\'hunter2\'', 'SMTP_PASS=hunter2', 'TOKEN=two\\ hunter2',
  'API_TOKEN:              hunter2', 'API_TOKEN              = hunter2', '"token":\n      "hunter2"', 'API_TOKEN="first\nhunter2"', "token: 'first\n\n  hunter2\n'", 'os.environ["API_TOKEN"] = "hunter2"', "process.env['API_TOKEN'] = 'hunter2'", "headers['x-api-key'] = 'hunter2'",
  "headers.set('x-api-key', 'hunter2')", 'setenv("DB_PASSWORD", "hunter2", 1)', '["authorization", "Basic hunter2"]', '[\\"authorization\\", \\"Basic hunter2\\"]', '{"key":"API_TOKEN","type":"x","value":"hunter2"}', '- name: API_TOKEN\n  type: x\n  value: hunter2', '| API_TOKEN | hunter2 |', ' api_token | hunter2', '| API_TOKEN | two hunter2 | x |',
  'ENV API_TOKEN hunter2', 'setx API_TOKEN hunter2', 'setenv API_TOKEN hunter2', 'setx API_TOKEN "hunter2"', 'gh secret set API_TOKEN --body hunter2', 'gh secret set X -b "hunter2"', 'machine h login u password hunter2', 'machine h\n  login u\n  password hunter2', 'docker login -u bob -p hunter2', 'docker login r.test -p hunter2 -u bob',
  'X-Auth: hunter2', '"X-Auth-Email": "hunter2"', 'https://x.test/a?sig=hunter2&b=1', 'https://x.test/a?b=1&signature=hunter2', 'https://x.test/?X-Goog-Signature=hunter2',
  K('https://hooks.slack', '.com/services/T0/B0/hunter2'),
];
for (const text of named) {
  test(`hides the value in ${text}`, () => {
    const out = redact(text);
    assert.ok(out.includes('[hidden]'), out);
    for (const word of ['hunter2', 'aHVudGVyMg', 'two words', 'abc"', "'abc'"]) assert.ok(!out.includes(word), out);
  });
}

test('keeps the name and what surrounds the value', () => {
  assert.equal(redact('A=1 API_TOKEN=abc B=2'), 'A=1 API_TOKEN=[hidden] B=2');
  assert.equal(redact('https://x.test/?token=abc&b=2'), 'https://x.test/?token=[hidden]&b=2');
});

test('hides private key blocks, also when the end is missing', () => {
  const [begin, end] = [K('-----BEGIN RSA ', 'PRIVATE KEY-----'), K('-----END RSA ', 'PRIVATE KEY-----')];
  assert.equal(redact(`a\n${begin}\nabc\ndef\n${end}\nb`), 'a\n[hidden]\nb');
  assert.equal(redact(`a\n${begin}\nabc\ndef`), 'a\n[hidden]');
  assert.equal(redact(`${begin}\\nabc\\n${end} b`), '[hidden] b');
});

const kept = [
  'Run the tests of the tide store', 'node --test "test/*.test.js"', 'src/adapters/claude/transcript.js', '/Users/someone/projects/harbour-guide/packages/core/src/index.ts',
  'merchant-pricing-groups-and-some-long-name', '123e4567-e89b-12d3-a456-426614174000', '2026-12-01T18:19:55.123Z', '24 tests pass, 0 fail', 'git diff a1b2c3d..e4f5a6b',
  'describeEveryScenarioOfTheLifecycle', 'https://example.test/docs/getting-started', 'See the author of this page', 'mkdir -p src/adapters2/lib', 'docker run -p8080:80 x', 'pass: 24, fail: 0', 'bypass: yes', 'http://127.0.0.1:4873/@scope/pkg', '<b>bold</b>', 'primaryKey: id', 'key={row.id}', 'HTTP2ServerPushPromiseFrameHandler', '["--port","4000"]', 'the token was read', 'if (a === b) return key;',
  're_export_everything_from_here', 'cat a | grep b', '| name | lamp |', 'password reset', 'ENV NODE_VERSION 22', 'https://x.test/?b=1&design=2', 'X-Author: someone', "['lamp', 'pier']", 'gh secret list', 'docker run -p 80:80 x',
];
for (const text of kept) test(`keeps ${text}`, () => assert.equal(redact(text), text));

test('can be applied twice and to anything', () => {
  const once = redact(named.join('\n'));
  assert.equal(redact(once), once);
  assert.equal(redact(''), '');
});

// A generator with a fixed start: the same strings each time.
function random(letters, length, count) {
  let seed = 7;
  const next = () => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;
  return Array.from({ length: count }, () => Array.from({ length }, () => letters[Math.floor(next() * letters.length)]).join(''));
}
const LOWER = 'abcdefghijklmnopqrstuvwxyz', UPPER = LOWER.toUpperCase(), DIGITS = '0123456789';
for (const [name, letters, length, most] of [
  ['lower case and digits', LOWER + DIGITS, 40, 0.01], ['base32', `${UPPER}234567`, 32, 0.02], ['lower case and digits, short', LOWER + DIGITS, 24, 0.02], ['mixed', LOWER + UPPER + DIGITS, 24, 0.02],
]) {
  test(`hides random strings: ${name}`, () => {
    const all = random(letters, length, 1000);
    const kept = all.filter((s) => redact(`x ${s} y`).includes(s)).length;
    assert.ok(kept / all.length <= most, `${kept} of ${all.length} kept`);
  });
}

test('stays quick on long texts', () => {
  for (const piece of ['a', 'a-', 'token', 'token=', '"', '-----BEGIN PRIVATE KEY-----', 'A1', 'x:', '\\', ' ', 'pass=[', 'key: |\n ', '<token>', 'a://b:', '"name":"token","value":', 'token="""', '-p1a', 'sk-', 'http://', 'token"', '"token",', '|token|', 'token\n', 'token  ', 'token:\n  ', 'login ', 'password ', 'secret set a ', 'key:token', 'x-auth', 're_', 'ENV token ', 'machine a ']) {
    const start = performance.now();
    redact(piece.repeat(Math.ceil(400_000 / piece.length)));
    assert.ok(performance.now() - start < 3000, `${piece} took ${performance.now() - start} ms`);
  }
});
