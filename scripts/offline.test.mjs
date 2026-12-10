import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {createHash} from "node:crypto";
import {Script} from "node:vm";
const m=JSON.parse(readFileSync("offline-manifest.json","utf8"));
test("All Quran files listed exactly once and byte-identical",()=>{
  const files=readdirSync("data",{recursive:true,withFileTypes:true}).filter(x=>x.isFile()).map(x=>x.parentPath+"/"+x.name).sort();
  assert.deepEqual(m.files.map(x=>x[0]).sort(),files);
  let bytes=0;
  for(const [path,size,hash] of m.files){
    const body=readFileSync(path); bytes+=size;
    assert.equal(body.length,size,path);
    assert.equal(createHash("sha1").update("blob "+size+"\\0".replace("\\0","\0")).update(body).digest("hex"),hash,path);
  }
  assert.equal(bytes,m.bytes);
  for(const [dir,count] of [["chapters",114],["russian",114],["pages",604]]) for(let i=1;i<=count;i++) assert.ok(files.includes("data/"+dir+"/"+i+".json"));
});
test("Scripts parse and release versions agree",()=>{
  const v=JSON.parse(readFileSync("version.json","utf8")).version;
  for(const path of ["app.js","sw.js","offline.js"]){
    const source=readFileSync(path,"utf8"); new Script(source); assert.ok(source.includes(v),path);
  }
  assert.ok(readFileSync("sw.js","utf8").includes(m.dataId));
  assert.ok(readFileSync("offline.js","utf8").includes(m.dataId));
});
