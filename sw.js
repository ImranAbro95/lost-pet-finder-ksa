// Service worker: lets people install the site like an app and open it with a weak connection.
// Network first (so updates appear straight away), saved copy only when offline. Only this site's own files are saved;
// the database, photos and sign-in always go to the network.
const CACHE = "lpf-v11";
const SHELL = ["/", "/index.html", "/styles.css", "/config.js", "/app.js", "/i18n.js", "/i18n-en.js", "/i18n-ar.js", "/i18n-en-more.js", "/i18n-ar-more.js", "/data.js", "/demo-store.js", "/pets.js", "/guard.js", "/geo.js", "/match.js", "/ai.js",
  "/poster.js", "/icons.js", "/legal.js", "/boost.js", "/more.js", "/help.js", "/admin.js", "/map.js", "/partners.js", "/push.js", "/posterview.js", "/modview.js", "/care.js", "/vets.json", "/icon.svg", "/manifest.webmanifest", "/icons/icon-192.png",
  "/vendor/leaflet-1.9.4/leaflet.js", "/vendor/leaflet-1.9.4/leaflet.css", "/vendor/qrcode-generator-1.4.4.min.js"]; // v1.51: libraries are the site's own files

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/p/")) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok && res.type === "basic") { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)).catch(() => null); }
      return res;
    } catch (err) {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === "navigate") return (await caches.match("/index.html")) || Response.error();
      return Response.error();
    }
  })());
});

// v1.48 match alerts and neighbour helpers: show the encrypted alert the push service delivered, and open the post on tap.
// Only links to this site are opened.
self.addEventListener("push", e => {
  let m = {}; try { m = e.data ? e.data.json() : {}; } catch (err) { m = {}; }
  const url = typeof m.url === "string" && /^\/#case-[0-9a-z-]{1,40}$/i.test(m.url) ? m.url : "/";
  e.waitUntil(self.registration.showNotification(String(m.title || "Lost Pet Finder").slice(0, 120),
    { body: String(m.body || "").slice(0, 200), tag: String(m.tag || "lpf").slice(0, 60), icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", data: { url } }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/", self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    for (const c of list) if (c.url.startsWith(self.location.origin) && "focus" in c) { c.navigate(url); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
