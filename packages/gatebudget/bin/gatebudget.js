import {openSync,readSync,closeSync,fstatSync} from 'node:fs';
import {evaluateGate} from '../src/core.js';
const args=process.argv.slice(2);
function main(){
 if(args.length===1&&args[0]==='--help'){console.log('Usage: node bin/gatebudget.js --input <snapshot.json>');return;}
 if(args.length===1&&args[0]==='--version'){console.log('0.1.0');return;}
 if(args.length!==2||args[0]!=='--input'){console.error('Invalid usage');process.exitCode=2;return;}
 let fd;
 try{
 fd=openSync(args[1],'r');if(!fstatSync(fd).isFile())throw new TypeError();
 const buffer=Buffer.alloc(1048577);let count=0,n;
 while(count<buffer.length&&(n=readSync(fd,buffer,count,buffer.length-count,null))>0)count+=n;
 if(count>1048576)throw new TypeError();
 const input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,count)));
 console.log(JSON.stringify(evaluateGate(input)));
 }catch(error){const expected=error instanceof TypeError||error instanceof SyntaxError||['ENOENT','EACCES','EPERM','EISDIR'].includes(error.code);console.error(expected?'Invalid input':'Runtime failure');process.exitCode=expected?2:1;}finally{if(fd!==undefined)closeSync(fd);}
}
main();
