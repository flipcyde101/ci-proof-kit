import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze } from '../tools/bundle-base-proof.mjs';

const A = '1'.repeat(40);
const B = '2'.repeat(40);
const T = '3'.repeat(40);
const mk = (over = {}) => ({
  bundle: { ref: 'refs/heads/x', tip: T, prerequisites: [A] },
  requestedBase: B,
  receiver: { available: [A, B], missing: [], ancestry: [] },
  ...over,
});

test('acceptance: bundle imports against prerequisite but requested base is missing', () => {
  const r = analyze(JSON.parse(readFileSync(new URL('../examples/bundle-base-proof.json', import.meta.url), 'utf8')));
  assert.equal(r.status, 'base-missing');
  assert.equal(r.bundleImportable, true);
  assert.equal(r.requestedBase.state, 'missing');
  assert.ok(r.summary.length > 0);
});

test('acceptance: everything available with ancestry is proven', () => {
  const i = mk();
  i.receiver.ancestry = [{ ancestor: B, descendant: T, value: true }];
  const r = analyze(i);
  assert.equal(r.status, 'proven');
  assert.equal(r.requestedBase.relationToTip, 'ancestor-of-tip');
});

test('negative: missing prerequisite blocks import', () => {
  const i = mk();
  i.receiver = { available: [B], missing: [A] };
  const r = analyze(i);
  assert.equal(r.status, 'prerequisite-missing');
  assert.equal(r.bundleImportable, false);
});

test('negative: base available but not an ancestor of tip', () => {
  const i = mk();
  i.receiver.ancestry = [{ ancestor: B, descendant: T, value: false }];
  assert.equal(analyze(i).status, 'base-not-ancestor');
});

test('regression: unknown importability never says the bundle imports, base finding kept', () => {
  const i = mk();
  i.receiver = { available: [B], ancestry: [{ ancestor: B, descendant: T, value: false }] };
  const r = analyze(i);
  assert.equal(r.bundleImportable, null);
  assert.equal(r.status, 'base-not-ancestor');
  assert.ok(r.findings.some((f) => f.code === 'base-not-ancestor'));
  assert.ok(r.unknowns.some((u) => u.code === 'prerequisite-unknown'));
  assert.doesNotMatch(r.summary, /Bundle imports/);
  assert.match(r.summary, /importability is unknown/);
  const j = mk();
  j.receiver = { missing: [B] };
  const s = analyze(j);
  assert.equal(s.status, 'base-missing');
  assert.doesNotMatch(s.summary, /Bundle imports/);
});

test('unknown: no ancestry or availability facts', () => {
  assert.equal(analyze(mk()).status, 'unknown');
  const i = mk();
  i.receiver = { available: [A] };
  const r = analyze(i);
  assert.equal(r.status, 'unknown');
  assert.equal(r.requestedBase.state, 'unknown');
});

test('contradictory: available and missing, and ancestry true/false', () => {
  const i = mk();
  i.receiver.missing = [A];
  assert.equal(analyze(i).status, 'conflict');
  const j = mk();
  j.receiver.ancestry = [
    { ancestor: B, descendant: T, value: true },
    { ancestor: B, descendant: T, value: false },
  ];
  assert.equal(analyze(j).status, 'conflict');
  const k = mk();
  k.receiver = { available: [A], missing: [B], ancestry: [{ ancestor: B, descendant: T, value: true }] };
  assert.equal(analyze(k).status, 'conflict');
});

test('boundary: no requested base and no prerequisites', () => {
  const r = analyze({ bundle: { tip: T, prerequisites: [] }, receiver: {} });
  assert.equal(r.status, 'proven');
  assert.equal(r.requestedBase, null);
  assert.equal(r.bundleImportable, true);
});

test('malformed inputs throw TypeError', () => {
  assert.throws(() => analyze([]), TypeError);
  assert.throws(() => analyze({ bundle: { tip: 'abc123' }, receiver: {} }), TypeError);
  assert.throws(() => analyze({ bundle: { tip: T.toUpperCase().replace(/3/g, 'A') }, receiver: {} }), TypeError);
  assert.throws(() => analyze({ bundle: { tip: T, prerequisites: [A, A] }, receiver: {} }), TypeError);
  assert.throws(() => analyze({ bundle: { tip: T, ref: 'main' }, receiver: {} }), TypeError);
  assert.throws(() => analyze({ bundle: { tip: T }, requestedBase: 'main', receiver: {} }), TypeError);
  assert.throws(() => analyze({ bundle: { tip: T }, receiver: { ancestry: [{ ancestor: A, descendant: T }] } }), TypeError);
  assert.throws(() => analyze({ bundle: { tip: T } }), TypeError);
});
