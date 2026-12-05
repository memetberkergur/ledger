const CACHE = "ledger-shell-v1.0.0";
const SHELL = ["/", "/style.css?v=1.0.0", "/app.js?v=1.0.0", "/model.js?v=1.0.0", "/views.js?v=1.0.0", "/forms.js?v=1.0.0",
  "/budget-store.js?v=1.0.0", "/budget-changes.js?v=1.0.0", "/pdf-preview.js?v=1.0.0", "/statement-parser.js?v=1.0.0",
  "/vendor/pdfjs/pdf.mjs", "/vendor/pdfjs/pdf.worker.mjs",
  "/ledger.webmanifest", "/icon-180.png", "/icon-192.png", "/icon-512.png"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith("ledger-shell-") && key !== CACHE).map(key => caches.delete(key))
  )));
});
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  const resource = event.request.mode === "navigate" ? "/" : url.pathname + url.search;
  if (event.request.method !== "GET" || url.origin !== location.origin || !SHELL.includes(resource)) return;
  event.respondWith(fetch(event.request).catch(() => caches.match(resource)));
});
