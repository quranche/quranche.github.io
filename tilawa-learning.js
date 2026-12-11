"use strict";
(() => {
  const root = new URL("./", location.href);
  const base = new URL("tilawa/lite-2.4.0/", root);
  const modelCache = "quranche-tilawa-lite-2.4.0-v1";
  const dataCache = "quranche-data-a19405b1b738446f8ca8b88670c595b2170ec1c1";
  const manifestUrl = new URL("install.json", base).href;
  const dataManifestUrl = new URL("offline-manifest.json?v=20261210-28", root).href;
  const el = id => document.getElementById(id);
  const dialog = el("tilawaInstall"), status = el("tilawaInstallStatus"), bar = el("tilawaInstallProgress"), download = el("tilawaDownload"), back = el("tilawaBack"), mic = el("tilawaMic");
  let installed = false, entering = null, installing = false, cancelled = false, engine = null, sdk = null, warming = null, take = null, epoch = 0;
  let manifests = null;
  const say = s => status.textContent = s;
  const keyOf = ref => ref && ref.surah + ":" + ref.ayah + ":" + ref.word;
  const hex = b => Array.from(new Uint8Array(b), v => v.toString(16).padStart(2,"0")).join("");
  async function getManifest(url, cache, allowFetch) {
    let r = await cache.match(url);
    if (!r && allowFetch) { r = await fetch(url,{cache:"no-cache"}); if (!r.ok) throw Error("Список файлов недоступен"); }
    if (!r) throw Error("Нет списка установленных файлов");
    return {r, json:await r.clone().json()};
  }
  async function inventory(allowFetch) {
    const mc = await caches.open(modelCache), dc = await caches.open(dataCache);
    const m = await getManifest(manifestUrl,mc,allowFetch), d = await getManifest(dataManifestUrl,mc,allowFetch);
    if(m.json.version!=="lite-2.4.0-v1" || !Array.isArray(m.json.files) || m.json.files.length<5 || d.json.dataId!=="a19405b1b738446f8ca8b88670c595b2170ec1c1") throw Error("Неверная версия файлов");
    const assets=m.json.files.map(f=>{
      if(!/^[a-zA-Z0-9._/-]+$/.test(f.path)||f.path.split("/").includes("..")||!Number.isSafeInteger(f.bytes)||!/^[a-f0-9]{64}$/.test(f.sha256))throw Error("Неверный список модели");
      return {url:new URL(f.path,base).href,bytes:f.bytes,hash:f.sha256,cache:mc,git:false};
    });
    const data=d.json.files.filter(([p])=>/^data\/(?:chapters\.json|chapters\/\d+\.json|pages\/\d+\.json)$/.test(p)).map(([p,bytes,hash])=>({url:new URL(p,root).href,bytes,hash,cache:dc,git:true}));
    if(data.length!==719)throw Error("Неполный список страниц и сур");
    const all=[...assets,...data], mk=new Set((await mc.keys()).map(x=>x.url)), dk=new Set((await dc.keys()).map(x=>x.url));
    return {mc,dc,m,d,all,missing:all.filter(f=>!(f.git?dk:mk).has(f.url))};
  }
  async function verify(r,f) {
    if(!r.ok||r.redirected)throw Error("Не удалось загрузить файл");
    const bytes=new Uint8Array(await r.clone().arrayBuffer());
    if(bytes.length!==f.bytes)throw Error("Размер файла не совпадает");
    let payload=bytes;
    if(f.git){const prefix=new TextEncoder().encode("blob "+f.bytes+"\0");payload=new Uint8Array(prefix.length+bytes.length);payload.set(prefix);payload.set(bytes,prefix.length);}
    if(hex(await crypto.subtle.digest(f.git?"SHA-1":"SHA-256",payload))!==f.hash)throw Error("Контрольная сумма файла не совпадает");
  }
  function refresh(){mic.disabled=!installed||!engine||!learning.words.length||!!take?.stopping;mic.querySelector("span").textContent=take?"Стоп":"Читать";mic.setAttribute("aria-label",take?"Остановить чтение":"Начать чтение");mic.setAttribute("aria-pressed",String(!!take));lesson.Reset.disabled=!!take?.stopping;lesson.Menu.disabled=!!take?.stopping;}
  async function warm(){
    if(engine)return;
    if(warming)return warming;
    warming=(async()=>{
      lesson.Status.textContent="Подготовка Tilawa Lite…";
      sdk=await import(new URL("sdk.mjs",base).href);
      // The service worker serves the verified model files; avoid storing a second permanent copy.
      const storage={async get(){return null;},async put(){},async keys(){return [];},async delete(){}};
      engine=await sdk.createTilawa({tier:"lite",assetBase:new URL("v3/",base).href,providers:["wasm"],threads:1,telemetry:false,recordEvidence:false,storage});
      if(engine.model.tier!=="lite")throw Error("Неверная модель");
      lesson.Status.textContent="Нажмите «Начать чтение»";
    })().catch(e=>{engine=null;lesson.Status.textContent="Tilawa не запустилась: "+(e.message||"ошибка модели");}).finally(()=>{warming=null;refresh();});
    return warming;
  }
  async function enter(){
    if(entering)return entering;
    if(installing){document.body.classList.add("tilawa-not-installed");if(!dialog.open)dialog.showModal();return;}
    const token=++epoch;
    document.body.classList.add("tilawa-not-installed");
    installed=false;refresh();
    entering=(async()=>{
      try{
        if(!("caches" in window)||!crypto.subtle||!("serviceWorker" in navigator))throw Error("Офлайн-режим не поддерживается");
        await navigator.serviceWorker.ready;
        if(!navigator.serviceWorker.controller)throw Error("Перезапустите приложение, чтобы активировать офлайн-режим");
        let inv;
        try{inv=await inventory(false);}catch{inv=null;}
        if(token!==epoch||state.activeView!=="learning")return;
        if(inv&&!inv.missing.length){await ready();return;}
        if(!dialog.open)dialog.showModal();
        say("Для обучения необходимо установить модель и страницы.");
        download.disabled=false;download.textContent="Установить";
        try{manifests=await inventory(true);const bytes=manifests.missing.reduce((n,f)=>n+f.bytes,0);say("Осталось загрузить "+(bytes/1e6).toFixed(1)+" МБ.");}catch{say("Подключитесь к интернету для установки.");}
      }catch(e){if(token!==epoch)return;if(!dialog.open)dialog.showModal();say(e.message);download.disabled=true;}
    })().finally(()=>{entering=null;});
    return entering;
  }
  async function ready(){
    installed=true;document.body.classList.remove("tilawa-not-installed");
    if(dialog.open)dialog.close();
    if(state.activeView!=="learning")return;
    prepareLearning();await warm();refresh();
  }
  download.addEventListener("click",async()=>{
    if(installing)return;
    installing=true;cancelled=false;download.disabled=true;bar.hidden=false;
    try{
      navigator.storage?.persist?.().catch(()=>{});
      const inv=await inventory(true);
      const total=inv.all.reduce((n,f)=>n+f.bytes,0);let done=total-inv.missing.reduce((n,f)=>n+f.bytes,0);
      bar.max=total;bar.value=done;
      // Model is large: download sequentially. Quran page data is also verified.
      async function save(f){
        if(cancelled)throw Error("Установка остановлена");
        const r=await fetch(f.url,{cache:"no-cache",credentials:"same-origin"});await verify(r,f);await f.cache.put(f.url,r);
        done+=f.bytes;bar.value=done;say("Установка: "+Math.floor(done/total*100)+"%");
      }
      for(const f of inv.missing.filter(f=>!f.git))await save(f);
      const pages=inv.missing.filter(f=>f.git);let next=0,failure=null;
      await Promise.all(Array.from({length:6},async()=>{while(!failure&&next<pages.length){try{await save(pages[next++]);}catch(e){failure=e;}}}));
      if(failure)throw failure;
      await inv.mc.put(manifestUrl,inv.m.r);await inv.mc.put(dataManifestUrl,inv.d.r);
      if((await inventory(false)).missing.length)throw Error("Не все файлы сохранены");
      if(!cancelled&&state.activeView==="learning")await ready();
    }catch(e){say("Установка не завершена. "+(e.name==="QuotaExceededError"?"Недостаточно места.":e.message));download.textContent="Продолжить";}
    finally{installing=false;download.disabled=false;}
  });
  back.addEventListener("click",()=>{cancelled=true;setActiveView("reader");});
  dialog.addEventListener("cancel",e=>{e.preventDefault();cancelled=true;setActiveView("reader");});
  // An error and the reading position are independent: advancing the cursor must never reveal an outstanding mistake.
  function onEvent(t,e){
    if(take!==t||t.generation!==learning.generation||state.activeView!=="learning")return;
    if(e.type==="checker"){
      if(t.stats){const type=e.errorClass+":"+e.state;t.stats[type]=(t.stats[type]||0)+1;}
      const k=keyOf(e.location);
      if(!t.index.has(k)||typeof e.id!=="string")return;
      const i=t.index.get(k);
      const old=t.issues.get(e.id);
      if(old && ["confirmed","resolved","uncertain"].includes(old.state))return;
      t.issues.set(e.id,{key:k,state:e.state,time:e.timeMs,due:!!e.due});
      // A settled word stays visible. Late judgments remain reviewable, not a new blocking error.
      if(learning.settled.has(k)&&!learning.pending.has(k)){
        if(e.state==="confirmed"){recordLearningIssue(t,e,learning.words[i],{late:true});}
        refreshLearning();return;
      }
      // Tilawa documents bare suspected as internal, not for display. Only a due omission or a confirmed error blocks.
      if((e.state==="suspected"&&e.due)||e.state==="confirmed"){
        t.blocked.add(k);t.correct.delete(k);t.retryEvidence?.delete(k);
        learning.pending.add(k);learning.words[i].hint=false;
        t.errorTime.set(k,e.timeMs);
        if(e.due)learning.due.add(k);
      }
      if(e.state==="confirmed" || (e.state==="resolved" && old?.state==="suspected" && old.due)){
        learning.due.delete(k);
        if(!t.countedMistakes.has(e.id)){
          t.countedMistakes.add(e.id);learning.errorCount++;
          learning.errors.add(k);learning.history.add(k);
          try{navigator.vibrate?.(45);}catch{}
          storeLearningHistory();
          recordLearningIssue(t,e,learning.words[i]);
          const kind=e.errorClass||"";
          lesson.Status.textContent=kind==="wrong_word"?"Неправильное слово · повторите":kind==="added_word"?"Лишнее слово · повторите":kind==="omitted_word"||kind==="skipped_passage"?"Пропуск · повторите":kind==="short_vowel"?"Огласовка · повторите":kind.startsWith("consonant_")?"Произношение буквы · повторите":"Произношение · повторите";
        }
      }
      if(e.state==="resolved"||e.state==="uncertain"){
        const other=[...t.issues.values()].some(x=>x.key===k&&((x.state==="suspected"&&x.due)||x.state==="confirmed"));
        if(!other){
          learning.due.delete(k);
          if(e.state==="uncertain"&&!learning.errors.has(k)) lesson.Status.textContent="Не удалось уверенно проверить слово · повторите";
          // Resolved means corrected. Uncertain is not a mistake: never leave a phantom blocking issue.
          if(e.state==="resolved" || !learning.errors.has(k)){
            learning.pending.delete(k);t.blocked.delete(k);t.errorTime.delete(k);
            if(e.state==="resolved"){correctLearningIssue(k);lesson.Status.textContent="Слушаю чтение · офлайн";}
          }
        }
      }
      refreshLearning();
      return;
    }
    if(e.type!=="position")return;
    for(const ref of e.withdrawn||[]){const k=keyOf(ref),i=t.index.get(k);if(i!==undefined){t.correct.delete(k);learning.covered.delete(k);if(!learning.settled.has(k))learning.withdrawn.add(k);}}
    const o=e.observed?.[0];
    const expected=keyOf(e.expected);
    if(e.state!=="locked"||e.hold||e.spanHold||!o){
      if(t.index.has(expected))learning.reading=expected;
      refreshLearning();return;
    }
    const k=keyOf(o.word), i=t.index.get(k);
    if(i===undefined)return;
    learning.reading=k;
    learning.cursor=Math.max(learning.cursor,i+1);
    const spanStart=t.index.get(keyOf(o.span?.start));
    if(spanStart!==undefined)for(let n=spanStart;n<=i;n++){const key=learning.words[n].key;learning.withdrawn.delete(key);learning.covered.add(key);}
    sealPassedAyahs(i);
    t.lastMatch={index:i,clean:o.per===0,time:e.timeMs};
    if(t.furthest==null||i>t.furthest){t.furthest=i;t.lastAdvanceAt=t.audioMs??0;}
    if(i===t.segmentEnd)t.endMatch=t.lastMatch;
    else if(t.endMatch){t.endMatch=null;t.reachedEndAt=null;}
    if(t.retryKeys&&spanStart!==undefined){
      for(let n=spanStart;n<=i;n++){
        const key=learning.words[n].key;
        if(t.retryKeys.has(key)&&(n===i||o.per===0))t.retryEvidence.add(key);
      }
    }
    if(i===t.segmentEnd && t.reachedEndAt==null)t.reachedEndAt=t.audioMs??0;
    // Exact fresh evidence of the word itself, not a cursor jump or a later word, can clear a blocked word.
    const lo=t.index.get(keyOf(o.span?.start)), hi=t.index.get(keyOf(o.span?.end));
    const exact=o.per===0&&lo!==undefined&&hi!==undefined&&lo<=i&&i<=hi;
    if(exact){
      if(learning.pending.has(k)&&e.timeMs>(t.errorTime.get(k)??-1)){
        const activeIssue=[...t.issues.values()].some(x=>x.key===k&&x.state==="suspected"&&x.due);
        if(!activeIssue){
          lesson.Status.textContent="Слушаю чтение · офлайн";
          learning.pending.delete(k);learning.due.delete(k);t.blocked.delete(k);t.errorTime.delete(k);correctLearningIssue(k);
          if(!learning.errors.has(k)){learning.history.delete(k);learning.prior.delete(k);storeLearningHistory();}
        }
      }
      for(let n=lo;n<=Math.min(hi,i);n++){
        const key=learning.words[n].key;
        if(!learning.pending.has(key)&&!t.blocked.has(key))t.correct.add(key);
      }
    }
    refreshLearning();
  }
  function sealPassedAyahs(index){
    const words=learning.words, ayah=words[index].key.split(":").slice(0,2).join(":");
    let start=index;while(start>0&&words[start-1].key.startsWith(ayah+":"))start--;
    // Give the checker at least one following word before freezing a preceding ayah.
    if(index===start)return;
    for(let n=0;n<start;n++){
      const k=words[n].key;
      if(learning.covered.has(k)&&!learning.pending.has(k)&&!learning.withdrawn.has(k))learning.settled.add(k);
    }
  }
  // One live microphone transport; only recognition sessions rotate. Audio pushes are serialized,
  // so page loading cannot feed a disposed session or lose queued microphone blocks.
  const policy={confirm:{after:"next-word"},countSelfCorrections:true,minConfidence:0.6,pronunciation:true};
  function beginSegment(t,start,{retry=false}={}){
    const [surah,ayah]=learning.words[start].key.split(":").map(Number);
    let from=start;while(from>0&&learning.words[from-1].key.startsWith(surah+":"+ayah+":"))from--;
    let end=start;while(end+1<learning.words.length&&learning.words[end+1].key.startsWith(surah+":"))end++;
    t.session=engine.startMemorization({surah,fromAyah:ayah,toAyah:Number(learning.words[end].key.split(":")[1])},policy);
    t.generation=learning.generation;t.index=new Map(learning.words.slice(from,end+1).map((w,i)=>[w.key,from+i]));
    t.segmentEnd=end;t.lastMatch=null;t.endMatch=null;t.reachedEndAt=null;t.audioMs=0;t.quietMs=0;t.noiseFloor=null;t.furthest=null;t.lastAdvanceAt=0;t.blocked=new Set([...learning.pending,...learning.withdrawn]);
    t.retryKeys=retry?new Set([...learning.pending,...learning.withdrawn]):new Set();t.retryEvidence=new Set();t.journalSegment=Date.now().toString(36)+"-"+Math.random().toString(36).slice(2);t.correct=new Set();
    t.issues=new Map();t.errorTime=new Map();t.countedMistakes=new Set();
    learning.reading=learning.words[start].key;
    t.unsubscribe=t.session.subscribe(e=>onEvent(t,e));
    refreshLearning();refresh();
  }
  function finishHistory(t){
    if(t.generation!==learning.generation||t.failed)return;
    for(const k of t.correct)if(!t.blocked.has(k)&&!learning.errors.has(k)){learning.history.delete(k);learning.prior.delete(k);}
    storeLearningHistory();
  }
  function settleRetry(t){
    // Fresh declared-ayah pass: accept only covered words without a new unresolved or uncertain checker event.
    // Whole-span PER is not a per-word verdict; a fresh complete pass can correct old false positives.
    if(!completion(t)||!t.retryKeys)return;
    for(const k of t.retryKeys){
      if(!t.retryEvidence.has(k))continue;
      const disputed=[...t.issues.values()].some(x=>x.key===k&&x.state!=="resolved");
      if(disputed)continue;
      learning.pending.delete(k);learning.withdrawn.delete(k);learning.due.delete(k);t.blocked.delete(k);correctLearningIssue(k);
    }
    refreshLearning();
  }
  async function finishSegment(t){
    const s=t.session;if(!s)return;
    try{if(s.state==="active")await s.end();settleRetry(t);}finally{finishHistory(t);t.unsubscribe?.();s.dispose();t.session=null;}
  }
  function completion(t){
    const match=t.endMatch||t.lastMatch;
    return !!match && match.index===t.segmentEnd && learning.cursor>=t.segmentEnd+1 && learning.words.length>0;
  }
  function shouldFinalize(t){
    // Position is not proof of the end of speech. Never close a live passage only because time has elapsed.
    if(!completion(t)){
      const furthest=t.furthest??t.lastMatch?.index;
      return furthest!=null&&furthest>=t.segmentEnd-2&&t.quietMs>=(furthest===t.segmentEnd-2?2300:1800);
    }
    return t.reachedEndAt!=null&&t.quietMs>=900&&(t.audioMs-t.reachedEndAt>=900);
  }
  function sampleClock(t,samples,rate){
    if(!samples.length||!rate)return;
    const ms=samples.length*1000/rate;let sum=0;
    for(let i=0;i<samples.length;i++)sum+=samples[i]*samples[i];
    const rms=Math.sqrt(sum/samples.length);
    t.audioMs+=ms;
    // Learn the low-level background, never raise the floor from sustained loud recitation.
    if(rms<=0.012)t.noiseFloor=t.noiseFloor==null?rms:Math.min(t.noiseFloor,rms);
    const threshold=Math.max(0.012,Math.min(0.02,(t.noiseFloor??0)*2.5));
    t.quietMs=rms<threshold?t.quietMs+ms:0;
  }
  async function advance(t){
    if(take!==t||t.stopping||state.activeView!=="learning"||!shouldFinalize(t))return;
    const next=t.segmentEnd+1;
    // Automatic page completion and retries never bring the controls back over the Quran.
    setLearningChrome(false);
    t.lastFinalization={page:learning.page,audioMs:t.audioMs,quietMs:t.quietMs};
    await finishSegment(t);
    if(take!==t||t.stopping||state.activeView!=="learning")return;
    // end() may produce a late error. Stay on the page and listen again at the outstanding ayah.
    if(learning.pending.size||learning.withdrawn.size){
      const index=learning.words.findIndex(w=>learning.pending.has(w.key)||learning.withdrawn.has(w.key));
      beginSegment(t,Math.max(0,index),{retry:true});lesson.Status.textContent="Повторите аят целиком с начала";return;
    }
    // A buffered final word may appear only in end(). Without it, stay on the page.
    if(!completion(t)){beginSegment(t,t.segmentEnd,{retry:true});lesson.Status.textContent="Последнее слово не распознано · повторите последний аят целиком";return;}
    if(next<learning.words.length){beginSegment(t,next);return;}
    if(learning.page>=MAX_QURAN_PAGE){
      t.finished=true;learning.reading=null;refreshLearning();lesson.Status.textContent="Коран прочитан · нажмите «Стоп»";return;
    }
    setLearningChrome(false);
    if(!await loadLearningPage(learning.page+1,{continuous:true}))throw Error("Не удалось открыть следующую страницу");
    if(take===t&&!t.stopping&&state.activeView==="learning"){beginSegment(t,0);lesson.Status.textContent="Слушаю чтение · офлайн";}
  }
  function enqueue(t,fn){
    const result=t.queue.then(fn);t.queue=result.catch(()=>{});return result;
  }
  function navigate(number){
    const t=take;if(!t)return loadLearningPage(number,{continuous:true});
    if(t.stopping)return Promise.resolve(false);
    // Keep the stream open even on a manual swipe or surah selection.
    return enqueue(t,async()=>{
      if(take!==t||t.stopping)return false;
      await finishSegment(t);
      if(take!==t||t.stopping||state.activeView!=="learning")return false;
      t.finished=false;
      const ok=await loadLearningPage(number,{continuous:true});
      if(!ok){beginSegment(t,Math.min(learning.cursor,learning.words.length-1));return false;}
      if(take===t&&!t.stopping){beginSegment(t,0);lesson.Status.textContent="Слушаю чтение · офлайн";}
      return true;
    }).catch(()=>{t.failed=true;stop();return false;});
  }
  async function stop(){
    const t=take;if(!t)return;
    if(t.stopping)return t.stopping;
    // Mark synchronously; queued page rotations cannot reopen a segment once Stop was pressed.
    t.stopRequested=true;
    t.stopping=Promise.resolve().then(async()=>{
      try{if(t.microphone)await t.microphone.stop();else{t.prepared?.release();await t.queue;await finishSegment(t);}}
      catch{t.failed=true;}
      finally{
        if(take===t){
          if(t.session){t.unsubscribe?.();t.session.dispose();}
          take=null;learning.reading=null;learning.due.clear();refreshLearning();refresh();if(document.getElementById("learningJournal").open)renderLearningJournal();
          if(state.activeView==="learning")lesson.Status.textContent=t.failed?"Распознавание прервано.":"Чтение остановлено";
        }
      }
    });
    refresh();return t.stopping;
  }
  mic.addEventListener("click",()=>{
    if(take){stop();return;}
    if(!engine||!installed||!learning.words.length)return;
    if(learning.cursor>=learning.words.length&&!learning.pending.size&&!learning.withdrawn.size)resetLearningPass();
    let prepared,t;
    try{
      prepared=sdk.prepareMicrophone();
      const pendingIndex=learning.words.findIndex(w=>learning.pending.has(w.key)||learning.withdrawn.has(w.key));
      const start=pendingIndex>=0?pendingIndex:Math.min(learning.cursor,learning.words.length-1);
      t={prepared,session:null,queue:Promise.resolve(),microphone:null,failed:false,finished:false,stopRequested:false,stats:Object.create(null)};
      learning.revealed=false;learning.words.forEach(w=>{w.hint=false;});
      take=t;beginSegment(t,start,{retry:pendingIndex>=0});
      // The SDK microphone keeps a reference to this transport rather than a single page session.
      const transport={
        get state(){return t.stopRequested?"ending":"active";},
        pushAudio(samples,rate){
          return enqueue(t,async()=>{
            if(take!==t||t.stopRequested||t.finished||!t.session)return [];
            sampleClock(t,samples,rate);
            const events=await t.session.pushAudio(samples,rate);
            if(!t.stopRequested&&shouldFinalize(t))await advance(t);
            return events;
          });
        },
        end(){return enqueue(t,async()=>{await finishSegment(t);return [];});}
      };
      lesson.Status.textContent="Подключение микрофона…";
      setLearningChrome(false);
      engine.listen(transport,{prepared,onError:()=>{t.failed=true;stop();}}).then(async m=>{
        if(take!==t||t.stopping){await m.stop().catch(()=>{});return;}
        t.microphone=m;lesson.Status.textContent="Слушаю чтение · офлайн";
      }).catch(()=>{t.failed=true;prepared.release();stop().then(()=>{if(state.activeView==="learning"){setLearningChrome(true);lesson.Status.textContent="Микрофон недоступен. Проверьте разрешение и повторите.";}});});
    }catch(e){prepared?.release();t?.session?.dispose();take=null;refresh();setLearningChrome(true);lesson.Status.textContent="Не удалось начать чтение: "+e.message;}
  });
  function leave(){epoch++;cancelled=true;stop();if(dialog.open)dialog.close();document.body.classList.remove("tilawa-not-installed");}
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")stop();});
  window.addEventListener("pagehide",()=>{take?.prepared?.release();stop();});
  window.quranTilawa={enter,leave,stop,refresh,navigate,active:()=>!!take,diagnostics:()=>take?{events:{...take.stats},lastMatch:take.lastMatch,segmentEnd:take.segmentEnd,openIssues:learning.pending.size,withdrawn:learning.withdrawn.size,quietMs:take.quietMs,audioMs:take.audioMs,lastFinalization:take.lastFinalization??null}:null};
  if(state.activeView==="learning")enter();
})();
