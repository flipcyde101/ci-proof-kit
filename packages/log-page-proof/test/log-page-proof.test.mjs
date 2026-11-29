import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze } from '../tools/log-page-proof.mjs';

const rec = (id, t = '2026-01-01T00:10:00Z') => ({ id, time: t });
const base = () => ({
  query: { start: '2026-01-01T00:00:00Z', end: '2026-01-01T01:00:00Z' },
  firstToken: 'p1',
  expectedRecordIds: ['r1', 'r2', 'r3'],
  pages: [
    { token: 'p1', next: 'p2', records: [rec('r1')] },
    { token: 'p2', next: 'p3', records: [rec('r2')] },
    { token: 'p3', next: null, terminal: true, records: [rec('r3')] },
  ],
});

test('accept: full chain with terminal is complete', () => {
  const r = analyze(base());
  assert.equal(r.status, 'complete');
  assert.deepEqual(r.chain, ['p1', 'p2', 'p3']);
  assert.ok(r.summary.length > 0);
});

test('accept: missing middle page stays incomplete despite terminal marker', () => {
  const i = base();
  i.pages.splice(1, 1);
  const r = analyze(i);
  assert.equal(r.status, 'incomplete');
  assert.equal(r.terminalReached, false);
  assert.deepEqual(r.terminalMarkerOutsideChain, ['p3']);
  assert.deepEqual(r.missingRecordIds, ['r2', 'r3']);
});

test('shipped example is incomplete', () => {
  const r = analyze(JSON.parse(readFileSync(new URL('../examples/log-page-proof.json', import.meta.url), 'utf8')));
  assert.equal(r.status, 'incomplete');
});

test('chain without terminal marker is incomplete', () => {
  const i = base();
  i.pages[2].terminal = false;
  assert.equal(analyze(i).status, 'incomplete');
});

test('no expected IDs gives unknown', () => {
  const i = base();
  delete i.expectedRecordIds;
  assert.equal(analyze(i).status, 'unknown');
});

test('missing expected record is incomplete', () => {
  const i = base();
  i.expectedRecordIds.push('r9');
  const r = analyze(i);
  assert.equal(r.status, 'incomplete');
  assert.deepEqual(r.missingRecordIds, ['r9']);
});

test('conflict: duplicate record id', () => {
  const i = base();
  i.pages[1].records.push(rec('r1'));
  assert.equal(analyze(i).status, 'conflict');
});

test('conflict: record outside window', () => {
  const i = base();
  i.pages[0].records[0].time = '2026-02-01T00:00:00Z';
  assert.equal(analyze(i).status, 'conflict');
});

test('conflict: unexpected record', () => {
  const i = base();
  i.pages[0].records.push(rec('rX'));
  const r = analyze(i);
  assert.equal(r.status, 'conflict');
  assert.deepEqual(r.unexpectedRecordIds, ['rX']);
});

test('conflict: cycle', () => {
  const i = base();
  i.pages[2].next = 'p1';
  assert.equal(analyze(i).status, 'conflict');
});

test('conflict: terminal page with next token', () => {
  const i = base();
  i.pages[1].terminal = true;
  assert.equal(analyze(i).status, 'conflict');
});

test('orphan page makes export incomplete', () => {
  const i = base();
  i.pages.push({ token: 'p9', next: null, records: [] });
  const r = analyze(i);
  assert.equal(r.status, 'incomplete');
  assert.deepEqual(r.orphanPages, ['p9']);
});

test('window boundaries are inclusive', () => {
  const i = base();
  i.pages[0].records[0].time = '2026-01-01T00:00:00Z';
  i.pages[2].records[0].time = '2026-01-01T01:00:00Z';
  assert.equal(analyze(i).status, 'complete');
});

test('malformed input throws TypeError', () => {
  const bad = [
    null, [], {},
    { ...base(), query: { start: 'nope', end: '2026-01-01T01:00:00Z' } },
    { ...base(), query: { start: '2026-01-02T00:00:00Z', end: '2026-01-01T00:00:00Z' } },
    { ...base(), firstToken: '' },
    { ...base(), pages: 'x' },
    { ...base(), expectedRecordIds: ['a', 'a'] },
    { ...base(), expectedRecordIds: [1] },
  ];
  for (const b of bad) assert.throws(() => analyze(b), TypeError);
  const dup = base();
  dup.pages[1].token = 'p1';
  assert.throws(() => analyze(dup), TypeError);
  const noRecs = base();
  delete noRecs.pages[0].records;
  assert.throws(() => analyze(noRecs), TypeError);
  const badTime = base();
  badTime.pages[0].records[0].time = 'x';
  assert.throws(() => analyze(badTime), TypeError);
});
