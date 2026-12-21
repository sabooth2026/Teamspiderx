/* Team SPIDERx · My Archers home-screen app.
   Only My Archers is handled: its page comes from the network when there's signal and from the saved copy when
   there isn't; the files it uses are kept so it opens offline. Every other page of the site is left alone. */
const CACHE = "spx-myarchers-v3";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("spx-") && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
const isMA = (url) => /^\/myarchers(\.html)?$/.test(new URL(url).pathname);
async function fromMA(e) {
  if (!e.clientId) return false;
  const c = await self.clients.get(e.clientId);
  return !!(c && isMA(c.url));
}
async function netFirst(req, key, ms) {
  const cache = await caches.open(CACHE);
  try {
    // The page itself skips the browser's 10-minute copy, so a new version shows the next time the app opens.
    const res = await Promise.race([fetch(req.mode === "navigate" ? new Request(req.url, { cache: "no-cache", credentials: "include" }) : req), new Promise((_, no) => setTimeout(() => no(new Error("slow")), ms))]);
    if (res && (res.ok || res.type === "opaque")) cache.put(key || req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(key || req);
    if (hit) return hit;
    throw err;
  }
}
async function staleRevalidate(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  const net = fetch(req).then((res) => { if (res && (res.ok || res.type === "opaque")) cache.put(req, res.clone()); return res; });
  if (hit) { net.catch(() => {}); return hit; }
  return net;
}
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (req.mode === "navigate") {
    if (u.origin === location.origin && isMA(req.url)) e.respondWith(netFirst(req, "/myarchers.html", 6000));
    return;
  }
  const sameAsset = u.origin === location.origin && /^\/(js|css|images)\/|^\/(icon-|apple-touch-icon|favicon|manifest)/.test(u.pathname);
  const cdn = (u.hostname === "www.gstatic.com" && u.pathname.startsWith("/firebasejs/")) || u.hostname === "fonts.googleapis.com" || u.hostname === "fonts.gstatic.com";
  const photo = u.hostname === "firebasestorage.googleapis.com";
  const pubResults = u.hostname === "firestore.googleapis.com" && u.pathname.startsWith("/v1/projects/teamspiderx-e6648/databases/(default)/documents/results");
  if (!sameAsset && !cdn && !photo && !pubResults) return;
  e.respondWith((async () => {
    if (!(await fromMA(e))) return fetch(req);
    return pubResults ? netFirst(req, null, 8000) : staleRevalidate(req);
  })());
});

/* ---------- Alerts (Firebase Cloud Messaging data messages from the alerts service) ---------- */
self.addEventListener("push", (e) => {
  let d = {};
  try { const j = e.data ? e.data.json() : {}; d = j.data || j.notification || j; } catch { d = { body: e.data ? e.data.text() : "" }; }
  const title = d.title || "My Archers";
  e.waitUntil(self.registration.showNotification(title, { body: d.body || "", icon: "/icon-192.png", badge: "/favicon-32.png", tag: d.tag || undefined, data: { url: d.url || "/myarchers.html" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/myarchers.html", self.location.origin).href;
  e.waitUntil((async () => {
    for (const c of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) {
      if (/\/myarchers/.test(new URL(c.url).pathname) && "navigate" in c) { await c.focus(); return c.navigate(url); }
    }
    return self.clients.openWindow(url);
  })());
});
