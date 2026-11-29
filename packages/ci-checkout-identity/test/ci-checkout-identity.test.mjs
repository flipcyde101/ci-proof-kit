import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze } from '../tools/ci-checkout-identity.mjs';

const A = 'a'.repeat(40), B = 'b'.repeat(40), C = 'c'.repeat(40), D = 'd'.repeat(40);

test('example is a labeled merge ref', () => {
  const ex = JSON.parse(readFileSync(new URL('../examples/ci-checkout-identity.json', import.meta.url), 'utf8'));
  const r = analyze(ex);
  assert.equal(r.state, 'merge-ref');
  assert.equal(r.mergeRef, true);
  assert.equal(r.flagged, false);
  assert.ok(r.summary.length > 0);
});

test('direct head accepted', () => {
  const r = analyze({ displayedHead: A, observedHead: A });
  assert.equal(r.state, 'direct-head');
  assert.equal(r.flagged, false);
});

test('two parents without baseSha are flagged, not a valid merge ref', () => {
  const r = analyze({ displayedHead: A, observedHead: C, mergeParents: [B, A] });
  assert.equal(r.state, 'merge-ref-unverified-base');
  assert.equal(r.flagged, true);
  assert.equal(r.mergeRef, false);
  assert.equal(r.base, 'unknown');
  assert.ok(r.reasons.some((x) => x.includes('base is unknown')));
});

test('exact supplied base verifies the merge ref', () => {
  const r = analyze({ displayedHead: A, observedHead: C, baseSha: B, mergeParents: [B, A] });
  assert.equal(r.state, 'merge-ref');
  assert.equal(r.mergeRef, true);
  assert.equal(r.flagged, false);
});

test('unrelated head flagged', () => {
  const r = analyze({ displayedHead: A, observedHead: C, mergeParents: [B, D] });
  assert.equal(r.state, 'unrelated-head');
  assert.equal(r.flagged, true);
});

test('base mismatch flagged', () => {
  const r = analyze({ displayedHead: A, observedHead: C, baseSha: D, mergeParents: [A, B] });
  assert.equal(r.state, 'merge-ref-base-mismatch');
  assert.equal(r.flagged, true);
});

test('single parent descendant flagged', () => {
  const r = analyze({ displayedHead: A, observedHead: C, mergeParents: [A] });
  assert.equal(r.state, 'descendant-commit');
  assert.equal(r.flagged, true);
});

test('different head without parents is unknown', () => {
  const r = analyze({ displayedHead: A, observedHead: C });
  assert.equal(r.state, 'unknown');
  assert.equal(r.flagged, false);
});

test('contradictions are invalid', () => {
  assert.equal(analyze({ displayedHead: A, observedHead: A, mergeParents: [B, C] }).state, 'invalid');
  assert.equal(analyze({ displayedHead: A, observedHead: C, mergeParents: [A, A] }).state, 'invalid');
  assert.equal(analyze({ displayedHead: A, observedHead: C, mergeParents: [A, C] }).state, 'invalid');
  assert.equal(analyze({ displayedHead: A, observedHead: C, mergeParents: [A, B, D] }).state, 'invalid');
});

test('missing heads are unknown', () => {
  assert.equal(analyze({}).state, 'unknown');
  assert.equal(analyze({ displayedHead: A }).state, 'unknown');
});

test('uppercase SHAs normalize', () => {
  assert.equal(analyze({ displayedHead: 'A'.repeat(40), observedHead: A }).state, 'direct-head');
});

test('malformed input throws TypeError', () => {
  const bad = [null, 5, 'x', [], { displayedHead: 'abc', observedHead: A }, { displayedHead: 7 },
    { displayedHead: A, observedHead: C, mergeParents: 'x' },
    { displayedHead: A, observedHead: C, mergeParents: [A, 'short'] },
    { displayedHead: A, observedHead: C, baseSha: 'zz' }];
  for (const b of bad) assert.throws(() => analyze(b), TypeError);
});
