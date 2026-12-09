/* Timeblock service worker: network first for the app shell, cache as a fallback when offline.
   Network requests skip the browser's HTTP cache ("no-cache" revalidates with the server), so a new page never
   runs with an old stylesheet or script. */
const CACHE = "timeblock-v21";
const SHELL = ["./", "./index.html", "./planner/", "./planner/index.html", "./planner/style.css", "./planner/app.js", "./planner/config.js", "./planner/manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: "no-cache" }).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((m) => m || caches.match("./planner/index.html")))
  );
});
