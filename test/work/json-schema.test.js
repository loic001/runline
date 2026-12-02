// The checker of the tests is itself checked: a checker that accepts everything proves nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { patternsOf, validate } from './json-schema.js';

const ok = (schema, value) => assert.deepEqual(validate(schema, value), [], JSON.stringify(value));
const no = (schema, value, why) => assert.match(validate(schema, value).join('\n'), why, JSON.stringify(value));

test('types, values and numbers', () => {
  ok({ type: 'string' }, 'a');
  no({ type: 'string' }, 1, /is integer, not string/);
  ok({ type: 'integer' }, 3);
  no({ type: 'integer' }, 2.5, /is number, not integer/);
  ok({ type: 'number' }, 3);
  ok({ type: ['string', 'null'] }, null);
  no({ type: 'object' }, [], /is array/);
  no({ type: 'array' }, {}, /is object/);
  no({ type: 'boolean' }, 'true', /is string/);
  ok({ const: 1 }, 1);
  no({ const: 1 }, '1', /not the one value/);
  no({ enum: ['a', 'b'] }, 'c', /none of the values/);
  no({ minimum: 1, maximum: 10 }, 0, /under 1/);
  no({ minimum: 1, maximum: 10 }, 11, /over 10/);
  no({ exclusiveMinimum: 0 }, 0, /not over 0/);
  ok({ exclusiveMinimum: 0 }, 0.1);
  no({ pattern: '^a+$' }, 'ab', /pattern/);
  no({ maxLength: 3 }, 'abcd', /longer than 3/);
  ok({ maxLength: 3 }, 'abc');
  no({ minLength: 2 }, 'a', /shorter than 2/);
  ok({ pattern: '^a+$' }, 5, 'a pattern says nothing of what is not a string');
});

test('lists and maps', () => {
  no({ items: { type: 'string' } }, ['a', 1], /\/1: is integer/);
  no({ uniqueItems: true }, ['a', 'a'], /twice/);
  no({ minItems: 1 }, [], /under 1/);
  const map = { type: 'object', properties: { a: { type: 'integer' } }, required: ['a'], additionalProperties: false };
  ok(map, { a: 1 });
  no(map, {}, /a is missing/);
  no(map, { a: 1, b: 2 }, /\/b: nothing is allowed here/);
  no(map, { a: 'x' }, /\/a: is string/);
  no({ additionalProperties: { type: 'integer' } }, { x: 'y' }, /\/x: is string/);
  no({ propertyNames: { pattern: '^[a-z]+$' } }, { A: 1 }, /\/A \(the key\)/);
  no({ patternProperties: { '^x': { type: 'integer' } }, additionalProperties: false }, { xa: 'no', y: 1 }, /\/xa: is string[^]*\/y: nothing/);
  no({ dependentRequired: { slots: ['account'] } }, { slots: 1 }, /account is missing, slots needs it/);
  ok({ dependentRequired: { slots: ['account'] } }, { account: 'a' });
  no({ minProperties: 1 }, {}, /under 1 keys/);
  no({ maxProperties: 1 }, { a: 1, b: 2 }, /over 1 keys/);
});

test('shapes put together, and names of shapes', () => {
  const schema = { $defs: { name: { type: 'string', pattern: '^[a-z]+$' }, words: { type: 'string', not: { anyOf: [{ pattern: 'secret' }] } } }, allOf: [{ $ref: '#/$defs/name' }, { $ref: '#/$defs/words' }] };
  ok(schema, 'abc');
  no(schema, 'ABC', /pattern/);
  no(schema, 'asecret', /refused/);
  no({ anyOf: [{ type: 'string' }, { type: 'integer' }] }, true, /none of the shapes/);
  no({ oneOf: [{ type: 'number' }, { type: 'integer' }] }, 1, /several of the shapes/);
  ok({ oneOf: [{ type: 'number' }, { type: 'string' }] }, 1);
  no({ not: { required: ['ssh'] } }, { ssh: 'x' }, /refused/);
  ok({ not: { required: ['ssh'] } }, {});
  assert.deepEqual(patternsOf({ a: { pattern: 'x' }, b: [{ pattern: 'y' }], patternProperties: { z: { pattern: 'w' } } }), ['x', 'y', 'z', 'w']);
});

test('what the checker does not know stops the test, never passes', () => {
  assert.throws(() => validate({ format: 'email' }, 'x'), /a keyword this checker does not know: format/);
  assert.throws(() => validate({ if: {}, then: {} }, 'x'), /does not know: if/);
  assert.throws(() => validate({ $ref: 'https://example/schema.json' }, 'x'), /does not follow/);
  assert.throws(() => validate({ $ref: '#/$defs/none' }, 'x'), /to nothing/);
  assert.deepEqual(validate({ title: 'x', description: 'y', $comment: 'z' }, 1), []);
});
