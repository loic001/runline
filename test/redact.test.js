import test from 'node:test';
import assert from 'node:assert/strict';
import { redact } from '../src/redact.js';

// Every value is invented, and cut in two so that no key scanner mistakes it for a real one.
const K = (...parts) => parts.join('');
const RANDOM = K('q7Zp2LmX9vRt', '4KcW8nYb3HsD6fGj');

const secrets = {
  'provider keys': ['sk' + '_live_' + 'abc123DEF456ghi7', K('sk-', 'ant-api03-aaaa-bbbb1111'), K('gh', 'p_', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'), K('gl', 'pat-', 'abcd1234efgh5678'), K('xo', 'xb-', '123456-abcdef'), K('AK', 'IA', 'ABCDEFGHIJKLMNOP'), K('AI', 'za', 'SyA1234567890abcdefghijklmnopqrstu'), K('np', 'm_', 'abcdefghij0123456789'), K('who', 'whsec_', 'abcdef123456').slice(3)],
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
  'X-Api-Key: hunter2', 'MY_PRIVATE_KEY = hunter2', 'secretKey => "hunter2"', 'PASSPHRASE=hunter2', 'DB_PASSWORD=$\'hunter2\'', 'SMTP_PASS=hunter2', 'TOKEN=two\\ hunter2',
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
  'describeEveryScenarioOfTheLifecycle', 'https://example.test/docs/getting-started', 'See the author of this page', 'the token was read', 'if (a === b) return key;',
];
for (const text of kept) test(`keeps ${text}`, () => assert.equal(redact(text), text));

test('can be applied twice and to anything', () => {
  const once = redact(named.join('\n'));
  assert.equal(redact(once), once);
  assert.equal(redact(''), '');
});

test('stays quick on long texts', () => {
  for (const piece of ['a', 'a-', 'token', 'token=', '"', '-----BEGIN PRIVATE KEY-----', 'A1', 'x:', '\\', ' ', 'sk-', 'http://']) {
    const start = performance.now();
    redact(piece.repeat(Math.ceil(400_000 / piece.length)));
    assert.ok(performance.now() - start < 3000, `${piece} took ${performance.now() - start} ms`);
  }
});
