// Offline support. The app shell is cached on install; requests are answered
// from the cache first and refreshed in the background, so the app opens
// instantly and without a connection. Only this site's own files are handled; sync requests go straight to the network.

const VERSION = "balance-2.0.0";
const SHELL = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "css/tokens.css",
  "css/base.css",
  "css/components.css",
  "css/views.css",
  "js/main.js",
  "js/store.js",
  "js/model.js",
  "js/calc.js",
  "js/format.js",
  "js/activity.js",
  "js/icons.js",
  "js/backup.js",
  "js/xlsx.js",
  "js/export-excel.js",
  "js/ui/dom.js",
  "js/ui/gestures.js",
  "js/ui/motion.js",
  "js/ui/tabbar.js",
  "js/ui/topbar.js",
  "js/ui/nav.js",
  "js/ui/parts.js",
  "js/ui/ledger.js",
  "js/ui/sheet.js",
  "js/sheets/entry.js",
  "js/sheets/item-editor.js",
  "js/sheets/month-sheets.js",
  "js/sheets/check-sheet.js",
  "js/sheets/sync-sheet.js",
  "js/sync/github.js",
  "js/sync/crypto.js",
  "js/sync/payload.js",
  "js/sync/engine.js",
  "js/views/month.js",
  "js/views/year.js",
  "js/views/fixed.js",
  "js/views/settings.js",
  "js/views/welcome.js",
  "js/views/account.js",
  "js/views/activity.js",
  "img/inkstone.jpg",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION)
    // Skip the browser's own cache, or a fresh release could be stored with stale files.
    .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const cached = await cache.match(request, { ignoreSearch: true });
      const refresh = fetch(request, { cache: "no-cache" })
        .then((response) => {
          if (response.ok) cache.put(request, response.clone());
          return response;
        })
        .catch(() => cached);
      return cached || refresh;
    }));
});
