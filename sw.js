"use strict";
const VERSION = "2026.12.12.41";
const SHELL_CACHE = "quranche-shell-" + VERSION;
const DATA_CACHE = "quranche-data-a19405b1b738446f8ca8b88670c595b2170ec1c1";
const ROOT = self.registration.scope;
const TILAWA_CACHE = "quranche-tilawa-lite-2.4.0-v1";
const SHELL = ["index.html","theme-init.js?v=20261205-26","styles.css?v=20261212-41","app.js?v=20261212-41","offline.js?v=20261212-41","tilawa-learning.js?v=20261212-41","offline-manifest.json?v=20261210-28","manifest.webmanifest","quranche-icon.png","fonts/AmiriQuran-Regular.ttf","fonts/UthmanicHafs1Ver18-display.woff2","fonts/UthmanicHafs1Ver18.woff2"];
const urlFor = path => new URL(path, ROOT).href;
self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await cache.addAll(SHELL.map(path => new Request(urlFor(path), {cache:"reload"})));
  })());
});
self.addEventListener("activate", event => {
  // Keep previous shell/data caches until explicit cleanup; never erase personal data.
  event.waitUntil(self.clients.claim());
});
self.addEventListener("message", event => {
  if (event.data?.type === "QURANCHE_ACTIVATE") event.waitUntil(self.skipWaiting());
});
self.addEventListener("fetch", event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || !url.href.startsWith(ROOT)) return;
  const path = url.pathname.slice(new URL(ROOT).pathname.length);
  if (path === "version.json" || path === "sw.js") return;
  if (path.startsWith("tilawa/lite-2.4.0/")) {
    event.respondWith((async () => {
      const cache = await caches.open(TILAWA_CACHE);
      return (await cache.match(url.href)) || fetch(request);
    })());
    return;
  }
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
