import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import vm from 'node:vm';
test('Exactly three sections and no learning engine in current release',()=>{
 const html=readFileSync('index.html','utf8');
 assert.deepEqual([...html.matchAll(/data-view-target="([^"]+)"/g)].map(m=>m[1]),['reader','notes','bookmarks']);
 for(const path of ['app.js','index.html','styles.css'])assert.doesNotMatch(readFileSync(path,'utf8'),/learning|tilawa|аморан/i);
 assert(!existsSync('tilawa'));assert(!existsSync('tilawa-learning.js'));
 assert.match(html,/Тептар/);assert.match(html,/Билгалонаш/);
 assert.match(html,/script-src 'self';/);
});
test('Cache migration deletes retired model and its shells only',async()=>{
 const handlers={},deleted=[],store=new Map([
 ['quranche-tilawa-lite-2.4.0-v1',[]],
 ['quranche-shell-2026.12.12.43',['https://example.test/tilawa-learning.js?v=20261212-43']],
 ['quranche-shell-2026.12.11.31',['https://example.test/app.js']],
 ['quranche-shell-2026.12.12.44',['https://example.test/app.js']],
 ['quranche-data-a19405b1b738446f8ca8b88670c595b2170ec1c1',[]],
 ['unrelated-cache',[]]
 ]);
 let claimed=false;
 const self={registration:{scope:'https://example.test/'},addEventListener:(name,fn)=>handlers[name]=fn,clients:{claim:async()=>{claimed=true;}}};
 const caches={keys:async()=>[...store.keys()],open:async n=>({keys:async()=>store.get(n).map(url=>({url}))}),delete:async n=>{deleted.push(n);store.delete(n);}};
 vm.runInNewContext(readFileSync('sw.js','utf8'),{self,caches,URL});
 let done;handlers.activate({waitUntil:p=>{done=p;}});await done;
 assert(claimed);assert.deepEqual(deleted,['quranche-tilawa-lite-2.4.0-v1','quranche-shell-2026.12.12.43']);
 assert.equal(store.size,4);
});
