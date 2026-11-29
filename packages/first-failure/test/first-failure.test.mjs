import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../tools/first-failure.mjs';
import { InputError } from '../src/common.mjs';

test('test error before cleanup is reported first with source lines and attribution', () => {
  const log = [
    'Running test suite...',
    'ok 1 - error on invalid input is handled cleanly',
    'not ok 2 - auth rejects expired token',
    '  ---',
    '  AssertionError [ERR_ASSERTION]: Expected 401, got 200',
    '    at verifyToken (test/auth.test.mjs:18:7)',
    '  ...',
    'Running cleanup...',
    'Error: cleanup failed: EBUSY resource busy on tmp/run',
    'Process exited with code 1',
  ].join('\n');

  const result = analyze({ format: 'log', text: log, maxExcerptLines: 8 });
  assert.equal(result.status, 'failed');
  assert.equal(result.verdict, 'failed');
  assert.equal(result.failure.phase, 'test');
  assert.deepEqual(result.failure.sourceLines, { start: 3, end: 7 });
  assert.equal(result.failure.attribution.testCase, 'auth rejects expired token');
  assert.equal(result.failure.attribution.file, 'test/auth.test.mjs');
  assert.equal(result.failure.attribution.line, 18);
  assert.equal(result.failure.attribution.column, 7);
  assert.ok(!result.failure.excerpt.some(line => line.includes('cleanup failed')));
});

test('success-only logs distinguish green evidence from unresolved evidence', () => {
  const greenLog = [
    'ok 1 - parses valid config',
    'ok 2 - handles missing field',
    '# tests 2',
    '# pass 2',
    '# fail 0',
  ].join('\n');
  const greenResult = analyze({ format: 'log', text: greenLog });
  assert.equal(greenResult.status, 'green');
  assert.equal(greenResult.verdict, 'green');
  assert.equal(greenResult.failure, null);

  const unresolvedLog = [
    'Starting local environment check...',
    'Loaded configuration file.',
    'Step finished.',
  ].join('\n');
  const unresolvedResult = analyze({ format: 'log', text: unresolvedLog });
  assert.equal(unresolvedResult.status, 'unknown');
  assert.equal(unresolvedResult.verdict, 'unresolved');
  assert.equal(unresolvedResult.failure, null);
});

test('bounded JUnit XML reports earliest failure and rejects unsafe XML declarations', () => {
  const junit = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<testsuite name="api" tests="2" failures="1" errors="0">',
    '  <testcase classname="api.health" name="responds 200" time="0.01"/>',
    '  <testcase classname="api.auth" name="rejects expired token" time="0.02">',
    '    <failure type="AssertionError" message="Expected 401, got 200">at verifyToken (src/auth.mjs:42:9)</failure>',
    '  </testcase>',
    '</testsuite>',
  ].join('\n');

  const result = analyze({ format: 'junit', text: junit });
  assert.equal(result.status, 'failed');
  assert.equal(result.failure.kind, 'failure');
  assert.equal(result.failure.attribution.suite, 'api');
  assert.equal(result.failure.attribution.testCase, 'rejects expired token');
  assert.equal(result.failure.attribution.file, 'src/auth.mjs');
  assert.equal(result.failure.attribution.line, 42);
  assert.deepEqual(result.failure.sourceLines, { start: 4, end: 6 });

  const unsafeDoctype = '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe "bad">]><testsuite tests="1"><testcase name="a"/></testsuite>';
  assert.throws(() => analyze({ format: 'junit', text: unsafeDoctype }), InputError);

  const unsafePi = '<?xml version="1.0"?><?xml-stylesheet type="text/xsl" href="evil.xsl"?><testsuite tests="1"><testcase name="a"/></testsuite>';
  assert.throws(() => analyze({ format: 'junit', text: unsafePi }), InputError);
});

test('invalid inputs throw InputError', () => {
  assert.throws(() => analyze(null), InputError);
  assert.throws(() => analyze({ format: 'tap', text: 'ok 1' }), InputError);
  assert.throws(() => analyze({ format: 'log', text: 'ok 1', maxExcerptLines: 0 }), InputError);
});

test('an explicit failure count overrides passing suite markers', () => {
  const result = analyze({format:'log',text:'PASS suite-a.test.js\n# tests 2\n# pass 1\n# fail 1'});
  assert.equal(result.status,'failed');
  assert.deepEqual(result.failure.sourceLines,{start:4,end:4});
});
