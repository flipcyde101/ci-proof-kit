import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze } from '../tools/ci-artifact-wiring.mjs';

const wf = (down = {}) => ({
  jobs: [
    { id: 'build', cells: [
      { id: 'linux', uploads: [{ name: 'results' }] },
      { id: 'windows', uploads: [{ name: 'win-only' }] },
    ] },
    { id: 'report', needs: ['build'], cells: [{ id: 'default', downloads: [{ name: 'results', ...down }] }] },
  ],
});

test('accept: linux and windows both publishing results makes unqualified consumer ambiguous', () => {
  const r = analyze(JSON.parse(readFileSync(new URL('../examples/ci-artifact-wiring.json', import.meta.url), 'utf8')));
  assert.equal(r.status, 'ambiguous');
  assert.equal(r.consumers[0].state, 'ambiguous');
  assert.deepEqual(r.consumers[0].producers, ['build/linux', 'build/windows']);
  assert.equal(r.collisions.length, 1);
  assert.ok(r.summary.length > 0);
});

test('qualified consumer resolves to the single producer cell', () => {
  const i = JSON.parse(readFileSync(new URL('../examples/ci-artifact-wiring.json', import.meta.url), 'utf8'));
  i.jobs[1].cells[0].downloads[0].producer = 'build';
  i.jobs[1].cells[0].downloads[0].producerCell = 'windows';
  const r = analyze(i);
  assert.equal(r.consumers[0].state, 'resolved');
  assert.deepEqual(r.consumers[0].producers, ['build/windows']);
  assert.equal(r.status, 'ambiguous'); // duplicate upload name still reported
});

test('unique producer is wired', () => {
  const r = analyze(wf());
  assert.equal(r.status, 'wired');
  assert.deepEqual(r.consumers[0].producers, ['build/linux']);
});

test('missing artifact is broken', () => {
  const i = wf();
  i.jobs[1].cells[0].downloads[0].name = 'nothing';
  const r = analyze(i);
  assert.equal(r.status, 'broken');
  assert.equal(r.consumers[0].state, 'missing');
});

test('producer not upstream is unordered', () => {
  const i = wf();
  i.jobs[1].needs = [];
  const r = analyze(i);
  assert.equal(r.consumers[0].state, 'unordered');
  assert.equal(r.status, 'broken');
});

test('transitive needs count as ordered', () => {
  const i = wf();
  i.jobs.push({ id: 'final', needs: ['report'], cells: [{ id: 'default', downloads: [{ name: 'results' }] }] });
  const r = analyze(i);
  assert.equal(r.consumers[1].state, 'resolved');
});

test('wrong producer job named is missing', () => {
  const r = analyze(wf({ producer: 'report' }));
  assert.equal(r.consumers[0].state, 'missing');
});

test('matrix consumers resolve per cell', () => {
  const i = wf();
  i.jobs[1].cells = [
    { id: 'a', downloads: [{ name: 'results' }] },
    { id: 'b', downloads: [{ name: 'nothing' }] },
  ];
  const r = analyze(i);
  assert.deepEqual(r.consumers.map((c) => c.state), ['resolved', 'missing']);
});

test('no consumers gives unknown', () => {
  const r = analyze({ jobs: [{ id: 'a', cells: [{ id: 'x', uploads: [{ name: 'n' }] }] }] });
  assert.equal(r.status, 'unknown');
});

test('malformed input throws TypeError', () => {
  const bad = [
    null, [], {}, { jobs: [] },
    { jobs: [{ id: '', cells: [{ id: 'a' }] }] },
    { jobs: [{ id: 'a', cells: [] }] },
    { jobs: [{ id: 'a', cells: [{ id: 'x' }, { id: 'x' }] }] },
    { jobs: [{ id: 'a', cells: [{ id: 'x' }] }, { id: 'a', cells: [{ id: 'x' }] }] },
    { jobs: [{ id: 'a', needs: ['ghost'], cells: [{ id: 'x' }] }] },
    { jobs: [{ id: 'a', cells: [{ id: 'x', downloads: [{ name: 'n', producerCell: 'c' }] }] }] },
    { jobs: [{ id: 'a', cells: [{ id: 'x', uploads: [{ name: 'n', producer: 'b' }] }] }] },
    { jobs: [{ id: 'a', cells: [{ id: 'x', uploads: [{}] }] }] },
  ];
  for (const b of bad) assert.throws(() => analyze(b), TypeError);
});
