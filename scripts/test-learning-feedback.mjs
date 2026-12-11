import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const app=fs.readFileSync('app.js','utf8'), ai=fs.readFileSync('tilawa-learning.js','utf8');
const read=(s,start,end)=>s.slice(s.indexOf(start),s.indexOf(end,s.indexOf(start)));
const button=()=>({textContent:'',disabled:false,setAttribute(){}});
const lesson=Object.fromEntries(['Errors','Progress','Reveal','Hints','Status'].map(k=>[k,button()]));
const words=Array.from({length:5},(_,i)=>{const classes=new Set();return {key:'2:1:'+(i+1),hint:false,classes,node:{classList:{toggle:(k,on)=>on?classes.add(k):classes.delete(k)},setAttribute(){}}};});
const learning={words,cursor:0,errors:new Set(),errorCount:0,pending:new Set(),withdrawn:new Set(),settled:new Set(),covered:new Set(),due:new Set(),reading:null,prior:new Set(),history:new Set(),hints:true,revealed:false,generation:1,page:2};
let saves=0,vibrations=0;const journal=[];
const take={generation:1,index:new Map(words.map((w,i)=>[w.key,i])),blocked:new Set(),correct:new Set(),issues:new Map(),errorTime:new Map(),countedMistakes:new Set()};
const ctx=vm.createContext({learning,lesson,take,state:{activeView:'learning'},window:{quranTilawa:{active:()=>true}},navigator:{vibrate(){vibrations++;}},MAX_QURAN_PAGE:604,keyOf:r=>r&&r.surah+':'+r.ayah+':'+r.word,storeLearningHistory(){saves++;},recordLearningIssue(t,e,w,opts){journal.push({key:w.key,state:e.state,late:!!opts?.late});},correctLearningIssue(){}});
vm.runInContext(read(app,'function refreshLearning()','function resetLearningPass()')+read(ai,'  function onEvent(t,e){','  async function stop(){'),ctx);
const ref=word=>({surah:2,ayah:1,word});
const pos=(word,timeMs,per=0,start=word)=>ctx.onEvent(take,{type:'position',state:'locked',timeMs,expected:ref(word),observed:[{word:ref(word),span:{start:ref(start),end:ref(word)},confidence:.95,per}]});
const err=(state,id='m1',word=2,timeMs=200,due=false)=>ctx.onEvent(take,{type:'checker',state,id,timeMs,location:ref(word),errorClass:'wrong_word',due});
const hidden=i=>words[i].classes.has('learning-hidden-word');
pos(1,100);assert(!hidden(0));assert(words[0].classes.has('learning-reading'));
err('suspected');assert(hidden(1));assert.equal(learning.errorCount,0);
pos(3,300,0,1);assert(!hidden(1),'bare suspected is not shown');assert(!hidden(2));assert(words[2].classes.has('learning-reading'));assert(!words[0].classes.has('learning-reading'));
err('confirmed','m1',2,400);err('confirmed','m1',2,400);assert.equal(learning.errorCount,1);assert.equal(vibrations,1);assert(hidden(1));assert(words[1].classes.has('learning-current-error'));assert(learning.history.has(words[1].key));
pos(4,500,0,1);assert(hidden(1),'later word must not reveal mistake');
pos(2,600,.2);assert(hidden(1),'inexact repetition must not reveal mistake');
pos(2,700);assert(!hidden(1));assert.equal(learning.errorCount,1);assert(learning.history.has(words[1].key));assert(!words[1].classes.has('learning-current-error'));
err('suspected','m2',4,800,true);assert(hidden(3));assert(learning.due.has(words[3].key));err('resolved','m2',4,900);assert(!learning.pending.has(words[3].key));assert.equal(learning.errorCount,2);
err('suspected','m3',5,1000);err('uncertain','m3',5,1100);assert(!learning.pending.has(words[4].key));assert.equal(learning.errorCount,2);pos(5,1200);assert(!hidden(4));assert(!learning.pending.size);
assert(saves>=1);
console.log('PASS: word hidden during suspicion and confirmed mistake; duplicate event ignored; later words cannot reveal it; inaccurate repetition remains hidden; exact correction reveals it; green position follows; due self-correction counts once; uncertain never counts.');

for(const [kind,id,word] of [['wrong_word','wrong',1],['short_vowel','vowel',3],['consonant_qaf_kaf','letter',5],['missing_shadda','shadda',4]]){
 const before=learning.errorCount;
 ctx.onEvent(take,{type:'checker',state:'confirmed',id,timeMs:2000,location:ref(word),errorClass:kind});
 assert.equal(learning.errorCount,before+1,kind+' counted');
 assert(hidden(word-1),kind+' remains hidden');
 assert(learning.history.has(words[word-1].key));
}
assert(ai.includes('pronunciation:true'),'Pronunciation checks always on');
assert(!ai.includes('pronunciation.checked'),'No disabled-by-default setting');
assert(app.includes('setLearningChrome(false)'));
assert(app.includes('state.activeView === "learning" ? selectLearningSurah : navigateToChapter'));
console.log('PASS: confirmed wrong word, short vowel, consonant substitution and shadda events count and stay hidden; pronunciation always enabled; shared surah drawer wired.');

vm.runInContext(read(ai,'  function completion(t){','  async function advance(t){'),ctx);
learning.pending.clear();take.segmentEnd=4;take.lastMatch={index:4,clean:true};learning.cursor=5;
assert(ctx.completion(take));learning.pending.add(words[1].key);assert(ctx.completion(take),'flush checker even when suspicion is open');learning.pending.clear();
take.lastMatch.clean=false;assert(ctx.completion(take),'whole-span PER must not block finalization');take.lastMatch.clean=true;take.lastMatch.index=3;assert(!ctx.completion(take));
assert(ai.includes('engine.listen(transport'));assert(ai.includes('loadLearningPage(learning.page+1,{continuous:true})'));
console.log('PASS: last word triggers checker finalization, not exact whole-span PER; persistent transport wired.');

// Execute the production page rotation with test sessions. This validates orchestration, not speech inference.
const pageCalls=[],sessionCalls=[],chromeCalls=[];
const segmentWords=words.map(w=>({...w}));
learning.page=2;learning.cursor=5;learning.words=segmentWords;learning.pending.clear();
take.segmentEnd=4;take.lastMatch={index:4,clean:true};take.reachedEndAt=1000;take.audioMs=2000;take.quietMs=1000;take.stopping=null;take.session={state:'active',async end(){sessionCalls.push('end');},dispose(){sessionCalls.push('dispose');}};take.unsubscribe=()=>{};
ctx.setLearningChrome=visible=>chromeCalls.push(visible);ctx.loadLearningPage=async(n,opts)=>{assert.equal(opts.continuous,true);pageCalls.push(n);learning.page=n;learning.generation++;learning.cursor=0;return true;};
ctx.refresh=()=>{};ctx.engine={startMemorization(passage,policy){sessionCalls.push('start');assert.equal(policy.pronunciation,true);return {state:'active',subscribe(){return ()=>{};}};}};
await ctx.advance(take);
assert.deepEqual(pageCalls,[3]);assert.deepEqual(sessionCalls,['end','dispose','start']);assert.equal(learning.page,3);assert.equal(take.generation,learning.generation);
assert.equal(take.lastMatch,null);await ctx.advance(take);assert.deepEqual(pageCalls,[3],'Duplicate event must not turn twice');
// A late confirmed error emitted at the end of inference must prevent page turning.
learning.cursor=5;take.segmentEnd=4;take.lastMatch={index:4,clean:true};take.reachedEndAt=1000;take.audioMs=2000;take.quietMs=1000;take.session={state:'active',async end(){learning.pending.add(words[1].key);},dispose(){}};
await ctx.advance(take);
assert.deepEqual(pageCalls,[3]);assert(learning.pending.has(words[1].key));assert(take.session,'Listening resumes on the same page');
console.log('PASS: actual rotation advances once, starts next segment, blocks late unresolved error.');

learning.pending.clear();learning.withdrawn.clear();learning.cursor=5;take.segmentEnd=4;take.lastMatch={index:4,clean:false};take.reachedEndAt=1000;take.audioMs=1300;take.quietMs=100;
assert(!ctx.shouldFinalize(take));take.audioMs=2000;take.quietMs=950;assert(ctx.shouldFinalize(take));
take.endMatch=null;take.lastMatch.index=3;assert(!ctx.shouldFinalize(take),'do not turn before last word');
console.log('PASS: nonzero span PER can complete on pause; incomplete page cannot; uncertain issues do not permanently block; late confirmed errors remain blocked.');

take.endMatch=null;take.lastMatch={index:3,clean:true};take.segmentEnd=4;take.quietMs=1800;assert(ctx.shouldFinalize(take),'flush a buffered final word after a long pause');
learning.pending.clear();learning.withdrawn.clear();learning.cursor=4;take.session={state:'active',async end(){},dispose(){}};
await ctx.advance(take);assert.deepEqual(pageCalls,[3],'flush must not turn a genuinely unfinished page');
assert(chromeCalls.length>0&&chromeCalls.every(v=>v===false),'automatic advance and both retry paths must never show chrome');
console.log('PASS: flush near page end without inventing a final word; successful and blocked automatic page turns never show menus.');

learning.pending.clear();learning.withdrawn.clear();learning.cursor=0;
ctx.onEvent(take,{type:'position',state:'locked',timeMs:3000,expected:ref(5),observed:[{word:ref(5),span:{start:ref(4),end:ref(5)},confidence:.12,per:.12}]});
assert.equal(learning.cursor,5,'valid SDK lock must not be discarded by arbitrary confidence threshold');
console.log('PASS: SDK locked position at .12 confidence accepted; checker confidence is separate.');

learning.pending.clear();learning.withdrawn.clear();learning.cursor=5;take.segmentEnd=4;
take.lastMatch={index:4,clean:false};take.endMatch=take.lastMatch;
learning.pending.add(words[4].key);take.retryKeys=new Set([words[4].key]);take.retryEvidence=new Set([words[4].key]);take.issues=new Map();
ctx.settleRetry(take);assert(!learning.pending.has(words[4].key),'fresh complete retry with covered final word and no checker issue clears stale mark');
learning.pending.add(words[4].key);take.issues.set('new',{key:words[4].key,state:'confirmed'});ctx.settleRetry(take);assert(learning.pending.has(words[4].key),'new confirmed mistake remains hidden');
take.issues.clear();take.retryEvidence.clear();ctx.settleRetry(take);assert(learning.pending.has(words[4].key),'no evidence does not clear word');
console.log('PASS: retry clears stale final word only after fresh coverage and no conflicting checker event.');

take.endMatch=null;take.lastMatch={index:3,clean:true};take.furthest=3;take.segmentEnd=4;take.lastAdvanceAt=1000;take.audioMs=9000;take.quietMs=0;
assert(!ctx.shouldFinalize(take),'elapsed time cannot end ongoing speech');take.quietMs=1800;assert(ctx.shouldFinalize(take),'actual pause permits near-end flush');take.quietMs=0;
take.audioMs=4000;assert(!ctx.shouldFinalize(take),'do not cut off a normally continuing recitation');
take.furthest=1;take.audioMs=20000;assert(!ctx.shouldFinalize(take),'do not finalize far from end');
console.log('PASS: near-end flush requires a real pause; no timeout promotes a missing word.');

// Prolonged ending: even a last-word lock is never permission to close a speaking microphone.
learning.pending.clear();learning.withdrawn.clear();learning.cursor=5;take.segmentEnd=4;take.lastMatch={index:4,clean:true};take.endMatch=take.lastMatch;take.reachedEndAt=1000;take.audioMs=1000;take.quietMs=0;take.noiseFloor=null;
for(let n=0;n<60;n++){ctx.sampleClock(take,new Float32Array(1600).fill(.07),16000);assert(!ctx.shouldFinalize(take),'long voiced ending was cut');}
for(let n=0;n<9;n++)ctx.sampleClock(take,new Float32Array(1600),16000);
assert(ctx.shouldFinalize(take),'pause after long ending allows flush');
take.generation=learning.generation;take.index=new Map(words.map((w,i)=>[w.key,i]));take.issues=new Map();take.errorTime=new Map();take.retryKeys=new Set();take.retryEvidence=new Set();take.correct=new Set();take.blocked=new Set();take.countedMistakes=new Set();
learning.pending.clear();learning.withdrawn.clear();learning.settled.clear();learning.covered.clear();learning.errors.clear();learning.errorCount=0;learning.cursor=0;
words[3].key='2:2:1';words[4].key='2:2:2';learning.words=words;take.index=new Map(words.map((w,i)=>[w.key,i]));
const r2=word=>({surah:2,ayah:2,word});
pos(3,10000,0,1);
ctx.onEvent(take,{type:'position',state:'locked',timeMs:11000,observed:[{word:r2(2),span:{start:r2(1),end:r2(2)},confidence:.9,per:0}]});
assert(learning.settled.has(words[0].key));
const before=learning.errorCount;err('suspected','late1',1,12000);assert(!hidden(0));err('confirmed','late1',1,13000);assert(!hidden(0));assert.equal(learning.errorCount,before);assert(journal.some(x=>x.key===words[0].key&&x.late));
ctx.onEvent(take,{type:'position',state:'locked',timeMs:14000,withdrawn:[ref(1)],observed:[{word:r2(2),span:{start:r2(1),end:r2(2)},confidence:.9,per:0}]});assert(!hidden(0),'late withdrawal cannot darken settled word');
ctx.onEvent(take,{type:'checker',state:'confirmed',id:'current',timeMs:15000,location:r2(2),errorClass:'wrong_word'});assert(hidden(4));assert.equal(learning.errorCount,before+1);
console.log('PASS: prolonged voiced ending survives; late confirmed events go to review only; active confirmed mistake stays hidden.');
