import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../tools/compatibility-snapshot.mjs';
import { InputError } from '../src/common.mjs';

test('removed flag and changed field type break compatibility while added field is reported separately', () => {
  const result = analyze({
    before: {
      flags: ['--input', '--json', '--quiet'],
      exitCodes: { '0': 'ok', '2': 'invalid-input' },
      fields: { 'result.total': 'number', 'result.summary': 'string' },
    },
    after: {
      flags: ['--input', '--json'],
      exitCodes: { '0': 'ok', '2': 'invalid-input' },
      fields: { 'result.total': 'string', 'result.summary': 'string', 'result.notes': 'array' },
    },
  });

  assert.equal(result.compatible, false);
  assert.equal(result.status, 'breaking');
  assert.deepEqual(
    result.breaking.map(item => ({ kind: item.kind, key: item.key })),
    [
      { kind: 'flag-removed', key: '--quiet' },
      { kind: 'field-type-changed', key: 'result.total' },
    ],
  );
  assert.deepEqual(
    result.additive.map(item => ({ kind: item.kind, key: item.key })),
    [
      { kind: 'field-added', key: 'result.notes' },
    ],
  );
});

test('purely additive flag and exit code preserve compatibility', () => {
  const result = analyze({
    before: {
      flags: ['--json'],
      exitCodes: [0, 2],
      fields: { ok: 'boolean' },
    },
    after: {
      flags: ['--json', '--pretty'],
      exitCodes: [0, 2, 3],
      fields: { ok: 'boolean', elapsedMs: 'number' },
    },
  });

  assert.equal(result.compatible, true);
  assert.equal(result.status, 'compatible-additive');
  assert.equal(result.counts.breaking, 0);
  assert.equal(result.counts.additive, 3);
});

test('malformed snapshot surfaces throw InputError', () => {
  assert.throws(() => analyze({ before: {}, after: {} }), InputError);
  assert.throws(() => analyze({
    before: { flags: ['--ok'], exitCodes: { '-1': 'bad' }, fields: {} },
    after: { flags: ['--ok'], exitCodes: {}, fields: {} },
  }), InputError);
});
