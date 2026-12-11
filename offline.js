"use strict";
(() => {
  const VERSION = "2026.12.11.36";
  const DATA_ID = "a19405b1b738446f8ca8b88670c595b2170ec1c1";
  const CACHE = "quranche-data-" + DATA_ID;
  const ROOT = new URL("./", location.href);
  const el = id => document.getElementById(id);
  const dialog = el("offlineDialog"), open = el("offlineOpen"), close = el("offlineClose");
  const status = el("offlineStatus"), progress = el("offlineProgress"), start = el("offlineStart"), remove = el("offlineRemove");
  const supported = "serviceWorker" in navigator && "caches" in window && !!window.crypto?.subtle;
  let registration, manifestPromise, busy = false;
  const urlFor = path => new URL(path, ROOT).href;
  const say = message => { status.textContent = message; };
  const display = (count, total) => {
    progress.max = total || 1; progress.value = count;
    progress.hidden = total === 0;
  };
  const setBusy = value => { busy = value; start.disabled = value; remove.disabled = value; };
  const withLock = fn => navigator.locks
    ? navigator.locks.request("quranche-offline-data", {ifAvailable:true}, lock => {
        if (!lock) throw Error("Загрузка уже открыта в другой вкладке.");
        return fn();
      }) : fn();
  const ready = supported ? navigator.serviceWorker.register(urlFor("sw.js"), {updateViaCache:"none"})
    .then(async reg => { registration = reg; await navigator.serviceWorker.ready; return reg; })
    : Promise.reject(Error("Офлайн-режим не поддерживается этим браузером."));
  ready.catch(() => {});
  function manifest() {
    if (!manifestPromise) manifestPromise = (async () => {
      await ready;
      const response = await fetch(urlFor("offline-manifest.json?v=20261210-28"));
      if (!response.ok) throw Error("Не удалось получить список файлов.");
      const m = await response.json();
      if (m.format !== 1 || m.dataId !== DATA_ID || !Array.isArray(m.files) || m.files.length !== 3554) throw Error("Список файлов не соответствует версии.");
      return m;
    })().catch(error => { manifestPromise = null; throw error; });
    return manifestPromise;
  }
  async function inventory(m) {
    const cache = await caches.open(CACHE);
    const keys = new Set((await cache.keys()).map(request => request.url));
    return {cache, missing:m.files.filter(([path]) => !keys.has(urlFor(path)))};
  }
  async function refresh() {
    if (busy) return;
    try {
      const m = await manifest(), {missing} = await inventory(m);
      const count = m.files.length - missing.length;
      display(count,m.files.length);
      const complete = !missing.length;
      start.hidden = complete;
      remove.hidden = count === 0;
      start.textContent = count ? "Продолжить загрузку" : "Загрузить Коран";
      say(complete ? "Коран загружен. Все страницы, суры, переводы и сноски доступны без сети."
        : count ? "Сохранено " + count + " из " + m.files.length + " файлов."
        : "Размер данных: около " + (m.bytes/1000000).toFixed(1) + " МБ. Загрузите один раз для чтения без интернета.");
    } catch (error) {
      say(supported ? "Офлайн-режим пока недоступен. Откройте приложение с интернетом и повторите." : error.message);
      start.hidden = !supported; remove.hidden = true;
    }
  }
  async function verify(response, size, hash) {
    if (!response.ok || response.redirected) throw Error("Не удалось загрузить файл.");
    const body = new Uint8Array(await response.clone().arrayBuffer());
    if (body.length !== size) throw Error("Размер файла не совпадает.");
    const prefix = new TextEncoder().encode("blob " + size + "\0");
    const payload = new Uint8Array(prefix.length + body.length);
    payload.set(prefix); payload.set(body,prefix.length);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-1",payload));
    const actual = Array.from(digest,byte=>byte.toString(16).padStart(2,"0")).join("");
    if (actual !== hash) throw Error("Контрольная сумма файла не совпадает.");
  }
  start.addEventListener("click", async () => {
    if (busy) return;
    setBusy(true);
    // Request persistence, but lack of permission must not prevent use.
    try { navigator.storage?.persist?.().catch(()=>{}); } catch {}
    try {
      await withLock(async () => {
        const m = await manifest(), {cache,missing} = await inventory(m);
        if (!navigator.onLine && missing.length) throw Error("Нет подключения к интернету.");
        let count = m.files.length - missing.length, cursor = 0, failure = null;
        display(count,m.files.length);
        const worker = async () => {
          while (!failure && cursor < missing.length) {
            const [path,size,hash] = missing[cursor++];
            try {
              const response = await fetch(urlFor(path), {cache:"no-cache",credentials:"same-origin"});
              await verify(response,size,hash);
              await cache.put(urlFor(path),response);
              count++;
              display(count,m.files.length);
              say("Загрузка: " + Math.floor(count/m.files.length*100) + "% · " + count + " из " + m.files.length);
            } catch (error) { failure = error; }
          }
        };
        await Promise.all(Array.from({length:8},worker));
        if (failure) throw failure;
        if ((await inventory(m)).missing.length) throw Error("Не все файлы сохранены.");
      });
      setBusy(false); await refresh();
    } catch (error) {
      setBusy(false); await refresh();
      say("Загрузка прервана. Сохранённые файлы не потеряны. " + (error.name === "QuotaExceededError" ? "Недостаточно памяти." : error.message) + " Повторите при стабильном соединении.");
    }
  });
  remove.addEventListener("click", async () => {
    if (busy || !confirm("Удалить загруженные файлы Корана? Заметки, закладки и позиция чтения сохранятся.")) return;
    setBusy(true);
    try { await withLock(() => caches.delete(CACHE)); setBusy(false); await refresh(); }
    catch (error) { setBusy(false); say(error.message); }
  });
  open.addEventListener("click", () => { if (!dialog.open) dialog.showModal(); refresh(); });
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
  window.addEventListener("online", refresh);
  window.quranOffline = {
    async prepareUpdate() {
      if (!supported) return;
      if (busy) throw Error("Дождитесь завершения офлайн-загрузки.");
      const reg = registration || await ready;
      await reg.update();
      if (reg.installing) await new Promise((resolve,reject) => {
        const worker = reg.installing;
        const timer = setTimeout(()=>reject(Error("Не удалось подготовить обновление.")),20000);
        const check = () => {
          if (worker.state === "installed" || worker.state === "activated") { clearTimeout(timer); resolve(); }
          if (worker.state === "redundant") { clearTimeout(timer); reject(Error("Обновление не установлено.")); }
        };
        worker.addEventListener("statechange",check); check();
      });
      if (reg.waiting) await new Promise((resolve,reject) => {
        const timer = setTimeout(()=>{navigator.serviceWorker.removeEventListener("controllerchange",changed);reject(Error("Не удалось активировать обновление."));},20000);
        const changed = () => {clearTimeout(timer);navigator.serviceWorker.removeEventListener("controllerchange",changed);resolve();};
        navigator.serviceWorker.addEventListener("controllerchange",changed);
        reg.waiting.postMessage({type:"QURANCHE_ACTIVATE"});
      });
    }
  };
})();
