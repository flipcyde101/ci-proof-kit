import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {evaluateEvidence} from '../src/core.js';
const H='1'.repeat(40),T='2'.repeat(40),X='4'.repeat(40);
const load=()=>JSON.parse(readFileSync(new URL('../fixtures/ci.json',import.meta.url),'utf8'));
const claim=(x,reqs,over={})=>{x.claims=[{id:'c',revision:H,sameRun:false,ci:{prUrl:'https://github.com/synthetic/repo/pull/7',tree:T,...over},requirements:reqs}];return x;};
const ga=fp=>({environment:'github-actions',scenario:fp});
const cb=fp=>({environment:'cloud-build',scenario:fp});
const unit=[ga('fp-unit')];
const A=(x,id)=>x.prpulse.evidence.find(e=>e.id===id);
const row=(res,id)=>res.claims[0].ci.rows.find(r=>r.id===id);
test('overlapping actions and cloud build scopes establish separately',()=>{
 const r=evaluateEvidence(load());
 assert.equal(r.state,'ESTABLISHED');
 assert.deepEqual(r.claims[0].evidenceIds,['cloud-build:cb1','github-actions:a1']);
 assert.equal(row(r,'github-actions:a1').counts.tests,27);
 assert.equal(row(r,'cloud-build:cb1').requestId,'req1');
});
test('cloud build wrapper and plain array are both accepted',()=>{
 const x=load();x.cloudBuild={schemaVersion:1,results:x.cloudBuild};
 assert.equal(evaluateEvidence(x).state,'ESTABLISHED');
});
test('selected-only pass is a distinct scenario and never satisfies the full scope',()=>{
 const x=load();x.prpulse.evidence=[A(x,'a5')];
 const r=evaluateEvidence(claim(x,unit));
 assert.equal(r.state,'INSUFFICIENT');
 assert.equal(row(r,'github-actions:a5').scenario,'fp-unit:selected');
 const y=load();y.prpulse.evidence=[A(y,'a5')];
 assert.equal(evaluateEvidence(claim(y,[ga('fp-unit:selected')])).state,'ESTABLISHED');
});
test('merge revision stays associated even with a valid parent witness',()=>{
 const r=evaluateEvidence(claim(load(),[ga('fp-merge')]));
 assert.equal(r.state,'INSUFFICIENT');
 const a=row(r,'github-actions:a2');
 assert.equal(a.use,'ASSOCIATED');assert.equal(a.status,'PASS');assert.equal(a.mergeWitness.valid,true);
 assert.deepEqual(r.claims[0].evidenceIds,[]);
});
test('exact head without a matching tree witness is only associated',()=>{
 const x=load();x.treeWitnesses=x.treeWitnesses.filter(w=>w.id!=='a1');
 const r=evaluateEvidence(claim(x,unit));
 assert.equal(row(r,'github-actions:a1').use,'ASSOCIATED');
 assert.equal(r.state,'INSUFFICIENT');
});
test('wrong, unrelated, duplicate or conflicting witnesses are not accepted',()=>{
 const base=(id,commit,tree)=>({id,commit,tree});
 const cases=[[base('a1',H,X)],[base('zz',H,T)],[base('a1','5'.repeat(40),T)],
  [base('a1',H,T),base('a1',H,T)],[base('a1',H,T),base('other',H,X)]];
 for(const w of cases){
  const x=load();x.treeWitnesses=w;
  assert.equal(row(evaluateEvidence(claim(x,unit)),'github-actions:a1').use,'ASSOCIATED');
 }
});
test('claim tree mismatch demotes both actions and cloud build',()=>{
 const r=evaluateEvidence(claim(load(),unit,{tree:X}));
 assert.equal(row(r,'cloud-build:cb1').use,'ASSOCIATED');
 assert.equal(row(r,'github-actions:a1').use,'ASSOCIATED');
});
test('equal head on a different PR never establishes',()=>{
 const other='https://github.com/synthetic/repo/pull/8';
 let r=evaluateEvidence(claim(load(),unit,{prUrl:other}));
 assert.equal(r.state,'INSUFFICIENT');assert.equal(row(r,'github-actions:a1').use,'ASSOCIATED');assert.equal(row(r,'cloud-build:cb1').use,'ASSOCIATED');
 const x=load();x.prpulse.evidence.forEach(e=>{e.number=8;e.prUrl=other;});x.cloudBuild[0].number=8;
 r=evaluateEvidence(claim(x,[ga('fp-unit'),cb('fp-unit')]));
 assert.equal(r.state,'INSUFFICIENT');
 const y=load();y.cloudBuild[0].repo='synthetic/other';
 assert.equal(row(evaluateEvidence(claim(y,unit)),'cloud-build:cb1').use,'ASSOCIATED');
});
test('outer Actions metadata must match exactly and be current',()=>{
 const muts=[x=>{x.prpulse.pr.currentHead='5'.repeat(40);},x=>{x.prpulse.pr.evidenceHead=X;},x=>{x.prpulse.pr.currentness='STALE';},
  x=>{x.prpulse.pr.url='https://github.com/synthetic/repo/pull/8';},x=>{x.prpulse.pr.number=8;},x=>{x.prpulse.pr.repo='synthetic/other';},x=>{x.prpulse.exactHeadTested=false;}];
 for(const m of muts){const x=load();m(x);const r=evaluateEvidence(claim(x,unit));assert.equal(row(r,'github-actions:a1').use,'ASSOCIATED');assert.equal(r.state,'INSUFFICIENT');}
});
test('row level PR identity and commits must match',()=>{
 for(const m of [e=>{e.prUrl='https://github.com/synthetic/repo/pull/9';},e=>{e.number=9;},e=>{e.testedCommit=X;},e=>{e.headCommit=X;},e=>{e.commit=X;},e=>{e.exactHeadTested=false;},e=>{e.relation='MERGE_OF_HEAD';}]){
  const x=load();m(A(x,'a1'));
  assert.equal(row(evaluateEvidence(claim(x,unit)),'github-actions:a1').use,'ASSOCIATED');
 }
});
test('setup failure is association with unknown native result and no evidence',()=>{
 const r=evaluateEvidence(claim(load(),[ga('fp-lint')]));
 assert.equal(r.state,'INSUFFICIENT');
 const a=row(r,'github-actions:a3');
 assert.equal(a.use,'ASSOCIATED');assert.equal(a.status,'UNKNOWN');assert.equal(a.reason,'setup-failure');assert.equal(a.failureStage,'setup');
 assert.deepEqual(r.claims[0].evidenceIds,[]);
});
test('source failure is association with unknown native result',()=>{
 const x=load();const a=A(x,'a3');a.failureStage='source';a.stages.source='failure';a.stages.setup='skipped';
 const b=row(evaluateEvidence(claim(x,[ga('fp-lint')])),'github-actions:a3');
 assert.equal(b.reason,'source-failure');assert.equal(b.status,'UNKNOWN');assert.equal(b.use,'ASSOCIATED');
 const y=load();y.cloudBuild[0].failureStage='setup';
 assert.equal(row(evaluateEvidence(claim(y,[cb('fp-unit')])),'cloud-build:cb1').reason,'setup-failure');
});
test('skipped does not establish but is retained as exact evidence',()=>{
 const r=evaluateEvidence(claim(load(),[ga('fp-e2e')]));
 assert.equal(row(r,'github-actions:a4').status,'SKIPPED');
 assert.equal(row(r,'github-actions:a4').use,'EXACT_HEAD');
 assert.equal(r.state,'INSUFFICIENT');
});
test('PASS needs valid zero native exits, success stages and completion',()=>{
 for(const exits of [[],undefined,[1],null,['0'],[0.5]]){
  const x=load();A(x,'a1').nativeTestExits=exits;
  const r=evaluateEvidence(claim(x,unit));
  assert.equal(row(r,'github-actions:a1').reason,'missing-native-exit');assert.equal(r.state,'INSUFFICIENT');
 }
 let x=load();A(x,'a1').stages.test='failure';
 assert.equal(row(evaluateEvidence(claim(x,unit)),'github-actions:a1').reason,'stage-not-success');
 x=load();delete A(x,'a1').stages;
 assert.equal(row(evaluateEvidence(claim(x,unit)),'github-actions:a1').status,'UNKNOWN');
 x=load();A(x,'a1').providerStatus='in_progress';
 assert.equal(row(evaluateEvidence(claim(x,unit)),'github-actions:a1').reason,'incomplete');
 x=load();x.cloudBuild[0].nativeTestExits=[];
 assert.equal(row(evaluateEvidence(claim(x,[cb('fp-unit')])),'cloud-build:cb1').status,'UNKNOWN');
 x=load();A(x,'a1').passScope=null;
 assert.equal(row(evaluateEvidence(claim(x,unit)),'github-actions:a1').reason,'unsupported-pass-scope');
});
test('cloud build needs verified source and SUCCESS status',()=>{
 const x=load();x.cloudBuild[0].sourceVerified=false;
 assert.equal(row(evaluateEvidence(claim(x,unit)),'cloud-build:cb1').use,'ASSOCIATED');
 const y=load();y.cloudBuild[0].buildStatus='CANCELLED';
 assert.equal(row(evaluateEvidence(claim(y,unit)),'cloud-build:cb1').status,'UNKNOWN');
 const z=load();z.cloudBuild[0].scope.namedFiles=['a.test.js'];
 assert.equal(row(evaluateEvidence(claim(z,unit)),'cloud-build:cb1').scenario,'fp-unit:selected');
});
test('attempts stay separate and a failed attempt blocks establishment',()=>{
 const x=load();const a=A(x,'a5');
 Object.assign(a,{passScope:'FULL_SUITE',testStatus:'FAIL',scope:{...a.scope,namedFiles:[],selection:undefined}});
 const r=evaluateEvidence(claim(x,unit));
 assert.equal(r.state,'INSUFFICIENT');
 assert.deepEqual(r.claims[0].evidenceIds,['github-actions:a1','github-actions:a5']);
 assert.notEqual(row(r,'github-actions:a1').runAttempt,row(r,'github-actions:a5').runAttempt);
});
test('superseded attempts are listed but not counted',()=>{
 const x=load();A(x,'a1').latestForScope=false;
 const r=evaluateEvidence(claim(x,unit));
 assert.equal(row(r,'github-actions:a1').use,'SUPERSEDED');
 assert.equal(r.state,'INSUFFICIENT');
});
test('generic receipts in reserved provider environments cannot satisfy a ci claim',()=>{
 const x=load();
 x.receipts=[{id:'g1',revision:H,environment:'github-actions',scenario:'fp-unit',runId:'r',status:'PASS'},
  {id:'g2',revision:H,environment:'cloud-build',scenario:'fp-unit',runId:'r',status:'PASS'}];
 const r=evaluateEvidence(claim(x,[ga('fp-unit'),cb('fp-unit')],{prUrl:'https://github.com/synthetic/repo/pull/8'}));
 assert.equal(r.state,'INSUFFICIENT');
 assert.deepEqual(r.claims[0].evidenceIds,[]);
 assert.equal(r.claims[0].missing.length,2);
 const y=load();y.receipts=x.receipts;y.prpulse=undefined;y.cloudBuild=undefined;
 assert.equal(evaluateEvidence(claim(y,[ga('fp-unit'),cb('fp-unit')])).state,'INSUFFICIENT');
});
test('generic failing reserved receipt does not block or alter a ci claim, and non-ci claims keep generic receipts',()=>{
 const x=load();
 x.receipts=[{id:'g1',revision:H,environment:'github-actions',scenario:'fp-unit',runId:'r',status:'FAIL'}];
 assert.equal(evaluateEvidence(x).state,'ESTABLISHED');
 const y=load();y.receipts=[{id:'g1',revision:H,environment:'github-actions',scenario:'fp-unit',runId:'r',status:'PASS'}];
 y.claims=[{id:'c',revision:H,sameRun:false,requirements:unit}];
 assert.equal(evaluateEvidence(y).state,'ESTABLISHED');
});
test('contradictory provider conclusion, failure counts or failure stage withhold a PASS',()=>{
 const cases=[
  [e=>{e.providerConclusion='failure';},'provider-conclusion-conflict'],
  [e=>{e.providerConclusion='failure';e.counts={tests:27,failed:3};},'provider-conclusion-conflict'],
  [e=>{e.counts={tests:27,failed:3};},'counts-conflict'],
  [e=>{e.counts={tests:0,failed:0};},'counts-conflict'],
  [e=>{e.counts='ok';},'counts-conflict'],
  [e=>{e.failureStage='test';},'failure-stage-conflict']];
 for(const [m,reason] of cases){
  const x=load();m(A(x,'a1'));
  const r=evaluateEvidence(claim(x,unit));
  assert.equal(row(r,'github-actions:a1').status,'UNKNOWN');assert.equal(row(r,'github-actions:a1').reason,reason);
  assert.equal(r.state,'INSUFFICIENT');assert.deepEqual(r.claims[0].evidenceIds,[]);
 }
 for(const [m,reason] of [[e=>{e.counts={tests:27,failed:3};},'counts-conflict'],[e=>{e.failureStage='test';},'failure-stage-conflict']]){
  const x=load();m(x.cloudBuild[0]);
  const r=evaluateEvidence(claim(x,[cb('fp-unit')]));
  assert.equal(row(r,'cloud-build:cb1').reason,reason);assert.equal(r.state,'INSUFFICIENT');
 }
});
test('claims without ci ignore CI input and keep the base shape',()=>{
 const x=load();x.claims=[{id:'c',revision:H,sameRun:false,requirements:unit}];
 const r=evaluateEvidence(x);
 assert.equal(r.state,'INSUFFICIENT');assert.equal('ci' in r.claims[0],false);
});
test('invalid CI shapes and id collisions are rejected',()=>{
 const bad=[x=>{x.prpulse.schemaVersion=2;},x=>{x.prpulse.provider='other';},x=>{x.prpulse.pr=null;},x=>{x.prpulse.evidence[1].id='a1';},
  x=>{x.prpulse.evidence[0].scope={id:'unit'};},x=>{x.cloudBuild=null;},x=>{x.cloudBuild.push(x.cloudBuild[0]);},
  x=>{x.treeWitnesses=[{id:'a1'}];},x=>{x.treeWitnesses=[{id:'a1',commit:'abc',tree:T}];},
  x=>{x.claims[0].ci={tree:T};},x=>{x.claims[0].ci.tree='short';},x=>{x.claims[0].revision='head';},
  x=>{x.claims[0].ci.prUrl='https://github.com/synthetic/repo/pull/7/files';},
  x=>{x.receipts=[{id:'github-actions:a1',revision:H,environment:'e',scenario:'s',runId:'',status:'PASS'}];}];
 for(const f of bad){const x=load();f(x);assert.throws(()=>evaluateEvidence(x),TypeError);}
});
