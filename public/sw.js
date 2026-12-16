/* global self, caches, clients, fetch, Response */
"use strict";

const CACHE_PREFIX = "pactora-public-shell-";
const CACHE_NAME = CACHE_PREFIX + "v1";
const PRECACHE_URLS = [
  "/offline",
  "/icons/pactora-192.svg",
  "/icons/pactora-512.svg",
];
const STATIC_PATHS = new Set([
  "/manifest.webmanifest",
  "/icons/pactora-192.svg",
  "/icons/pactora-512.svg",
]);

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map(key => caches.delete(key)),
      ))
      .then(() => clients.claim()),
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok && url.pathname === "/") {
          const cache = await caches.open(CACHE_NAME);
          await cache.put("/", response.clone());
        }
        return response;
      } catch {
        const cache = await caches.open(CACHE_NAME);
        if (url.pathname === "/") {
          const cachedHome = await cache.match("/");
          if (cachedHome) return cachedHome;
        }
        return (await cache.match("/offline")) || Response.error();
      }
    })());
    return;
  }

  const isNextStatic = url.pathname.startsWith("/_next/static/");
  const isPublicAsset = STATIC_PATHS.has(url.pathname);
  if (!isNextStatic && !isPublicAsset) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;

    const response = await fetch(request);
    if (response.ok && response.type === "basic") {
      await cache.put(request, response.clone());
      const keys = await cache.keys();
      if (keys.length > 120) await cache.delete(keys[0]);
    }
    return response;
  })());
});
