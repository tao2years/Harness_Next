import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalJson, sha256BytesHex, sha256Hex } from '../src/core/hash.mjs';

test('canonicalJson sorts object keys recursively', () => {
  assert.equal(
    canonicalJson({ b: 1, a: { d: 4, c: 3 } }),
    '{"a":{"c":3,"d":4},"b":1}'
  );
});

test('canonicalJson preserves array order while sorting nested object keys', () => {
  assert.equal(
    canonicalJson([{ z: 1, a: 2 }, { b: true, a: null }]),
    '[{"a":2,"z":1},{"a":null,"b":true}]'
  );
});

test('sha256Hex returns stable hex digest', () => {
  assert.equal(
    sha256Hex('harness'),
    '49f756463ad9dcfb9b6ade54d7d6f15476e7214f46a65b4b0c55d46845b12f70'
  );
});

test('sha256BytesHex hashes file bytes without JSON canonicalization', () => {
  assert.equal(
    sha256BytesHex(Buffer.from('harness')),
    '49f756463ad9dcfb9b6ade54d7d6f15476e7214f46a65b4b0c55d46845b12f70'
  );
});
