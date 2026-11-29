import { InputError, requireArray, requireRecord, requireText } from '../src/common.mjs';

const ISO_OFFSET_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:?\d{2})$/i;
const EVIDENCE_FIELDS = ['source', 'lock', 'image', 'command'];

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

function readOptionalField(record, field, label) {
  const raw = record[field];
  if (raw === null || raw === undefined) return null;
  const text = requireText(raw, `${label}.${field}`, 1024).trim();
  return text || null;
}

export function analyze(input) {
  const root = requireRecord(input, 'input');
  const rawCurrent = requireRecord(root.current, 'current');
  const rawPassing = requireArray(root.passing, 'passing');

  const currentLane = readOptionalField(rawCurrent, 'lane', 'current');
  const current = {
    lane: currentLane,
  };
  for (const field of EVIDENCE_FIELDS) {
    current[field] = readOptionalField(rawCurrent, field, 'current');
  }

  const comparable = [];
  const excludedPassing = [];

  for (let i = 0; i < rawPassing.length; i += 1) {
    const rec = requireRecord(rawPassing[i], `passing[${i}]`);
    const lane = readOptionalField(rec, 'lane', `passing[${i}]`);

    let atParsed = null;
    if (
      rec.at !== null &&
      rec.at !== undefined &&
      !(typeof rec.at === 'string' && rec.at.trim() === '')
    ) {
      atParsed = parseExplicitTimestamp(rec.at, `passing[${i}].at`);
    }

    const evidence = {};
    for (const field of EVIDENCE_FIELDS) {
      evidence[field] = readOptionalField(rec, field, `passing[${i}]`);
    }

    if (!currentLane) {
      excludedPassing.push({
        index: i,
        at: atParsed ? atParsed.iso : null,
        lane,
        reason: 'missing-current-lane',
      });
      continue;
    }

    if (!lane) {
      excludedPassing.push({
        index: i,
        at: atParsed ? atParsed.iso : null,
        lane: null,
        reason: 'missing-pass-lane',
      });
      continue;
    }

    if (lane !== currentLane) {
      excludedPassing.push({
        index: i,
        at: atParsed ? atParsed.iso : null,
        lane,
        reason: 'different-lane',
      });
      continue;
    }

    if (!atParsed) {
      excludedPassing.push({
        index: i,
        at: null,
        lane,
        reason: 'missing-timestamp',
      });
      continue;
    }

    comparable.push({
      index: i,
      epochMs: atParsed.epochMs,
      at: atParsed.iso,
      lane,
      ...evidence,
    });
  }

  comparable.sort((a, b) => (b.epochMs !== a.epochMs ? b.epochMs - a.epochMs : a.index - b.index));

  const baseline = comparable[0] || null;
  const changedFields = [];
  const unchangedFields = [];
  const unknownFields = [];
  const changes = {};
  const fieldAssessments = {};

  if (!baseline) {
    for (const field of EVIDENCE_FIELDS) {
      unknownFields.push(field);
      fieldAssessments[field] = {
        status: 'unknown',
        baseline: null,
        current: current[field],
      };
    }

    const status = currentLane ? 'no-comparable-pass' : 'unknown';
    const summary = !currentLane
      ? `Current lane is missing; excluded ${excludedPassing.length} passing record(s) without selecting a baseline.`
      : `No comparable passing record found for lane '${currentLane}' (${excludedPassing.length} passing record(s) excluded).`;

    return {
      summary,
      status,
      comparableLane: currentLane,
      baseline: null,
      current,
      changedFields,
      unchangedFields,
      unknownFields,
      changes,
      fieldAssessments,
      counts: {
        passingTotal: rawPassing.length,
        comparablePassing: 0,
        excludedPassing: excludedPassing.length,
        changedFields: 0,
        unchangedFields: 0,
        unknownFields: EVIDENCE_FIELDS.length,
      },
      excludedPassing,
    };
  }

  for (const field of EVIDENCE_FIELDS) {
    const prevVal = baseline[field];
    const currVal = current[field];
    if (prevVal === null || currVal === null) {
      unknownFields.push(field);
      fieldAssessments[field] = {
        status: 'unknown',
        baseline: prevVal,
        current: currVal,
      };
    } else if (prevVal !== currVal) {
      changedFields.push(field);
      changes[field] = {
        baseline: prevVal,
        current: currVal,
      };
      fieldAssessments[field] = {
        status: 'changed',
        baseline: prevVal,
        current: currVal,
      };
    } else {
      unchangedFields.push(field);
      fieldAssessments[field] = {
        status: 'unchanged',
        baseline: prevVal,
        current: currVal,
      };
    }
  }

  const ambiguousTie =
    comparable.length > 1 && comparable[1].epochMs === baseline.epochMs;

  let status;
  if (changedFields.length > 0) {
    status = 'drifted';
  } else if (unknownFields.length > 0) {
    status = 'unknown';
  } else {
    status = 'clean';
  }

  const summary =
    changedFields.length > 0
      ? `Compared lane '${currentLane}' against ${baseline.at}: drift in ${changedFields.join(', ')} ` +
        `(${unchangedFields.length} unchanged, ${unknownFields.length} unknown, ${excludedPassing.length} excluded).`
      : unknownFields.length > 0
        ? `Compared lane '${currentLane}' against ${baseline.at}: no observed drift, ${unknownFields.length} unknown field(s) ` +
          `(${excludedPassing.length} excluded).`
        : `Compared lane '${currentLane}' against ${baseline.at}: all ${unchangedFields.length} evidence fields match ` +
          `(${excludedPassing.length} excluded).`;

  return {
    summary,
    status,
    comparableLane: currentLane,
    ambiguousTie,
    baseline: {
      at: baseline.at,
      lane: baseline.lane,
      source: baseline.source,
      lock: baseline.lock,
      image: baseline.image,
      command: baseline.command,
    },
    current,
    changedFields,
    unchangedFields,
    unknownFields,
    changes,
    fieldAssessments,
    counts: {
      passingTotal: rawPassing.length,
      comparablePassing: comparable.length,
      excludedPassing: excludedPassing.length,
      changedFields: changedFields.length,
      unchangedFields: unchangedFields.length,
      unknownFields: unknownFields.length,
    },
    excludedPassing,
  };
}
