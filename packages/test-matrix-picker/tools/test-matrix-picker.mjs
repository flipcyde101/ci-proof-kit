import { InputError, requireArray, requireRecord, requireText } from '../src/common.mjs';

function isPrimitive(value) {
  return (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  );
}

function normalizeAxisMap(raw, label, allowArrayValues) {
  const obj = requireRecord(raw, label);
  const keys = Object.keys(obj).sort();
  const normalized = {};
  for (const key of keys) {
    if (!key.trim()) {
      throw new InputError(`${label} must not contain empty axis names.`);
    }
    const val = obj[key];
    if (isPrimitive(val)) {
      if (typeof val === 'number' && !Number.isFinite(val)) {
        throw new InputError(`${label}.${key} must be a finite number.`);
      }
      normalized[key] = val;
    } else if (allowArrayValues && Array.isArray(val)) {
      const arr = requireArray(val, `${label}.${key}`, 256);
      const items = [];
      for (let i = 0; i < arr.length; i += 1) {
        if (!isPrimitive(arr[i]) || (typeof arr[i] === 'number' && !Number.isFinite(arr[i]))) {
          throw new InputError(`${label}.${key}[${i}] must be a primitive value.`);
        }
        items.push(arr[i]);
      }
      normalized[key] = items;
    } else {
      throw new InputError(
        `${label}.${key} must be a string, finite number, or boolean` +
          (allowArrayValues ? ', or array thereof.' : '.')
      );
    }
  }
  return normalized;
}

function caseSatisfiesObligation(caseAxes, obligation) {
  for (const [axis, expected] of Object.entries(obligation)) {
    if (!Object.hasOwn(caseAxes, axis)) return false;
    const actual = caseAxes[axis];
    if (Array.isArray(actual)) {
      if (!actual.includes(expected)) return false;
    } else if (actual !== expected) {
      return false;
    }
  }
  return true;
}

function compareCandidates(a, b) {
  const aUnknown = a.seconds === null;
  const bUnknown = b.seconds === null;
  if (aUnknown !== bUnknown) return aUnknown ? 1 : -1;

  if (!aUnknown && !bUnknown) {
    const lhs = a.seconds * b.gain;
    const rhs = b.seconds * a.gain;
    if (lhs !== rhs) return lhs < rhs ? -1 : 1;
  }

  if (a.gain !== b.gain) return b.gain - a.gain;

  if (!aUnknown && !bUnknown && a.seconds !== b.seconds) {
    return a.seconds - b.seconds;
  }

  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function analyze(input) {
  const root = requireRecord(input, 'input');
  const rawCases = requireArray(root.cases, 'cases');
  const rawRequired = requireArray(root.required, 'required');
  const rawObligations = requireArray(root.obligations, 'obligations');

  const caseMap = new Map();
  for (let i = 0; i < rawCases.length; i += 1) {
    const item = requireRecord(rawCases[i], `cases[${i}]`);
    const id = requireText(item.id, `cases[${i}].id`, 256).trim();
    if (!id) {
      throw new InputError(`cases[${i}].id must be non-empty text.`);
    }
    if (caseMap.has(id)) {
      throw new InputError(`Duplicate case id: ${id}.`);
    }
    const axes = normalizeAxisMap(item.axes, `cases[${i}].axes`, true);
    let seconds = null;
    if (item.seconds !== null && item.seconds !== undefined) {
      if (typeof item.seconds !== 'number' || !Number.isFinite(item.seconds) || item.seconds < 0) {
        throw new InputError(`cases[${i}].seconds must be a non-negative finite number or null.`);
      }
      seconds = item.seconds;
    }
    caseMap.set(id, { id, axes, seconds });
  }

  const requiredSet = new Set();
  for (let i = 0; i < rawRequired.length; i += 1) {
    const id = requireText(rawRequired[i], `required[${i}]`, 256).trim();
    if (!id) {
      throw new InputError(`required[${i}] must be non-empty text.`);
    }
    requiredSet.add(id);
  }
  const requiredIds = [...requiredSet].sort();

  const obligations = [];
  for (let i = 0; i < rawObligations.length; i += 1) {
    const norm = normalizeAxisMap(rawObligations[i], `obligations[${i}]`, false);
    if (Object.keys(norm).length === 0) {
      throw new InputError(`obligations[${i}] must specify at least one axis requirement.`);
    }
    obligations.push({ index: i, criteria: norm });
  }

  const caseCoversMap = new Map();
  for (const c of caseMap.values()) {
    const coveredIndices = [];
    for (const ob of obligations) {
      if (caseSatisfiesObligation(c.axes, ob.criteria)) {
        coveredIndices.push(ob.index);
      }
    }
    caseCoversMap.set(c.id, coveredIndices);
  }

  const coveredSet = new Set();
  const selectedIdsSet = new Set();
  const selected = [];
  const missingRequired = [];

  for (const reqId of requiredIds) {
    const c = caseMap.get(reqId);
    if (!c) {
      missingRequired.push(reqId);
      continue;
    }
    selectedIdsSet.add(c.id);
    const allCovered = caseCoversMap.get(c.id);
    const newlyCovered = [];
    for (const idx of allCovered) {
      if (!coveredSet.has(idx)) {
        coveredSet.add(idx);
        newlyCovered.push(idx);
      }
    }
    selected.push({
      id: c.id,
      reason: 'required',
      seconds: c.seconds,
      axes: c.axes,
      newlyCoveredObligationIndices: newlyCovered,
      coveredObligationIndices: allCovered,
    });
  }

  while (coveredSet.size < obligations.length) {
    const candidates = [];
    for (const c of caseMap.values()) {
      if (selectedIdsSet.has(c.id)) continue;
      const allCovered = caseCoversMap.get(c.id);
      const newlyCovered = allCovered.filter(idx => !coveredSet.has(idx));
      if (newlyCovered.length === 0) continue;
      candidates.push({
        id: c.id,
        seconds: c.seconds,
        axes: c.axes,
        gain: newlyCovered.length,
        newlyCovered,
        allCovered,
      });
    }

    if (candidates.length === 0) break;
    candidates.sort(compareCandidates);
    const best = candidates[0];
    selectedIdsSet.add(best.id);
    for (const idx of best.newlyCovered) {
      coveredSet.add(idx);
    }
    selected.push({
      id: best.id,
      reason: 'greedy-cover',
      seconds: best.seconds,
      axes: best.axes,
      newlyCoveredObligationIndices: best.newlyCovered,
      coveredObligationIndices: best.allCovered,
    });
  }

  const uncoveredObligations = obligations
    .filter(ob => !coveredSet.has(ob.index))
    .map(ob => ({ index: ob.index, criteria: ob.criteria }));

  const totalKnownSeconds = selected.reduce(
    (sum, item) => sum + (item.seconds ?? 0),
    0
  );
  const unknownDurationSelectedCount = selected.filter(item => item.seconds === null).length;

  const summary =
    `Selected ${selected.length} case(s) (${totalKnownSeconds}s known): ` +
    `covered ${coveredSet.size}/${obligations.length} obligation(s), ` +
    `${uncoveredObligations.length} uncovered` +
    (missingRequired.length ? `, ${missingRequired.length} missing required case(s)` : '') +
    '.';

  return {
    summary,
    counts: {
      totalCases: caseMap.size,
      selectedCases: selected.length,
      requiredRequested: requiredIds.length,
      requiredSelected: selected.filter(s => s.reason === 'required').length,
      greedySelected: selected.filter(s => s.reason === 'greedy-cover').length,
      missingRequired: missingRequired.length,
      totalObligations: obligations.length,
      coveredObligations: coveredSet.size,
      uncoveredObligations: uncoveredObligations.length,
      unknownDurationSelected: unknownDurationSelectedCount,
    },
    totalKnownSeconds,
    selectedIds: selected.map(s => s.id),
    requiredSelectedIds: selected.filter(s => s.reason === 'required').map(s => s.id),
    greedySelectedIds: selected.filter(s => s.reason === 'greedy-cover').map(s => s.id),
    missingRequired,
    selected,
    uncoveredObligations,
  };
}
