// Daymark guest workspace offline support. Authenticated pages, cookies and API
// responses are never cached by this worker.
const CACHE = "daymark-public-v2-2";
const publicFiles = ["/", "/manifest.webmanifest", "/icons/daymark-192.png", "/icons/daymark-512.png", "/fonts/peyda/PeydaWeb-Regular.woff2", "/fonts/peyda/PeydaWeb-Medium.woff2", "/fonts/peyda/PeydaWeb-SemiBold.woff2"];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const root = await fetch("/", { credentials: "omit", cache: "reload" });
    if (!root.ok) throw new Error("Offline shell unavailable");
    const html = await root.clone().text();
    await cache.put("/", root);
    const assets = Array.from(new Set(Array.from(html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g), match => match[1])));
    await Promise.all([...publicFiles.slice(1), ...assets].map(async path => {
      try { const result = await fetch(path, { credentials: "omit" }); if (result.ok) await cache.put(path, result); } catch { /* opportunistic cache */ }
    }));
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    await Promise.all((await caches.keys()).filter(key => key.startsWith("daymark-public-") && key !== CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", (event) => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  // Only the guest shell and immutable public assets are eligible.
  if (request.mode === "navigate" && url.pathname === "/" && !url.search) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(request);
        // This route renders the same guest shell regardless of account state.
        if (response.ok && response.headers.get("content-type")?.includes("text/html")) await cache.put("/", response.clone());
        return response;
      } catch {
        return await cache.match("/") || Response.error();
      }
    })());
  } else if (url.pathname.startsWith("/_next/static/") || publicFiles.slice(1).includes(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const found = await cache.match(request);
      if (found) return found;
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    })());
  }
});
