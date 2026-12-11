const CACHE = "ledger-shell-v1.0.2" + "-statement-installment-formats";
const SHELL = ["/", "/style.css?v=1.0.2", "/app.js?v=1.0.2", "/model.js?v=1.0.2", "/views.js?v=1.0.2", "/forms.js?v=1.0.2",
  "/budget-store.js?v=1.0.2", "/budget-changes.js?v=1.0.2", "/pdf-preview.js?v=1.0.2", "/statement-parser.js?v=1.0.2",
  "/closing-alerts.js?v=1.0.2", "/installments.js?v=1.0.2", "/savings-charts.js?v=1.0.2", "/installment-chart.js?v=1.0.2",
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

self.addEventListener("push", event => {
  let payload;
  try { payload = event.data?.json(); }
  catch { payload = null; }
  const isTest = payload?.kind === "test";
  event.waitUntil(self.registration.showNotification("Ledger", {
    body: isTest ? "Test bildirimi çalışıyor." : payload?.body || "Bugün kredi kartı hesap kesim günün.",
    icon: "/icon-192.png", tag: isTest ? "ledger-test" : payload?.body ? undefined : "ledger-closing",
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find(client => new URL(client.url).origin === self.location.origin);
    if (existing) return existing.focus();
    return self.clients.openWindow("/");
  })());
});
