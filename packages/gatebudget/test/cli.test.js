import {test} from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync,unlinkSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const run=(...args)=>spawnSync(process.execPath,['bin/gatebudget.js',...args],{encoding:'utf8'});
test('fixture CLI',()=>{const r=run('--input','fixtures/demo.json');assert.equal(r.status,0);assert.equal(JSON.parse(r.stdout).state,'BLOCKED');assert.ok(r.stdout.endsWith('\n'));});
test('malformed static diagnostic',()=>{const r=run('--input','test/core.test.js');assert.equal(r.status,2);assert.equal(r.stdout,'');assert.equal(r.stderr,'Invalid input\n');});
test('oversize input',()=>{const path='fixtures/oversize.json';writeFileSync(path,' '.repeat(1048577));try{const r=run('--input',path);assert.equal(r.status,2);assert.equal(r.stderr,'Invalid input\n');}finally{unlinkSync(path);}});
test('help version usage',()=>{assert.equal(run('--help').status,0);assert.equal(run('--version').stdout,'0.1.0\n');assert.equal(run('--bad').status,2);});
