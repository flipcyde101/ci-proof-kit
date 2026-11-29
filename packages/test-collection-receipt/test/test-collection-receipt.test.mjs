import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze } from '../tools/test-collection-receipt.mjs';

const ids = (n) => Array.from({ length: n }, (_, i) => `t::${i + 1}`);

test('acceptance: 9 required, 8 collected, exit 0 flags exact missing test', () => {
  const r = analyze({ required: ids(9), collected: ids(8), exitCode: 0 });
  assert.equal(r.state, 'missing');
  assert.deepEqual(r.missing, ['t::9']);
  assert.ok(r.flags.includes('exit-zero-masks-missing'));
  assert.match(r.summary, /t::9/);
});

test('acceptance: bundled example', () => {
  const r = analyze(JSON.parse(readFileSync(new URL('../examples/test-collection-receipt.json', import.meta.url), 'utf8')));
  assert.equal(r.state, 'missing');
  assert.deepEqual(r.missing, ['parser::i']);
});

test('complete collection', () => {
  const r = analyze({ required: ids(3), collected: [...ids(3), 'extra::x'], exitCode: 0 });
  assert.equal(r.state, 'complete');
  assert.deepEqual(r.extra, ['extra::x']);
});

test('negative: nonzero exit with full collection is flagged, not missing', () => {
  const r = analyze({ required: ids(2), collected: ids(2), exitCode: 1 });
  assert.equal(r.state, 'complete');
  assert.ok(r.flags.includes('nonzero-exit-despite-full-collection'));
});

test('unknown when no collection list', () => {
  assert.equal(analyze({ required: ids(2), exitCode: 0 }).state, 'unknown');
  assert.equal(analyze({ required: ids(2), collected: null }).state, 'unknown');
});

test('invalid: claimed count conflicts with list', () => {
  const r = analyze({ required: ids(3), collected: ids(3), collectedCount: 2 });
  assert.equal(r.state, 'invalid');
});

test('invalid: duplicate required IDs are ambiguous', () => {
  const r = analyze({ required: ['a', 'a'], collected: ['a'] });
  assert.equal(r.state, 'invalid');
  assert.deepEqual(r.duplicateRequired, ['a']);
});

test('duplicate collected IDs do not hide a missing one', () => {
  const r = analyze({ required: ['a', 'b'], collected: ['a', 'a'] });
  assert.equal(r.state, 'missing');
  assert.deepEqual(r.duplicateCollected, ['a']);
});

test('regression: required [a], collected [a,a] count 2 is not complete', () => {
  const r = analyze({ required: ['a'], collected: ['a', 'a'], collectedCount: 2, exitCode: 0 });
  assert.equal(r.state, 'invalid');
  assert.deepEqual(r.duplicateCollected, ['a']);
  assert.deepEqual(r.missing, []);
  assert.ok(r.flags.includes('duplicate-collected-ids'));
  assert.match(r.summary, /duplicate/);
});

test('regression: duplicates plus missing keep missing state and both lists', () => {
  const r = analyze({ required: ['a', 'b'], collected: ['a', 'a'], exitCode: 0 });
  assert.equal(r.state, 'missing');
  assert.deepEqual(r.missing, ['b']);
  assert.deepEqual(r.duplicateCollected, ['a']);
  assert.ok(r.flags.includes('duplicate-collected-ids'));
  assert.ok(r.flags.includes('exit-zero-masks-missing'));
});

test('malformed input throws TypeError', () => {
  for (const bad of [null, [], 'x', {}, { required: [] }, { required: 'a' }, { required: [''] }, { required: [' a'] },
    { required: ['a'], collected: 'a' }, { required: ['a'], collected: [1] }, { required: ['a'], exitCode: 1.5 },
    { required: ['a'], collectedCount: -1 }]) {
    assert.throws(() => analyze(bad), TypeError);
  }
});

test('boundary: single required, empty collected', () => {
  const r = analyze({ required: ['a'], collected: [], exitCode: 0 });
  assert.equal(r.state, 'missing');
  assert.equal(r.collectedCount, 0);
});

test('IDs are matched exactly (case sensitive)', () => {
  assert.deepEqual(analyze({ required: ['A'], collected: ['a'] }).missing, ['A']);
});
