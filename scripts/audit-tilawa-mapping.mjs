import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const reference = JSON.parse(await fs.readFile(require.resolve('@tilawa/core/assets/ref-v3.json'), 'utf8'));
const ref = new Map(reference.ayahs.map(a => [a.s+':'+a.a,a.w]));
assert.equal(ref.size,6236);
const canon = s => s.normalize('NFKD').replace(/\p{M}|\u0640/gu,'').replace(/ٱ/g,'ا');
const mismatches = [], counts = [], seen = new Set();
let total=0, refTotal=0, exact=0, normalized=0;
for(let page=1;page<=604;page++){
 const verses=JSON.parse(await fs.readFile('data/pages/'+page+'.json','utf8'));
 for(const verse of verses){
  const key=verse.verse_key;
  assert(!seen.has(key),'Duplicate '+key); seen.add(key);
  const local=[...verse.text_uthmani.matchAll(/\S+/gu)].map(m=>m[0]).filter(w=>/\p{L}/u.test(w));
  const remote=ref.get(key); assert(remote,'No reference: '+key);
  total+=local.length; refTotal+=remote.length;
  if(local.length!==remote.length){counts.push({key,local:local.length,reference:remote.length});continue;}
  for(let i=0;i<local.length;i++){
    if(local[i]===remote[i])exact++;
    else if(canon(local[i])===canon(remote[i]))normalized++;
    else mismatches.push({key,word:i+1,local:local[i],reference:remote[i]});
  }
 }
}
assert.equal(seen.size,ref.size);
const result={pages:604,verses:seen.size,localWords:total,referenceWords:refTotal,exact,normalized,countMismatches:counts.length,otherMismatches:mismatches.length,counts,mismatches};
await fs.writeFile('tilawa-mapping-report.json',JSON.stringify(result,null,2));
console.log(JSON.stringify({...result,counts:counts.slice(0,20),mismatches:mismatches.slice(0,20)},null,2));
if(counts.length||mismatches.length)process.exitCode=1;
