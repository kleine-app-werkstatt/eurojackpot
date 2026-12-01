// Offline-Cache. Bei Änderungen VERSION erhöhen.
const VERSION = "ej-4";
const SHELL = ["./", "index.html", "styles.css", "app.js", "manifest.webmanifest", "icons/icon-180.png", "icons/icon-192.png",
  "fonts/nunito-latin-wght-normal.woff2", "fonts/nunito-latin-ext-wght-normal.woff2"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Immer beim Server nachfragen (kein 10-Minuten-Browser-Cache)
const fresh = (req) => new Request(req.url, { cache: "no-cache", credentials: "same-origin" });
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.endsWith("/data/draws.json")) {
    // Ziehungen: immer zuerst aus dem Netz, sonst letzte Kopie
    e.respondWith(fetch(fresh(e.request)).then((r) => { const c = r.clone(); caches.open(VERSION).then((ca) => ca.put("data/draws.json", c)); return r; })
      .catch(() => caches.match("data/draws.json")));
    return;
  }
  // App: Netz zuerst (damit Updates sofort ankommen), offline aus dem Cache
  e.respondWith(fetch(fresh(e.request)).then((r) => { if (r.ok) { const c = r.clone(); caches.open(VERSION).then((ca) => ca.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true })));
});
