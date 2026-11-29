// log-page-proof: checks a saved log export for page-chain, window and record-ID completeness.
// Pure analysis of supplied JSON. No I/O, no commands, no network.

const fail = (m) => { throw new TypeError(`log-page-proof: ${m}`); };
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string' && v.length > 0;
const time = (v, where) => {
  if (!isStr(v)) fail(`${where} must be an ISO timestamp string`);
  const t = Date.parse(v);
  if (Number.isNaN(t)) fail(`${where} is not a valid timestamp`);
  return t;
};

export function analyze(input) {
  if (!isObj(input)) fail('input must be an object');
  const { query, firstToken, pages, expectedRecordIds } = input;
  if (!isObj(query)) fail('query must be an object');
  const start = time(query.start, 'query.start');
  const end = time(query.end, 'query.end');
  if (start > end) fail('query.start is after query.end');
  if (!isStr(firstToken)) fail('firstToken must be a non-empty string');
  if (!Array.isArray(pages)) fail('pages must be an array');

  const byToken = new Map();
  for (const [i, p] of pages.entries()) {
    if (!isObj(p)) fail(`pages[${i}] must be an object`);
    if (!isStr(p.token)) fail(`pages[${i}].token must be a non-empty string`);
    if (byToken.has(p.token)) fail(`duplicate page token ${p.token}`);
    if (p.next !== null && p.next !== undefined && !isStr(p.next)) fail(`pages[${i}].next must be a string or null`);
    if (p.terminal !== undefined && typeof p.terminal !== 'boolean') fail(`pages[${i}].terminal must be boolean`);
    if (!Array.isArray(p.records)) fail(`pages[${i}].records must be an array`);
    for (const [j, r] of p.records.entries()) {
      if (!isObj(r)) fail(`pages[${i}].records[${j}] must be an object`);
      if (!isStr(r.id)) fail(`pages[${i}].records[${j}].id must be a non-empty string`);
      time(r.time, `pages[${i}].records[${j}].time`);
    }
    byToken.set(p.token, p);
  }
  let expected = null;
  if (expectedRecordIds !== undefined) {
    if (!Array.isArray(expectedRecordIds) || !expectedRecordIds.every(isStr)) fail('expectedRecordIds must be an array of non-empty strings');
    if (new Set(expectedRecordIds).size !== expectedRecordIds.length) fail('expectedRecordIds contains duplicates');
    expected = new Set(expectedRecordIds);
  }

  const conflicts = [];
  const gaps = [];
  const chain = [];
  const seen = new Set();
  let token = firstToken;
  let terminalInChain = false;
  while (token !== null) {
    if (seen.has(token)) { conflicts.push(`cycle at page ${token}`); break; }
    const page = byToken.get(token);
    if (!page) { gaps.push(`missing page ${token}`); break; }
    seen.add(token);
    chain.push(token);
    const next = page.next ?? null;
    if (next === null) {
      terminalInChain = page.terminal === true;
      if (!terminalInChain) gaps.push(`chain ends at ${token} without terminal marker`);
      break;
    }
    if (page.terminal === true) conflicts.push(`page ${token} is terminal but has next ${next}`);
    token = next;
  }
  const orphans = [...byToken.keys()].filter((t) => !seen.has(t));
  const terminalOutsideChain = orphans.filter((t) => byToken.get(t).terminal === true);

  const found = new Map();
  const outside = [];
  for (const t of chain) {
    for (const r of byToken.get(t).records) {
      const ms = Date.parse(r.time);
      if (ms < start || ms > end) outside.push(r.id);
      if (found.has(r.id)) conflicts.push(`duplicate record ${r.id} on pages ${found.get(r.id)} and ${t}`);
      else found.set(r.id, t);
    }
  }
  if (outside.length) conflicts.push(`records outside query window: ${outside.join(', ')}`);
  let missingIds = [];
  let unexpectedIds = [];
  if (expected) {
    missingIds = [...expected].filter((id) => !found.has(id));
    unexpectedIds = [...found.keys()].filter((id) => !expected.has(id));
    if (unexpectedIds.length) conflicts.push(`unexpected records: ${unexpectedIds.join(', ')}`);
    if (missingIds.length) gaps.push(`missing records: ${missingIds.join(', ')}`);
  }
  if (orphans.length) gaps.push(`pages not reachable from firstToken: ${orphans.join(', ')}`);

  let status;
  if (conflicts.length) status = 'conflict';
  else if (gaps.length) status = 'incomplete';
  else if (!expected) status = 'unknown';
  else status = 'complete';

  const reasons = [...conflicts, ...gaps];
  if (status === 'unknown') reasons.push('no expectedRecordIds supplied; chain is intact but record completeness is unproven');
  const summary = status === 'complete'
    ? `Complete: ${chain.length} pages chained to a terminal page, ${found.size} records match the expected IDs.`
    : `${status[0].toUpperCase()}${status.slice(1)}: ${reasons.join('; ')}.`;
  return {
    status, summary, chain, terminalReached: terminalInChain,
    terminalMarkerOutsideChain: terminalOutsideChain,
    orphanPages: orphans, missingRecordIds: missingIds, unexpectedRecordIds: unexpectedIds,
    recordCount: found.size, reasons,
  };
}
