import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { InputError } from '../src/common.mjs';
import { analyze } from '../tools/artifact-freshness-check.mjs';

const cliPath = fileURLToPath(new URL('../cli.mjs', import.meta.url));
const examplePath = fileURLToPath(new URL('../examples/artifact-freshness-check.json', import.meta.url));

test('acceptance: identical bytes from current run pass while prior run ID fails freshness', () => {
  const fixture = JSON.parse(readFileSync(examplePath, 'utf8'));
  const result = analyze(fixture);

  assert.equal(result.counts.total, 4);
  assert.equal(result.counts.fresh, 2);
  assert.equal(result.counts.unchangedBytesPassed, 1);
  assert.equal(result.counts.stale, 1);
  assert.equal(result.counts.unknown, 1);

  const manifest = result.artifacts.find(a => a.path === 'dist/bundle-manifest.json');
  assert.equal(manifest.status, 'fresh');
  assert.equal(manifest.fresh, true);
  assert.equal(manifest.bytesChanged, false);
  assert.equal(manifest.reason, 'generated-in-run-unchanged-bytes');

  const sbom = result.artifacts.find(a => a.path === 'dist/sbom.json');
  assert.equal(sbom.status, 'stale');
  assert.equal(sbom.fresh, false);
  assert.equal(sbom.bytesChanged, true);
  assert.equal(sbom.reason, 'prior-or-mismatched-run-id');

  const checksums = result.artifacts.find(a => a.path === 'dist/checksums.txt');
  assert.equal(checksums.status, 'unknown');
  assert.deepEqual(checksums.missingEvidence, ['artifact.producedAt']);
});

test('marks pre-run timestamps stale, protects missing run metadata as unknown, and is order-independent', () => {
  const artifacts = [
    {
      path: 'out\\b.txt',
      digest: 'sha256:2',
      previousDigest: 'sha256:2',
      producedAt: '2026-11-27T15:59:59Z',
      runId: 'run-2',
    },
    {
      path: 'out/a.txt',
      digest: null,
      previousDigest: 'sha256:1',
      producedAt: '2026-11-27T16:05:00Z',
      runId: 'run-2',
    },
  ];
  const forward = analyze({
    run: { id: 'run-2', startedAt: '2026-11-27T16:00:00Z' },
    artifacts,
  });
  const reversed = analyze({
    run: { id: 'run-2', startedAt: '2026-11-27T16:00:00Z' },
    artifacts: [...artifacts].reverse(),
  });

  assert.deepEqual(forward.artifacts, reversed.artifacts);
  assert.equal(forward.artifacts[0].status, 'unknown');
  assert.equal(forward.artifacts[1].status, 'stale');
  assert.equal(forward.artifacts[1].reason, 'produced-before-run-start');

  const noRunStart = analyze({
    run: { id: 'run-2', startedAt: null },
    artifacts: [
      {
        path: 'out/c.txt',
        digest: 'sha256:3',
        previousDigest: 'sha256:3',
        producedAt: '2026-11-27T16:05:00Z',
        runId: 'run-2',
      },
    ],
  });
  assert.equal(noRunStart.artifacts[0].status, 'unknown');
});

test('rejects malformed records, empty paths, and ambiguous timestamps with InputError', () => {
  assert.throws(() => analyze(null), InputError);
  assert.throws(() => analyze({ run: null, artifacts: [] }), InputError);
  assert.throws(
    () =>
      analyze({
        run: { id: 'r1', startedAt: '2026-11-27T16:00:00' },
        artifacts: [],
      }),
    InputError
  );
  assert.throws(
    () =>
      analyze({
        run: { id: 'r1', startedAt: '2026-11-27T16:00:00Z' },
        artifacts: [{ path: '   ', digest: 'a', previousDigest: null, producedAt: null, runId: 'r1' }],
      }),
    InputError
  );
});

test('cli end-to-end returns versioned JSON for artifact-freshness-check example', () => {
  const stdout = execFileSync(
    process.execPath,
    [cliPath, 'artifact-freshness-check', '--input', examplePath, '--json'],
    { encoding: 'utf8' }
  );
  const payload = JSON.parse(stdout);
  assert.equal(payload.schemaVersion, 1);
  assert.equal(payload.tool, 'artifact-freshness-check');
  assert.equal(payload.result.counts.fresh, 2);
});
