// bundle-base-proof: compare a captured bundle's prerequisites and a requested comparison base
// with receiver-supplied Git availability and ancestry facts. Pure, synchronous, saved-JSON only.

const OID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

function isObj(x) {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}

function oid(value, label) {
  if (typeof value !== 'string' || !OID.test(value)) throw new TypeError(`${label} must be a full lowercase hex object id (40 or 64 chars)`);
  return value;
}

function oidList(value, label) {
  if (!Array.isArray(value)) throw new TypeError(`${label} must be an array`);
  const out = value.map((v, i) => oid(v, `${label}[${i}]`));
  if (new Set(out).size !== out.length) throw new TypeError(`${label} contains duplicates`);
  return out;
}

const short = (s) => s.slice(0, 12);

export function analyze(input) {
  if (!isObj(input)) throw new TypeError('input must be an object');
  const { bundle, requestedBase, receiver } = input;
  if (!isObj(bundle)) throw new TypeError('bundle must be an object');
  if (!isObj(receiver)) throw new TypeError('receiver must be an object');
  if (bundle.ref !== undefined && (typeof bundle.ref !== 'string' || !bundle.ref.startsWith('refs/'))) throw new TypeError('bundle.ref must be a full ref name');
  const tip = oid(bundle.tip, 'bundle.tip');
  const prereqs = oidList(bundle.prerequisites ?? [], 'bundle.prerequisites');
  const base = requestedBase === undefined ? null : oid(requestedBase, 'requestedBase');
  const available = new Set(oidList(receiver.available ?? [], 'receiver.available'));
  const missing = new Set(oidList(receiver.missing ?? [], 'receiver.missing'));
  const rel = receiver.ancestry ?? [];
  if (!Array.isArray(rel)) throw new TypeError('receiver.ancestry must be an array');

  const conflicts = [];
  const findings = [];
  const unknowns = [];

  for (const o of available) {
    if (missing.has(o)) conflicts.push({ code: 'availability-conflict', detail: `${short(o)} is both available and missing` });
  }

  const ancestry = new Map();
  rel.forEach((r, i) => {
    if (!isObj(r) || typeof r.value !== 'boolean') throw new TypeError(`receiver.ancestry[${i}] needs ancestor, descendant and boolean value`);
    const a = oid(r.ancestor, `receiver.ancestry[${i}].ancestor`);
    const d = oid(r.descendant, `receiver.ancestry[${i}].descendant`);
    const key = `${a}>${d}`;
    if (ancestry.has(key) && ancestry.get(key) !== r.value) {
      conflicts.push({ code: 'ancestry-conflict', detail: `${short(a)} ancestor of ${short(d)} reported both true and false` });
    }
    ancestry.set(key, r.value);
    for (const o of [a, d]) {
      if (missing.has(o) && r.value) {
        conflicts.push({ code: 'ancestry-on-missing-object', detail: `ancestry asserted for ${short(o)}, which is reported missing` });
      }
    }
  });

  const state = (o) => (missing.has(o) && available.has(o) ? 'conflict' : available.has(o) ? 'available' : missing.has(o) ? 'missing' : 'unknown');

  const prereqStates = prereqs.map((p) => ({ id: p, state: state(p) }));
  for (const p of prereqStates) {
    if (p.state === 'missing') findings.push({ code: 'prerequisite-missing', detail: `prerequisite ${short(p.id)} is missing` });
    else if (p.state === 'unknown') unknowns.push({ code: 'prerequisite-unknown', detail: `no availability fact for prerequisite ${short(p.id)}` });
  }
  const bundleImportable = prereqStates.length > 0 || prereqs.length === 0
    ? (prereqStates.every((p) => p.state === 'available') ? true : prereqStates.some((p) => p.state === 'missing') ? false : null)
    : null;

  let baseState = null;
  let baseRelation = null;
  if (base) {
    baseState = state(base);
    if (baseState === 'missing') findings.push({ code: 'base-missing', detail: `requested comparison base ${short(base)} is missing${prereqs.includes(base) ? '' : ' and is not a bundle prerequisite'}` });
    else if (baseState === 'unknown') unknowns.push({ code: 'base-unknown', detail: `no availability fact for requested base ${short(base)}` });
    else if (baseState === 'available') {
      const key = `${base}>${tip}`;
      if (!ancestry.has(key)) {
        unknowns.push({ code: 'base-ancestry-unknown', detail: `no ancestry fact for base ${short(base)} and bundle tip ${short(tip)}` });
      } else {
        baseRelation = ancestry.get(key) ? 'ancestor-of-tip' : 'not-ancestor-of-tip';
        if (!ancestry.get(key)) findings.push({ code: 'base-not-ancestor', detail: `base ${short(base)} is not an ancestor of bundle tip ${short(tip)}` });
      }
    }
  }

  const has = (code) => findings.some((f) => f.code === code);
  let status;
  if (conflicts.length || baseState === 'conflict' || prereqStates.some((p) => p.state === 'conflict')) status = 'conflict';
  else if (has('prerequisite-missing')) status = 'prerequisite-missing';
  else if (has('base-missing')) status = 'base-missing';
  else if (has('base-not-ancestor')) status = 'base-not-ancestor';
  else if (unknowns.length) status = 'unknown';
  else status = 'proven';

  const detail = (code) => findings.find((f) => f.code === code)?.detail ?? '';
  const lead = {
    conflict: () => `Conflicting Git facts: ${conflicts.map((c) => c.detail).join('; ') || 'object reported both available and missing'}.`,
    'prerequisite-missing': () => `Bundle cannot import: ${findings.filter((f) => f.code === 'prerequisite-missing').map((f) => f.detail).join('; ')}.`,
    'base-missing': () => `${bundleImportable === true ? 'Bundle imports against its prerequisites' : 'Bundle importability is unknown'}, but ${detail('base-missing')}.`,
    'base-not-ancestor': () => `${bundleImportable === true ? 'Bundle imports' : bundleImportable === false ? 'Bundle cannot import' : 'Bundle importability is unknown'}, and ${detail('base-not-ancestor')}.`,
    unknown: () => `Bundle base unproven: ${unknowns[0]?.detail ?? ''}.`,
    proven: () => `Bundle prerequisites${base ? ' and requested base' : ''} are available and consistent.`,
  };

  return {
    tool: 'bundle-base-proof',
    status,
    bundleImportable,
    bundleTip: tip,
    prerequisites: prereqStates,
    requestedBase: base ? { id: base, state: baseState, relationToTip: baseRelation } : null,
    findings,
    unknowns,
    conflicts,
    summary: lead[status](),
  };
}
