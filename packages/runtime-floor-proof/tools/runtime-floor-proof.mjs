// runtime-floor-proof: compare the declared Node floor, dependency engine ranges and captured tested versions.
// Pure, synchronous, saved-JSON only. No commands, network or file access. The shared CLI owns all I/O.
//
// Supported range subset (anything else yields "unknown", never a guess):
//   clauses joined by "||"; comparators in a clause joined by spaces (AND);
//   comparators: >=, >, <=, <, =, bare version, ^ (major >= 1 only), ~; versions 1 to 3 numeric parts,
//   optionally followed by x or * ("20", "20.x", "20.1"). No prerelease, build, hyphen ranges or "* ".
// V1 reports only the declared floor and the captured tested versions. It is not a universal interval proof.

const MAX_PART = Number.MAX_SAFE_INTEGER;

function parseVer(text) {
  let s = String(text).trim();
  if (s.startsWith('v')) s = s.slice(1);
  const parts = s.split('.');
  if (parts.length < 1 || parts.length > 3) return null;
  const nums = [];
  let wild = false;
  for (const part of parts) {
    if (/^[x*]$/i.test(part)) wild = true;
    else if (wild || !/^\d{1,15}$/.test(part)) return null;
    else nums.push(Number(part));
  }
  if (nums.length === 0 || nums.some((n) => n > MAX_PART)) return null;
  const v = [nums[0], nums[1] ?? 0, nums[2] ?? 0];
  return { v, p: nums.length, wild };
}

function cmp(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}

const fmt = (v) => v.join('.');

function bump(v, p) {
  return p === 1 ? [v[0] + 1, 0, 0] : [v[0], v[1] + 1, 0];
}

// Comparator -> {lo, hi, hiInc}; lo and hi may be null. Returns null when unsupported.
function comparator(token) {
  const m = /^(>=|<=|>|<|\^|~|=)?(.+)$/.exec(token);
  if (!m) return null;
  const op = m[1] ?? '';
  const pv = parseVer(m[2]);
  if (!pv) return null;
  const { v, p } = pv;
  switch (op) {
    case '':
    case '=':
      return p === 3 ? { lo: v, hi: v, hiInc: true } : { lo: v, hi: bump(v, p), hiInc: false };
    case '>=':
      return { lo: v, hi: null, hiInc: false };
    case '>':
      return p === 3 ? { lo: [v[0], v[1], v[2] + 1], hi: null, hiInc: false } : { lo: bump(v, p), hi: null, hiInc: false };
    case '<':
      return { lo: null, hi: v, hiInc: false };
    case '<=':
      return p === 3 ? { lo: null, hi: v, hiInc: true } : { lo: null, hi: bump(v, p), hiInc: false };
    case '^':
      return v[0] > 0 ? { lo: v, hi: [v[0] + 1, 0, 0], hiInc: false } : null;
    case '~':
      return { lo: v, hi: p === 1 ? [v[0] + 1, 0, 0] : [v[0], v[1] + 1, 0], hiInc: false };
    default:
      return null;
  }
}

// Returns a list of non-empty clauses {lo, hi, hiInc}, or null when any part is unsupported.
export function parseRange(range) {
  if (typeof range !== 'string') return null;
  const clauses = [];
  for (const raw of range.split('||')) {
    const tokens = raw.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return null;
    let lo = [0, 0, 0];
    let hi = null;
    let hiInc = false;
    for (const t of tokens) {
      const c = comparator(t);
      if (!c) return null;
      if (c.lo && cmp(c.lo, lo) > 0) lo = c.lo;
      if (c.hi) {
        if (!hi) ({ hi, hiInc } = c);
        else {
          const d = cmp(c.hi, hi);
          if (d < 0) ({ hi, hiInc } = c);
          else if (d === 0) hiInc = hiInc && c.hiInc;
        }
      }
    }
    const nonEmpty = !hi || cmp(lo, hi) < 0 || (cmp(lo, hi) === 0 && hiInc);
    if (nonEmpty) clauses.push({ lo, hi, hiInc });
  }
  return clauses.length ? clauses : null;
}

export function admits(clauses, version) {
  return clauses.some((c) => cmp(version, c.lo) >= 0 && (!c.hi || cmp(version, c.hi) < 0 || (cmp(version, c.hi) === 0 && c.hiInc)));
}

const floorOf = (clauses) => clauses.reduce((a, c) => (cmp(c.lo, a) < 0 ? c.lo : a), clauses[0].lo);

function isObj(x) {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}

function exactVersion(text, label) {
  if (typeof text !== 'string') throw new TypeError(`${label} must be a string`);
  const pv = parseVer(text);
  if (!pv || pv.p !== 3 || pv.wild) throw new TypeError(`${label} must be an exact x.y.z version: ${text}`);
  return pv.v;
}

export function analyze(input) {
  if (!isObj(input)) throw new TypeError('input must be an object');
  const { declared, testedVersions, lowestTested, dependencies } = input;
  if (!isObj(declared)) throw new TypeError('declared must be an object');
  if (typeof declared.node !== 'string' || !declared.node.trim()) throw new TypeError('declared.node must be a non-empty string');
  if (!Array.isArray(testedVersions)) throw new TypeError('testedVersions must be an array');
  if (dependencies !== undefined && !Array.isArray(dependencies)) throw new TypeError('dependencies must be an array');

  const findings = [];
  const unknowns = [];
  const conflicts = [];

  const declaredRange = parseRange(declared.node);
  const declaredFloor = declaredRange ? floorOf(declaredRange) : null;
  if (!declaredRange) unknowns.push({ code: 'declared-range-unsupported', detail: `unsupported or empty range "${declared.node}"` });

  const tested = testedVersions.map((t, i) => exactVersion(t, `testedVersions[${i}]`));
  let lowest = tested.length ? tested.reduce((a, b) => (cmp(a, b) <= 0 ? a : b)) : null;
  if (lowestTested !== undefined) {
    const lt = exactVersion(lowestTested, 'lowestTested');
    if (lowest && cmp(lt, lowest) !== 0) {
      conflicts.push({ code: 'lowest-tested-conflict', detail: `lowestTested ${fmt(lt)} disagrees with testedVersions minimum ${fmt(lowest)}` });
    }
    if (!lowest) lowest = lt;
  }
  if (!lowest) unknowns.push({ code: 'no-tested-version', detail: 'no tested versions supplied' });

  // Captured versions that the declaration supports (all of them when the declaration is unreadable).
  const inScope = [];
  const excludedCapturedVersions = [];
  for (const v of tested) {
    if (!declaredRange || admits(declaredRange, v)) inScope.push(v);
    else excludedCapturedVersions.push(fmt(v));
  }

  const depResults = [];
  const seen = new Set();
  (dependencies ?? []).forEach((d, i) => {
    if (!isObj(d) || typeof d.name !== 'string' || !d.name.trim()) throw new TypeError(`dependencies[${i}].name must be a non-empty string`);
    if (d.engines !== undefined && d.engines !== null && typeof d.engines !== 'string') throw new TypeError(`dependencies[${i}].engines must be a string`);
    if (seen.has(d.name)) throw new TypeError(`duplicate dependency name: ${d.name}`);
    seen.add(d.name);
    const added = d.added === true;
    const r = { name: d.name, added, engines: d.engines ?? null, status: 'ok' };
    depResults.push(r);
    if (!d.engines) {
      r.status = 'unknown';
      unknowns.push({ code: 'dependency-engines-missing', dependency: d.name, detail: 'no engines requirement captured' });
      return;
    }
    const range = parseRange(d.engines);
    if (!range) {
      r.status = 'unknown';
      unknowns.push({ code: 'dependency-range-unsupported', dependency: d.name, detail: `unsupported or empty range "${d.engines}"` });
      return;
    }
    r.floor = fmt(floorOf(range));
    if (declaredFloor && !admits(range, declaredFloor)) {
      r.status = 'gap';
      const above = cmp(floorOf(range), declaredFloor) > 0;
      findings.push({
        code: above ? 'dependency-above-declared-floor' : 'dependency-excludes-declared-floor',
        dependency: d.name,
        added,
        detail: `"${d.engines}" does not admit declared floor ${fmt(declaredFloor)}`,
      });
    }
    const excluded = inScope.filter((v) => !admits(range, v));
    if (excluded.length) {
      r.status = 'gap';
      findings.push({
        code: 'dependency-excludes-tested-version',
        dependency: d.name,
        added,
        versions: excluded.map(fmt),
        detail: `"${d.engines}" does not admit tested version(s) ${excluded.map(fmt).join(', ')}`,
      });
    }
  });

  // A newer passing patch or minor does not prove the exact declared minimum.
  // The exact floor must itself be a captured sample (or the supplied lowestTested when no list was given).
  if (declaredFloor && lowest) {
    const sampled = tested.length ? tested.some((v) => cmp(v, declaredFloor) === 0) : cmp(lowest, declaredFloor) === 0;
    if (!sampled) {
      findings.push({ code: 'declared-floor-untested', detail: `declared floor ${fmt(declaredFloor)} is not among the captured tested versions; lowest tested is ${fmt(lowest)}` });
    }
  }

  const floorEvidence = tested.length === 0 && lowest && declaredFloor && cmp(lowest, declaredFloor) === 0
    ? { source: 'lowestTested', version: fmt(lowest) }
    : null;
  const status = conflicts.length ? 'conflict' : findings.length ? 'gap' : unknowns.length ? 'unknown' : 'sampled-versions-and-floor-verified';
  const isVerified = status === 'sampled-versions-and-floor-verified';
  const summaries = {
    conflict: () => `Conflicting evidence: ${conflicts.map((c) => c.detail).join('; ')}.`,
    gap: () => `Runtime floor gap: ${findings.length} finding(s); first: ${findings[0].dependency ? `${findings[0].dependency}: ` : ''}${findings[0].detail}.`,
    unknown: () => `Runtime floor unproven: ${unknowns.length} unknown(s); first: ${unknowns[0].detail}.`,
    'sampled-versions-and-floor-verified': () => {
      const floorNote = floorEvidence ? ' (from lowestTested)' : '';
      const exclNote = excludedCapturedVersions.length ? ` (${excludedCapturedVersions.length} outside declared range excluded)` : '';
      return `Declared floor ${fmt(declaredFloor)}${floorNote} and ${inScope.length} captured version(s) verified against ${depResults.length} dependency range(s)${exclNote}. Interior versions and support windows were not checked; this is not a universal proof.`;
    },
  };
  return {
    tool: 'runtime-floor-proof',
    status,
    declaredFloor: declaredFloor ? fmt(declaredFloor) : null,
    lowestTested: lowest ? fmt(lowest) : null,
    verifiedCapturedCount: isVerified ? inScope.length : null,
    verifiedCapturedVersions: isVerified ? inScope.map(fmt) : [],
    excludedCapturedVersions,
    floorEvidence,
    findings,
    unknowns,
    conflicts,
    dependencies: depResults,
    notChecked: ['versions between or beyond the captured samples', 'full support windows and upper bounds of the declared range'],
    summary: summaries[status](),
  };
}
