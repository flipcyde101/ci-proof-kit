import {openSync,readSync,closeSync} from 'node:fs';
import {evaluateEvidence} from '../src/core.js';
const args=process.argv.slice(2);
if(args.length===1&&args[0]==='--help')console.log('Usage: node bin/evidencefit.js --input <path>');
else if(args.length===1&&args[0]==='--version')console.log('0.1.0');
else if(args.length!==2||args[0]!=='--input'){console.error('Invalid arguments.');process.exitCode=2;}
else {
 let input;
 try{const fd=openSync(args[1],'r');try{const b=Buffer.alloc(1048577);let n=0,k;while(n<b.length&&(k=readSync(fd,b,n,b.length-n,null))>0)n+=k;if(n>1048576)throw Error();input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b.subarray(0,n)));}finally{closeSync(fd);}}
 catch{console.error('Invalid input file, encoding, JSON, or size.');process.exitCode=2;}
 if(process.exitCode!==2)try{console.log(JSON.stringify(evaluateEvidence(input)));}catch(e){console.error(e instanceof TypeError?'Invalid input schema.':'Evaluation failed.');process.exitCode=e instanceof TypeError?2:1;}
}
