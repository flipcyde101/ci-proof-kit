// gitlink-readback: compare supplied tree gitlinks with observed nested HEAD values.
// Pure analysis of supplied JSON. No git, no network, no subprocess, no file reads.

const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
function sha(v, label) {
  if (typeof v !== 'string' || !SHA.test(v)) throw new TypeError(`${label} must be a full lowercase hex commit id`);
  return v;
}
function path(v, label) {
  if (typeof v !== 'string' || !v) throw new TypeError(`${label} must be a non-empty string`);
  if (v.includes('\\') || v.startsWith('/') || v.endsWith('/') || v.includes('//')) {
    throw new TypeError(`${label} must be a normalized relative posix path`);
  }
  if (v.split('/').some((s) => s === '.' || s === '..' || s === '')) {
    throw new TypeError(`${label} must not contain . or .. segments`);
  }
  return v;
}
const inScope = (p, scope) => scope.some((s) => p === s || p.startsWith(s + '/'));

function collect(list, key, label, conflicts) {
  if (!Array.isArray(list)) throw new TypeError(`${label} must be an array`);
  const m = new Map();
  for (const e of list) {
    if (!isObj(e)) throw new TypeError(`each ${label} entry must be an object`);
    const p = path(e.path, `${label} path`);
    const v = sha(e[key], `${label} ${key}`);
    if (m.has(p) && m.get(p) !== v) conflicts.push(`${label} path ${p} has conflicting ${key} values`);
    else m.set(p, v);
  }
  return m;
}

export function analyze(input) {
  if (!isObj(input)) throw new TypeError('input must be an object');
  if (!isObj(input.scope) || !Array.isArray(input.scope.paths) || input.scope.paths.length === 0) {
    throw new TypeError('scope.paths must be a non-empty array');
  }
  const scope = input.scope.paths.map((p) => path(p, 'scope path'));
  if (new Set(scope).size !== scope.length) throw new TypeError('duplicate scope path');
  if (!isObj(input.parent)) throw new TypeError('parent must be an object');
  const parentExpected = sha(input.parent.expected_commit, 'parent.expected_commit');
  const parentObserved = input.parent.observed_head === undefined || input.parent.observed_head === null
    ? null : sha(input.parent.observed_head, 'parent.observed_head');

  const conflicts = [];
  const expected = collect(input.expected, 'commit', 'expected', conflicts);
  const observed = collect(input.observed, 'head', 'observed', conflicts);

  const out = { tool: 'gitlink-readback', scope, parent: { expected: parentExpected, observed: parentObserved }, conflicts };
  const match = [], mismatch = [], missing = [], unexpected = [], outOfScope = [];

  const scoped = [...expected.keys()].filter((p) => inScope(p, scope)).sort();
  for (const p of [...expected.keys()].filter((q) => !inScope(q, scope)).sort()) outOfScope.push(p);
  for (const p of scoped) {
    const want = expected.get(p);
    if (!observed.has(p)) missing.push({ path: p, expected: want });
    else if (observed.get(p) === want) match.push(p);
    else mismatch.push({ path: p, expected: want, observed: observed.get(p) });
  }
  for (const p of [...observed.keys()].sort()) {
    if (inScope(p, scope) && !expected.has(p)) unexpected.push({ path: p, observed: observed.get(p) });
  }
  const parentOk = parentObserved === null ? null : parentObserved === parentExpected;
  Object.assign(out, { match, mismatch, missing, unexpected, out_of_scope: outOfScope, parent_match: parentOk });

  const uncovered = scope.filter((s) => !scoped.some((p) => p === s || p.startsWith(s + '/')));
  out.scope_without_gitlink = uncovered;

  if (conflicts.length) {
    out.state = 'invalid';
    out.summary = `Invalid evidence: ${conflicts.join('; ')}.`;
  } else if (mismatch.length || unexpected.length || parentOk === false) {
    out.state = 'fail';
    const parts = [];
    if (parentOk === false) parts.push(`parent HEAD ${parentObserved} differs from expected ${parentExpected}`);
    for (const m of mismatch) parts.push(`${m.path} observed ${m.observed} but gitlink is ${m.expected}`);
    for (const u of unexpected) parts.push(`${u.path} has observed HEAD with no gitlink`);
    out.summary = `Fail: source verification rejected. ${parts.join('; ')}.`;
  } else if (missing.length || uncovered.length || parentOk === null || scoped.length === 0) {
    out.state = 'unknown';
    const parts = [];
    if (parentOk === null) parts.push('parent HEAD not observed');
    for (const m of missing) parts.push(`${m.path} not observed`);
    for (const s of uncovered) parts.push(`scope ${s} has no supplied gitlink`);
    out.summary = `Unknown: readback incomplete. ${parts.join('; ')}.`;
  } else {
    out.state = 'pass';
    out.summary = `Pass: parent commit matches and ${match.length} gitlink(s) in scope match observed nested HEAD.`;
  }
  return out;
}
