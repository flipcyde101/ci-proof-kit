import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze } from '../tools/gitlink-readback.mjs';

const h = (c) => c.repeat(40);
const base = () => ({
  scope: { paths: ['ghostty'] },
  parent: { expected_commit: h('a'), observed_head: h('a') },
  expected: [{ path: 'ghostty', commit: h('1') }],
  observed: [{ path: 'ghostty', head: h('1') }],
});

test('acceptance: correct parent with mismatched Ghostty gitlink fails (example)', () => {
  const r = analyze(JSON.parse(readFileSync(new URL('../examples/gitlink-readback.json', import.meta.url), 'utf8')));
  assert.equal(r.state, 'fail');
  assert.equal(r.parent_match, true);
  assert.equal(r.mismatch[0].path, 'ghostty');
  assert.deepEqual(r.out_of_scope, ['docs-site']);
});

test('acceptance: all matching passes', () => {
  assert.equal(analyze(base()).state, 'pass');
});

test('acceptance: recursive nested gitlinks under scope', () => {
  const i = base();
  i.expected.push({ path: 'ghostty/vendor/x', commit: h('2') });
  i.observed.push({ path: 'ghostty/vendor/x', head: h('2') });
  const r = analyze(i);
  assert.equal(r.state, 'pass');
  assert.equal(r.match.length, 2);
  i.observed[1].head = h('3');
  assert.equal(analyze(i).state, 'fail');
});

test('negative: parent mismatch fails', () => {
  const i = base();
  i.parent.observed_head = h('b');
  assert.equal(analyze(i).state, 'fail');
});

test('negative: observed HEAD with no gitlink fails', () => {
  const i = base();
  i.observed.push({ path: 'ghostty/extra', head: h('4') });
  assert.equal(analyze(i).state, 'fail');
});

test('contradictory: conflicting duplicate observations are invalid', () => {
  const i = base();
  i.observed.push({ path: 'ghostty', head: h('2') });
  assert.equal(analyze(i).state, 'invalid');
});

test('unknown: missing observation, unobserved parent, scope without gitlink', () => {
  let i = base(); i.observed = [];
  assert.equal(analyze(i).state, 'unknown');
  i = base(); i.parent.observed_head = null;
  assert.equal(analyze(i).state, 'unknown');
  i = base(); i.scope.paths = ['other']; i.expected = []; i.observed = [];
  assert.equal(analyze(i).state, 'unknown');
});

test('boundary: out-of-scope mismatch is not judged; prefix is not a substring match', () => {
  const i = base();
  i.expected.push({ path: 'ghostty-docs', commit: h('5') });
  i.observed.push({ path: 'ghostty-docs', head: h('6') });
  const r = analyze(i);
  assert.equal(r.state, 'pass');
  assert.deepEqual(r.out_of_scope, ['ghostty-docs']);
});

test('malformed: throws TypeError', () => {
  const mut = (f) => { const i = base(); f(i); return i; };
  const bad = [
    null, [], {},
    mut((i) => { i.scope.paths = []; }),
    mut((i) => { i.scope.paths = ['a', 'a']; }),
    mut((i) => { i.scope.paths = ['../x']; }),
    mut((i) => { i.scope.paths = ['a\\b']; }),
    mut((i) => { i.scope.paths = ['/abs']; }),
    mut((i) => { i.expected[0].commit = 'deadbeef'; }),
    mut((i) => { i.observed[0].head = h('A'); }),
    mut((i) => { i.expected = {}; }),
    mut((i) => { i.parent = null; }),
    mut((i) => { i.parent.expected_commit = 'abc'; }),
  ];
  for (const b of bad) assert.throws(() => analyze(b), TypeError);
});
