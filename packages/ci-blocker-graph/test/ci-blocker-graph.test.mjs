import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze } from '../tools/ci-blocker-graph.mjs';

test('example: approval gate explains two downstream jobs, zero failures', () => {
  const ex = JSON.parse(readFileSync(new URL('../examples/ci-blocker-graph.json', import.meta.url), 'utf8'));
  const r = analyze(ex);
  assert.equal(r.state, 'approval-blocked');
  assert.equal(r.counts.failures, 0);
  assert.equal(r.counts.unavailable, 2);
  assert.equal(r.counts.explained, 2);
  assert.deepEqual(r.roots, [{ id: 'fork-approval', kind: 'approval-gate', explains: ['unit', 'integration'] }]);
  assert.ok(r.summary.length > 0);
});

test('real failure counted once, skipped dependents are not failures', () => {
  const r = analyze({ jobs: [
    { id: 'build', state: 'failure' },
    { id: 'test', state: 'skipped', needs: ['build'] },
    { id: 'deploy', state: 'skipped', needs: ['test'] },
  ] });
  assert.equal(r.state, 'failing');
  assert.deepEqual(r.failedJobs, ['build']);
  assert.equal(r.counts.explained, 2);
});

test('mixed failure and approval', () => {
  const r = analyze({ jobs: [
    { id: 'gate', state: 'action_required' },
    { id: 'a', state: 'skipped', needs: ['gate'] },
    { id: 'b', state: 'failure' },
  ] });
  assert.equal(r.state, 'mixed');
});

test('skipped with no evidenced blocker is unknown', () => {
  const r = analyze({ jobs: [{ id: 'ok', state: 'success' }, { id: 'x', state: 'skipped', needs: ['ok'] }] });
  assert.equal(r.state, 'unknown');
  assert.deepEqual(r.unexplained, ['x']);
});

test('skipReason is its own evidenced blocker', () => {
  const r = analyze({ jobs: [{ id: 'x', state: 'skipped', skipReason: 'if condition false' }] });
  assert.equal(r.roots[0].kind, 'skip-condition');
  assert.equal(r.state, 'skipped-by-condition');
  assert.notEqual(r.state, 'clear');
  assert.ok(!r.summary.includes('All captured jobs succeeded'));
});

test('successful dependent with undeclared prerequisite stays unknown with conflict', () => {
  const r = analyze({ jobs: [{ id: 'deploy', state: 'success', needs: ['ghost'] }] });
  assert.equal(r.state, 'unknown');
  assert.deepEqual(r.conflicts, [{ id: 'deploy', state: 'success', missingPrerequisites: ['ghost'] }]);
});

test('successful dependent of a not_captured prerequisite is a conflict', () => {
  const r = analyze({ jobs: [
    { id: 'build', state: 'not_captured' },
    { id: 'deploy', state: 'success', needs: ['build'] },
  ] });
  assert.equal(r.state, 'unknown');
  assert.equal(r.conflicts[0].id, 'deploy');
  assert.deepEqual(r.unexplained, ['build']);
});

test('approval gate still explains downstream with no conflicts', () => {
  const r = analyze({ jobs: [
    { id: 'gate', state: 'action_required' },
    { id: 'a', state: 'skipped', needs: ['gate'] },
  ] });
  assert.equal(r.state, 'approval-blocked');
  assert.deepEqual(r.conflicts, []);
});

test('undeclared prerequisite stays unknown and is reported', () => {
  const r = analyze({ jobs: [{ id: 'x', state: 'not_captured', needs: ['ghost'] }] });
  assert.equal(r.state, 'unknown');
  assert.deepEqual(r.undeclaredPrerequisites, ['ghost']);
});

test('pending and clear states', () => {
  assert.equal(analyze({ jobs: [{ id: 'a', state: 'pending' }] }).state, 'in-progress');
  assert.equal(analyze({ jobs: [{ id: 'a', state: 'success' }] }).state, 'clear');
});

test('first evidenced blocker wins across prerequisites', () => {
  const r = analyze({ jobs: [
    { id: 'p', state: 'pending' },
    { id: 'g', state: 'action_required' },
    { id: 'x', state: 'skipped', needs: ['p', 'g'] },
  ] });
  assert.equal(r.roots[0].id, 'g');
});

test('malformed input throws TypeError', () => {
  const bad = [null, 3, [], {}, { jobs: [] }, { jobs: [1] }, { jobs: [{ id: '', state: 'success' }] },
    { jobs: [{ id: ' a', state: 'success' }] }, { jobs: [{ id: 'a', state: 'weird' }] },
    { jobs: [{ id: 'a', state: 'success' }, { id: 'a', state: 'success' }] },
    { jobs: [{ id: 'a', state: 'success', needs: 'b' }] },
    { jobs: [{ id: 'a', state: 'success', needs: ['a'] }] },
    { jobs: [{ id: 'a', state: 'success', needs: ['b', 'b'] }] },
    { jobs: [{ id: 'a', state: 'skipped', needs: ['b'] }, { id: 'b', state: 'skipped', needs: ['a'] }] }];
  for (const b of bad) assert.throws(() => analyze(b), TypeError);
});
