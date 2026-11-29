import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze } from '../tools/distinct-test-total.mjs';

const ids = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => `case-${a + i}`);

test('acceptance: 57 focused within 545 suite totals 545', () => {
  const r = analyze({ invocations: [
    { id: 'full', suite: 's', tests: ids(1, 545) },
    { id: 'focus', suite: 's', tests: ids(100, 156), reportedCount: 57 },
  ] });
  assert.equal(r.state, 'total');
  assert.equal(r.distinctKnownTotal, 545);
  assert.match(r.summary, /545/);
});

test('acceptance: bundled example keeps count-only run separate', () => {
  const r = analyze(JSON.parse(readFileSync(new URL('../examples/distinct-test-total.json', import.meta.url), 'utf8')));
  assert.equal(r.state, 'partial');
  assert.equal(r.distinctKnownTotal, 545);
  assert.deepEqual(r.countOnlyRuns, [{ id: 'summary-only', suite: 'other-suite', reportedCount: 12 }]);
});

test('disjoint IDs in the same suite add up', () => {
  const r = analyze({ invocations: [{ id: 'a', suite: 's', tests: ['x'] }, { id: 'b', suite: 's', tests: ['y'] }] });
  assert.equal(r.distinctKnownTotal, 2);
});

test('negative: same ID in different unidentified suites gives unknown combined total, overlap reported', () => {
  const r = analyze({ invocations: [{ id: 'a', suite: 's1', tests: ['x'] }, { id: 'b', suite: 's2', tests: ['x'] }] });
  assert.equal(r.state, 'partial');
  assert.equal(r.distinctKnownTotal, null);
  assert.deepEqual(r.bySuite, { s1: 1, s2: 1 });
  assert.deepEqual(r.overlappingIds, [{ id: 'x', groups: ['unidentified:s1', 'unidentified:s2'] }]);
  assert.match(r.summary, /unknown/);
});

test('reproducer: different suite labels, shared run identity, t1 counted once (total 2)', () => {
  const id = 'repo@rev1+node24';
  const r = analyze({ invocations: [
    { id: 'a', suite: 'focused', identity: id, tests: ['t1'] },
    { id: 'b', suite: 'full', identity: id, tests: ['t1', 't2'] },
  ] });
  assert.equal(r.state, 'total');
  assert.equal(r.distinctKnownTotal, 2);
  assert.deepEqual(r.overlappingIds, []);
  assert.deepEqual(r.bySuite, { [`focused@${id}`]: 1, [`full@${id}`]: 2 });
});

test('near miss: different revisions stay separate, no false aggregate', () => {
  const r = analyze({ invocations: [
    { id: 'a', suite: 'focused', identity: 'repo@rev1', tests: ['t1'] },
    { id: 'b', suite: 'full', identity: 'repo@rev2', tests: ['t1', 't2'] },
  ] });
  assert.equal(r.distinctKnownTotal, null);
  assert.deepEqual(r.groupTotals.map((g) => g.distinct), [1, 2]);
  assert.equal(r.overlappingIds[0].id, 't1');
});

test('near miss: one run missing identity is not merged with an identified run', () => {
  const r = analyze({ invocations: [
    { id: 'a', suite: 'focused', tests: ['t1'] },
    { id: 'b', suite: 'full', identity: 'repo@rev1', tests: ['t1', 't2'] },
  ] });
  assert.equal(r.distinctKnownTotal, null);
  assert.equal(r.state, 'partial');
});

test('near miss: disjoint IDs in separate groups are still not aggregated', () => {
  const r = analyze({ invocations: [
    { id: 'a', suite: 's1', tests: ['x'] },
    { id: 'b', suite: 's2', tests: ['y'] },
  ] });
  assert.equal(r.distinctKnownTotal, null);
  assert.deepEqual(r.overlappingIds, []);
});

test('count-only runs are never added', () => {
  const r = analyze({ invocations: [{ id: 'a', suite: 's', tests: ['x'] }, { id: 'b', suite: 's', reportedCount: 500 }] });
  assert.equal(r.state, 'partial');
  assert.equal(r.distinctKnownTotal, 1);
});

test('unknown when only count-only runs', () => {
  const r = analyze({ invocations: [{ id: 'a', suite: 's', reportedCount: 5 }] });
  assert.equal(r.state, 'unknown');
  assert.equal(r.distinctKnownTotal, 0);
});

test('invalid: reportedCount conflicts with IDs, run excluded', () => {
  const r = analyze({ invocations: [{ id: 'a', suite: 's', tests: ['x', 'y'], reportedCount: 3 }, { id: 'b', suite: 's', tests: ['z'] }] });
  assert.equal(r.state, 'invalid');
  assert.equal(r.distinctKnownTotal, 1);
});

test('invalid: duplicate invocation ids and duplicate test IDs', () => {
  assert.equal(analyze({ invocations: [{ id: 'a', suite: 's', tests: ['x'] }, { id: 'a', suite: 's', tests: ['y'] }] }).state, 'invalid');
  assert.equal(analyze({ invocations: [{ id: 'a', suite: 's', tests: ['x', 'x'] }] }).state, 'invalid');
});

test('malformed input throws TypeError', () => {
  const ok = { id: 'a', suite: 's', tests: ['x'] };
  for (const bad of [null, [], {}, { invocations: [] }, { invocations: [null] }, { invocations: [{ ...ok, id: '' }] },
    { invocations: [{ ...ok, suite: ' s' }] }, { invocations: [{ ...ok, identity: '' }] }, { invocations: [{ ...ok, identity: 5 }] }, { invocations: [{ id: 'a', suite: 's' }] }, { invocations: [{ ...ok, tests: 'x' }] },
    { invocations: [{ ...ok, tests: [1] }] }, { invocations: [{ ...ok, reportedCount: 1.5 }] },
    { invocations: [{ id: 'a', suite: 's', tests: ['x'], idRange: { prefix: 'p', from: 1, to: 2 } }] },
    { invocations: [{ id: 'a', suite: 's', idRange: { prefix: 'p', from: 5, to: 2 } }] },
    { invocations: [{ id: 'a', suite: 's', idRange: { prefix: 'p', from: 0, to: 100000 } }] }]) {
    assert.throws(() => analyze(bad), TypeError);
  }
});

test('boundary: empty tests array is a known zero-case run', () => {
  const r = analyze({ invocations: [{ id: 'a', suite: 's', tests: [], reportedCount: 0 }] });
  assert.equal(r.state, 'total');
  assert.equal(r.distinctKnownTotal, 0);
});
