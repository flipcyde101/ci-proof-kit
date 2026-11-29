import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { InputError } from '../src/common.mjs';
import { analyze } from '../tools/test-matrix-picker.mjs';

const cliPath = fileURLToPath(new URL('../cli.mjs', import.meta.url));
const examplePath = fileURLToPath(new URL('../examples/test-matrix-picker.json', import.meta.url));

test('acceptance: required Windows lane stays selected even when cheaper Linux covers another obligation', () => {
  const fixture = JSON.parse(readFileSync(examplePath, 'utf8'));
  const result = analyze(fixture);

  assert.deepEqual(result.requiredSelectedIds, ['win-smoke']);
  assert.deepEqual(result.greedySelectedIds, ['linux-unit-fast']);
  assert.deepEqual(result.selectedIds, ['win-smoke', 'linux-unit-fast']);
  assert.equal(result.totalKnownSeconds, 265);
  assert.equal(result.counts.coveredObligations, 2);
  assert.equal(result.counts.uncoveredObligations, 1);
  assert.deepEqual(result.uncoveredObligations, [
    { index: 2, criteria: { os: 'macos', suite: 'smoke' } },
  ]);
});

test('uses reproducible tie-breaks independent of input order and tracks missing required or unknown durations', () => {
  const cases = [
    { id: 'case-b', axes: { os: 'linux', tier: 'core' }, seconds: 40 },
    { id: 'case-a', axes: { os: 'linux', tier: 'core' }, seconds: 40 },
    { id: 'case-unknown', axes: { os: 'linux', tier: 'extra' }, seconds: null },
  ];
  const obligations = [{ os: 'linux', tier: 'core' }, { os: 'linux', tier: 'extra' }];

  const forward = analyze({ cases, required: ['missing-req'], obligations });
  const reversed = analyze({
    cases: [...cases].reverse(),
    required: ['missing-req'],
    obligations,
  });

  assert.deepEqual(forward.selectedIds, ['case-a', 'case-unknown']);
  assert.deepEqual(forward.selectedIds, reversed.selectedIds);
  assert.deepEqual(forward.missingRequired, ['missing-req']);
  assert.equal(forward.counts.unknownDurationSelected, 1);
  assert.equal(forward.totalKnownSeconds, 40);
});

test('rejects duplicate case ids, empty obligations, and negative seconds with InputError', () => {
  assert.throws(() => analyze(null), InputError);
  assert.throws(
    () =>
      analyze({
        cases: [
          { id: 'dup', axes: { os: 'linux' }, seconds: 10 },
          { id: 'dup', axes: { os: 'windows' }, seconds: 20 },
        ],
        required: [],
        obligations: [{ os: 'linux' }],
      }),
    InputError
  );
  assert.throws(
    () =>
      analyze({
        cases: [{ id: 'c1', axes: { os: 'linux' }, seconds: -1 }],
        required: [],
        obligations: [{ os: 'linux' }],
      }),
    InputError
  );
  assert.throws(
    () =>
      analyze({
        cases: [{ id: 'c1', axes: { os: 'linux' }, seconds: 10 }],
        required: [],
        obligations: [{}],
      }),
    InputError
  );
});

test('cli end-to-end returns versioned JSON for test-matrix-picker example', () => {
  const stdout = execFileSync(
    process.execPath,
    [cliPath, 'test-matrix-picker', '--input', examplePath, '--json'],
    { encoding: 'utf8' }
  );
  const payload = JSON.parse(stdout);
  assert.equal(payload.schemaVersion, 1);
  assert.equal(payload.tool, 'test-matrix-picker');
  assert.deepEqual(payload.result.selectedIds, ['win-smoke', 'linux-unit-fast']);
});
