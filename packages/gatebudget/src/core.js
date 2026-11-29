const roles=['checkout','temp','cache'];
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const id=x=>typeof x==='string'&&x.trim().length>0;
export function evaluateGate(input){
 const fail=()=>{throw new TypeError('Invalid snapshot');};
 if(!object(input)||input.schemaVersion!==1||!Array.isArray(input.paths)||!Array.isArray(input.volumes))fail();
 const paths=new Map(), volumes=new Map();
 for(const p of input.paths){if(!object(p)||!roles.includes(p.role)||paths.has(p.role)||(p.volumeId!==null&&!id(p.volumeId)))fail();paths.set(p.role,p.volumeId);}
 for(const v of input.volumes){if(!object(v)||!id(v.id)||volumes.has(v.id))fail();for(const key of ['freeBytes','reserveBytes','peakBytes'])if(v[key]!==null&&v[key]!==undefined&&(!Number.isSafeInteger(v[key])||v[key]<0))fail();if(Number.isSafeInteger(v.reserveBytes)&&Number.isSafeInteger(v.peakBytes)&&!Number.isSafeInteger(v.reserveBytes+v.peakBytes))fail();volumes.set(v.id,v);}
 const reasons=[],result=[];
 for(const role of roles)if(!paths.get(role))reasons.push({code:'MISSING_MAPPING',volumeId:null});
 for(const volumeId of [...new Set([...paths.values()].filter(id))].sort()){
 const v=volumes.get(volumeId);
 if(!v||['freeBytes','reserveBytes','peakBytes'].some(k=>v[k]===null||v[k]===undefined)){reasons.push({code:'MISSING_MEASUREMENT',volumeId});result.push({id:volumeId,freeBytes:v?.freeBytes??null,reserveBytes:v?.reserveBytes??null,peakBytes:v?.peakBytes??null,neededBytes:null,shortfallBytes:null});continue;}
 const neededBytes=v.reserveBytes+v.peakBytes, shortfallBytes=Math.max(0,neededBytes-v.freeBytes);
 result.push({id:volumeId,freeBytes:v.freeBytes,reserveBytes:v.reserveBytes,peakBytes:v.peakBytes,neededBytes,shortfallBytes});if(shortfallBytes)reasons.push({code:'SHORTFALL',volumeId});
 }
 return {state:reasons.some(r=>r.code==='SHORTFALL')?'BLOCKED':reasons.length?'UNKNOWN':'FITS',volumes:result,reasons};
}
