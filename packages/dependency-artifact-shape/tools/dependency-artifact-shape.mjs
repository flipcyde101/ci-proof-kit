// dependency-artifact-shape: compare allowlisted raw manifest fields with a supplied normalized metadata record.
// Pure and synchronous. No I/O, no subprocesses.

const ALLOWLIST = ['name', 'version', 'main', 'types', 'type', 'license', 'bin', 'dependencies'];
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function normPath(p) {
  if (typeof p !== 'string' || p === '' || p.includes('\\') || p.startsWith('/')) return null;
  const out = [];
  for (const s of p.split('/')) {
    if (s === '' || s === '.') continue;
    if (s === '..') return null;
    out.push(s);
  }
  return out.length ? out.join('/') : null;
}

function binMap(bin, name) {
  if (typeof bin === 'string') {
    if (typeof name !== 'string' || !name) return { unknown: 'string bin needs raw name to derive the command name' };
    const cmd = name.startsWith('@') ? name.split('/')[1] : name;
    if (!cmd || name.split('/').length > 2) return { invalid: 'package name is not usable for bin' };
    const p = normPath(bin);
    return p ? { value: { [cmd]: p } } : { invalid: 'bin path is unusable' };
  }
  if (isObj(bin)) {
    const out = {};
    for (const [k, v] of Object.entries(bin)) {
      const p = normPath(v);
      if (!k || !p) return { invalid: `bin entry ${JSON.stringify(k)} is unusable` };
      out[k] = p;
    }
    return { value: out };
  }
  return { invalid: 'bin must be a string or object' };
}

function strMap(v) {
  if (!isObj(v)) return { invalid: 'must be an object' };
  for (const x of Object.values(v)) if (typeof x !== 'string') return { invalid: 'values must be strings' };
  return { value: v };
}

function canon(field, v, ctxName) {
  if (v === undefined) return { absent: true };
  if (field === 'bin') return binMap(v, ctxName);
  if (field === 'dependencies') return strMap(v);
  if (field === 'main' || field === 'types') {
    const p = normPath(v);
    return p ? { value: p } : { invalid: 'path is unusable' };
  }
  if (typeof v !== 'string' || v === '') return { invalid: 'must be a non-empty string' };
  return { value: v };
}

const same = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
function sortKeys(v) {
  return isObj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v;
}

function compareField(field, raw, norm) {
  // Name for a string bin comes from the raw name, falling back to the normalized name only if equal evidence exists.
  const rawName = raw.name;
  const r = canon(field, raw[field], rawName);
  const n = canon(field, norm[field], norm.name ?? rawName);
  if (r.invalid) return { field, state: 'invalid', reason: `raw ${field}: ${r.invalid}` };
  if (n.invalid) return { field, state: 'invalid', reason: `normalized ${field}: ${n.invalid}` };
  if (r.absent && n.absent) return { field, state: 'absent' };
  if (r.absent) return { field, state: 'missing-in-raw', normalized: n.value };
  if (n.absent) return { field, state: 'missing-in-normalized', raw: r.value };
  if (r.unknown || n.unknown) return { field, state: 'unknown', reason: r.unknown || n.unknown };
  if (field === 'bin' && typeof raw.name === 'string' && typeof norm.name === 'string' && raw.name !== norm.name && typeof raw.bin === 'string') {
    return { field, state: 'unknown', reason: 'raw and normalized names disagree, so the derived command name is ambiguous' };
  }
  return same(r.value, n.value)
    ? { field, state: 'match', value: r.value }
    : { field, state: 'mismatch', raw: r.value, normalized: n.value };
}

export function analyze(input) {
  if (!isObj(input)) throw new TypeError('input must be an object');
  if (!isObj(input.raw)) throw new TypeError('raw must be an object');
  if (!isObj(input.normalized)) throw new TypeError('normalized must be an object');
  let fields = ALLOWLIST;
  if (input.fields !== undefined) {
    if (!Array.isArray(input.fields) || !input.fields.length || input.fields.some((f) => !ALLOWLIST.includes(f)) || new Set(input.fields).size !== input.fields.length) {
      throw new TypeError(`fields must be a non-empty unique subset of: ${ALLOWLIST.join(', ')}`);
    }
    fields = input.fields;
  }
  const results = fields.map((f) => compareField(f, input.raw, input.normalized));
  const has = (s) => results.some((r) => r.state === s);
  const compared = results.filter((r) => r.state !== 'absent');
  let status;
  if (has('invalid')) status = 'invalid';
  else if (has('mismatch') || has('missing-in-raw') || has('missing-in-normalized')) status = 'fail';
  else if (has('unknown') || !compared.length) status = 'unknown';
  else status = 'pass';
  const bad = results.filter((r) => !['match', 'absent'].includes(r.state)).map((r) => `${r.field} (${r.state})`);
  const summary = !compared.length
    ? 'No allowlisted fields present in either record, so agreement is unknown.'
    : `${status}: ${results.filter((r) => r.state === 'match').length} of ${compared.length} compared field(s) agree` + (bad.length ? `; differing: ${bad.join(', ')}.` : '.');
  return { status, fields: results, summary };
}
