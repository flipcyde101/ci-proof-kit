const invalid=()=>{throw new TypeError('Invalid input schema.');};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const str=x=>typeof x==='string'&&x.trim().length>0;
function ids(xs){const seen=new Set();for(const x of xs){if(!obj(x)||!str(x.id)||seen.has(x.id))invalid();seen.add(x.id);}}
// Optional normalized CI evidence (PRPulse Actions and Cloud Build lab rows). Never raw logs.
const arr=x=>Array.isArray(x);
const HEX=/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const PR=/^https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/pull\/([1-9][0-9]*)$/;
const prOf=u=>{const m=typeof u==='string'?PR.exec(u):null;return m?{url:u,repo:m[1],number:Number(m[2])}:null;};
const scopeOk=s=>obj(s)&&str(s.fingerprint);
function ciInput(input){
 const out={actions:null,cloud:[],witnesses:[]};
 if(input.prpulse!==undefined){
  const p=input.prpulse;
  if(!obj(p)||p.schemaVersion!==1||p.provider!=='github-actions'||!obj(p.pr)||typeof p.exactHeadTested!=='boolean'||!arr(p.evidence))invalid();
  ids(p.evidence);
  for(const r of p.evidence)if(!scopeOk(r.scope))invalid();
  out.actions=p;
 }
 if(input.cloudBuild!==undefined){
  const b=input.cloudBuild;
  const rows=arr(b)?b:(obj(b)&&b.schemaVersion===1&&arr(b.results)?b.results:invalid());
  const seen=new Set();
  for(const r of rows){if(!obj(r)||!str(r.buildId)||seen.has(r.buildId)||!scopeOk(r.scope))invalid();seen.add(r.buildId);}
  out.cloud=rows;
 }
 if(input.treeWitnesses!==undefined){
  if(!arr(input.treeWitnesses)||!input.treeWitnesses.every(w=>obj(w)&&str(w.id)&&HEX.test(w.commit)&&HEX.test(w.tree)))invalid();
  out.witnesses=input.treeWitnesses;
 }
 const all=new Set(input.receipts.map(r=>r.id));
 const rowIds=[...(out.actions?out.actions.evidence.map(r=>'github-actions:'+r.id):[]),...out.cloud.map(r=>'cloud-build:'+r.buildId)];
 for(const id of rowIds){if(all.has(id))invalid();all.add(id);}
 return out;
}
const exitsOk=e=>arr(e)&&e.length>0&&e.every(n=>Number.isInteger(n)&&n===0);
// Counts, when present, must not contradict a pass: failed must be 0 and tests a positive integer.
const countsBad=c=>c!=null&&(!obj(c)||(c.failed!==undefined&&c.failed!==0)||(c.tests!==undefined&&!(Number.isInteger(c.tests)&&c.tests>0)));
const RESERVED=new Set(['github-actions','cloud-build']);
const lc=x=>String(x??'').toLowerCase();
const isSkipped=r=>lc(r.providerConclusion)==='skipped'||lc(r.testStatus)==='skipped';
const stageBad=(r,k)=>lc(r.failureStage)===k||(obj(r.stages)&&lc(r.stages[k])!=='success');
function deriveCi(c,ci){
 const receipts=[],rows=[];
 const cp=prOf(c.ci.prUrl),rev=c.revision,tree=c.ci.tree;
 // A different tree witnessed for the claimed commit poisons all exact-head evidence for it.
 const treeConflict=ci.witnesses.some(w=>w.commit===rev&&w.tree!==tree);
 const witnessed=id=>!treeConflict&&ci.witnesses.filter(w=>w.id===id).length===1&&ci.witnesses.some(w=>w.id===id&&w.commit===rev&&w.tree===tree);
 const scopeInfo=s=>({profile:s.profile??null,runner:s.runner??null,namedFiles:arr(s.namedFiles)?s.namedFiles:[],commandSha256:s.commandSha256??null,fingerprint:s.fingerprint,selection:s.selection??null});
 const add=(source,id,exact,runId,scenario,verdict,meta)=>{
  const [status,reason,assoc]=verdict;
  const row={id:source+':'+id,source,use:'ASSOCIATED',status,reason,scenario,...meta};
  if(meta.superseded)row.use='SUPERSEDED';
  else if(exact&&!assoc){row.use='EXACT_HEAD';receipts.push({id:row.id,revision:rev,environment:source,scenario,runId,status});}
  rows.push(row);
 };
 if(ci.actions){
  const o=ci.actions,pr=o.pr;
  const outerOk=pr.url===c.ci.prUrl&&pr.repo===cp.repo&&pr.number===cp.number&&pr.evidenceHead===rev&&pr.currentHead===rev&&lc(pr.currentness)==='current'&&o.exactHeadTested===true;
  for(const r of o.evidence){
   const rowOk=r.prUrl===c.ci.prUrl&&r.repo===cp.repo&&r.number===cp.number&&r.relation==='EXACT_HEAD'&&r.exactHeadTested===true&&
    r.headCommit===rev&&r.testedCommit===rev&&r.commit===rev;
   const exact=outerOk&&rowOk&&witnessed(r.id);
   const sel=r.passScope==='SELECTED_ONLY';
   let v;
   if(isSkipped(r))v=['SKIPPED','skipped'];
   else if(stageBad(r,'source')||lc(r.failureStage)==='source')v=['UNKNOWN','source-failure',true];
   else if(stageBad(r,'setup')||lc(r.failureStage)==='setup')v=['UNKNOWN','setup-failure',true];
   else if(r.providerStatus!=='completed')v=['UNKNOWN','incomplete'];
   else if(lc(r.testStatus)==='fail')v=['FAIL','test-failed'];
   else if(lc(r.testStatus)==='pass'){
    v=lc(r.providerConclusion)!=='success'?['UNKNOWN','provider-conclusion-conflict']:
     r.failureStage!=null&&r.failureStage!==''?['UNKNOWN','failure-stage-conflict']:
     countsBad(r.counts)?['UNKNOWN','counts-conflict']:
     !(obj(r.stages)&&['source','setup','test'].every(k=>lc(r.stages[k])==='success'))?['UNKNOWN','stage-not-success']:
     !exitsOk(r.nativeTestExits)?['UNKNOWN','missing-native-exit']:!(sel||r.passScope==='FULL_SUITE')?['UNKNOWN','unsupported-pass-scope']:
     ['PASS','pass'];
   } else v=['UNKNOWN','unknown'];
   add('github-actions',r.id,exact,`${r.runId}:${r.runAttempt}`,r.scope.fingerprint+(sel?':selected':''),v,{
    provider:'github-actions',prUrl:r.prUrl??null,repo:r.repo??null,number:r.number??null,runId:r.runId??null,runAttempt:r.runAttempt??null,runUrl:r.runUrl??null,
    suite:r.suite??null,relation:r.relation??null,mergeWitness:r.mergeWitness??null,headCommit:r.headCommit??null,commit:r.commit??null,testedCommit:r.testedCommit??null,
    treeVerified:exact,currentness:pr.currentness??null,providerStatus:r.providerStatus??null,providerConclusion:r.providerConclusion??null,stages:r.stages??null,
    failureStage:r.failureStage??null,passScope:r.passScope??null,counts:r.counts??null,nativeTestExits:arr(r.nativeTestExits)?r.nativeTestExits:null,
    scope:scopeInfo(r.scope),latestForScope:r.latestForScope??null,finishedAt:r.finishedAt??null,superseded:r.latestForScope===false});
  }
 }
 for(const r of ci.cloud){
  const exact=r.repo===cp.repo&&r.number===cp.number&&r.commit===rev&&r.testedCommit===rev&&r.tree===tree&&r.sourceVerified===true&&!treeConflict;
  const sel=(arr(r.scope.namedFiles)&&r.scope.namedFiles.length>0)||!!r.scope.selection;
  let v;
  if(isSkipped(r))v=['SKIPPED','skipped'];
  else if(lc(r.failureStage)==='source')v=['UNKNOWN','source-failure',true];
  else if(lc(r.failureStage)==='setup')v=['UNKNOWN','setup-failure',true];
  else if(['FAILURE','INTERNAL_ERROR','TIMEOUT'].includes(r.buildStatus)||lc(r.testStatus)==='fail')v=['FAIL','test-failed'];
  else if(lc(r.testStatus)==='pass'){
   v=r.buildStatus!=='SUCCESS'?['UNKNOWN','build-not-success']:
    r.failureStage!=null&&r.failureStage!==''?['UNKNOWN','failure-stage-conflict']:
    countsBad(r.counts)?['UNKNOWN','counts-conflict']:!exitsOk(r.nativeTestExits)?['UNKNOWN','missing-native-exit']:['PASS','pass'];
  } else v=['UNKNOWN','unknown'];
  add('cloud-build',r.buildId,exact,String(r.buildId),r.scope.fingerprint+(sel?':selected':''),v,{
   buildUrl:r.buildUrl??null,repo:r.repo??null,number:r.number??null,requestId:r.requestId??null,queueRequestId:r.queueRequestId??null,
   commit:r.commit??null,testedCommit:r.testedCommit??null,tree:r.tree??null,treeVerified:exact,sourceVerified:r.sourceVerified??null,
   buildStatus:r.buildStatus??null,failureStage:r.failureStage??null,counts:r.counts??null,nativeTestExits:arr(r.nativeTestExits)?r.nativeTestExits:null,
   scope:scopeInfo(r.scope),finishedAt:r.finishedAt??null,superseded:false});
 }
 rows.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
 return {receipts,rows};
}
export function evaluateEvidence(input){
 if(!obj(input)||input.schemaVersion!==1||!Array.isArray(input.receipts)||!Array.isArray(input.claims)||!input.claims.length)invalid();
 ids(input.receipts);ids(input.claims);
 const ci=ciInput(input);
 for(const r of input.receipts)if(!['revision','environment','scenario'].every(k=>str(r[k]))||typeof r.runId!=='string'||!['PASS','FAIL','SKIPPED','UNKNOWN'].includes(r.status))invalid();
 for(const c of input.claims)if(!str(c.revision)||typeof c.sameRun!=='boolean'||!Array.isArray(c.requirements)||!c.requirements.length||!c.requirements.every(q=>obj(q)&&str(q.environment)&&str(q.scenario))||(c.ci!==undefined&&!(obj(c.ci)&&prOf(c.ci.prUrl)&&HEX.test(c.ci.tree)&&HEX.test(c.revision))))invalid();
 const claims=input.claims.map(c=>{
 const derived=c.ci?deriveCi(c,ci):{receipts:[],rows:[]};
 // On ci claims, reserved provider environments come only from normalized exact rows, never generic receipts.
 const receipts=[...(c.ci?input.receipts.filter(r=>!RESERVED.has(r.environment)):input.receipts),...derived.receipts];
 const requirements=[...new Map(c.requirements.map(q=>[JSON.stringify([q.environment,q.scenario]),{environment:q.environment,scenario:q.scenario}])).values()].sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b),'en'));
 const matches=(r,q)=>r.revision===c.revision&&r.environment===q.environment&&r.scenario===q.scenario;
 const relevant=receipts.filter(r=>requirements.some(q=>matches(r,q)));
 const conflict=relevant.some(r=>r.status==='PASS'&&relevant.some(s=>s.status==='FAIL'&&s.runId===r.runId&&s.environment===r.environment&&s.scenario===r.scenario));
 const passes=relevant.filter(r=>r.status==='PASS');
 const runs=[...new Set(passes.map(r=>r.runId).filter(str))].sort();
 let selected=passes;
 if(c.sameRun){const ranked=runs.map(run=>passes.filter(r=>r.runId===run)).sort((a,b)=>requirements.filter(q=>b.some(r=>matches(r,q))).length-requirements.filter(q=>a.some(r=>matches(r,q))).length);selected=ranked[0]??[];}
 const missing=requirements.filter(q=>!selected.some(r=>matches(r,q)));
 const out={id:c.id,state:conflict?'CONFLICT':(missing.length||relevant.some(r=>r.status==='FAIL'))?'INSUFFICIENT':'ESTABLISHED',evidenceIds:relevant.filter(r=>r.status==='PASS'||r.status==='FAIL').map(r=>r.id).sort(),missing};
 if(c.ci)out.ci={prUrl:c.ci.prUrl,tree:c.ci.tree,rows:derived.rows};
 return out;
 }).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
 return {claims,state:claims.some(c=>c.state==='CONFLICT')?'CONFLICT':claims.every(c=>c.state==='ESTABLISHED')?'ESTABLISHED':'INSUFFICIENT'};
}
