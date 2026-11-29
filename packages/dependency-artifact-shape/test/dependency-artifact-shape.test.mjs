import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze } from '../tools/dependency-artifact-shape.mjs';

const f = (r, name) => r.fields.find((x) => x.field === name);

test('acceptance: string bin equals mapping', () => {
  const r = analyze({ raw: { name: 'tool', bin: './cli.js' }, normalized: { name: 'tool', bin: { tool: 'cli.js' } }, fields: ['bin'] });
  assert.equal(r.status, 'pass');
  assert.equal(f(r, 'bin').state, 'match');
  assert.ok(r.summary.length);
});

test('acceptance: scoped name derives command', () => {
  const r = analyze({ raw: { name: '@s/tool', bin: 'cli.js' }, normalized: { bin: { tool: 'cli.js' } }, fields: ['bin'] });
  assert.equal(r.status, 'pass');
});

test('acceptance: changed executable path fails', () => {
  const r = analyze({ raw: { name: 'tool', bin: 'cli.js' }, normalized: { name: 'tool', bin: { tool: 'other.js' } }, fields: ['bin'] });
  assert.equal(r.status, 'fail');
  assert.equal(f(r, 'bin').state, 'mismatch');
});

test('shipped example passes', () => {
  const r = analyze(JSON.parse(readFileSync(new URL('../examples/dependency-artifact-shape.json', import.meta.url), 'utf8')));
  assert.equal(r.status, 'pass');
});

test('negative: renamed command in mapping fails', () => {
  const r = analyze({ raw: { name: 'tool', bin: 'cli.js' }, normalized: { name: 'tool', bin: { other: 'cli.js' } }, fields: ['bin'] });
  assert.equal(r.status, 'fail');
});

test('negative: one-sided field and version drift fail', () => {
  const r = analyze({ raw: { name: 'a', version: '1.0.0', main: 'i.js' }, normalized: { name: 'a', version: '1.0.1' } });
  assert.equal(r.status, 'fail');
  assert.equal(f(r, 'version').state, 'mismatch');
  assert.equal(f(r, 'main').state, 'missing-in-normalized');
});

test('negative: string bin without name is unknown', () => {
  const r = analyze({ raw: { bin: 'cli.js' }, normalized: { bin: { x: 'cli.js' } }, fields: ['bin'] });
  assert.equal(r.status, 'unknown');
});

test('conflict: disagreeing names make string bin unknown', () => {
  const r = analyze({ raw: { name: 'a', bin: 'c.js' }, normalized: { name: 'b', bin: { a: 'c.js' } }, fields: ['bin'] });
  assert.equal(r.status, 'unknown');
});

test('boundary: both empty is unknown; invalid values are invalid', () => {
  assert.equal(analyze({ raw: {}, normalized: {} }).status, 'unknown');
  assert.equal(analyze({ raw: { name: 'a', bin: '../x.js' }, normalized: { bin: { a: 'x.js' } }, fields: ['bin'] }).status, 'invalid');
  assert.equal(analyze({ raw: { dependencies: { a: 1 } }, normalized: {}, fields: ['dependencies'] }).status, 'invalid');
});

test('dependencies compare ignoring key order', () => {
  const r = analyze({ raw: { dependencies: { a: '1', b: '2' } }, normalized: { dependencies: { b: '2', a: '1' } }, fields: ['dependencies'] });
  assert.equal(r.status, 'pass');
});

test('malformed input throws TypeError', () => {
  const bads = [null, [], {}, { raw: {} }, { raw: [], normalized: {} }, { raw: {}, normalized: {}, fields: [] }, { raw: {}, normalized: {}, fields: ['scripts'] }, { raw: {}, normalized: {}, fields: ['bin', 'bin'] }];
  for (const bad of bads) assert.throws(() => analyze(bad), TypeError);
});
