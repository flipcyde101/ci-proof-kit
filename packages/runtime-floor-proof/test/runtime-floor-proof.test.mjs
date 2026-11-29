import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze } from '../tools/runtime-floor-proof.mjs';

const mk = (over = {}) => ({ declared: { node: '>=20' }, testedVersions: ['20.0.0', '24.1.0'], dependencies: [], ...over });
const dep = (engines, name = 'a') => ({ name, engines });
const codes = (r) => r.findings.map((f) => f.code);
const OK = 'sampled-versions-and-floor-verified';

test('acceptance: Node 22 dependency flagged against Node 20 even though Node 24 passes', () => {
  const r = analyze(JSON.parse(readFileSync(new URL('../examples/runtime-floor-proof.json', import.meta.url), 'utf8')));
  assert.equal(r.status, 'gap');
  assert.equal(r.findings[0].dependency, 'synthetic-stream-kit');
  assert.equal(r.findings[0].code, 'dependency-above-declared-floor');
  assert.equal(r.findings[0].added, true);
  assert.ok(r.summary.length > 0);
});

test('acceptance: clean evidence including exclusive upper bound is proven', () => {
  const r = analyze(mk({ dependencies: [dep('>=18', 'a'), dep('>=20.0.0', 'b'), dep('>=18 <25', 'c'), dep('>=20 <=24.1.0', 'd')] }));
  assert.equal(r.status, OK);
  assert.equal(r.declaredFloor, '20.0.0');
  assert.ok(r.notChecked.length > 0);
  assert.match(r.summary, /not a universal proof/);
});

test('negative: floor absent from samples is never verified', () => {
  for (const testedVersions of [['18.0.0', '24.0.0'], ['18.0.0'], ['24.0.0']]) {
    const r = analyze(mk({ testedVersions }));
    assert.notEqual(r.status, OK);
    assert.ok(codes(r).includes('declared-floor-untested'));
  }
  const r = analyze(mk({ testedVersions: [], lowestTested: '24.0.0' }));
  assert.notEqual(r.status, OK);
  assert.ok(codes(r).includes('declared-floor-untested'));
});

test('boundary: lowestTested alone equal to the floor verifies it', () => {
  const r = analyze(mk({ testedVersions: [], lowestTested: '20.0.0' }));
  assert.equal(r.status, OK);
  assert.equal(r.verifiedCapturedCount, 0);
  assert.deepEqual(r.verifiedCapturedVersions, []);
  assert.deepEqual(r.floorEvidence, { source: 'lowestTested', version: '20.0.0' });
});

test('regression: out-of-range captured samples are excluded from verified count and reported separately', () => {
  const r = analyze({ declared: { node: '>=20' }, testedVersions: ['18.0.0', '20.0.0', '24.0.0'], dependencies: [dep('>=20')] });
  assert.equal(r.status, OK);
  assert.equal(r.verifiedCapturedCount, 2);
  assert.deepEqual(r.verifiedCapturedVersions, ['20.0.0', '24.0.0']);
  assert.deepEqual(r.excludedCapturedVersions, ['18.0.0']);
  assert.match(r.summary, /\b2 captured version\(s\) verified\b/);
  assert.match(r.summary, /1 outside declared range excluded/);
});

test('negative: unsupported declared range never verifies', () => {
  const r = analyze(mk({ declared: { node: '>=20.0.0-rc.1' } }));
  assert.equal(r.status, 'unknown');
  assert.equal(r.declaredFloor, null);
});

test('acceptance: disjoint clauses cover captured versions', () => {
  const r = analyze({ declared: { node: '>=18' }, testedVersions: ['18.0.0', '22.0.0'], dependencies: [dep('^18 || >=22')] });
  assert.equal(r.status, OK);
  assert.ok(r.notChecked.length > 0);
});

test('negative: newer 20.x passing does not prove exact declared minimum 20.0.0', () => {
  const r = analyze(mk({ testedVersions: ['20.11.0', '24.1.0'] }));
  assert.equal(r.status, 'gap');
  assert.deepEqual(codes(r), ['declared-floor-untested']);
  assert.equal(analyze(mk({ testedVersions: ['24.1.0'] })).status, 'gap');
});

test('negative: dependency admits declared floor but excludes a tested version', () => {
  const r = analyze({ declared: { node: '>=18' }, testedVersions: ['18.0.0', '20.0.0'], dependencies: [dep('<20')] });
  assert.equal(r.status, 'gap');
  assert.equal(r.verifiedCapturedCount, null);
  assert.deepEqual(r.verifiedCapturedVersions, []);
  assert.deepEqual(codes(r), ['dependency-excludes-tested-version']);
  assert.deepEqual(r.findings[0].versions, ['20.0.0']);
});

test('negative: disjoint clauses that skip the declared floor are flagged', () => {
  const r = analyze(mk({ dependencies: [dep('^18 || >=22')] }));
  assert.equal(r.status, 'gap');
  assert.equal(r.findings[0].code, 'dependency-excludes-declared-floor');
  assert.ok(codes(r).includes('dependency-excludes-tested-version'));
});

test('negative: exclusive upper bound excludes a tested version', () => {
  const r = analyze(mk({ dependencies: [dep('>=20 <24')] }));
  assert.equal(r.status, 'gap');
  assert.deepEqual(r.findings[0].versions, ['24.1.0']);
});

test('contradictory: lowestTested disagrees with tested list', () => {
  assert.equal(analyze(mk({ lowestTested: '22.0.0' })).status, 'conflict');
  assert.equal(analyze(mk({ lowestTested: '20.0.0' })).status, OK);
});

test('unknown: missing engines, hyphen range, prerelease, caret on 0.x', () => {
  for (const engines of [undefined, '20 - 22', '>=22.0.0-rc.1', '^0.5.0', '>= 20', '']) {
    const r = analyze(mk({ dependencies: [{ name: 'a', engines }] }));
    assert.equal(r.status, 'unknown', `engines=${engines}`);
  }
});

test('unknown: unsupported declared range and no tested versions', () => {
  assert.equal(analyze(mk({ declared: { node: 'lts/*' } })).status, 'unknown');
  assert.equal(analyze(mk({ testedVersions: [] })).status, 'unknown');
});

test('gap outranks unknown when both exist', () => {
  const r = analyze(mk({ dependencies: [dep('>=22'), { name: 'b' }] }));
  assert.equal(r.status, 'gap');
  assert.equal(r.unknowns.length, 1);
});

test('malformed inputs throw TypeError', () => {
  assert.throws(() => analyze(null), TypeError);
  assert.throws(() => analyze({}), TypeError);
  assert.throws(() => analyze(mk({ declared: { node: '' } })), TypeError);
  assert.throws(() => analyze(mk({ testedVersions: ['abc'] })), TypeError);
  assert.throws(() => analyze(mk({ testedVersions: ['20'] })), TypeError);
  assert.throws(() => analyze(mk({ testedVersions: [20] })), TypeError);
  assert.throws(() => analyze(mk({ lowestTested: '20.x' })), TypeError);
  assert.throws(() => analyze(mk({ dependencies: [{ name: 'a' }, { name: 'a' }] })), TypeError);
  assert.throws(() => analyze(mk({ dependencies: [{ engines: '>=20' }] })), TypeError);
});

test('boundary: equal floor passes, one patch above or exclusive lower bound fails', () => {
  assert.equal(analyze(mk({ dependencies: [dep('>=20.0')] })).status, OK);
  assert.equal(analyze(mk({ dependencies: [dep('>19.9.9')] })).status, OK);
  assert.equal(analyze(mk({ dependencies: [dep('>=20.0.1')] })).status, 'gap');
  assert.equal(analyze(mk({ dependencies: [dep('>20.0.0')] })).status, 'gap');
});
