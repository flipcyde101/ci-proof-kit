import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../tools/check-order-tuner.mjs';
import { InputError } from '../src/common.mjs';

test('cheap independent failing check moves up while dependency remains first', () => {
  const result = analyze({
    checks: [
      { id: 'e2e-slow', durationSeconds: 120, failures: 1, observedRuns: 10, requires: ['build'] },
      { id: 'build', durationSeconds: 15, failures: 0, observedRuns: 10, requires: [] },
      { id: 'lint-fast', durationSeconds: 2, failures: 3, observedRuns: 10, requires: [] },
      { id: 'unit-after-build', durationSeconds: 3, failures: 4, observedRuns: 10, requires: ['build'] },
    ],
  });

  assert.equal(result.dependencyValid, true);
  assert.equal(result.hasCycle, false);
  assert.deepEqual(result.orderedIds, [
    'lint-fast',
    'build',
    'unit-after-build',
    'e2e-slow',
  ]);
  assert.equal(result.orderedIds.length, 4);
});

test('dependency cycle is reported explicitly while retaining all check IDs', () => {
  const result = analyze({
    checks: [
      { id: 'smoke', durationSeconds: 1, failures: 1, observedRuns: 5, requires: [] },
      { id: 'cycle-a', durationSeconds: 5, failures: 0, observedRuns: 5, requires: ['cycle-b'] },
      { id: 'cycle-b', durationSeconds: 4, failures: 1, observedRuns: 5, requires: ['cycle-a'] },
      { id: 'downstream', durationSeconds: 2, failures: 0, observedRuns: 5, requires: ['cycle-b'] },
    ],
  });

  assert.equal(result.status, 'cycle-detected');
  assert.equal(result.dependencyValid, false);
  assert.equal(result.hasCycle, true);
  assert.equal(result.orderedIds.length, 4);
  assert.deepEqual(new Set(result.orderedIds), new Set(['smoke', 'cycle-a', 'cycle-b', 'downstream']));
  assert.equal(result.orderedIds[0], 'smoke');
  assert.ok(result.cycles.length >= 1);
  assert.deepEqual(result.cycleCheckIds, ['cycle-a', 'cycle-b']);
  const downstream = result.order.find(c => c.id === 'downstream');
  assert.equal(downstream.dependencyStatus, 'blocked-by-cycle');
});

test('ties stay stable and invalid check fields throw InputError', () => {
  const result = analyze({
    checks: [
      { id: 'c-first', durationSeconds: 5, failures: 0, observedRuns: 4, requires: [] },
      { id: 'c-second', durationSeconds: 5, failures: 0, observedRuns: 4, requires: [] },
    ],
  });
  assert.deepEqual(result.orderedIds, ['c-first', 'c-second']);

  assert.throws(() => analyze({
    checks: [{ id: 'bad', durationSeconds: 5, failures: 6, observedRuns: 5, requires: [] }],
  }), InputError);
  assert.throws(() => analyze({
    checks: [{ id: 'bad', durationSeconds: -1, failures: 0, observedRuns: 1, requires: [] }],
  }), InputError);
});
