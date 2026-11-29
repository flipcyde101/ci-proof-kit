// ci-checkout-identity: compare displayed PR head, observed checkout HEAD and supplied merge parents.
// Pure analysis of supplied saved JSON. No commands, no network.

const SHA = /^[0-9a-f]{40}$/;

function sha(input, key) {
  const v = input[key];
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string' || !SHA.test(v.toLowerCase())) {
    throw new TypeError(`${key} must be a 40 character hex SHA`);
  }
  return v.toLowerCase();
}

export function analyze(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('input must be an object');
  }
  const displayed = sha(input, 'displayedHead');
  const observed = sha(input, 'observedHead');
  const base = sha(input, 'baseSha');
  let parents = [];
  if (input.mergeParents !== undefined && input.mergeParents !== null) {
    if (!Array.isArray(input.mergeParents)) throw new TypeError('mergeParents must be an array');
    parents = input.mergeParents.map((p, i) => {
      if (typeof p !== 'string' || !SHA.test(p.toLowerCase())) {
        throw new TypeError(`mergeParents[${i}] must be a 40 character hex SHA`);
      }
      return p.toLowerCase();
    });
  }
  const reasons = [];
  const out = (state, flagged, mergeRef, text) => ({
    state,
    flagged,
    mergeRef,
    summary: text,
    reasons,
    evidence: { displayedHead: displayed, observedHead: observed, mergeParents: parents, baseSha: base },
  });

  if (!displayed || !observed) {
    reasons.push(!displayed ? 'displayedHead missing' : 'observedHead missing');
    return out('unknown', false, false, 'Cannot compare: head evidence is missing.');
  }
  if (new Set(parents).size !== parents.length) {
    reasons.push('mergeParents contains duplicates');
    return out('invalid', true, false, 'Merge parent evidence is internally inconsistent.');
  }
  if (parents.includes(observed)) {
    reasons.push('observedHead is listed as its own parent');
    return out('invalid', true, false, 'Merge parent evidence contradicts the observed HEAD.');
  }
  if (observed === displayed) {
    if (parents.length > 0) {
      reasons.push('observedHead equals displayedHead yet merge parents were supplied');
      return out('invalid', true, false, 'Observed HEAD equals the displayed head but merge parents conflict with that.');
    }
    return out('direct-head', false, false, 'CI checked out the displayed head directly.');
  }
  if (parents.length === 0) {
    reasons.push('observedHead differs from displayedHead and no merge parents were supplied');
    return out('unknown', false, false, 'Observed HEAD differs from the displayed head and parent evidence is missing.');
  }
  if (!parents.includes(displayed)) {
    reasons.push('displayedHead is not a parent of observedHead');
    return out('unrelated-head', true, false, 'Checkout is not derived from the displayed head.');
  }
  if (parents.length === 1) {
    reasons.push('observedHead is a single-parent commit on top of displayedHead');
    return out('descendant-commit', true, false, 'Checkout is a different revision descending from the displayed head.');
  }
  if (parents.length > 2) {
    reasons.push('more than two parents supplied');
    return out('invalid', true, false, 'Merge ref must have exactly two parents.');
  }
  const other = parents.find((p) => p !== displayed);
  if (base && other !== base) {
    reasons.push('second parent does not match baseSha');
    return out('merge-ref-base-mismatch', true, true, 'Merge ref includes the displayed head but its other parent is not the supplied base.');
  }
  if (!base) {
    reasons.push('baseSha not supplied; base is unknown, so the second parent cannot be verified');
    const r = out('merge-ref-unverified-base', true, false, 'Two-parent checkout includes the displayed head, but the base is unknown so it is not a verified merge ref.');
    r.base = 'unknown';
    return r;
  }
  return out('merge-ref', false, true, 'CI tested a merge ref of the displayed head with the other parent.');
}
