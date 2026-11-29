import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, writeFileSync, rmSync, rmdirSync} from 'node:fs';
import {join, resolve} from 'node:path';

const run=(...args)=>spawnSync(process.execPath,['bin/evidencefit.js',...args],{encoding:'utf8'});
test('CLI demo',()=>{const r=run('--input','fixtures/demo.json');assert.equal(r.status,0);assert.equal(JSON.parse(r.stdout).state,'ESTABLISHED');});
test('CLI invalid without echo',()=>{const r=run('--input','fixtures/invalid.json');assert.equal(r.status,2);assert.equal(r.stdout,'');assert.ok(!r.stderr.includes('PRIVATE_SENTINEL'));});
test('CLI rejects a valid JSON payload just above the size limit', () => {
  const dir = mkdtempSync(resolve('fixtures', 'evidencefit-oversize-'));
  try {
    const size = JSON.parse(readFileSync('fixtures/oversize.json', 'utf8')).bytes;
    const demo = readFileSync('fixtures/demo.json', 'utf8');
    const input = resolve(dir, 'demo.json');
    writeFileSync(input, demo.padEnd(size, ' '));
    const response = run('--input', input);
    assert.equal(response.status, 2);
    assert.equal(response.stdout, '');
  } finally {
    const file = join(dir, 'demo.json');
    rmSync(file, {force: true});
    rmdirSync(dir);
  }
});
test('help and version',()=>{assert.equal(run('--help').status,0);assert.equal(run('--version').stdout.trim(),'0.1.0');});
