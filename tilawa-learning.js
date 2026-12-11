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
  function refresh(){mic.disabled=!installed||!engine||!learning.words.length||!!take?.stopping;mic.querySelector("span").textContent=take?"Стоп":"Читать";mic.setAttribute("aria-label",take?"Остановить чтение":"Начать чтение");mic.setAttribute("aria-pressed",String(!!take));lesson.Reset.disabled=!!take;lesson.Menu.disabled=!!take;}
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
      const k=keyOf(e.location);
      if(!t.index.has(k)||typeof e.id!=="string")return;
      const i=t.index.get(k);
      const old=t.issues.get(e.id);
      if(old && ["confirmed","resolved","uncertain"].includes(old.state))return;
      t.issues.set(e.id,{key:k,state:e.state,time:e.timeMs,due:!!e.due});
      if(e.state==="suspected"||e.state==="confirmed"){
        t.blocked.add(k);t.correct.delete(k);
        learning.pending.add(k);learning.words[i].hint=false;
        t.errorTime.set(k,e.timeMs);
        if(e.due)learning.due.add(k);
      }
      if(e.state==="confirmed"){
        learning.due.delete(k);
        if(!t.countedMistakes.has(e.id)){
          t.countedMistakes.add(e.id);learning.errorCount++;
          learning.errors.add(k);learning.history.add(k);
          try{navigator.vibrate?.(45);}catch{}
          storeLearningHistory();
          const kind=e.errorClass||"";
          lesson.Status.textContent=kind==="wrong_word"?"Неправильное слово · повторите":kind==="added_word"?"Лишнее слово · повторите":kind==="omitted_word"||kind==="skipped_passage"?"Пропуск · повторите":kind==="short_vowel"?"Огласовка · повторите":kind.startsWith("consonant_")?"Произношение буквы · повторите":"Произношение · повторите";
        }
      } else if(e.state==="resolved"||e.state==="uncertain"){
        const other=[...t.issues.values()].some(x=>x.key===k&&(x.state==="suspected"||x.state==="confirmed"));
        if(!other){
          learning.due.delete(k);
          if(e.state==="uncertain"&&!learning.errors.has(k)) lesson.Status.textContent="Не удалось уверенно проверить слово · повторите";
          // A resolved issue is withdrawn by the engine. Uncertain audio isn't proof of a correct word.
          if(e.state==="resolved"&&!learning.errors.has(k)){
            learning.pending.delete(k);t.blocked.delete(k);t.errorTime.delete(k);
          }
        }
      }
      refreshLearning();
      return;
    }
    if(e.type!=="position")return;
    const o=e.observed?.[0];
    const expected=keyOf(e.expected);
    if(e.state!=="locked"||e.hold||e.spanHold||!o||o.prefix||o.confidence<0.7){
      if(t.index.has(expected))learning.reading=expected;
      refreshLearning();return;
    }
    const k=keyOf(o.word), i=t.index.get(k);
    if(i===undefined)return;
    learning.reading=k;
    learning.cursor=Math.max(learning.cursor,i+1);
    // Exact fresh evidence of the word itself, not a cursor jump or a later word, can clear a blocked word.
    const lo=t.index.get(keyOf(o.span?.start)), hi=t.index.get(keyOf(o.span?.end));
    const exact=o.confidence>=0.85&&o.per===0&&lo!==undefined&&hi!==undefined&&lo<=i&&i<=hi;
    if(exact){
      if(learning.pending.has(k)&&e.timeMs>(t.errorTime.get(k)??-1)){
        const activeIssue=[...t.issues.values()].some(x=>x.key===k&&x.state==="suspected");
        if(!activeIssue){
          lesson.Status.textContent="Слушаю чтение · офлайн";
          learning.pending.delete(k);learning.due.delete(k);t.blocked.delete(k);t.errorTime.delete(k);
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
  async function stop(){
    const t=take;if(!t)return;
    if(t.stopping)return t.stopping;
    t.stopping=(async()=>{
      try{if(t.microphone)await t.microphone.stop();else{t.prepared?.release();await t.session.end();}}
      catch{t.failed=true;}
      finally{
        if(take===t){
          if(!t.failed&&t.generation===learning.generation){
            for(const k of t.correct)if(!t.blocked.has(k)&&!learning.errors.has(k)){learning.history.delete(k);learning.prior.delete(k);}
            storeLearningHistory();
          }
          t.unsubscribe?.();t.session.dispose();take=null;learning.reading=null;learning.due.clear();refreshLearning();refresh();
          if(state.activeView==="learning")lesson.Status.textContent=t.failed?"Распознавание прервано.":"Чтение остановлено";
        }
      }
    })();
    refresh();return t.stopping;
  }
  mic.addEventListener("click",()=>{
    if(take){stop();return;}
    if(!engine||!installed||!learning.words.length)return;
    if(learning.cursor>=learning.words.length&&!learning.pending.size){resetLearningPass();}
    let prepared,session,t;
    try{
      // Open the microphone synchronously inside the user gesture (Safari).
      prepared=sdk.prepareMicrophone();
      const pendingIndex=learning.words.findIndex(w=>learning.pending.has(w.key));
      const start=pendingIndex>=0?pendingIndex:Math.min(learning.cursor,learning.words.length-1);
      const [surah,ayah]=learning.words[start].key.split(":").map(Number);
      let from=start;while(from>0&&learning.words[from-1].key.startsWith(surah+":"+ayah+":"))from--;
      let end=start;while(end+1<learning.words.length&&learning.words[end+1].key.startsWith(surah+":"))end++;
      const toAyah=Number(learning.words[end].key.split(":")[1]);
      session=engine.startMemorization({surah,fromAyah:ayah,toAyah},{confirm:{after:"delay",ms:900},minConfidence:0.6,pronunciation:true});
      t={prepared,session,generation:learning.generation,index:new Map(learning.words.slice(from,end+1).map((w,i)=>[w.key,from+i])),blocked:new Set(learning.pending),correct:new Set(),issues:new Map(),errorTime:new Map(),countedMistakes:new Set(),microphone:null,failed:false};
      learning.revealed=false;learning.words.forEach(w=>{w.hint=false;});learning.reading=learning.words[start].key;
      take=t;t.unsubscribe=session.subscribe(e=>onEvent(t,e));refreshLearning();refresh();
      lesson.Status.textContent="Подключение микрофона…";
      engine.listen(session,{prepared,onError:()=>{t.failed=true;stop();}}).then(async m=>{
        if(take!==t||t.stopping){await m.stop().catch(()=>{});return;}
        t.microphone=m;lesson.Status.textContent="Слушаю чтение · офлайн";
      }).catch(()=>{t.failed=true;prepared.release();stop().then(()=>{if(state.activeView==="learning")lesson.Status.textContent="Микрофон недоступен. Проверьте разрешение и повторите.";});});
    }catch(e){prepared?.release();session?.dispose();take=null;refresh();lesson.Status.textContent="Не удалось начать чтение: "+e.message;}
  });
  function leave(){epoch++;cancelled=true;stop();if(dialog.open)dialog.close();document.body.classList.remove("tilawa-not-installed");}
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")stop();});
  window.addEventListener("pagehide",()=>{take?.prepared?.release();stop();});
  window.quranTilawa={enter,leave,stop,refresh,active:()=>!!take};
  if(state.activeView==="learning")enter();
})();
