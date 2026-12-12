"use strict";
const VERSION = "2026.12.12.44";
const SHELL_CACHE = "quranche-shell-" + VERSION;
const DATA_CACHE = "quranche-data-a19405b1b738446f8ca8b88670c595b2170ec1c1";
const ROOT = self.registration.scope;
const SHELL = ["index.html","theme-init.js?v=20261205-26","styles.css?v=20261212-44","app.js?v=20261212-44","offline.js?v=20261212-44","offline-manifest.json?v=20261210-28","manifest.webmanifest","quranche-icon.png","fonts/AmiriQuran-Regular.ttf","fonts/UthmanicHafs1Ver18-display.woff2","fonts/UthmanicHafs1Ver18.woff2"];
const urlFor = path => new URL(path, ROOT).href;
self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await cache.addAll(SHELL.map(path => new Request(urlFor(path), {cache:"reload"})));
  })());
});
self.addEventListener("activate", event => {
  // Retire only the removed learning engine and obsolete shells containing it.
  // Never delete Quran data caches, local notes or bookmarks.
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith("quranche-tilawa-")) { await caches.delete(name); continue; }
      if (name !== SHELL_CACHE && name.startsWith("quranche-shell-")) {
        const cache = await caches.open(name);
        if ((await cache.keys()).some(r => new URL(r.url).pathname.endsWith("/tilawa-learning.js"))) await caches.delete(name);
      }
    }
    await self.clients.claim();
  })());
});
self.addEventListener("message", event => {
  if (event.data?.type === "QURANCHE_ACTIVATE") event.waitUntil(self.skipWaiting());
});
self.addEventListener("fetch", event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || !url.href.startsWith(ROOT)) return;
  const path = url.pathname.slice(new URL(ROOT).pathname.length);
  if (path === "version.json" || path === "sw.js") return;
  if (request.mode === "navigate" && (path === "" || path === "index.html")) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      const saved = await cache.match(urlFor("index.html"));
      const target = url.searchParams.get("v");
      if (target && target !== VERSION && url.searchParams.has("refresh")) {
        try { const response = await fetch(request); if (response.ok) return response; } catch {}
      }
      return saved || fetch(request);
    })());
    return;
  }
  if (path.startsWith("data/") && path.endsWith(".json") && url.searchParams.get("v") === VERSION) {
    event.respondWith((async () => {
      const cache = await caches.open(DATA_CACHE);
      const saved = await cache.match(urlFor(path));
      // Only the explicit verified downloader writes this cache.
      return saved || fetch(request);
    })());
    return;
  }
  if (SHELL.some(item => urlFor(item) === url.href)) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      return (await cache.match(request)) || fetch(request);
    })());
  }
});
