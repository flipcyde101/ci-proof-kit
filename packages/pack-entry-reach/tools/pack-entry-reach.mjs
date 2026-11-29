// pack-entry-reach: resolve literal bin/main/types/exports targets against a captured archive manifest.
// Pure and synchronous. No I/O, no subprocesses.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function normPath(p) {
  if (typeof p !== 'string' || p === '' || p.includes('\\') || p.includes('\0') || p.startsWith('/') || /^[A-Za-z]:/.test(p)) return null;
  const out = [];
  for (const seg of p.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') return null;
    out.push(seg);
  }
  return out.length ? out.join('/') : null;
}

function normalizeArchive(files) {
  const bad = files.filter((f) => normPath(f) === null);
  if (bad.length) return { invalid: `unusable archive path(s): ${bad.slice(0, 3).map((b) => JSON.stringify(b)).join(', ')}` };
  // A trailing slash marks a directory entry. Only regular file entries count as reachable targets.
  const ents = files.map((f) => {
    const dir = f.endsWith('/');
    const n = normPath(f);
    return { dir, n, full: dir ? `${n}/` : n };
  });
  const pref = ents.filter((e) => e.full.startsWith('package/')).length;
  if (pref !== 0 && pref !== ents.length) return { invalid: 'archive paths mix a package/ prefix with unprefixed paths' };
  const cut = (e) => (pref ? e.full.slice('package/'.length).replace(/\/$/, '') : e.n);
  const set = new Set();
  const dirs = new Set();
  for (const e of ents) {
    const p = cut(e);
    if (p === '') continue; // the package root directory entry itself
    (e.dir ? dirs : set).add(p);
  }
  for (const p of set) {
    if (dirs.has(p)) return { invalid: `archive lists ${JSON.stringify(p)} as both a file and a directory` };
    const under = [...set, ...dirs].find((o) => o.startsWith(`${p}/`));
    if (under) return { invalid: `archive lists file ${JSON.stringify(p)} but also ${JSON.stringify(under)} beneath it` };
  }
  const implied = (p) => dirs.has(p) || [...set, ...dirs].some((o) => o.startsWith(`${p}/`));
  return { set, dirs, implied, prefixed: pref > 0 };
}

function collectExports(node, path, out) {
  if (node === null) return; // explicit exclusion, nothing to resolve
  if (typeof node === 'string') { out.push({ field: path, target: node, source: 'exports' }); return; }
  if (Array.isArray(node)) { node.forEach((n, i) => collectExports(n, `${path}[${i}]`, out)); return; }
  if (isObj(node)) {
    for (const [k, v] of Object.entries(node)) {
      collectExports(v, k.startsWith('.') ? `exports[${k}]` : `${path}.${k}`, out);
    }
    return;
  }
  out.push({ field: path, target: node, source: 'exports', badType: true });
}

function collectTargets(m) {
  const t = [];
  for (const f of ['main', 'types']) {
    if (m[f] === undefined) continue;
    t.push({ field: f, target: m[f], source: f });
  }
  if (m.bin !== undefined) {
    if (typeof m.bin === 'string') t.push({ field: 'bin', target: m.bin, source: 'bin' });
    else if (isObj(m.bin)) for (const [k, v] of Object.entries(m.bin)) t.push({ field: `bin.${k}`, target: v, source: 'bin' });
    else t.push({ field: 'bin', target: m.bin, source: 'bin' });
  }
  if (m.exports !== undefined) {
    const ex = [];
    if (isObj(m.exports) && Object.keys(m.exports).some((k) => k.startsWith('.'))) {
      // Mixed subpath and condition keys are invalid per Node.
      const keys = Object.keys(m.exports);
      if (keys.some((k) => !k.startsWith('.'))) t.push({ field: 'exports', target: null, source: 'exports', mixed: true });
      else for (const [k, v] of Object.entries(m.exports)) collectExports(v, `exports[${k}]`, ex);
    } else collectExports(m.exports, 'exports[.]', ex);
    t.push(...ex);
  }
  return t;
}

function resolveTarget(entry, archive) {
  const { field, target, source } = entry;
  if (entry.mixed) return { field, status: 'invalid', reason: 'exports mixes subpath keys and condition keys' };
  if (entry.badType || typeof target !== 'string') return { field, status: 'invalid', reason: 'target is not a string' };
  if (target.includes('*')) return { field, target, status: 'unsupported', reason: 'pattern targets are not resolved' };
  if (source === 'exports' && !target.startsWith('./')) {
    return { field, target, status: 'invalid', reason: 'exports target must start with ./' };
  }
  if (target.endsWith('/')) return { field, target, status: 'invalid', reason: 'target names a directory, not a file' };
  const n = normPath(target);
  if (n === null) return { field, target, status: 'invalid', reason: 'target is empty, absolute, or escapes the package' };
  if (archive.set.has(n)) return { field, target, status: 'reachable', resolved: n };
  if (archive.implied(n)) return { field, target, status: 'missing', reason: 'target is a directory in the archive; only regular files count' };
  const lower = n.toLowerCase();
  const near = [...archive.set].find((f) => f.toLowerCase() === lower);
  return near
    ? { field, target, status: 'missing', reason: `only a case-different path exists: ${near}` }
    : { field, target, status: 'missing', reason: 'not present in archive manifest' };
}

export function analyze(input) {
  if (!isObj(input)) throw new TypeError('input must be an object');
  if (!isObj(input.manifest)) throw new TypeError('manifest must be an object');
  if (!isObj(input.archive) || !Array.isArray(input.archive.files) || input.archive.files.some((f) => typeof f !== 'string')) {
    throw new TypeError('archive.files must be an array of strings');
  }
  const archive = normalizeArchive(input.archive.files);
  if (archive.invalid) {
    return { status: 'invalid', targets: [], counts: { reachable: 0, missing: 0, unsupported: 0, invalid: 1 }, summary: `Archive manifest is unusable: ${archive.invalid}.` };
  }
  const targets = collectTargets(input.manifest).map((e) => resolveTarget(e, archive));
  const counts = { reachable: 0, missing: 0, unsupported: 0, invalid: 0 };
  for (const r of targets) counts[r.status]++;
  let status;
  if (counts.invalid) status = 'invalid';
  else if (counts.missing) status = 'fail';
  else if (!targets.length || counts.unsupported) status = 'unknown';
  else status = 'pass';
  const bad = targets.filter((r) => r.status !== 'reachable').map((r) => r.field);
  const summary = !targets.length
    ? 'No entry point fields found in the manifest, so reachability is unknown.'
    : `${status}: ${counts.reachable} of ${targets.length} entry target(s) reachable` + (bad.length ? `; not reachable: ${bad.join(', ')}.` : '.');
  return { status, targets, counts, summary };
}
