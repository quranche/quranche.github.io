import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {dirname,join} from 'node:path';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const out='tilawa/lite-2.4.0', base='https://tilawa.dev/v3/';
await fs.mkdir(out,{recursive:true});
await build({stdin:{contents:'export {createTilawa,prepareMicrophone} from "@tilawa/core/web";',resolveDir:process.cwd()},bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,outfile:out+'/sdk.mjs'});
const response=await fetch(base+'manifest.json');assert(response.ok);const m=await response.json();
const selection=m.files.filter(f=>f.path==='reference/ref-v3.json'||f.path==='models/tilawa-v3-lite-c16-l256-int8/1/model.onnx'||f.path.startsWith('runtime/ort/1.30.0/'));
assert(selection.some(f=>f.path.endsWith('.wasm')));assert(selection.some(f=>f.path.endsWith('.onnx')));assert(selection.some(f=>f.path.endsWith('ref-v3.json')));
const hash=b=>createHash('sha256').update(b).digest('hex');
const files=[];
for(const f of selection){
 const r=await fetch(base+f.path);assert(r.ok,f.path);const b=Buffer.from(await r.arrayBuffer());
 assert.equal(b.length,f.bytes,f.path);assert.equal(hash(b),f.sha256,f.path);
 if(f.path.endsWith('.onnx'))assert.equal(hash(b),'532f6195f75e4801ce4f99797de891debc5dc6bde27d9cfc4d9a8ab87409533a');
 if(f.path==='reference/ref-v3.json')assert.equal(hash(b),'9e9cdfa8e6cf394306b0980d9a0db33040aa187fbb1ad2c797271eaf555ed077');
 const path='v3/'+f.path;await fs.mkdir(dirname(join(out,path)),{recursive:true});await fs.writeFile(join(out,path),b);files.push({path,bytes:b.length,sha256:hash(b)});
}
const sdk=await fs.readFile(out+'/sdk.mjs');files.push({path:'sdk.mjs',bytes:sdk.length,sha256:hash(sdk)});
for(const [source,target] of [['node_modules/@tilawa/core/LICENSE','TILAWA-LICENSE.txt'],['node_modules/@tilawa/core/NOTICE.md','TILAWA-NOTICE.md']])await fs.copyFile(source,join(out,target));
let ortLicense;
for(const dir of ['node_modules/onnxruntime-web','node_modules/onnxruntime-common']){
 const names=await fs.readdir(dir).catch(()=>[]);
 const name=names.find(n=>/^licen[cs]e(?:\.txt|\.md)?$/i.test(n));
 if(name){ortLicense=await fs.readFile(join(dir,name),'utf8');break;}
}
if(!ortLicense){
 const r=await fetch('https://raw.githubusercontent.com/microsoft/onnxruntime/v1.30.0/LICENSE');assert(r.ok,'ONNX license missing');ortLicense=await r.text();
}
assert(/MIT License|Permission is hereby granted/i.test(ortLicense),'Unexpected ONNX license');
await fs.writeFile(join(out,'ONNX-LICENSE.txt'),ortLicense);
await fs.writeFile(out+'/install.json',JSON.stringify({version:'lite-2.4.0-v1',files},null,2)+'\n');
console.log(files.map(f=>[f.path,f.bytes,f.sha256]));
