// Daymark guest workspace offline support. Authenticated pages, cookies and API
// responses are never cached by this worker.
const CACHE = "daymark-public-v3-1";
const publicFiles = ["/", "/manifest.webmanifest", "/icons/daymark-192.png", "/icons/daymark-512.png"];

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
self.addEventListener("message", (event) => {
  if (event.data !== "prepare-offline-dashboard" || !event.ports[0]) return;
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE);
      const shell = await fetch("/offline", {credentials:"omit",cache:"reload"});
      if (!shell.ok || shell.redirected || !shell.headers.get("content-type")?.includes("text/html")) throw Error("offline shell");
      const html = await shell.clone().text();
      const assets = [...new Set(Array.from(html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g), match=>match[1]))];
      if (!assets.length) throw Error("offline assets");
      await Promise.all(assets.map(async path=>{
        const res=await fetch(path,{credentials:"omit",cache:"reload"});
        if(!res.ok)throw Error("offline asset");
        await cache.put(path,res);
      }));
      await cache.put("/offline",shell);
      event.ports[0].postMessage({ok:true});
    } catch { event.ports[0].postMessage({ok:false}); }
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  // Only guest/offline shells and immutable public assets are eligible.
  if(request.mode==="navigate"&&(url.pathname==="/dashboard"||url.pathname==="/offline")){
    event.respondWith((async()=>{
      try{return await fetch(request)}
      catch{
        const cache=await caches.open(CACHE),shell=await cache.match("/offline");
        if(!shell)return Response.error();
        if(url.pathname==="/dashboard")return Response.redirect(new URL("/offline",url.origin),302);
        return shell;
      }
    })());
    return;
  }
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
