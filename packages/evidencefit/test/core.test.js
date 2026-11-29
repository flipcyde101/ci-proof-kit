import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateEvidence} from '../src/core.js';
const r=(id,environment='worker',runId='a',status='PASS',revision='head')=>({id,environment,runId,status,revision,scenario:'ready'});
const input=(receipts,sameRun=false)=>({schemaVersion:1,receipts,claims:[{id:'claim',revision:'head',sameRun,requirements:[{environment:'worker',scenario:'ready'},{environment:'model',scenario:'ready'}]}]});
test('joint passes establish',()=>assert.equal(evaluateEvidence(input([r('a'),r('b','model')])).state,'ESTABLISHED'));
test('same run required',()=>assert.equal(evaluateEvidence(input([r('a'),r('b','model','b')],true)).state,'INSUFFICIENT'));
test('same run coverage',()=>assert.equal(evaluateEvidence(input([r('a'),r('b','model')],true)).state,'ESTABLISHED'));
for(const status of ['FAIL','UNKNOWN','SKIPPED']) test(status,()=>assert.equal(evaluateEvidence(input([r('a','worker','a',status)])).state,'INSUFFICIENT'));
test('older revision insufficient',()=>assert.equal(evaluateEvidence(input([r('a','worker','a','PASS','old')])).state,'INSUFFICIENT'));
test('wrong environment insufficient',()=>assert.equal(evaluateEvidence(input([r('a','Chromium')])).state,'INSUFFICIENT'));
test('conflicting receipts',()=>assert.equal(evaluateEvidence(input([r('a'),r('b','worker','a','FAIL')])).state,'CONFLICT'));
test('duplicate invalid',()=>assert.throws(()=>evaluateEvidence(input([r('a'),r('a')]))));
test('empty requirements invalid',()=>{const x=input([]);x.claims[0].requirements=[];assert.throws(()=>evaluateEvidence(x));});
for (const sameRun of [true, false]) {
 test(`relevant failure in another run prevents establishment (${sameRun})`,()=>{
  const result=evaluateEvidence(input([r('fail','worker','run1','FAIL'),r('pass','worker','run2'),r('model','model','run2')],sameRun));
  assert.equal(result.state,'INSUFFICIENT');
  assert.equal(result.claims[0].state,'INSUFFICIENT');
  assert.deepEqual(result.claims[0].evidenceIds,['fail','model','pass']);
 });
 test(`same-run contradiction retains conflict (${sameRun})`,()=>{
  const result=evaluateEvidence(input([r('fail','worker','run2','FAIL'),r('pass','worker','run2'),r('model','model','run2')],sameRun));
  assert.equal(result.state,'CONFLICT');
  assert.deepEqual(result.claims[0].evidenceIds,['fail','model','pass']);
 });
}
