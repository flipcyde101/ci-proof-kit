// Compares pinned required test IDs with a saved collection list. Pure, no I/O.
const isId = (s) => typeof s === 'string' && s.length > 0 && s === s.trim();

function idList(value, name) {
  if (!Array.isArray(value)) throw new TypeError(`${name} must be an array`);
  for (const v of value) if (!isId(v)) throw new TypeError(`${name} entries must be non-empty trimmed strings`);
  return value;
}

function dupes(list) {
  const seen = new Set();
  const out = new Set();
  for (const v of list) (seen.has(v) ? out : seen).add(v);
  return [...out].sort();
}

export function analyze(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('input must be an object');
  const required = idList(input.required, 'required');
  if (required.length === 0) throw new TypeError('required must not be empty');
  let exitCode = null;
  if (input.exitCode !== undefined && input.exitCode !== null) {
    if (!Number.isInteger(input.exitCode)) throw new TypeError('exitCode must be an integer');
    exitCode = input.exitCode;
  }
  const collected = input.collected === undefined || input.collected === null ? null : idList(input.collected, 'collected');
  let claimed = null;
  if (input.collectedCount !== undefined && input.collectedCount !== null) {
    if (!Number.isInteger(input.collectedCount) || input.collectedCount < 0) throw new TypeError('collectedCount must be a non-negative integer');
    claimed = input.collectedCount;
  }

  const result = {
    scope: typeof input.scope === 'string' ? input.scope : null,
    requiredCount: required.length,
    exitCode,
    missing: [],
    extra: [],
    duplicateRequired: dupes(required),
    duplicateCollected: [],
    flags: [],
  };

  if (result.duplicateRequired.length) {
    result.state = 'invalid';
    result.reason = 'duplicate required IDs make the pinned list ambiguous';
    result.collectedCount = collected ? collected.length : null;
  } else if (!collected) {
    result.state = 'unknown';
    result.reason = 'no collection list supplied';
    result.collectedCount = null;
  } else {
    result.duplicateCollected = dupes(collected);
    result.collectedCount = collected.length;
    if (claimed !== null && claimed !== collected.length) {
      result.state = 'invalid';
      result.reason = `collectedCount ${claimed} conflicts with ${collected.length} listed IDs`;
    } else {
      const got = new Set(collected);
      const req = new Set(required);
      result.missing = required.filter((r) => !got.has(r));
      result.extra = [...got].filter((c) => !req.has(c)).sort();
      result.state = result.missing.length ? 'missing' : 'complete';
      if (result.duplicateCollected.length) {
        result.flags.push('duplicate-collected-ids');
        if (!result.missing.length) {
          result.state = 'invalid';
          result.reason = `duplicate collected IDs make the collection ambiguous: ${result.duplicateCollected.join(', ')}`;
        }
      }
      if (result.missing.length && exitCode === 0) result.flags.push('exit-zero-masks-missing');
      if (!result.missing.length && exitCode !== null && exitCode !== 0) result.flags.push('nonzero-exit-despite-full-collection');
    }
  }
  if (exitCode === null && result.state !== 'invalid') result.flags.push('exit-code-not-supplied');

  const base = `${required.length} required`;
  if (result.state === 'missing') {
    result.summary = `${base}, ${result.collectedCount} collected, missing: ${result.missing.join(', ')}${exitCode === 0 ? ' (exit 0 does not clear this)' : ''}`;
  } else if (result.state === 'complete') {
    result.summary = `${base}, all collected (${result.collectedCount} listed)`;
  } else if (result.state === 'unknown') {
    result.summary = `${base}, collection unknown: ${result.reason}`;
  } else {
    result.summary = `invalid evidence: ${result.reason}`;
  }
  return result;
}
