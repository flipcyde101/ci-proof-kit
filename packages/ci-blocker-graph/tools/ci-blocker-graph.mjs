// ci-blocker-graph: trace unavailable CI jobs to the first evidenced blocker.
// Pure analysis of supplied saved JSON. No commands, no network.

const STATES = ['success', 'failure', 'skipped', 'not_captured', 'cancelled', 'pending', 'action_required'];
const UNAVAILABLE = new Set(['skipped', 'not_captured']);

export function analyze(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('input must be an object');
  }
  if (!Array.isArray(input.jobs) || input.jobs.length === 0) {
    throw new TypeError('jobs must be a non-empty array');
  }
  const jobs = new Map();
  for (const [i, j] of input.jobs.entries()) {
    if (j === null || typeof j !== 'object' || Array.isArray(j)) throw new TypeError(`jobs[${i}] must be an object`);
    if (typeof j.id !== 'string' || j.id.trim() === '' || j.id !== j.id.trim()) {
      throw new TypeError(`jobs[${i}].id must be a trimmed non-empty string`);
    }
    if (jobs.has(j.id)) throw new TypeError(`duplicate job id: ${j.id}`);
    if (!STATES.includes(j.state)) throw new TypeError(`jobs[${i}].state must be one of ${STATES.join(', ')}`);
    let needs = [];
    if (j.needs !== undefined) {
      if (!Array.isArray(j.needs) || j.needs.some((n) => typeof n !== 'string')) {
        throw new TypeError(`jobs[${i}].needs must be an array of strings`);
      }
      if (new Set(j.needs).size !== j.needs.length) throw new TypeError(`jobs[${i}].needs has duplicates`);
      needs = j.needs;
    }
    if (needs.includes(j.id)) throw new TypeError(`job ${j.id} needs itself`);
    if (j.skipReason !== undefined && typeof j.skipReason !== 'string') {
      throw new TypeError(`jobs[${i}].skipReason must be a string`);
    }
    jobs.set(j.id, { id: j.id, state: j.state, needs, skipReason: j.skipReason || null });
  }
  // cycle check (DFS, undeclared needs are allowed and handled as unknown)
  const color = new Map();
  const visit = (id) => {
    if (color.get(id) === 2) return;
    if (color.get(id) === 1) throw new TypeError(`dependency cycle at ${id}`);
    color.set(id, 1);
    for (const n of jobs.get(id).needs) if (jobs.has(n)) visit(n);
    color.set(id, 2);
  };
  for (const id of jobs.keys()) visit(id);

  const rootKinds = { failure: 'test-failure', action_required: 'approval-gate', cancelled: 'cancelled' };
  // first evidenced blocker for an unavailable job, or null
  const trace = (id, seen = new Set()) => {
    const job = jobs.get(id);
    if (job.skipReason) return { id, kind: 'skip-condition' };
    for (const n of job.needs) {
      if (!jobs.has(n)) continue;
      const up = jobs.get(n);
      if (rootKinds[up.state]) return { id: n, kind: rootKinds[up.state] };
      if (UNAVAILABLE.has(up.state) && !seen.has(n)) {
        seen.add(n);
        const r = trace(n, seen);
        if (r) return r;
      }
    }
    return null;
  };

  const failedJobs = [];
  const roots = new Map();
  const unexplained = [];
  const undeclared = new Set();
  let pending = 0;
  let unavailable = 0;
  for (const job of jobs.values()) {
    for (const n of job.needs) if (!jobs.has(n)) undeclared.add(n);
    if (job.state === 'failure') failedJobs.push(job.id);
    if (job.state === 'pending') pending++;
    if (UNAVAILABLE.has(job.state)) {
      unavailable++;
      const r = trace(job.id);
      if (!r) unexplained.push(job.id);
      else {
        if (!roots.has(r.id)) roots.set(r.id, { id: r.id, kind: r.kind, explains: [] });
        roots.get(r.id).explains.push(job.id);
      }
    }
  }
  // add roots that explain nothing (a gate with no downstream)
  for (const job of jobs.values()) {
    if (rootKinds[job.state] && !roots.has(job.id)) roots.set(job.id, { id: job.id, kind: rootKinds[job.state], explains: [] });
  }
  const approvalGated = [...roots.values()].filter((r) => r.kind === 'approval-gate').length;
  const explained = unavailable - unexplained.length;
  // A job that ran/succeeded while a prerequisite is undeclared or never ran is conflicting evidence.
  const conflicts = [];
  for (const job of jobs.values()) {
    if (job.state === 'skipped' || job.state === 'not_captured') continue;
    const missing = job.needs.filter((n) => !jobs.has(n) || jobs.get(n).state === 'not_captured');
    if (missing.length > 0) conflicts.push({ id: job.id, state: job.state, missingPrerequisites: missing });
  }
  const skippedByCondition = [...roots.values()].some((r) => r.kind === 'skip-condition');

  let state;
  if (unexplained.length > 0 || undeclared.size > 0 || conflicts.length > 0) state = 'unknown';
  else if (failedJobs.length > 0 && approvalGated > 0) state = 'mixed';
  else if (failedJobs.length > 0) state = 'failing';
  else if (approvalGated > 0) state = 'approval-blocked';
  else if ([...roots.values()].some((r) => r.kind === 'cancelled')) state = 'cancelled';
  else if (pending > 0) state = 'in-progress';
  else if (skippedByCondition) state = 'skipped-by-condition';
  else state = 'clear';

  const text = {
    unknown: `Evidence is incomplete: ${unexplained.length} unavailable job(s) without an evidenced blocker, ${undeclared.size} undeclared prerequisite(s), ${conflicts.length} job(s) with missing prerequisites.`,
    'skipped-by-condition': `${explained} job(s) skipped by their own condition; 0 failures, but not all jobs succeeded.`,
    mixed: `${failedJobs.length} real failure(s) plus ${approvalGated} approval gate(s); ${explained} unavailable job(s) explained.`,
    failing: `${failedJobs.length} real failure(s); ${explained} unavailable job(s) traced to a blocker, not counted as failures.`,
    'approval-blocked': `${approvalGated} approval gate(s) explain ${explained} unavailable job(s); 0 failures.`,
    cancelled: `A cancelled job explains ${explained} unavailable job(s); 0 failures.`,
    'in-progress': `${pending} job(s) still pending; no blockers evidenced.`,
    clear: 'All captured jobs succeeded.',
  }[state];

  return {
    state,
    summary: text,
    counts: { jobs: jobs.size, failures: failedJobs.length, approvalGates: approvalGated, unavailable, explained, unexplained: unexplained.length, pending },
    failedJobs,
    roots: [...roots.values()],
    unexplained,
    conflicts,
    undeclaredPrerequisites: [...undeclared],
  };
}
