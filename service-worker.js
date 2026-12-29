const CACHE_NAME = "achapot-shell-v1";
const APP_SHELL = ["/"];
const CACHEABLE_ASSETS = new Set([
  "/manifest.webmanifest",
  "/achapot-icon-192.png",
  "/achapot-icon-512.png",
  "/achapot-icon.svg",
  "/achapot-noodle.svg"
]);

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(cacheNames => Promise.all(
        cacheNames
          .filter(cacheName => cacheName.startsWith("achapot-shell-") && cacheName !== CACHE_NAME)
          .map(cacheName => caches.delete(cacheName))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok && url.pathname === "/") {
          try {
            const cache = await caches.open(CACHE_NAME);
            await cache.put("/", response.clone());
          } catch (error) {
            console.error("Could not refresh the ACHAPOT offline app shell.", error);
          }
        }
        return response;
      } catch (error) {
        const cachedShell = await caches.match("/");
        if (cachedShell) return cachedShell;
        throw error;
      }
    })());
    return;
  }

  if (!CACHEABLE_ASSETS.has(url.pathname)) return;
  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.ok) {
        try {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
        } catch (error) {
          console.error("Could not refresh an ACHAPOT offline asset.", error);
        }
      }
      return response;
    } catch (error) {
      const cachedAsset = await caches.match(request);
      if (cachedAsset) return cachedAsset;
      throw error;
    }
  })());
});
