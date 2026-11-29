import { InputError, requireArray, requireRecord, requireText } from '../src/common.mjs';

const ISO_OFFSET_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:?\d{2})$/i;

function parseExplicitTimestamp(value, name) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const text = requireText(value, name, 128).trim();
  const match = ISO_OFFSET_RE.exec(text);
  if (!match) {
    throw new InputError(name + ' must be an ISO-8601 timestamp with explicit UTC or numeric offset.');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const fracRaw = match[7] || '';
  const zoneRaw = match[8];

  if (month < 1 || month > 12) throw new InputError(name + ' has an out-of-range month.');
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day < 1 || day > maxDay) throw new InputError(name + ' has an out-of-range day.');
  if (hour > 23 || minute > 59 || second > 59) throw new InputError(name + ' has an out-of-range time.');

  const ms = fracRaw ? Number(fracRaw.slice(0, 3).padEnd(3, '0')) : 0;
  let offsetMinutes = 0;
  if (zoneRaw.toUpperCase() !== 'Z') {
    const sign = zoneRaw[0] === '-' ? -1 : 1;
    const digits = zoneRaw.slice(1).replace(':', '');
    const offHours = Number(digits.slice(0, 2));
    const offMins = Number(digits.slice(2, 4));
    if (offHours > 23 || offMins > 59) throw new InputError(name + ' has an invalid UTC offset.');
    offsetMinutes = sign * (offHours * 60 + offMins);
  }

  const epochMs = Date.UTC(year, month - 1, day, hour, minute, second, ms) - offsetMinutes * 60_000;
  return { epochMs, iso: new Date(epochMs).toISOString() };
}

function normalizeArtifactPath(raw, label) {
  const text = requireText(raw, label, 1024);
  if (text.includes('\0')) {
    throw new InputError(label + ' must not contain null bytes.');
  }
  const trimmed = text.trim();
  if (!trimmed) {
    throw new InputError(label + ' must be a non-empty path.');
  }
  const normalized = trimmed.replace(/\\/g, '/').replace(/\/+/g, '/');
  return { path: normalized, pathKey: normalized.toLowerCase() };
}

function optionalText(value, label, max = 512) {
  if (value === null || value === undefined) return null;
  const trimmed = requireText(value, label, max).trim();
  return trimmed || null;
}

export function analyze(input) {
  const root = requireRecord(input, 'input');
  const run = requireRecord(root.run, 'run');
  const currentRunId = optionalText(run.id, 'run.id', 256);
  const runStartedAt = parseExplicitTimestamp(run.startedAt, 'run.startedAt');
  const rawArtifacts = requireArray(root.artifacts, 'artifacts');

  const pathCounts = new Map();
  const evaluated = [];

  for (let i = 0; i < rawArtifacts.length; i += 1) {
    const item = requireRecord(rawArtifacts[i], `artifacts[${i}]`);
    const { path, pathKey } = normalizeArtifactPath(item.path, `artifacts[${i}].path`);
    pathCounts.set(pathKey, (pathCounts.get(pathKey) ?? 0) + 1);

    const digest = optionalText(item.digest, `artifacts[${i}].digest`, 512);
    const previousDigest = optionalText(item.previousDigest, `artifacts[${i}].previousDigest`, 512);
    const artifactRunId = optionalText(item.runId, `artifacts[${i}].runId`, 256);
    const producedAt = parseExplicitTimestamp(item.producedAt, `artifacts[${i}].producedAt`);

    const bytesChanged =
      digest !== null && previousDigest !== null ? digest !== previousDigest : null;
    const bytesStatus =
      bytesChanged === false
        ? 'unchanged'
        : bytesChanged === true
          ? 'changed'
          : 'no-previous-digest';

    let status;
    let reason;
    const missingEvidence = [];
    if (!currentRunId) missingEvidence.push('run.id');
    if (!runStartedAt) missingEvidence.push('run.startedAt');
    if (!artifactRunId) missingEvidence.push('artifact.runId');
    if (!digest) missingEvidence.push('artifact.digest');
    if (!producedAt) missingEvidence.push('artifact.producedAt');

    if (currentRunId && artifactRunId && artifactRunId !== currentRunId) {
      status = 'stale';
      reason = 'prior-or-mismatched-run-id';
    } else if (runStartedAt && producedAt && producedAt.epochMs < runStartedAt.epochMs) {
      status = 'stale';
      reason = 'produced-before-run-start';
    } else if (!currentRunId) {
      status = 'unknown';
      reason = 'missing-current-run-id';
    } else if (!artifactRunId) {
      status = 'unknown';
      reason = 'missing-artifact-run-id';
    } else if (!digest) {
      status = 'unknown';
      reason = 'missing-digest';
    } else if (!runStartedAt) {
      status = 'unknown';
      reason = 'missing-run-started-at';
    } else if (!producedAt) {
      status = 'unknown';
      reason = 'missing-produced-at';
    } else {
      status = 'fresh';
      reason =
        bytesChanged === false
          ? 'generated-in-run-unchanged-bytes'
          : bytesChanged === true
            ? 'generated-in-run-changed-bytes'
            : 'generated-in-run-no-previous-digest';
    }

    evaluated.push({
      index: i,
      path,
      pathKey,
      status,
      fresh: status === 'fresh',
      reason,
      runId: artifactRunId,
      digest,
      previousDigest,
      bytesChanged,
      bytesStatus,
      producedAt: producedAt ? producedAt.iso : null,
      missingEvidence,
    });
  }

  evaluated.sort((a, b) => {
    if (a.pathKey !== b.pathKey) return a.pathKey < b.pathKey ? -1 : 1;
    if (a.path !== b.path) return a.path < b.path ? -1 : 1;
    return a.index - b.index;
  });

  const duplicatePaths = [...pathCounts.entries()]
    .filter(([, count]) => count > 1)
    .map(([key]) => evaluated.find(item => item.pathKey === key)?.path ?? key)
    .sort();

  const artifacts = evaluated.map(({ index, pathKey, ...rest }) => ({
    ...rest,
    duplicatePath: pathCounts.get(pathKey) > 1,
  }));

  const freshCount = artifacts.filter(a => a.status === 'fresh').length;
  const staleCount = artifacts.filter(a => a.status === 'stale').length;
  const unknownCount = artifacts.filter(a => a.status === 'unknown').length;
  const unchangedBytesPassed = artifacts.filter(
    a => a.status === 'fresh' && a.bytesChanged === false
  ).length;

  const summary =
    `Checked ${artifacts.length} artifact(s) for run ${currentRunId ?? 'unknown'}: ` +
    `${freshCount} fresh (${unchangedBytesPassed} with unchanged bytes), ` +
    `${staleCount} stale, ${unknownCount} unknown.`;

  return {
    summary,
    run: {
      id: currentRunId,
      startedAt: runStartedAt ? runStartedAt.iso : null,
    },
    counts: {
      total: artifacts.length,
      fresh: freshCount,
      stale: staleCount,
      unknown: unknownCount,
      unchangedBytesPassed,
      duplicatePaths: duplicatePaths.length,
    },
    artifacts,
    stalePaths: artifacts.filter(a => a.status === 'stale').map(a => a.path),
    unknownPaths: artifacts.filter(a => a.status === 'unknown').map(a => a.path),
    duplicatePaths,
  };
}
