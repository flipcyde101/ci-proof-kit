// Unions known test IDs across comparable invocations; count-only runs stay separate.
// Comparable = same non-empty `identity` (union across suite labels), or, with no identity, same `suite` label.
// Different groups are never merged; overlaps between them are reported and the combined total is null.
const isId = (s) => typeof s === 'string' && s.length > 0 && s === s.trim();
const MAX_RANGE = 100000;

function expandRange(r, where) {
  if (r === null || typeof r !== 'object' || Array.isArray(r)) throw new TypeError(`${where}.idRange must be an object`);
  if (!isId(r.prefix)) throw new TypeError(`${where}.idRange.prefix must be a non-empty trimmed string`);
  if (!Number.isInteger(r.from) || !Number.isInteger(r.to) || r.from < 0 || r.to < r.from) throw new TypeError(`${where}.idRange needs integers 0 <= from <= to`);
  if (r.to - r.from + 1 > MAX_RANGE) throw new TypeError(`${where}.idRange is too large`);
  const out = [];
  for (let n = r.from; n <= r.to; n += 1) out.push(`${r.prefix}${String(n).padStart(4, '0')}`);
  return out;
}

export function analyze(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('input must be an object');
  if (!Array.isArray(input.invocations) || input.invocations.length === 0) throw new TypeError('invocations must be a non-empty array');

  const names = new Set();
  const dupNames = new Set();
  const parsed = input.invocations.map((inv, i) => {
    const where = `invocations[${i}]`;
    if (inv === null || typeof inv !== 'object' || Array.isArray(inv)) throw new TypeError(`${where} must be an object`);
    if (!isId(inv.id)) throw new TypeError(`${where}.id must be a non-empty trimmed string`);
    if (!isId(inv.suite)) throw new TypeError(`${where}.suite must be a non-empty trimmed string`);
    let identity = null;
    if (inv.identity !== undefined && inv.identity !== null) {
      if (!isId(inv.identity)) throw new TypeError(`${where}.identity must be a non-empty trimmed string`);
      identity = inv.identity;
    }
    const hasTests = inv.tests !== undefined && inv.tests !== null;
    const hasRange = inv.idRange !== undefined && inv.idRange !== null;
    if (hasTests && hasRange) throw new TypeError(`${where} must not give both tests and idRange`);
    let tests = null;
    if (hasTests) {
      if (!Array.isArray(inv.tests)) throw new TypeError(`${where}.tests must be an array`);
      for (const t of inv.tests) if (!isId(t)) throw new TypeError(`${where}.tests entries must be non-empty trimmed strings`);
      tests = inv.tests;
    } else if (hasRange) {
      tests = expandRange(inv.idRange, where);
    }
    let reported = null;
    if (inv.reportedCount !== undefined && inv.reportedCount !== null) {
      if (!Number.isInteger(inv.reportedCount) || inv.reportedCount < 0) throw new TypeError(`${where}.reportedCount must be a non-negative integer`);
      reported = inv.reportedCount;
    }
    if (tests === null && reported === null) throw new TypeError(`${where} needs tests, idRange or reportedCount`);
    if (names.has(inv.id)) dupNames.add(inv.id);
    names.add(inv.id);
    return { id: inv.id, suite: inv.suite, identity, tests, reported };
  });

  const groups = new Map(); // key -> { name, ids:Set, suites:Map(label -> Set) }
  const countOnly = [];
  const invalid = [];
  for (const p of parsed) {
    if (dupNames.has(p.id)) { invalid.push({ id: p.id, reason: 'duplicate invocation id' }); continue; }
    if (p.tests === null) { countOnly.push({ id: p.id, suite: p.suite, ...(p.identity !== null ? { identity: p.identity } : {}), reportedCount: p.reported }); continue; }
    const uniq = new Set(p.tests);
    if (uniq.size !== p.tests.length) { invalid.push({ id: p.id, reason: 'duplicate test IDs inside one invocation' }); continue; }
    if (p.reported !== null && p.reported !== p.tests.length) { invalid.push({ id: p.id, reason: `reportedCount ${p.reported} conflicts with ${p.tests.length} listed IDs` }); continue; }
    const key = p.identity ? `identity:${p.identity}` : `suite:${p.suite}`;
    if (!groups.has(key)) groups.set(key, { name: p.identity ? p.identity : `unidentified:${p.suite}`, identity: p.identity, ids: new Set(), suites: new Map() });
    const g = groups.get(key);
    const label = p.identity ? `${p.suite}@${p.identity}` : p.suite;
    if (!g.suites.has(label)) g.suites.set(label, new Set());
    for (const t of uniq) { g.ids.add(t); g.suites.get(label).add(t); }
  }

  const bySuite = {};
  const groupTotals = [];
  const owners = new Map(); // test id -> group names
  for (const g of [...groups.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    groupTotals.push({ group: g.name, identity: g.identity, distinct: g.ids.size });
    for (const [label, set] of [...g.suites].sort((a, b) => a[0].localeCompare(b[0]))) bySuite[label] = set.size;
    for (const t of g.ids) { if (!owners.has(t)) owners.set(t, []); owners.get(t).push(g.name); }
  }
  const overlappingIds = [...owners].filter(([, gs]) => gs.length > 1).sort((a, b) => a[0].localeCompare(b[0])).map(([id, gs]) => ({ id, groups: gs }));

  let total = null;
  let combinedTotalReason = null;
  if (groups.size === 0) total = 0;
  else if (groups.size === 1) total = [...groups.values()][0].ids.size;
  else if (overlappingIds.length) combinedTotalReason = `${overlappingIds.length} test ID(s) appear in more than one group without a shared run identity; combined distinct total unknown`;
  else combinedTotalReason = 'multiple separate comparability groups (different or missing run identity); not aggregated';

  const state = invalid.length ? 'invalid'
    : groups.size === 0 ? 'unknown'
      : countOnly.length || total === null ? 'partial' : 'total';
  const result = { state, distinctKnownTotal: total, combinedTotalReason, groupTotals, bySuite, overlappingIds, countOnlyRuns: countOnly, invalidInvocations: invalid };

  const extra = countOnly.length ? `; ${countOnly.length} count-only run(s) not added` : '';
  const head = total === null
    ? `combined distinct total unknown (${combinedTotalReason}); group totals: ${groupTotals.map((x) => `${x.group}=${x.distinct}`).join(', ')}`
    : `${total} distinct known test(s) across ${groups.size} group(s)`;
  if (state === 'invalid') {
    result.summary = `invalid evidence in ${invalid.length} invocation(s): ${invalid.map((x) => `${x.id} (${x.reason})`).join('; ')}; valid evidence: ${head}${extra}`;
  } else if (state === 'unknown') {
    result.summary = `no ID-level evidence; ${countOnly.length} count-only run(s) kept separate, no total`;
  } else {
    result.summary = `${head}${extra}`;
  }
  return result;
}
