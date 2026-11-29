export class InputError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InputError';
  }
}
export function requireRecord(value, name = 'input') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new InputError(name + ' must be an object.');
  return value;
}
export function requireArray(value, name, max = 2048) {
  if (!Array.isArray(value) || value.length > max) throw new InputError(name + ' must be an array within its size limit.');
  return value;
}
export function requireText(value, name, max = 1_048_576) {
  if (typeof value !== 'string' || value.length > max) throw new InputError(name + ' must be text within its size limit.');
  return value;
}
export function requireSha256(value, name) {
  const text = requireText(value, name, 128).trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(text)) throw new InputError(name + ' must be a 64-character hex SHA-256 digest.');
  return text;
}
// Deterministic, read-only lineage lookup. Only explicit links count; nothing is inferred.
// correction: { sourceSha256, links: [{ id, sourceSha256 | null }] }. knownIds: ids present in the caller's input.
export function evaluateCorrection(raw, knownIds) {
  const record = requireRecord(raw, 'correction');
  const sourceSha256 = requireSha256(record.sourceSha256, 'correction.sourceSha256');
  const links = new Map();
  requireArray(record.links, 'correction.links', 10_000).forEach((item, index) => {
    const link = requireRecord(item, `correction.links[${index}]`);
    const id = requireText(link.id, `correction.links[${index}].id`, 256).trim();
    if (!id) throw new InputError(`correction.links[${index}].id must be non-empty text.`);
    if (links.has(id)) throw new InputError(`Duplicate correction link id: ${id}.`);
    const hasSource = link.sourceSha256 !== null && link.sourceSha256 !== undefined;
    links.set(id, hasSource ? requireSha256(link.sourceSha256, `correction.links[${index}].sourceSha256`) : null);
  });
  const known = [...new Set(knownIds)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const affectedIds = [];
  const eligibleIds = [];
  const unknownLineageIds = [];
  for (const id of known) {
    const linked = links.get(id);
    if (linked === undefined || linked === null) unknownLineageIds.push(id);
    else if (linked === sourceSha256) affectedIds.push(id);
    else eligibleIds.push(id);
  }
  const knownSet = new Set(known);
  const unresolvedLinkIds = [...links.keys()].filter(id => !knownSet.has(id)).sort();
  return { sourceSha256, affectedIds, eligibleIds, unknownLineageIds, unresolvedLinkIds, mutated: false };
}
export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
}
