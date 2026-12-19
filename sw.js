// Caches the app files so logging works offline. Oura sync needs a connection.
const CACHE_NAME = "natural-v8";
const APP_FILES = ["./", "index.html", "app.js", "algorithm.js", "insights.js", "health.js", "backup.js", "symptoms.js", "touch.js", "style.css", "manifest.webmanifest", "version.json", "icon.png", "apple-touch-icon.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name)))).then(() => self.clients.claim()));
});

// Network first, always asking the server whether the file changed (skips the browser's stale copy),
// so a new push shows up on the very next open. Falls back to the cache when offline.
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== location.origin || url.pathname.endsWith("version.json")) return;
  event.respondWith(fetch(event.request, { cache: "no-cache" }).then((response) => {
    const copy = response.clone();
    caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
    return response;
  }).catch(() => caches.match(event.request)));
});
