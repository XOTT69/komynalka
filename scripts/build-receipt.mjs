// Bundle only the browser worker and Ukrainian model, never execute package scripts.
import {mkdir,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const out='dist/receipt-engine/';
await mkdir(out,{recursive:true});
async function extract(path,hash,files){
 const url='https://registry.npmjs.org/'+path;
 let data;
 for(let i=0;i<3;i++){
   try{
     const response=await fetch(url,{signal:AbortSignal.timeout(30000)});
     if(!response.ok)throw Error(path+' HTTP '+response.status);
     data=Buffer.from(await response.arrayBuffer());break;
   }catch(e){if(i===2)throw e;}
 }
 const digest=createHash('sha256').update(data).digest('hex');
 if(digest!==hash)throw Error('Unexpected OCR archive '+path);
 console.log('OCR archive',path,digest);
 for(const [source,dest] of Object.entries(files)){
   const content=execFileSync('tar',['-xzOf','-','package/'+source],{input:data,maxBuffer:16000000});
   await writeFile(out+dest,content);
 }
}
await Promise.all([
 extract('tesseract.js/-/tesseract.js-6.0.1.tgz','4a208f2560a527ea9fc339ba2fdf125c13bca6638c194a149379601a1418d0ed',{
   'dist/tesseract.min.js':'tesseract.min.js','dist/worker.min.js':'worker.min.js','LICENSE.md':'LICENSE.md',
   'dist/tesseract.min.js.LICENSE.txt':'tesseract.min.js.LICENSE.txt','dist/worker.min.js.LICENSE.txt':'worker.min.js.LICENSE.txt'}),
 extract('tesseract.js-core/-/tesseract.js-core-6.1.2.tgz','1b5863e7d912de9fc639222a38ede7876b2344565f8ad8d9527b242b0d793e24',{
   'tesseract-core-lstm.wasm.js':'core.js','LICENSE':'core-license.txt'}),
 extract('@tesseract.js-data/ukr/-/ukr-1.0.0.tgz','24c581d5f035936978193a8a4f832b1e0398fabd1f03bba157ff61796fa1bb3f',{'4.0.0_best_int/ukr.traineddata.gz':'ukr.traineddata.gz'})
]);
