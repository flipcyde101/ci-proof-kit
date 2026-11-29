import { InputError, evaluateCorrection, requireArray, requireRecord, requireText } from '../src/common.mjs';

const ISO_OFFSET_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:?\d{2})$/i;

function parseExplicitTimestamp(value, name) {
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

export function analyze(input) {
  const root = requireRecord(input, 'input');
  const nowParsed = parseExplicitTimestamp(root.now, 'now');
  if (
    typeof root.horizonSeconds !== 'number' ||
    !Number.isFinite(root.horizonSeconds) ||
    root.horizonSeconds < 0
  ) {
    throw new InputError('horizonSeconds must be a non-negative finite number.');
  }
  const horizonSeconds = root.horizonSeconds;
  const horizonEndMs = nowParsed.epochMs + horizonSeconds * 1000;
  const horizonEndsAt = new Date(horizonEndMs).toISOString();

  const rawArtifacts = requireArray(root.artifacts, 'artifacts');
  const rawClaims = requireArray(root.claims, 'claims');

  const artifactMap = new Map();
  for (let i = 0; i < rawArtifacts.length; i += 1) {
    const art = requireRecord(rawArtifacts[i], `artifacts[${i}]`);
    const id = requireText(art.id, `artifacts[${i}].id`, 256).trim();
    if (!id) {
      throw new InputError(`artifacts[${i}].id must be non-empty text.`);
    }
    if (artifactMap.has(id)) {
      throw new InputError(`Duplicate artifact id: ${id}.`);
    }

    let expiresParsed = null;
    if (
      art.expiresAt !== null &&
      art.expiresAt !== undefined &&
      !(typeof art.expiresAt === 'string' && art.expiresAt.trim() === '')
    ) {
      expiresParsed = parseExplicitTimestamp(art.expiresAt, `artifacts[${i}].expiresAt`);
    }

    let rebuild = null;
    if (art.rebuild !== null && art.rebuild !== undefined) {
      const rebuildText = requireText(art.rebuild, `artifacts[${i}].rebuild`, 2048).trim();
      rebuild = rebuildText || null;
    }

    let state;
    let availableNow = false;
    let survivesHorizon = false;
    let expiresInSeconds = null;

    if (!expiresParsed) {
      state = 'unknown-expiry';
    } else {
      expiresInSeconds = (expiresParsed.epochMs - nowParsed.epochMs) / 1000;
      if (expiresParsed.epochMs <= nowParsed.epochMs) {
        state = 'expired';
      } else if (expiresParsed.epochMs <= horizonEndMs) {
        state = 'expiring';
        availableNow = true;
      } else {
        state = 'surviving';
        availableNow = true;
        survivesHorizon = true;
      }
    }

    artifactMap.set(id, {
      id,
      state,
      availableNow,
      survivesHorizon,
      expiresEpochMs: expiresParsed ? expiresParsed.epochMs : null,
      expiresAt: expiresParsed ? expiresParsed.iso : null,
      expiresInSeconds,
      rebuild,
    });
  }

  const correctionImpact =
    root.correction === undefined ? undefined : evaluateCorrection(root.correction, [...artifactMap.keys()]);
  const affectedSet = new Set(correctionImpact ? correctionImpact.affectedIds : []);
  const unknownLineageSet = new Set(correctionImpact ? correctionImpact.unknownLineageIds : []);
  const affectedClaims = [];
  // Adds correction detail to a claim entry. Corrected evidence never counts as coverage (see resolved below).
  const annotate = (entry, resolved) => {
    if (!correctionImpact) return entry;
    const affectedArtifactIds = resolved.filter(a => affectedSet.has(a.id)).map(a => a.id).sort();
    entry.affectedArtifactIds = affectedArtifactIds;
    entry.unknownLineageArtifactIds = resolved.filter(a => unknownLineageSet.has(a.id)).map(a => a.id).sort();
    entry.alternateValidCoverage = resolved.some(a => !affectedSet.has(a.id) && a.availableNow);
    if (affectedArtifactIds.length > 0) {
      affectedClaims.push({
        claimId: entry.id,
        open: entry.open,
        affectedArtifactIds,
        alternateValidCoverage: entry.alternateValidCoverage,
        status: entry.status,
      });
    }
    return entry;
  };

  const seenClaimIds = new Set();
  const claims = [];
  const flaggedClaims = [];
  const unbackedClaims = [];
  let quietClaimsCount = 0;
  let duplicateArtifactRefsIgnored = 0;

  for (let i = 0; i < rawClaims.length; i += 1) {
    const claim = requireRecord(rawClaims[i], `claims[${i}]`);
    const claimId = requireText(claim.id, `claims[${i}].id`, 256).trim();
    if (!claimId) {
      throw new InputError(`claims[${i}].id must be non-empty text.`);
    }
    if (seenClaimIds.has(claimId)) {
      throw new InputError(`Duplicate claim id: ${claimId}.`);
    }
    seenClaimIds.add(claimId);

    if (typeof claim.open !== 'boolean') {
      throw new InputError(`claims[${i}].open must be a boolean.`);
    }

    const rawArtifactIds = requireArray(claim.artifactIds, `claims[${i}].artifactIds`);
    const uniqueArtifactIds = [];
    const seenIds = new Set();
    for (let j = 0; j < rawArtifactIds.length; j += 1) {
      const artId = requireText(rawArtifactIds[j], `claims[${i}].artifactIds[${j}]`, 256).trim();
      if (!artId) {
        throw new InputError(`claims[${i}].artifactIds[${j}] must be non-empty text.`);
      }
      if (seenIds.has(artId)) {
        duplicateArtifactRefsIgnored += 1;
      } else {
        seenIds.add(artId);
        uniqueArtifactIds.push(artId);
      }
    }

    const resolved = uniqueArtifactIds.map(artId => {
      const found = artifactMap.get(artId);
      if (found && affectedSet.has(artId)) {
        return { ...found, state: 'corrected-affected', availableNow: false, survivesHorizon: false };
      }
      if (found) return found;
      return {
        id: artId,
        state: 'missing',
        availableNow: false,
        survivesHorizon: false,
        expiresEpochMs: null,
        expiresAt: null,
        expiresInSeconds: null,
        rebuild: null,
      };
    });

    if (!claim.open) {
      quietClaimsCount += 1;
      claims.push(annotate({
        id: claimId,
        open: false,
        status: 'closed',
        flagged: false,
        artifactIds: uniqueArtifactIds,
      }, resolved));
      continue;
    }

    const availableNow = resolved.filter(a => a.availableNow);
    const surviving = resolved.filter(a => a.survivesHorizon);
    const expiring = resolved
      .filter(a => a.state === 'expiring')
      .sort((a, b) => (a.expiresEpochMs - b.expiresEpochMs) || (a.id < b.id ? -1 : 1));

    if (surviving.length > 0) {
      quietClaimsCount += 1;
      claims.push(annotate({
        id: claimId,
        open: true,
        status: 'covered',
        flagged: false,
        survivingArtifactIds: surviving.map(a => a.id),
        expiringArtifactIds: expiring.map(a => a.id),
      }, resolved));
      continue;
    }

    if (availableNow.length > 0) {
      const lastArtifact = expiring[expiring.length - 1];
      const flaggedEntry = {
        id: claimId,
        open: true,
        status: 'expiring',
        flagged: true,
        lastArtifactId: lastArtifact.id,
        losesLastArtifactAt: lastArtifact.expiresAt,
        losesInSeconds: lastArtifact.expiresInSeconds,
        rebuild: lastArtifact.rebuild,
        rebuildAvailable: lastArtifact.rebuild !== null,
        regeneration: expiring.map(a => ({
          artifactId: a.id,
          expiresAt: a.expiresAt,
          expiresInSeconds: a.expiresInSeconds,
          rebuild: a.rebuild,
        })),
      };
      annotate(flaggedEntry, resolved);
      flaggedClaims.push(flaggedEntry);
      claims.push(flaggedEntry);
      continue;
    }

    const unbackedEntry = {
      id: claimId,
      open: true,
      status: 'unbacked',
      flagged: false,
      reason: resolved.length === 0 ? 'no-artifacts' : resolved[0].state,
      artifacts: resolved.map(a => ({
        artifactId: a.id,
        state: a.state,
        expiresAt: a.expiresAt,
        rebuild: a.rebuild,
      })),
    };
    annotate(unbackedEntry, resolved);
    unbackedClaims.push(unbackedEntry);
    claims.push(unbackedEntry);
  }

  const status =
    flaggedClaims.length > 0
      ? 'expiring'
      : unbackedClaims.length > 0
        ? 'unbacked'
        : 'quiet';

  const summary =
    `Checked ${rawClaims.length} claim(s) within ${horizonSeconds}s horizon from ${nowParsed.iso}: ` +
    `${flaggedClaims.length} losing last artifact, ${unbackedClaims.length} unbacked, ${quietClaimsCount} quiet.`;

  return {
    ...(correctionImpact ? { correctionImpact: { ...correctionImpact, affectedClaims } } : {}),
    summary,
    status,
    now: nowParsed.iso,
    horizonSeconds,
    horizonEndsAt,
    counts: {
      claims: rawClaims.length,
      flagged: flaggedClaims.length,
      unbacked: unbackedClaims.length,
      quiet: quietClaimsCount,
      artifacts: rawArtifacts.length,
      duplicateArtifactRefsIgnored,
    },
    flaggedClaims,
    unbackedClaims,
    claims,
  };
}
