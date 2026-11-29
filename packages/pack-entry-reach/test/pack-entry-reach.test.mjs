import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze } from '../tools/pack-entry-reach.mjs';

const base = () => ({
  manifest: { exports: { '.': { import: './dist/i.mjs', require: './dist/i.cjs' } } },
  archive: { files: ['package/package.json', 'package/dist/i.mjs', 'package/dist/i.cjs'] },
});

test('acceptance: all targets present passes', () => {
  const r = analyze(base());
  assert.equal(r.status, 'pass');
  assert.equal(r.counts.reachable, 2);
  assert.ok(r.summary.length > 0);
});

test('acceptance: missing require fails while import passes', () => {
  const i = base();
  i.archive.files = ['package/dist/i.mjs'];
  const r = analyze(i);
  assert.equal(r.status, 'fail');
  assert.equal(r.targets.find((t) => t.field.endsWith('.import')).status, 'reachable');
  assert.equal(r.targets.find((t) => t.field.endsWith('.require')).status, 'missing');
});

test('acceptance: bin, main, types resolved', () => {
  const r = analyze({ manifest: { bin: 'bin/x.js', main: './m.js', types: 'm.d.ts' }, archive: { files: ['bin/x.js', 'm.js'] } });
  assert.equal(r.status, 'fail');
  assert.deepEqual(r.targets.map((t) => t.status), ['reachable', 'missing', 'reachable']);
});

test('shipped example: missing require is caught', () => {
  const r = analyze(JSON.parse(readFileSync(new URL('../examples/pack-entry-reach.json', import.meta.url), 'utf8')));
  assert.equal(r.status, 'fail');
  assert.equal(r.counts.missing, 2);
});

test('negative: case-only difference is missing with hint', () => {
  const r = analyze({ manifest: { main: './Index.js' }, archive: { files: ['index.js'] } });
  assert.equal(r.targets[0].status, 'missing');
  assert.match(r.targets[0].reason, /case-different/);
});

test('negative: wildcard is unsupported, yields unknown', () => {
  const r = analyze({ manifest: { exports: { './x/*': './x/*.js' } }, archive: { files: ['x/a.js'] } });
  assert.equal(r.status, 'unknown');
});

test('negative: null export target is excluded', () => {
  const r = analyze({ manifest: { exports: { '.': './a.js', './private': null } }, archive: { files: ['a.js'] } });
  assert.equal(r.status, 'pass');
  assert.equal(r.targets.length, 1);
});

test('negative: invalid targets', () => {
  const files = ['a.js'];
  assert.equal(analyze({ manifest: { main: '../x.js' }, archive: { files } }).status, 'invalid');
  assert.equal(analyze({ manifest: { main: '/abs.js' }, archive: { files } }).status, 'invalid');
  assert.equal(analyze({ manifest: { exports: { '.': 5 } }, archive: { files } }).status, 'invalid');
  assert.equal(analyze({ manifest: { exports: { '.': 'a.js' } }, archive: { files } }).status, 'invalid');
  assert.equal(analyze({ manifest: { exports: { '.': './a.js', import: './a.js' } }, archive: { files } }).status, 'invalid');
});

test('conflicting archive prefixes are invalid', () => {
  const r = analyze({ manifest: { main: 'a.js' }, archive: { files: ['package/a.js', 'b.js'] } });
  assert.equal(r.status, 'invalid');
  assert.ok(r.summary);
});

test('boundary: no entry fields is unknown; empty archive fails', () => {
  assert.equal(analyze({ manifest: {}, archive: { files: [] } }).status, 'unknown');
  assert.equal(analyze({ manifest: { main: 'a.js' }, archive: { files: [] } }).status, 'fail');
});

test('boundary: fallback array and nested conditions', () => {
  const r = analyze({
    manifest: { exports: { '.': { node: { import: './n.mjs', require: './n.cjs' }, default: ['./d.js'] } } },
    archive: { files: ['n.mjs', 'n.cjs', 'd.js'] },
  });
  assert.equal(r.status, 'pass');
  assert.equal(r.counts.reachable, 3);
});

test('directory entry does not satisfy a literal file target', () => {
  const r = analyze({ manifest: { main: 'dist' }, archive: { files: ['package/dist/', 'package/package.json'] } });
  assert.equal(r.status, 'fail');
  assert.equal(r.targets[0].status, 'missing');
  assert.match(r.targets[0].reason, /directory/);
});

test('implied directory (files beneath) is not a file target either', () => {
  const r = analyze({ manifest: { main: './dist' }, archive: { files: ['package/dist/index.js', 'package/package.json'] } });
  assert.equal(r.status, 'fail');
  assert.match(r.targets[0].reason, /directory/);
});

test('target with trailing slash is invalid even if a file exists', () => {
  const r = analyze({ manifest: { main: 'dist/' }, archive: { files: ['dist'] } });
  assert.equal(r.status, 'invalid');
});

test('regular file still reachable beside directory entries; unprefixed dirs work', () => {
  const a = analyze({ manifest: { main: 'dist/i.js' }, archive: { files: ['package/', 'package/dist/', 'package/dist/i.js'] } });
  assert.equal(a.status, 'pass');
  const b = analyze({ manifest: { main: 'dist/i.js' }, archive: { files: ['dist/', 'dist/i.js'] } });
  assert.equal(b.status, 'pass');
});

test('contradictory file and directory evidence is invalid', () => {
  assert.equal(analyze({ manifest: { main: 'dist' }, archive: { files: ['dist', 'dist/'] } }).status, 'invalid');
  assert.equal(analyze({ manifest: { main: 'dist' }, archive: { files: ['dist', 'dist/i.js'] } }).status, 'invalid');
  assert.equal(analyze({ manifest: { main: 'a.js' }, archive: { files: ['package/dist/', 'a.js'] } }).status, 'invalid');
});

test('malformed input throws TypeError', () => {
  const bads = [null, [], 'x', {}, { manifest: {} }, { manifest: [], archive: { files: [] } }, { manifest: {}, archive: { files: 'a' } }, { manifest: {}, archive: { files: [1] } }];
  for (const bad of bads) assert.throws(() => analyze(bad), TypeError);
});
