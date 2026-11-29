import { InputError, requireArray, requireRecord, requireText } from '../src/common.mjs';

function validateOptionalDuration(value, name) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new InputError(name + ' must be a non-negative finite number or null.');
  }
  return value;
}

function validateOptionalCount(value, name) {
  if (value === null || value === undefined) return null;
  if (!Number.isInteger(value) || value < 0) {
    throw new InputError(name + ' must be a non-negative integer or null.');
  }
  return value;
}

function compareReadyChecks(a, b) {
  if (a.hasObservedFailure !== b.hasObservedFailure) {
    return a.hasObservedFailure ? -1 : 1;
  }

  const aDurKnown = a.durationSeconds !== null;
  const bDurKnown = b.durationSeconds !== null;
  if (aDurKnown !== bDurKnown) {
    return aDurKnown ? -1 : 1;
  }

  if (aDurKnown && bDurKnown && a.durationSeconds !== b.durationSeconds) {
    return a.durationSeconds - b.durationSeconds;
  }

  if (a.hasObservedFailure && b.hasObservedFailure) {
    const aRate = a.failureRate ?? 0;
    const bRate = b.failureRate ?? 0;
    if (aRate !== bRate) return bRate - aRate;
    const aFails = a.failures ?? 0;
    const bFails = b.failures ?? 0;
    if (aFails !== bFails) return bFails - aFails;
  }

  return a.index - b.index;
}

function findCycles(remainingIds, adjMap) {
  const remainingSet = new Set(remainingIds);
  const visited = new Set();
  const stack = [];
  const inStack = new Set();
  const cycles = [];
  const seenSignatures = new Set();

  function canonicalCycle(rawCycle) {
    const body = rawCycle.slice(0, -1);
    let minIdx = 0;
    for (let i = 1; i < body.length; i += 1) {
      if (body[i] < body[minIdx]) minIdx = i;
    }
    const rotated = [...body.slice(minIdx), ...body.slice(0, minIdx)];
    return [...rotated, rotated[0]];
  }

  function dfs(node) {
    visited.add(node);
    stack.push(node);
    inStack.add(node);

    const neighbors = adjMap.get(node) || [];
    for (const next of neighbors) {
      if (!remainingSet.has(next)) continue;
      if (!visited.has(next)) {
        dfs(next);
      } else if (inStack.has(next)) {
        const start = stack.indexOf(next);
        const cycle = canonicalCycle([...stack.slice(start), next]);
        const sig = JSON.stringify(cycle);
        if (!seenSignatures.has(sig)) {
          seenSignatures.add(sig);
          cycles.push(cycle);
        }
      }
    }

    stack.pop();
    inStack.delete(node);
  }

  for (const id of remainingIds) {
    if (!visited.has(id)) {
      dfs(id);
    }
  }

  return cycles;
}

export function analyze(input) {
  const root = requireRecord(input, 'input');
  const rawChecks = requireArray(root.checks, 'checks');

  const checkMap = new Map();
  const checks = [];

  for (let i = 0; i < rawChecks.length; i += 1) {
    const rec = requireRecord(rawChecks[i], `checks[${i}]`);
    const id = requireText(rec.id, `checks[${i}].id`, 256).trim();
    if (!id) throw new InputError(`checks[${i}].id must be non-empty text.`);
    if (checkMap.has(id)) throw new InputError(`Duplicate check id: ${id}.`);

    const durationSeconds = validateOptionalDuration(rec.durationSeconds, `checks[${i}].durationSeconds`);
    const failures = validateOptionalCount(rec.failures, `checks[${i}].failures`);
    const observedRuns = validateOptionalCount(rec.observedRuns, `checks[${i}].observedRuns`);
    if (failures !== null && observedRuns !== null && failures > observedRuns) {
      throw new InputError(`checks[${i}].failures cannot exceed observedRuns.`);
    }

    const rawRequires = rec.requires === undefined || rec.requires === null
      ? []
      : requireArray(rec.requires, `checks[${i}].requires`);
    const requires = [];
    const reqSeen = new Set();
    for (let j = 0; j < rawRequires.length; j += 1) {
      const depId = requireText(rawRequires[j], `checks[${i}].requires[${j}]`, 256).trim();
      if (!depId) throw new InputError(`checks[${i}].requires[${j}] must be non-empty text.`);
      if (!reqSeen.has(depId)) {
        reqSeen.add(depId);
        requires.push(depId);
      }
    }

    const hasObservedFailure =
      failures !== null && failures > 0 && (observedRuns === null || observedRuns > 0);
    const failureRate =
      failures !== null && observedRuns !== null && observedRuns > 0
        ? Number((failures / observedRuns).toFixed(6))
        : null;

    const item = {
      index: i,
      id,
      durationSeconds,
      failures,
      observedRuns,
      failureRate,
      hasObservedFailure,
      requires,
    };
    checkMap.set(id, item);
    checks.push(item);
  }

  const dependents = new Map();
  const inDegree = new Map();
  const missingDependencies = [];

  for (const check of checks) {
    dependents.set(check.id, []);
    inDegree.set(check.id, 0);
  }

  for (const check of checks) {
    for (const depId of check.requires) {
      if (!checkMap.has(depId)) {
        missingDependencies.push({ checkId: check.id, missingRequirement: depId });
      } else {
        dependents.get(depId).push(check.id);
        inDegree.set(check.id, inDegree.get(check.id) + 1);
      }
    }
  }

  const ready = checks.filter(c => inDegree.get(c.id) === 0);
  const scheduled = [];
  const scheduledSet = new Set();

  while (ready.length > 0) {
    ready.sort(compareReadyChecks);
    const next = ready.shift();
    scheduled.push({
      ...next,
      dependencyStatus: 'valid',
    });
    scheduledSet.add(next.id);

    for (const depCheckId of dependents.get(next.id)) {
      const updated = inDegree.get(depCheckId) - 1;
      inDegree.set(depCheckId, updated);
      if (updated === 0) {
        ready.push(checkMap.get(depCheckId));
      }
    }
  }

  const unscheduled = checks.filter(c => !scheduledSet.has(c.id));
  const hasCycle = unscheduled.length > 0;
  let cycles = [];
  const cycleNodeSet = new Set();

  if (hasCycle) {
    const reqAdj = new Map();
    for (const c of unscheduled) {
      reqAdj.set(c.id, c.requires.filter(depId => checkMap.has(depId) && !scheduledSet.has(depId)));
    }
    cycles = findCycles(unscheduled.map(c => c.id), reqAdj);
    for (const cycle of cycles) {
      for (const nodeId of cycle) {
        cycleNodeSet.add(nodeId);
      }
    }

    const remaining = [...unscheduled].sort((a, b) => {
      const aDeg = inDegree.get(a.id);
      const bDeg = inDegree.get(b.id);
      if (aDeg !== bDeg) return aDeg - bDeg;
      return compareReadyChecks(a, b);
    });

    for (const c of remaining) {
      scheduled.push({
        ...c,
        dependencyStatus: cycleNodeSet.has(c.id) ? 'in-cycle' : 'blocked-by-cycle',
      });
    }
  }

  const orderedIds = scheduled.map(c => c.id);
  const order = scheduled.map((c, idx) => ({
    position: idx + 1,
    id: c.id,
    durationSeconds: c.durationSeconds,
    failures: c.failures,
    observedRuns: c.observedRuns,
    failureRate: c.failureRate,
    hasObservedFailure: c.hasObservedFailure,
    requires: c.requires,
    dependencyStatus: c.dependencyStatus,
    movedUp: idx < c.index,
    originalPosition: c.index + 1,
  }));

  const status = hasCycle
    ? 'cycle-detected'
    : missingDependencies.length > 0
      ? 'missing-dependencies'
      : 'valid';

  const summary = hasCycle
    ? `Ordered ${orderedIds.length} check(s) with ${cycles.length} dependency cycle(s) detected; all check IDs retained.`
    : `Proposed dependency-valid order for ${orderedIds.length} check(s) ` +
      `(${checks.filter(c => c.hasObservedFailure).length} with observed failures, ${missingDependencies.length} missing requirement(s)).`;

  return {
    summary,
    status,
    dependencyValid: !hasCycle && missingDependencies.length === 0,
    hasCycle,
    counts: {
      inputChecks: checks.length,
      outputChecks: orderedIds.length,
      observedFailingChecks: checks.filter(c => c.hasObservedFailure).length,
      cycles: cycles.length,
      cycleNodes: cycleNodeSet.size,
      missingDependencies: missingDependencies.length,
    },
    orderedIds,
    order,
    cycles,
    cycleCheckIds: [...cycleNodeSet].sort(),
    missingDependencies,
  };
}
