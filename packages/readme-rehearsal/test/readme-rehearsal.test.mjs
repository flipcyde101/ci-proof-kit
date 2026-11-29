import { mkdirSync, mkdtempSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, rehearseAllowlist } from '../tools/readme-rehearsal.mjs';
import { InputError } from '../src/common.mjs';

const SAMPLE_MD = [
  '# CLI Guide',
  '',
  '```sh rehearsal id=node-ver',
  'node --version',
  '```',
  '',
  '<!-- rehearsal: check-help -->',
  '```powershell',
  'node cli.mjs --help',
  '```',
  '',
  '```bash rehearsal id=missing-run',
  'node cli.mjs --list',
  '```',
  '',
  '```bash',
  'rm -rf /tmp/arbitrary-unopted',
  '```',
].join('\n');

test('wrong stdout and unmatched command point to source line while missing receipt is unrun', () => {
  const result = analyze({
    markdown: SAMPLE_MD,
    observations: [
      { id: 'node-ver', command: 'node --version', exit: 0, output: 'v22.0.0\n' },
      { id: 'check-help', command: 'node cli.mjs --wrong-flag', exit: 0, output: 'Usage: node cli.mjs' },
    ],
    expected: [
      { id: 'node-ver', contains: 'v24.' },
    ],
  });

  assert.equal(result.executed, false);
  assert.equal(result.status, 'failed');
  assert.deepEqual(result.counts, {
    optedIn: 3,
    passed: 0,
    failed: 2,
    unrun: 1,
    skippedArbitrary: 1,
  });

  assert.equal(result.examples[0].status, 'failed');
  assert.equal(result.examples[0].reason, 'output-mismatch');
  assert.equal(result.examples[0].line, 4);

  assert.equal(result.examples[1].status, 'failed');
  assert.equal(result.examples[1].reason, 'command-mismatch');
  assert.equal(result.examples[1].line, 9);

  assert.equal(result.examples[2].status, 'unrun');
  assert.equal(result.examples[2].line, 13);

  assert.equal(result.skippedBlocks.length, 1);
  assert.equal(result.skippedBlocks[0].executed, false);
  assert.equal(result.skippedBlocks[0].line, 17);
});

test('allowlist runner executes only harmless Node version/help checks in scratch and never runs arbitrary blocks', () => {
  const runtime = fileURLToPath(new URL('../runtime/', import.meta.url));
  mkdirSync(runtime, { recursive: true });
  const scratchRoot = mkdtempSync(join(runtime, 'rehearsal-test-'));
  try {
    const md = [
      '```sh rehearsal id=node-ver',
      'node --version',
      '```',
      '',
      '```sh rehearsal id=node-help',
      'node -h',
      '```',
      '',
      '```sh rehearsal id=blocked-inline',
      'node -e "throw new Error(\'must not run\')"',
      '```',
      '',
      '```bash',
      'echo arbitrary-unopted-must-not-run',
      '```',
    ].join('\n');

    const run = rehearseAllowlist({ markdown: md, scratchRoot });
    assert.equal(run.observations.length, 2);
    assert.equal(run.observations[0].id, 'node-ver');
    assert.equal(run.observations[0].exit, 0);
    assert.match(run.observations[0].output, /^v\d+\./);
    assert.equal(run.observations[1].id, 'node-help');
    assert.equal(run.observations[1].exit, 0);

    assert.equal(run.skipped.length, 2);
    assert.equal(run.skipped[0].reason, 'not-allowlisted');
    assert.equal(run.skipped[0].executed, false);
    assert.equal(run.skipped[1].reason, 'not-opted-in');
    assert.equal(run.skipped[1].executed, false);

    const verified = analyze({
      markdown: md,
      observations: run.observations,
      expected: [
        { id: 'node-ver', contains: 'v' },
        { id: 'node-help', contains: 'Usage:' },
      ],
    });
    assert.equal(verified.counts.passed, 2);
    assert.equal(verified.counts.unrun, 1);
    assert.equal(verified.counts.skippedArbitrary, 1);
    assert.equal(verified.status, 'unrun');
  } finally {
    rmdirSync(scratchRoot);
  }
});

test('malformed readme-rehearsal inputs throw InputError', () => {
  assert.throws(() => analyze(null), InputError);
  assert.throws(() => analyze({ markdown: '', observations: [{ id: 'a', command: 'x', exit: '0', output: '' }], expected: [] }), InputError);
  assert.throws(() => analyze({
    markdown: '',
    observations: [
      { id: 'dup', command: 'node -v', exit: 0, output: 'v24.0.0' },
      { id: 'dup', command: 'node -h', exit: 0, output: 'Usage' },
    ],
    expected: [],
  }), InputError);
});

test('command receipts preserve quoted argument whitespace', () => {
  const markdown = ["```sh rehearsal id=print", "printf '%s' 'a  b'", "```"].join('\n');
  const result = analyze({markdown, observations:[{id:'print',command:"printf '%s' 'a b'",exit:0,output:'a b'}]});
  assert.equal(result.examples[0].reason,'command-mismatch');
});
