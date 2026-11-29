import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { InputError } from '../src/common.mjs';
import { analyze } from '../tools/expiring-evidence.mjs';

const cliPath = fileURLToPath(new URL('../cli.mjs', import.meta.url));
const examplePath = fileURLToPath(new URL('../examples/expiring-evidence.json', import.meta.url));

test('acceptance: unopened or redundant artifact stays quiet while open sole proof expiring tomorrow is flagged', () => {
  const fixture = JSON.parse(readFileSync(examplePath, 'utf8'));
  const result = analyze(fixture);

  assert.equal(result.status, 'expiring');
  assert.equal(result.counts.flagged, 1);
  assert.equal(result.counts.quiet, 2);
  assert.equal(result.counts.unbacked, 0);

  assert.equal(result.flaggedClaims.length, 1);
  const flagged = result.flaggedClaims[0];
  assert.equal(flagged.id, 'claim-open-sole-proof');
  assert.equal(flagged.lastArtifactId, 'art-sole-tomorrow');
  assert.equal(flagged.losesInSeconds, 86400);
  assert.equal(flagged.rebuild, 'lab-packet:win-acceptance-smoke');
  assert.equal(flagged.rebuildAvailable, true);
});

test('handles signed UTC offsets, deduplicates repeated artifact refs, keeps command-like rebuild inert, and surfaces unbacked open claims', () => {
  const result = analyze({
    now: '2026-11-27T09:00:00-07:00',
    horizonSeconds: 86400,
    claims: [
      {
        id: 'claim-two-expiring',
        open: true,
        artifactIds: ['art-early', 'art-early', 'art-late'],
      },
      {
        id: 'claim-offset-surviving',
        open: true,
        artifactIds: ['art-beyond'],
      },
      {
        id: 'claim-missing-expiry',
        open: true,
        artifactIds: ['art-null-expiry'],
      },
    ],
    artifacts: [
      {
        id: 'art-early',
        expiresAt: '2026-11-27T20:00:00Z',
        rebuild: 'echo DO_NOT_EXECUTE && exit 99',
      },
      {
        id: 'art-late',
        expiresAt: '2026-11-28T10:00:00+00:00',
        rebuild: 'lab-packet:regen-late',
      },
      {
        id: 'art-beyond',
        expiresAt: '2026-11-28T15:00:00-05:00',
        rebuild: 'lab-packet:regen-beyond',
      },
      {
        id: 'art-null-expiry',
        expiresAt: null,
        rebuild: 'lab-packet:regen-unknown',
      },
    ],
  });

  assert.equal(result.counts.duplicateArtifactRefsIgnored, 1);
  assert.equal(result.flaggedClaims.length, 1);
  assert.equal(result.flaggedClaims[0].id, 'claim-two-expiring');
  assert.equal(result.flaggedClaims[0].lastArtifactId, 'art-late');
  assert.equal(result.flaggedClaims[0].rebuild, 'lab-packet:regen-late');
  assert.equal(result.flaggedClaims[0].regeneration[0].rebuild, 'echo DO_NOT_EXECUTE && exit 99');

  assert.equal(result.unbackedClaims.length, 1);
  assert.equal(result.unbackedClaims[0].id, 'claim-missing-expiry');
  assert.equal(result.unbackedClaims[0].artifacts[0].state, 'unknown-expiry');
});

test('rejects local timestamps without offset, negative horizons, and duplicate IDs with InputError', () => {
  assert.throws(() => analyze(null), InputError);
  assert.throws(
    () =>
      analyze({
        now: '2026-11-27T16:00:00',
        horizonSeconds: 3600,
        claims: [],
        artifacts: [],
      }),
    InputError
  );
  assert.throws(
    () =>
      analyze({
        now: '2026-11-27T16:00:00Z',
        horizonSeconds: -1,
        claims: [],
        artifacts: [],
      }),
    InputError
  );
  assert.throws(
    () =>
      analyze({
        now: '2026-11-27T16:00:00Z',
        horizonSeconds: 3600,
        claims: [
          { id: 'c1', open: true, artifactIds: [] },
          { id: 'c1', open: false, artifactIds: [] },
        ],
        artifacts: [],
      }),
    InputError
  );
  assert.throws(
    () =>
      analyze({
        now: '2026-11-27T16:00:00Z',
        horizonSeconds: 3600,
        claims: [],
        artifacts: [
          { id: 'a1', expiresAt: '2026-11-28T00:00:00Z', rebuild: 'x' },
          { id: 'a1', expiresAt: '2026-11-29T00:00:00Z', rebuild: 'y' },
        ],
      }),
    InputError
  );
});

test('cli end-to-end returns versioned JSON for expiring-evidence example', () => {
  const stdout = execFileSync(
    process.execPath,
    [cliPath, 'expiring-evidence', '--input', examplePath, '--json'],
    { encoding: 'utf8' }
  );
  const payload = JSON.parse(stdout);
  assert.equal(payload.schemaVersion, 1);
  assert.equal(payload.tool, 'expiring-evidence');
  assert.equal(payload.result.counts.flagged, 1);
});
