import assert from 'node:assert/strict';
import test from 'node:test';
import { analyze } from '../tools/readme-rehearsal.mjs';
import { InputError } from '../src/common.mjs';

const MARKDOWN = [
  '# Paths',
  '',
  '```powershell',
  '$rel = [System.IO.Path]::GetRelativePath($base, $target)',
  '```',
].join('\n');

const CONTRACT = {
  type: 'System.IO.Path',
  member: 'GetRelativePath',
  requiredEdition: 'Core',
  minVersion: '7.0',
  nativePrerequisite: '.NET Core 2.0 or later runtime',
  prerequisiteObserved: true,
};

test('PS 5.1 recorded edition blocks the literal GetRelativePath example and names the minimum', () => {
  const result = analyze({
    markdown: MARKDOWN,
    powershell: { edition: 'Desktop', version: '5.1.26100.1', recorded: true },
    typeContracts: [CONTRACT],
  });
  const compat = result.powershellCompat;
  assert.equal(compat.executed, false);
  assert.equal(compat.status, 'blocked');
  assert.equal(compat.consequentialExecutionAllowed, false);
  assert.equal(compat.findings.length, 1);
  assert.equal(compat.findings[0].verdict, 'incompatible');
  assert.deepEqual(compat.findings[0].minimum, { edition: 'Core', version: '7.0' });
  assert.equal(compat.findings[0].nativePrerequisite, '.NET Core 2.0 or later runtime');
  assert.equal(compat.findings[0].line, 4);
  assert.equal(result.executed, false);
});

test('PS 7 control with observed prerequisite is ready; abbreviated type spelling is also detected', () => {
  const result = analyze({
    markdown: MARKDOWN.replace('System.IO.Path', 'IO.Path'),
    powershell: { edition: 'Core', version: '7.4.2', recorded: true },
    typeContracts: [CONTRACT],
  });
  assert.equal(result.powershellCompat.status, 'ready');
  assert.equal(result.powershellCompat.consequentialExecutionAllowed, true);
  assert.equal(result.powershellCompat.findings[0].verdict, 'compatible');
});

test('PS 7 with unobserved prerequisite stays unknown and does not allow execution', () => {
  const result = analyze({
    markdown: MARKDOWN,
    powershell: { edition: 'Core', version: '7.4.2', recorded: true },
    typeContracts: [{ ...CONTRACT, prerequisiteObserved: false }],
  });
  assert.equal(result.powershellCompat.status, 'unknown');
  assert.equal(result.powershellCompat.consequentialExecutionAllowed, false);
  assert.equal(result.powershellCompat.findings[0].reason, 'native-prerequisite-unobserved');
});

test('unrecorded environment is unknown, not compatible', () => {
  const result = analyze({
    markdown: MARKDOWN,
    powershell: { edition: 'Core', version: '7.4.2' },
    typeContracts: [CONTRACT],
  });
  assert.equal(result.powershellCompat.findings[0].reason, 'environment-not-recorded');
  assert.equal(result.powershellCompat.consequentialExecutionAllowed, false);
});

test('non-powershell blocks and absent contracts are not flagged; legacy output is unchanged without the new inputs', () => {
  const sh = analyze({
    markdown: '```bash\n[System.IO.Path]::GetRelativePath(a, b)\n```',
    powershell: { edition: 'Desktop', version: '5.1', recorded: true },
    typeContracts: [CONTRACT],
  });
  assert.equal(sh.powershellCompat.status, 'no-match');
  const legacy = analyze({ markdown: MARKDOWN });
  assert.equal('powershellCompat' in legacy, false);
});

test('regression: ps1, psm1, ps, posh, dotted and language- fence variants are recognized and blocked on PS 5.1', () => {
  for (const info of ['ps1', 'PS1', 'psm1', 'ps', 'posh', '{.powershell}', '{.ps1 title="x"}', 'language-powershell', 'ps1 title=paths']) {
    const result = analyze({
      markdown: '```' + info + '\n[System.IO.Path]::GetRelativePath($a, $b)\n```',
      powershell: { edition: 'Desktop', version: '5.1', recorded: true },
      typeContracts: [CONTRACT],
    });
    assert.equal(result.powershellCompat.status, 'blocked', info);
    assert.equal(result.powershellCompat.consequentialExecutionAllowed, false, info);
  }
  const tilde = analyze({
    markdown: '~~~ps1\n[IO.Path]::GetRelativePath($a, $b)\n~~~',
    powershell: { edition: 'Desktop', version: '5.1', recorded: true },
    typeContracts: [CONTRACT],
  });
  assert.equal(tilde.powershellCompat.status, 'blocked');
  assert.equal(tilde.counts.skippedArbitrary, 0);
});

test('invalid edition or version is rejected', () => {
  assert.throws(() => analyze({ markdown: MARKDOWN, powershell: { edition: 'Nope', version: '5.1', recorded: true } }), InputError);
  assert.throws(() => analyze({ markdown: MARKDOWN, powershell: { edition: 'Core', version: 'seven', recorded: true } }), InputError);
});
