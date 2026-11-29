// ci-artifact-wiring: resolves artifact producers per consumer matrix cell from a saved workflow export.
// Pure analysis of supplied JSON. No I/O, no commands, no network.

const fail = (m) => { throw new TypeError(`ci-artifact-wiring: ${m}`); };
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string' && v.length > 0;
const optStr = (v, w) => { if (v !== undefined && !isStr(v)) fail(`${w} must be a non-empty string when present`); };

export function analyze(input) {
  if (!isObj(input)) fail('input must be an object');
  if (!Array.isArray(input.jobs) || input.jobs.length === 0) fail('jobs must be a non-empty array');
  const jobs = new Map();
  for (const [i, j] of input.jobs.entries()) {
    if (!isObj(j)) fail(`jobs[${i}] must be an object`);
    if (!isStr(j.id)) fail(`jobs[${i}].id must be a non-empty string`);
    if (jobs.has(j.id)) fail(`duplicate job id ${j.id}`);
    const needs = j.needs ?? [];
    if (!Array.isArray(needs) || !needs.every(isStr)) fail(`jobs[${i}].needs must be an array of strings`);
    if (!Array.isArray(j.cells) || j.cells.length === 0) fail(`jobs[${i}].cells must be a non-empty array`);
    const ids = new Set();
    for (const [k, c] of j.cells.entries()) {
      if (!isObj(c)) fail(`jobs[${i}].cells[${k}] must be an object`);
      if (!isStr(c.id)) fail(`jobs[${i}].cells[${k}].id must be a non-empty string`);
      if (ids.has(c.id)) fail(`duplicate cell id ${c.id} in job ${j.id}`);
      ids.add(c.id);
      for (const key of ['uploads', 'downloads']) {
        const list = c[key] ?? [];
        if (!Array.isArray(list)) fail(`jobs[${i}].cells[${k}].${key} must be an array`);
        for (const [m, a] of list.entries()) {
          const w = `jobs[${i}].cells[${k}].${key}[${m}]`;
          if (!isObj(a)) fail(`${w} must be an object`);
          if (!isStr(a.name)) fail(`${w}.name must be a non-empty string`);
          if (key === 'uploads' && (a.producer !== undefined || a.producerCell !== undefined)) fail(`${w} must not have producer fields`);
          optStr(a.producer, `${w}.producer`);
          optStr(a.producerCell, `${w}.producerCell`);
          if (a.producerCell !== undefined && a.producer === undefined) fail(`${w}.producerCell requires producer`);
        }
      }
    }
    jobs.set(j.id, { ...j, needs });
  }
  for (const j of jobs.values()) for (const n of j.needs) if (!jobs.has(n)) fail(`job ${j.id} needs unknown job ${n}`);

  const closure = (id) => {
    const out = new Set();
    const stack = [...jobs.get(id).needs];
    while (stack.length) {
      const n = stack.pop();
      if (out.has(n)) continue;
      out.add(n);
      stack.push(...jobs.get(n).needs);
    }
    return out;
  };

  const byName = new Map();
  for (const j of jobs.values()) for (const c of j.cells) for (const u of c.uploads ?? []) {
    if (!byName.has(u.name)) byName.set(u.name, []);
    byName.get(u.name).push({ job: j.id, cell: c.id });
  }
  const collisions = [];
  for (const [name, list] of byName) {
    if (list.length > 1) collisions.push({ name, producers: list.map((u) => `${u.job}/${u.cell}`) });
  }

  const consumers = [];
  for (const j of jobs.values()) {
    const reach = closure(j.id);
    for (const c of j.cells) for (const d of c.downloads ?? []) {
      let cands = byName.get(d.name) ?? [];
      if (d.producer !== undefined) cands = cands.filter((u) => u.job === d.producer);
      if (d.producerCell !== undefined) cands = cands.filter((u) => u.cell === d.producerCell);
      const ordered = cands.filter((u) => reach.has(u.job));
      let state;
      if (ordered.length === 1) state = 'resolved';
      else if (ordered.length > 1) state = 'ambiguous';
      else if (cands.length > 0) state = 'unordered';
      else state = 'missing';
      consumers.push({
        consumer: `${j.id}/${c.id}`, name: d.name, state,
        producers: (state === 'unordered' ? cands : ordered).map((u) => `${u.job}/${u.cell}`),
      });
    }
  }

  const count = (s) => consumers.filter((c) => c.state === s).length;
  let status;
  if (consumers.length === 0) status = 'unknown';
  else if (count('missing') || count('unordered')) status = 'broken';
  else if (count('ambiguous') || collisions.length) status = 'ambiguous';
  else status = 'wired';

  const summary = status === 'unknown'
    ? 'Unknown: no artifact consumers in the export, so wiring is unproven.'
    : `${status[0].toUpperCase()}${status.slice(1)}: ${consumers.length} consumer cells (${count('resolved')} resolved, ${count('ambiguous')} ambiguous, ${count('missing')} missing, ${count('unordered')} unordered), ${collisions.length} duplicate artifact names.`;
  return { status, summary, consumers, collisions };
}
