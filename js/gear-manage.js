// Team SPIDERx · Gear Swap manager page (gear-manage.html).
// Shop staff and the head admin run Gear Swap here: approve listings and set shipping, track where each item is
// (with the archer / at the shop / shipped / with the buyer), hand items over or ship them, and give sellers shop credit.
// A manager is gearmgrs/{email} = { shop: "Texas Archery" | "Griffin Archery" | "all" }. This page never touches the roster.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const db = getFirestore(app), auth = getAuth(app);
const HEAD_ADMIN_UID = "fBtM9bKdrbWlm5fTGNLRFq8b5Jv1";
const API = "https://spx-alerts-435362402938.us-central1.run.app/gear";
const SHOPS = ["Texas Archery", "Griffin Archery"];
const WHERE = { archer: ["🏠", "With the archer"], shop: ["📍", "At the shop"], shipped: ["📦", "Shipped"], buyer: ["✓", "With the buyer"] };
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => "$" + (Math.round((+n || 0) * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: (+n || 0) % 1 ? 2 : 0, maximumFractionDigits: 2 });
const when = (t) => (t && t.toDate ? t.toDate().toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
const root = $("#gm-root");
let me = null, myShop = "", isAdmin = false, view = (() => { const v = new URLSearchParams(location.search).get("view"); return ["todo", "live", "sold", "credit", "qs", "offers", "done"].includes(v) ? v : "todo"; })(), filt = "";
let D = { items: [], orders: [], buyer: {}, priv: {}, shipto: {}, qs: [], offers: [], mgrs: [], cfg: { on: true, outside: true, feePct: 5 } };
const shopOf = (g) => g.shop || (g.pickup || [])[0] || "";
const mine = (shop) => !filt || shop === filt;
function flash(msg, bad) { const f = $("#gm-flash"); f.textContent = msg; f.className = "gm-flash" + (bad ? " bad" : ""); f.hidden = false; clearTimeout(flash.t); flash.t = setTimeout(() => (f.hidden = true), 3500); }
async function api(body) {
  const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (await me.getIdToken()) }, body: JSON.stringify(body) });
  return r.json().catch(() => ({ ok: false }));
}

async function load() {
  const all = (c) => getDocs(collection(db, c)).then((s) => s.docs.map((d) => ({ id: d.id, ...d.data() }))).catch(() => []);
  const [items, orders, qs, offers, cfg] = await Promise.all([all("gear"), all("gearorders"), all("gearqs"), all("gearoffers"), getDoc(doc(db, "site", "gear")).catch(() => null)]);
  D.items = items; D.orders = orders; D.qs = qs.filter((q) => q.status !== "deleted"); D.offers = offers;
  try { const j = JSON.parse((cfg && cfg.exists() && cfg.data().data) || "{}"); D.cfg = { on: j.on !== false, outside: j.outside !== false, feePct: Number.isFinite(+j.feePct) ? +j.feePct : 5 }; } catch { /* */ }
  const open = orders.filter((o) => ["paid", "received"].includes(o.status));
  const get = (c, id) => getDoc(doc(db, c, id)).then((d) => [id, d.exists() ? d.data() : null]).catch(() => [id, null]);
  D.buyer = Object.fromEntries(await Promise.all(open.map((o) => get("gearorderpriv", o.id))));
  D.priv = Object.fromEntries(await Promise.all(orders.filter((o) => ["received", "paidout"].includes(o.status)).map((o) => get("gearpriv", o.id))));
  D.shipto = Object.fromEntries(await Promise.all(open.filter((o) => o.delivery === "ship").map((o) => get("gearshipto", o.id))));
  if (isAdmin) D.mgrs = await all("gearmgrs");
  draw();
}

function whereChips(g) {
  const w = g.where || "archer";
  return `<div class="gm-where">${Object.entries(WHERE).map(([k, [i, t]]) => `<button type="button" class="gs-chip${w === k ? " on" : ""}" data-where="${k}" data-id="${g.id}">${i} ${k === "shop" ? `At ${esc(shopOf(g))}` : t}</button>`).join("")}</div>`;
}
const thumb = (p) => (p ? `<img class="gx-ph" src="${esc(p)}" alt="">` : `<span class="gx-ph">🏷️</span>`);

function draw() {
  const items = D.items.filter((g) => mine(shopOf(g)));
  const byId = Object.fromEntries(D.items.map((g) => [g.id, g]));
  const orders = D.orders.filter((o) => mine(o.shop || shopOf(byId[o.gearId] || {}) || o.pickup));
  const pend = items.filter((g) => g.status === "pending"), live = items.filter((g) => ["live", "reserved"].includes(g.status));
  const sold = orders.filter((o) => o.status === "paid"), credit = orders.filter((o) => o.status === "received"), done = orders.filter((o) => o.status === "paidout");
  const qs = D.qs.filter((q) => mine(shopOf(byId[q.gearId] || {})));
  const views = [["todo", `To approve ${pend.length}`], ["live", `For sale ${live.length}`], ["sold", `Sold: hand over / ship ${sold.length}`], ["credit", `🎁 Credit to give ${credit.length}`],
    ["qs", `❓ Questions ${qs.filter((q) => q.status === "open").length}`], ["offers", "💬 Offers"], ["done", `Done ${done.length}`], ...(isAdmin ? [["mgrs", "👥 Managers"], ["set", "⚙️ Settings"]] : [])];
  let body = "";
  if (view === "todo") body = pend.length ? pend.map((g) => `<div class="gm-card">
      <div class="gx-row">${thumb((g.photos || [])[0])}<div class="gx-main"><strong>${esc(g.title)} · ${money(g.price)}</strong>
        <span class="muted-s">${esc([g.bowType, g.hand, g.drawWt, g.drawLen, g.cond, g.includes].filter(Boolean).join(" · "))}</span>
        ${g.desc ? `<span class="muted-s">“${esc(g.desc.slice(0, 240))}”</span>` : ""}
        <span class="muted-s">${esc(g.seller)} · credit/drop-off: <strong>${esc(shopOf(g))}</strong> · listed ${when(g.updatedAt || g.createdAt)} · <a href="gear.html?item=${g.id}" target="_blank" rel="noopener">Open listing</a></span></div></div>
      <div class="gm-approve"><label class="gs-check"><input type="checkbox" data-shipon="${g.id}"${g.ship ? " checked" : ""}> 📦 Can be shipped for $<input type="number" min="1" max="300" step="1" data-shipcost="${g.id}" value="${g.shipCost || ""}" placeholder="12"></label>
        <span class="muted-s">Where is it now?</span>${whereChips(g)}
        <div class="gm-acts"><button class="btn btn-red btn-sm" data-ok="${g.id}">Approve · put it up for sale</button><button class="btn btn-outline btn-sm" data-no="${g.id}">Decline</button></div></div></div>`).join("") : `<p class="muted">Nothing waiting for approval.</p>`;
  if (view === "live") body = live.length ? live.map((g) => `<div class="gm-card"><div class="gx-row">${thumb((g.photos || [])[0])}<div class="gx-main"><strong>${esc(g.title)} · ${money(g.price)}</strong>
      <span class="muted-s">${g.status === "reserved" ? "<strong>Someone is paying right now</strong> · " : ""}${esc(g.seller)} · ${esc(shopOf(g))} · ${g.ship ? `📦 ships for ${money(g.shipCost)}` : "pickup only"} · <a href="gear.html?item=${g.id}" target="_blank" rel="noopener">Open</a></span></div>
      <span class="gm-acts"><button class="link-btn" data-ship="${g.id}">Shipping…</button>${g.status === "live" ? `<button class="link-btn danger" data-down="${g.id}">Take down</button>` : ""}</span></div>${whereChips(g)}</div>`).join("") : `<p class="muted">Nothing for sale right now.</p>`;
  if (view === "sold") body = sold.length ? sold.map((o) => { const g = byId[o.gearId] || {}, b = D.buyer[o.id] || {}, a = D.shipto[o.id] || {}, w = g.where || "archer";
    const ship = o.delivery === "ship";
    return `<div class="gm-card"><div class="gx-row">${thumb(o.photo)}<div class="gx-main"><strong>${esc(o.title)}${o.orderNo ? ` · ${esc(o.orderNo)}` : ""}</strong>
      <span class="muted-s">Paid ${money(o.total)} on ${when(o.paidAt)} · seller ${esc(o.seller)} · ${ship ? "<strong>📦 ship it</strong>" : `<strong>📍 pickup at ${esc(o.pickup)}</strong>`}</span>
      <span class="muted-s">Buyer: <strong>${esc(b.name || "(no name)")}</strong>${o.guest ? ' <span class="gx-tag">outside the club</span>' : ""}${b.phone ? ` · 📞 <a href="tel:${esc(b.phone)}">${esc(b.phone)}</a>` : ""}${b.email ? ` · ${esc(b.email)}` : ""}</span>
      ${ship ? `<span class="muted-s">Ship to: ${esc(a.name || "")}, ${esc(a.line1 || "")}${a.line2 ? ` ${esc(a.line2)}` : ""}, ${esc(a.city || "")} ${esc(a.state || "")} ${esc(a.postal || "")}</span>` : ""}
      ${w !== "shop" && w !== "shipped" ? `<span class="muted-s"><span class="gx-tag gx-late">Not at the shop yet</span> the seller has been told to drop it off${o.paidAt && Date.now() - o.paidAt.toMillis() > 3 * 864e5 ? " (3+ days)" : ""}</span>` : ""}</div></div>
      ${whereChips(g)}
      <div class="gm-acts">${ship ? (o.tracking ? `<span class="muted-s">✓ Shipped · ${esc(o.tracking)}</span><button class="btn btn-outline btn-sm" data-got="${o.id}">Delivered</button>`
        : `<input class="gm-in" data-trk="${o.id}" maxlength="80" placeholder="Tracking number"><button class="btn btn-red btn-sm" data-shipped="${o.id}">Shipped</button>`)
        : `<button class="btn btn-red btn-sm" data-got="${o.id}">Handed over (checked order ${esc(o.orderNo || "")})</button>`}</div></div>`; }).join("") : `<p class="muted">No sold items waiting.</p>`;
  if (view === "credit") body = (credit.length ? `<p class="muted-s">The buyer has it. Give the seller shop credit for their full price (gift card or store credit), then tap <strong>Credit given</strong>; the seller gets an alert.</p>` : "") + (credit.length ? credit.map((o) => { const p = D.priv[o.id] || {}, shop = o.shop || shopOf(byId[o.gearId] || {});
    return `<div class="gm-card"><div class="gx-row">${thumb(o.photo)}<div class="gx-main"><strong>${esc(o.title)}</strong><span class="muted-s">Seller: <strong>${esc(p.name || o.seller)}</strong>${p.email ? ` · ${esc(p.email)}` : ""} · with the buyer since ${when(o.receivedAt)}</span>
      <span><strong>Give ${money(o.price)} shop credit at ${esc(shop)}</strong></span></div><span class="gm-acts"><button class="btn btn-red btn-sm" data-credit="${o.id}">Credit given</button></span></div></div>`; }).join("") : `<p class="muted">No credit to give right now.</p>`);
  if (view === "done") { const tot = {}; done.forEach((o) => { const s = o.shop || shopOf(byId[o.gearId] || {}) || "?"; tot[s] = tot[s] || { n: 0, credit: 0, fee: 0, ship: 0 }; tot[s].n++; tot[s].credit += o.price || 0; tot[s].fee += o.fee || 0; tot[s].ship += o.shipCost || 0; });
    body = done.length ? `<div class="gm-tot">${Object.entries(tot).map(([s, t]) => `<div class="gm-card"><strong>${esc(s)}</strong><span class="muted-s">${t.n} sale${t.n > 1 ? "s" : ""} · <strong>${money(t.credit)}</strong> shop credit given · ${money(t.ship)} shipping collected · ${money(t.fee)} service fees</span></div>`).join("")}</div>
      <table class="gx-tbl"><thead><tr><th>Item</th><th>Seller</th><th>Shop</th><th>Credit</th><th>When</th></tr></thead><tbody>${done.map((o) => { const p = D.priv[o.id] || {}; return `<tr><td>${esc(o.title)}</td><td>${esc(p.name || o.seller)}</td><td>${esc(o.shop || shopOf(byId[o.gearId] || {}))}</td><td>${money(o.price)}</td><td>${when(o.payoutAt)}</td></tr>`; }).join("")}</tbody></table>` : `<p class="muted">No finished sales yet.</p>`; }
  if (view === "qs") body = qs.length ? qs.sort((a, b) => ((b.createdAt && b.createdAt.seconds) || 0) - ((a.createdAt && a.createdAt.seconds) || 0)).map((q) => `<div class="gm-card"><div class="gx-row"><div class="gx-main"><strong>${esc(q.title)}</strong><span>❓ ${esc(q.q)}</span>
      ${q.a ? `<span class="muted-s">↳ ${esc(q.a)} ${q.pub ? "(on the listing)" : "(private)"}</span>` : `<span class="muted-s">Waiting for the seller to answer</span>`}<span class="muted-s">${q.askerUid ? "SPIDERx family" : "visitor"} · ${when(q.createdAt)}${q.status === "hidden" ? " · <strong>hidden</strong>" : ""}</span></div>
      <span class="gm-acts">${q.status === "hidden" ? `<button class="btn btn-outline btn-sm" data-qshow="${q.id}" data-was="${q.a ? "answered" : "open"}">Show again</button>` : `<button class="btn btn-outline btn-sm" data-qhide="${q.id}">Hide</button>`}</span></div></div>`).join("") : `<p class="muted">No questions yet.</p>`;
  if (view === "offers") { const rows = D.offers.filter((o) => mine(shopOf(byId[o.gearId] || {}))).sort((a, b) => ((b.createdAt && b.createdAt.seconds) || 0) - ((a.createdAt && a.createdAt.seconds) || 0)).slice(0, 60);
    body = rows.length ? `<p class="muted-s">Offers are between the families; nothing to do here.</p>` + rows.map((o) => `<div class="gm-card"><div class="gx-row">${thumb(o.photo)}<div class="gx-main"><strong>${esc(o.title)}</strong><span class="muted-s">Offer ${money(o.amount)} on ${money(o.listPrice)}${o.counter ? ` · counter ${money(o.counter)}` : ""}${o.final ? ` · agreed ${money(o.final)}` : ""} · <strong>${esc(o.status)}</strong> · ${when(o.createdAt)}</span></div></div></div>`).join("") : `<p class="muted">No offers yet.</p>`; }
  if (view === "mgrs" && isAdmin) body = `<p class="muted-s">Managers sign in at <strong>teamspiderx.com/gear-manage.html</strong> with this email (My Archers login: email &amp; password or Google). They only see Gear Swap: never the roster or kids' details.</p>
      ${D.mgrs.map((m) => `<div class="gm-card"><div class="gx-row"><div class="gx-main"><strong>${esc(m.id)}</strong><span class="muted-s">${esc(m.shop === "all" ? "Both shops" : m.shop)}${m.name ? ` · ${esc(m.name)}` : ""}</span></div><span class="gm-acts"><button class="link-btn danger" data-rmmgr="${esc(m.id)}">Remove</button></span></div></div>`).join("") || `<p class="muted">No managers yet. You (head admin) can do everything.</p>`}
      <form id="gm-addmgr" class="gm-card gm-form"><strong>Add a manager</strong><input name="name" maxlength="60" placeholder="Name (e.g. Mollie McDonald)"><input name="email" type="email" maxlength="120" placeholder="Their sign-in email" required>
      <select name="shop">${SHOPS.map((s) => `<option>${s}</option>`).join("")}<option value="all">Both shops</option></select><button class="btn btn-red btn-sm" type="submit">Add manager</button></form>`;
  if (view === "set" && isAdmin) body = `<form id="gm-set" class="gm-card gm-form"><label class="gs-check"><input type="checkbox" name="on"${D.cfg.on ? " checked" : ""}> Gear Swap is open (people can buy)</label>
      <label class="gs-check"><input type="checkbox" name="outside"${D.cfg.outside ? " checked" : ""}> Buyers outside the club can Buy now</label>
      <label>Service fee <input type="number" name="fee" min="0" max="20" step="0.5" value="${D.cfg.feePct}">% of the item, added on top for the buyer</label><button class="btn btn-red btn-sm" type="submit">Save</button></form>`;
  root.innerHTML = `<div class="gm-head"><div><h1>Gear Swap manager</h1><p class="muted-s">Signed in as ${esc(me.email)} · ${isAdmin ? "head admin (both shops)" : esc(myShop === "all" ? "both shops" : myShop)} · <button class="link-btn" id="gm-out">Sign out</button></p></div>
    ${isAdmin || myShop === "all" ? `<select id="gm-shop" aria-label="Shop"><option value="">Both shops</option>${SHOPS.map((s) => `<option${filt === s ? " selected" : ""}>${s}</option>`).join("")}</select>` : ""}</div>
    <div class="gx-tabs">${views.map(([k, n]) => `<button type="button" class="gs-chip${view === k ? " on" : ""}" data-v="${k}">${n}</button>`).join("")}</div>${body}`;
}

root.addEventListener("change", (e) => { if (e.target.id === "gm-shop") { filt = e.target.value; draw(); } });
root.addEventListener("click", async (e) => {
  const b = e.target.closest("button"); if (!b) return;
  const em = String(me.email || "").toLowerCase();
  try {
    if (b.id === "gm-out") { await signOut(auth); location.href = "myarchers.html"; return; }
    if (b.dataset.v) { view = b.dataset.v; return draw(); }
    if (b.dataset.where) {
      const g = D.items.find((x) => x.id === b.dataset.id); if (!g) return;
      await updateDoc(doc(db, "gear", g.id), { where: b.dataset.where }); g.where = b.dataset.where;
      if (["shop", "buyer"].includes(b.dataset.where) && g.status === "sold") api({ action: "located", id: g.id }).catch(() => {});
      flash(`Marked: ${WHERE[b.dataset.where][1]}${b.dataset.where === "shop" ? ` (${shopOf(g)})` : ""}.`); return draw();
    }
    if (b.dataset.ok) {
      const id = b.dataset.ok, g = D.items.find((x) => x.id === id), on = $(`[data-shipon="${id}"]`).checked, cost = Math.round(+$(`[data-shipcost="${id}"]`).value) || 0;
      if (on && !(cost >= 1 && cost <= 300)) { flash("Add a shipping cost ($1–300) or untick shipping.", true); return; }
      b.disabled = true;
      await updateDoc(doc(db, "gear", id), { status: "live", ship: on, shipCost: on ? cost : 0, pickup: [shopOf(g)], note: "", reviewedBy: em, reviewedAt: serverTimestamp() });
      api({ action: "approved", id }).catch(() => {});
      flash("Approved. It's for sale now."); return load();
    }
    if (b.dataset.no) { const note = prompt("Why? The seller sees this (e.g. add a photo, price looks off, we can't sell this)."); if (note == null) return; await updateDoc(doc(db, "gear", b.dataset.no), { status: "declined", note: note.slice(0, 200), reviewedBy: em, reviewedAt: serverTimestamp() }); flash("Declined."); return load(); }
    if (b.dataset.down) { if (!confirm("Take this listing down?")) return; await updateDoc(doc(db, "gear", b.dataset.down), { status: "removed", reviewedBy: em, reviewedAt: serverTimestamp() }); return load(); }
    if (b.dataset.ship) {
      const g = D.items.find((x) => x.id === b.dataset.ship), v = prompt("Shipping cost in dollars (leave empty for pickup only):", g.shipCost || "");
      if (v == null) return; const c = Math.round(+String(v).replace(/[^0-9.]/g, "")) || 0;
      if (c > 300) { flash("Shipping can be up to $300.", true); return; }
      await updateDoc(doc(db, "gear", g.id), { ship: c > 0, shipCost: c }); flash(c ? `Ships for ${money(c)}.` : "Pickup only."); return load();
    }
    if (b.dataset.shipped) {
      const t = (($(`[data-trk="${b.dataset.shipped}"]`) || {}).value || "").trim(); if (t.length < 5) { flash("Add the tracking number first.", true); return; }
      b.disabled = true; await updateDoc(doc(db, "gearorders", b.dataset.shipped), { tracking: t.slice(0, 80), shippedAt: serverTimestamp() });
      const o = D.orders.find((x) => x.id === b.dataset.shipped); if (o) await updateDoc(doc(db, "gear", o.gearId), { where: "shipped" }).catch(() => {});
      await api({ action: "shipped", id: b.dataset.shipped }); flash("Shipped. The buyer gets the tracking number."); return load();
    }
    if (b.dataset.got) {
      if (!confirm("The buyer has it? This moves it to Credit to give.")) return;
      const o = D.orders.find((x) => x.id === b.dataset.got);
      await updateDoc(doc(db, "gearorders", b.dataset.got), { status: "received", receivedAt: serverTimestamp(), receivedBy: em });
      if (o) await updateDoc(doc(db, "gear", o.gearId), { where: "buyer" }).catch(() => {});
      flash("Done. Now give the seller their shop credit."); view = "credit"; return load();
    }
    if (b.dataset.credit) {
      const o = D.orders.find((x) => x.id === b.dataset.credit), shop = o.shop || shopOf(D.items.find((x) => x.id === o.gearId) || {});
      const note = prompt(`Gave ${money(o.price)} shop credit at ${shop}? Optional note (gift card # etc.):`, ""); if (note == null) return;
      await updateDoc(doc(db, "gearorders", o.id), { status: "paidout", payoutHow: "Shop credit", payoutNote: `${shop}${note ? ` · ${note.slice(0, 80)}` : ""}`, payoutAt: serverTimestamp(), payoutBy: em });
      api({ action: "credited", id: o.id }).catch(() => {}); flash("Credit recorded. The seller has been told."); return load();
    }
    if (b.dataset.qhide) { await updateDoc(doc(db, "gearqs", b.dataset.qhide), { status: "hidden" }); flash("Hidden."); return load(); }
    if (b.dataset.qshow) { await updateDoc(doc(db, "gearqs", b.dataset.qshow), { status: b.dataset.was }); return load(); }
    if (b.dataset.rmmgr) { if (!confirm(`Remove ${b.dataset.rmmgr} as a Gear Swap manager?`)) return; await deleteDoc(doc(db, "gearmgrs", b.dataset.rmmgr)); flash("Removed."); return load(); }
  } catch (x) { console.error(x); flash("Couldn't save that. Try again.", true); }
});
root.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    if (f.id === "gm-addmgr") {
      const email = f.email.value.trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) { flash("Check the email.", true); return; }
      await setDoc(doc(db, "gearmgrs", email), { shop: f.shop.value, name: f.name.value.trim().slice(0, 60), addedAt: serverTimestamp(), addedBy: String(me.email || "").toLowerCase() });
      flash(`${email} can now manage Gear Swap.`); return load();
    }
    if (f.id === "gm-set") {
      const pct = Math.min(20, Math.max(0, +f.fee.value || 0));
      await setDoc(doc(db, "site", "gear"), { data: JSON.stringify({ on: f.on.checked, outside: f.outside.checked, feePct: pct }) });
      D.cfg = { on: f.on.checked, outside: f.outside.checked, feePct: pct }; flash("Saved.");
    }
  } catch (x) { console.error(x); flash("Couldn't save that.", true); }
});

onAuthStateChanged(auth, async (u) => {
  me = u;
  if (!u) {
    try { localStorage.setItem("spx-next", JSON.stringify({ url: "gear-manage.html", at: Date.now() })); } catch {}
    root.innerHTML = `<div class="gs-signin"><h1>Gear Swap manager</h1><p>Sign in with the email the team added you with. You'll come right back here.</p><a class="btn btn-red" href="myarchers.html">Sign in</a></div>`;
    return;
  }
  isAdmin = u.uid === HEAD_ADMIN_UID;
  if (!isAdmin) {
    const m = await getDoc(doc(db, "gearmgrs", String(u.email || "").toLowerCase())).catch(() => null);
    if (!m || !m.exists()) { root.innerHTML = `<div class="gs-signin"><h1>Gear Swap manager</h1><p>${esc(u.email)} isn't a Gear Swap manager. Ask the head coach to add you.</p></div>`; return; }
    myShop = m.data().shop || "";
    filt = myShop === "all" ? "" : myShop;
  }
  root.innerHTML = `<p class="muted">Loading…</p>`;
  load().catch((x) => { console.error(x); root.innerHTML = `<p>Couldn't load Gear Swap. <a href="gear-manage.html">Try again</a></p>`; });
});
