import test from 'node:test';
import assert from 'node:assert/strict';
import { safe, light } from '../src/server/safe.js';

const KEY = `sk_live_${'a1B2'.repeat(6)}`;

test('every text of a message is redacted, whatever its depth', () => {
  const out = safe({ schema: 1, list: [{ title: `use ${KEY}`, deep: { causes: [`token=${KEY}`] } }] });
  assert.equal(JSON.stringify(out).includes(KEY), false);
  assert.equal(out.schema, 1);
  assert.match(out.list[0].title, /^use \[hidden\]$/);
});

test('ids, numbers, booleans and null are kept as they are', () => {
  const id = `acme:${'a1B2'.repeat(8)}`;
  const message = { id, agentId: id, attemptIds: [id], gone: { agents: [id] }, pending: ['acme'], now: 5, done: true, at: null };
  assert.deepEqual(safe(message), message);
});

test('a list of ids that is not one is redacted', () => {
  assert.equal(JSON.stringify(safe({ gone: { agents: [`acme:x ${KEY}`] }, agentId: KEY })).includes(KEY), false);
});

test('the stream leaves out the long texts of an attempt and changes nothing else', () => {
  const attempt = { id: 'acme:t', agentId: 'acme:a', doing: 'x', asked: 'long', files: ['a'], evidence: [{ kind: 'result', at: 1, outcome: 'done', proof: 'p', note: 'n', summary: 'long', sections: [{ title: 'Missing', text: 'long' }] }] };
  const run = { id: 'acme:r', title: 'r' };
  const out = light({ runs: [run], attempts: [attempt] });
  assert.deepEqual(out, { runs: [run], attempts: [{ id: 'acme:t', agentId: 'acme:a', doing: 'x', evidence: [{ kind: 'result', at: 1, outcome: 'done', proof: 'p', note: 'n' }] }] });
  assert.equal(attempt.asked, 'long');
  assert.deepEqual(light({ runs: [run] }), { runs: [run] });
});
