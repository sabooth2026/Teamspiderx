// Team SPIDERx · Gear Swap. Families list gear (a coach approves it), other families Buy now on Stripe
// (item + the team's service fee), hand-off at a team location, the buyer taps "I've got it", the team pays the seller.
//   gear/{id}        public listing (status pending → live → reserved → sold; or declined / removed)
//   gearpriv/{id}    seller's name, email, how to pay them (seller + money coaches only)
//   gearorders/{id}  the sale (written by the checkout service once Stripe says it's paid)
// Checkout goes through the alerts service (/gear), which holds the item while the buyer is on Stripe.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, query, where, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getStorage, ref as sref, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const db = getFirestore(app), auth = getAuth(app), storage = getStorage(app);
const API = "https://spx-alerts-435362402938.us-central1.run.app/gear";
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => "$" + (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
let root = $("#gs-root");
let embed = null; // set when My Archers shows the sell form: { done(saved) }

const CATS = [["bow", "Bows", "🏹"], ["arrows", "Arrows", "➶"], ["sight", "Sights & rests", "🔭"], ["release", "Releases", "✋"], ["case", "Cases", "🧳"], ["clothing", "Clothing", "👕"], ["accessories", "Accessories", "🧰"], ["other", "Other", "🎯"]];
const CAT = Object.fromEntries(CATS.map(([k, n, i]) => [k, { n, i }]));
const BOWS = ["Compound", "Recurve", "Barebow", "Bowhunter / Fixed Pins", "Traditional"];
const SHOPS = ["Texas Archery", "Griffin Archery"]; // the shops that take drop-offs and give shop credit
const CONDS = ["New", "Like new", "Good", "Used", "Needs work"];
let cfg = { on: true, outside: true, feePct: 5 }, locs = ["Texas Archery", "Griffin Archery", "Bayou Bowmen Archery"];
let user = null, items = [], filt = { cat: "", bow: "", hand: "", loc: "", st: "avail" };
// Available = for sale or on hold; Sold = sold in the last 30 days (older sales aren't loaded).
const stOk = (g) => filt.st === "all" || (filt.st === "sold" ? g.status === "sold" : g.status !== "sold");
const params = new URLSearchParams(location.search);

async function loadCfg() {
  const [g, c] = await Promise.all([getDoc(doc(db, "site", "gear")).catch(() => null), getDoc(doc(db, "site", "corner")).catch(() => null)]);
  try { const j = JSON.parse((g && g.exists() && g.data().data) || "{}"); cfg = { on: j.on !== false, outside: j.outside !== false, feePct: Number.isFinite(+j.feePct) ? +j.feePct : 5 }; } catch {}
  try { const l = (JSON.parse((c && c.exists() && c.data().data) || "{}").locations || []).map((x) => x.name).filter(Boolean); if (l.length) locs = l; } catch {}
}
const fee = (p) => Math.round(p * cfg.feePct) / 100;
const go = (q) => { history.pushState(null, "", "gear.html" + (q ? "?" + q : "")); route(); };
function needSignIn(next) {
  try { localStorage.setItem("spx-next", JSON.stringify({ url: next, at: Date.now() })); } catch {}
  return `<div class="gs-signin"><p>Sign in with your My Archers email first. You'll come right back here.</p><a class="btn btn-red" href="myarchers.html">Sign in on My Archers</a></div>`;
}
async function api(body) {
  const h = { "Content-Type": "application/json" };
  if (user) h.Authorization = "Bearer " + (await user.getIdToken());
  const r = await fetch(API, { method: "POST", headers: h, body: JSON.stringify(body) });
  return r.json().catch(() => ({ ok: false }));
}

/* ---------- browse ---------- */
async function loadItems() {
  const snaps = await Promise.all(["live", "reserved", "sold"].map((st) => getDocs(query(collection(db, "gear"), where("status", "==", st)))));
  const month = Date.now() - 30 * 864e5;
  items = snaps.flatMap((x) => x.docs).map((d) => ({ id: d.id, ...d.data() }))
    .filter((g) => g.status !== "sold" || ((g.soldAt && g.soldAt.toMillis()) || 0) > month)
    .sort((a, b) => (a.status === "sold") - (b.status === "sold") || ((b.createdAt && b.createdAt.seconds) || 0) - ((a.createdAt && a.createdAt.seconds) || 0));
}
const whereLine = (g) => g.where === "shop" ? `📍 At ${esc(g.shop || (g.pickup || [])[0] || "the shop")} · ready now` : g.where === "archer" || !g.where ? `🏠 Pick up at ${esc(g.shop || (g.pickup || [])[0] || "the shop")} · ready in a few days` : "";
function card(g) {
  const c = CAT[g.cat] || CAT.other;
  const tag = g.status === "sold" ? `<span class="gs-tag gs-sold">SOLD</span>` : g.status === "reserved" ? `<span class="gs-tag gs-hold">On hold</span>` : "";
  const spec = [g.bowType, g.hand ? g.hand + " hand" : "", g.drawWt, g.drawLen ? g.drawLen + " draw" : "", g.cond].filter(Boolean).join(" · ");
  return `<a class="gs-card${g.status === "sold" ? " is-sold" : ""}" href="gear.html?item=${g.id}" data-item="${g.id}">
    <div class="gs-ph">${g.photos && g.photos[0] ? `<img src="${esc(g.photos[0])}" alt="" loading="lazy">` : `<span>${c.i}</span>`}${tag}</div>
    <div class="gs-cb"><strong>${esc(g.title)}</strong><span class="gs-spec">${esc(spec)}</span>
    <span class="gs-price">${money(g.price)}</span><span class="gs-loc">${g.status === "sold" ? "" : whereLine(g)}${g.ship ? " · 📦 Ships" : ""}</span></div></a>`;
}
function browse() {
  const list = items.filter((g) => (user || g.buyers !== "team") && stOk(g) && (!filt.cat || g.cat === filt.cat) && (!filt.bow || g.bowType === filt.bow) && (!filt.hand || g.hand === filt.hand) && (!filt.loc || (g.pickup || []).includes(filt.loc)));
  const n = (k) => items.filter((g) => g.cat === k && g.status !== "sold").length;
  root.innerHTML = `<div class="gs-head"><div><h1>Gear Swap</h1><p class="muted">Bows and gear from SPIDERx families. Buy now, pick it up at a team location.</p></div>
    <div class="gs-hbtns"><a class="btn btn-outline" href="myarchers.html?tab=gear">My listings &amp; buys</a><a class="btn btn-red" href="myarchers.html?tab=family&sell=1#gear">＋ Sell your gear</a></div></div>
    ${cfg.on ? "" : `<p class="gs-banner">Gear Swap is closed right now. You can still look.</p>`}
    ${(() => { const nw = items.filter((g) => g.status === "live" && (user || g.buyers !== "team") && (((g.reviewedAt || g.createdAt || {}).seconds || 0) * 1000 > Date.now() - 7 * 864e5)).slice(0, 10);
      return nw.length ? `<div class="gs-new"><h2>🆕 New this week</h2><div class="gs-newstrip">${nw.map((g) => `<a class="gs-newi" href="gear.html?item=${g.id}">${g.photos && g.photos[0] ? `<img src="${esc(g.photos[0])}" alt="" loading="lazy">` : `<span>${(CAT[g.cat] || CAT.other).i}</span>`}<b>${money(g.price)}</b><small>${esc(g.title)}</small></a>`).join("")}</div></div>` : ""; })()}
    <div class="gs-chips"><button class="gs-chip${filt.cat ? "" : " on"}" data-cat="">All ${items.filter((g) => g.status !== "sold").length}</button>${CATS.map(([k, nm]) => `<button class="gs-chip${filt.cat === k ? " on" : ""}" data-cat="${k}">${nm} ${n(k) || ""}</button>`).join("")}</div>
    <div class="gs-filters">
      <select data-f="st" aria-label="Show available, all or sold">${[["avail", "✅ Available"], ["all", "All"], ["sold", "Sold (last 30 days)"]].map(([v, t]) => `<option value="${v}"${filt.st === v ? " selected" : ""}>${t}</option>`).join("")}</select>
      <select data-f="bow" aria-label="Bow type"><option value="">Any bow type</option>${BOWS.map((b) => `<option${filt.bow === b ? " selected" : ""}>${b}</option>`).join("")}</select>
      <select data-f="hand" aria-label="Hand"><option value="">Either hand</option>${["Right", "Left"].map((h) => `<option${filt.hand === h ? " selected" : ""}>${h}</option>`).join("")}</select>
      <select data-f="loc" aria-label="Filter by pickup location"><option value="">📍 All pickup locations</option>${locs.map((l) => `<option${filt.loc === l ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></div>
    <div class="gs-grid">${list.map(card).join("") || (filt.st === "sold" ? `<p class="muted">Nothing sold in the last 30 days${filt.cat || filt.bow || filt.hand || filt.loc ? " that matches these filters" : ""}.</p>` : "") || `<p class="muted">Nothing here yet. Got gear your archer outgrew? <a href="myarchers.html?tab=family&sell=1#gear">List it</a>.</p>`}</div>
    <p class="muted-s gs-foot">Listings are checked by a coach. Buyers pay a ${cfg.feePct}% service fee on top that supports the team. Card payments go through Stripe; we never see your card. No phone numbers or emails are shown.</p>`;
}

/* ---------- one listing ---------- */
async function itemView(id) {
  let g = items.find((x) => x.id === id);
  if (!g) { const d = await getDoc(doc(db, "gear", id)).catch(() => null); if (d && d.exists()) g = { id: d.id, ...d.data() }; }
  if (!g) { root.innerHTML = `<p>That listing isn't here anymore. <a href="gear.html">Back to Gear Swap</a></p>`; return; }
  const c = CAT[g.cat] || CAT.other;
  const rows = [["Type", c.n], ["Bow type", g.bowType], ["Hand", g.hand], ["Draw weight", g.drawWt], ["Draw length", g.drawLen], ["Condition", g.cond], ["Includes", g.includes]].filter(([, v]) => v);
  const mine = user && g.sellerUid === user.uid;
  const back = params.get("back") === "1";
  // This buyer's offer on it, if any (gearoffers/{item}_{uid}).
  let off = null;
  if (user && !mine) { const d = await getDoc(doc(db, "gearoffers", `${g.id}_${user.uid}`)).catch(() => null); if (d && d.exists()) off = d.data(); }
  const accepted = off && off.status === "accepted" && g.status === "reserved";
  const price = accepted ? off.final : g.price, f = fee(price);
  const hrs = (ms) => Math.max(1, Math.round((ms - Date.now()) / 36e5));
  const canShip = g.ship && g.shipCost > 0, pu = g.pickup || [];
  const pickRadios = () => `<fieldset><legend>${canShip && pu.length ? "Pick it up or have it shipped" : canShip ? "Delivery" : "Pick it up at"}</legend>${pu.map((l, i) => `<label class="gs-radio"><input type="radio" name="pickup" value="${esc(l)}"${i ? "" : " checked"}> 📍 Pick up at ${esc(l)}</label>`).join("")}${canShip ? `<label class="gs-radio"><input type="radio" name="pickup" value="__ship"${pu.length ? "" : " checked"}> 📦 Ship it to me · +${money(g.shipCost)}<small class="muted-s">&nbsp;The shop ships it, usually within a week.</small></label>` : ""}</fieldset>`;
  const sum = (label) => `<div class="gs-sum" id="gs-sumbox"><div><span>${label}</span><span>${money(price)}</span></div>${f ? `<div><span>Service fee (${cfg.feePct}%)</span><span>${money(f)}</span></div>` : ""}<div class="gs-shipline"${pu.length ? " hidden" : ""}><span>Shipping</span><span>${money(g.shipCost || 0)}</span></div><div class="gs-tot"><span>Total</span><span class="gs-totv">${money(price + f + (pu.length ? 0 : g.shipCost || 0))}</span></div></div>`;
  const teamOnly = g.buyers === "team", guestOk = !user && cfg.outside && !teamOnly;
  const buyForm = (label, btn) => `<form class="gs-buy" id="gs-buy">${pickRadios()}${sum(label)}
    ${user || guestOk ? `<button class="btn btn-red btn-lg" type="submit" data-btn="${btn}">${btn} · ${money(price + f + (pu.length ? 0 : g.shipCost || 0))}</button><p class="muted-s">You'll pay on Stripe's secure page (card, Apple Pay or Google Pay).${user ? "" : " No account needed: Stripe asks for your name, email and phone and emails your receipt. Show that receipt at the shop to pick it up."}${accepted ? "" : " The item is held for you for 30 minutes."}</p><p class="gs-err" id="gs-err" role="alert"></p>`
      : teamOnly ? `<p class="gs-banner">This one is for SPIDERx families only.</p>${needSignIn("gear.html?item=" + g.id)}` : needSignIn("gear.html?item=" + g.id)}</form>`;
  const offersOn = g.acceptOffers !== false && g.price > 5;
  let offerBox = "";
  if (off && off.status === "open") offerBox = `<div class="gs-offer"><b>Your offer: ${money(off.amount)}</b><span class="muted-s">Waiting for the seller · about ${hrs(off.expiresAt)} h left for them to answer.</span><div class="gs-offer-btns"><button type="button" class="link-btn" data-ofa="withdraw">Take back my offer</button></div></div>`;
  else if (off && off.status === "countered") offerBox = `<div class="gs-offer gs-offer-hot"><b>The seller countered: ${money(off.counter)}</b><span class="muted-s">You offered ${money(off.amount)}. With the ${cfg.feePct}% fee you'd pay ${money(off.counter + fee(off.counter))}. About ${hrs(off.expiresAt)} h to answer.</span>
      <div class="gs-offer-btns"><button type="button" class="btn btn-red btn-sm" data-ofa="take">Accept ${money(off.counter)}</button><button type="button" class="btn btn-outline btn-sm" data-ofa="withdraw">No thanks</button></div></div>`;
  else if (offersOn && !user && g.status === "live") offerBox = `<p class="muted-s gs-offnote">💬 SPIDERx families can make an offer. <a href="myarchers.html" data-signin>Sign in</a></p>`;
  else if (offersOn && user && g.status === "live") {
    const last = off && ["declined", "expired", "withdrawn"].includes(off.status) ? `<p class="muted-s">Your last offer (${money(off.amount)}) ${off.status === "withdrawn" ? "was taken back" : off.status === "expired" ? "ran out" : "wasn't accepted"}. You can make a new one.</p>` : "";
    offerBox = `<details class="gs-offerform"${params.get("offer") ? " open" : ""}><summary class="btn btn-outline">Make an offer</summary>${last}
      <form id="gs-offer" class="gs-offer"><label class="gs-f"><span class="gs-l">Your offer</span><span class="gs-dollar">$<input name="amount" type="number" min="5" max="${g.price - 1}" step="1" required></span></label>
      <label class="gs-f"><span class="gs-l">Note to the seller (optional)</span><input name="note" maxlength="200" placeholder="Could pick up Saturday at Texas Archery"></label>
      <div class="gs-sum" id="gs-offsum" hidden></div>
      <button class="btn btn-red btn-sm" type="submit">Send offer</button>
      <p class="muted-s">Nothing is charged now. The seller has 48 hours to accept, counter or pass. If they accept, you get 24 hours to pay.</p><p class="gs-err" id="gs-oerr" role="alert"></p></form></details>`;
  }
  let action;
  if (accepted) action = `<div class="gs-offer gs-offer-hot"><b>✅ Your offer was accepted: ${money(off.final)}</b><span class="muted-s">It's held for you. Pay within about ${hrs(off.payBy)} hours to get it.</span></div>${buyForm("Agreed price", "Pay")}<p><button type="button" class="link-btn" data-ofa="withdraw">I changed my mind (put it back on sale)</button></p>`;
  else if (g.status === "sold") action = `<p class="gs-banner">Sold.</p>`;
  else if (g.status === "reserved") action = `<p class="gs-banner">On hold for another family right now. Check back later.</p>${offerBox}`;
  else if (g.status !== "live") action = `<p class="gs-banner">${g.status === "pending" ? "Waiting for a coach to approve it." : "Not for sale."}</p>`;
  else if (mine) action = `<p class="gs-banner">This is your listing. <a href="myarchers.html?tab=gear">Manage it in My Archers</a></p>`;
  else if (!cfg.on) action = `<p class="gs-banner">Gear Swap is closed right now.</p>`;
  else action = `${buyForm(esc(g.title), "Buy now")}${offerBox}`;
  root.innerHTML = `<p><a href="gear.html" data-go="">← Gear Swap</a></p>
    ${back ? `<p class="gs-banner">No charge was made.${accepted ? " It's still held for you." : " The item is back on sale."}</p>` : ""}
    <div class="gs-item"><div class="gs-gal">${(g.photos || []).length ? `<img class="gs-big" id="gs-big" src="${esc(g.photos[0])}" alt="${esc(g.title)}">
      <div class="gs-thumbs">${g.photos.map((p, i) => `<button type="button" data-ph="${esc(p)}"${i ? "" : ' class="on"'}><img src="${esc(p)}" alt=""></button>`).join("")}</div>` : `<div class="gs-big gs-noph">${c.i}</div>`}</div>
    <div class="gs-info"><h1>${esc(g.title)}</h1><div class="gs-bigprice">${money(g.price)}${offersOn && g.status === "live" ? ` <span class="gs-pill gs-p-live">Accepts offers</span>` : ""}</div>
      <dl class="gs-dl">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
      ${g.desc ? `<p class="gs-desc">${esc(g.desc)}</p>` : ""}
      ${["live", "reserved"].includes(g.status) && whereLine(g) ? `<p class="gs-whereline">${whereLine(g)}</p>` : ""}
      <p class="muted-s">Seller: a SPIDERx family${teamOnly ? " · SPIDERx families only" : ""} · the shop handles pickup and shipping</p>
      ${action}
      <div class="gs-qa" id="gs-qa"></div>
      ${["live", "reserved"].includes(g.status) && !mine ? `<details class="gs-ask"><summary class="btn btn-outline btn-sm">💬 Ask the seller</summary>
        <form id="gs-askf" class="gs-offer"><textarea name="q" rows="3" maxlength="500" placeholder="Has it been dry-fired? Does it come with the rest?" required></textarea>
        ${user ? "" : `<input name="email" type="email" maxlength="120" placeholder="Your email (so we can send you the answer)" required autocomplete="email">`}
        <button class="btn btn-red btn-sm" type="submit">Send question</button><p class="muted-s">${user ? "The seller answers in My Archers; we'll alert you." : "We email you the answer. The seller never sees your email."}</p><p class="gs-err" id="gs-qerr" role="alert"></p></form></details>` : ""}
      <div class="gs-sharebar"><button type="button" class="btn btn-outline btn-sm" id="gs-share">Share</button><a class="btn btn-outline btn-sm" target="_blank" rel="noopener" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(`https://teamspiderx.com/gear.html?item=${g.id}`)}">Facebook</a></div>
    </div></div>`;
  // Ship vs pickup changes the total.
  const bf = $("#gs-buy");
  if (bf) bf.addEventListener("change", () => {
    const ship = bf.pickup && bf.pickup.value === "__ship", tot = price + f + (ship ? g.shipCost || 0 : 0);
    bf.querySelector(".gs-shipline").hidden = !ship; bf.querySelector(".gs-totv").textContent = money(tot);
    const b = bf.querySelector("button[type=submit]"); if (b && b.dataset.btn) b.textContent = `${b.dataset.btn} · ${money(tot)}`;
  });
  // Answered questions everyone can see.
  getDocs(query(collection(db, "gearqs"), where("gearId", "==", g.id), where("status", "==", "answered"), where("pub", "==", true))).then((qs) => {
    const list = qs.docs.map((d) => d.data()).sort((a, b) => ((a.answeredAt && a.answeredAt.seconds) || 0) - ((b.answeredAt && b.answeredAt.seconds) || 0));
    if (list.length && $("#gs-qa")) $("#gs-qa").innerHTML = `<h3 class="gs-qah">Questions &amp; answers</h3>${list.map((x) => `<div class="gs-qai"><p><b>Q:</b> ${esc(x.q)}</p><p class="gs-qaa"><b>A:</b> ${esc(x.a)}</p></div>`).join("")}`;
  }).catch(() => {});
  const af = $("#gs-askf");
  if (af) af.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = af.querySelector("button[type=submit]"), err = $("#gs-qerr"); btn.disabled = true; btn.textContent = "Sending…"; err.textContent = "";
    const r = await api({ action: "ask", id: g.id, q: af.q.value.trim(), email: af.email ? af.email.value.trim() : "" }).catch(() => ({ ok: false }));
    if (r.ok) { af.innerHTML = `<p>✓ Question sent. ${user ? "We'll alert you when the seller answers." : "We'll email you the answer."}</p>`; return; }
    err.textContent = r.error || "Couldn't send. Try again."; btn.disabled = false; btn.textContent = "Send question";
  });
  const sh = $("#gs-share");
  if (sh) sh.addEventListener("click", async () => {
    const url = `https://teamspiderx.com/gear.html?item=${g.id}`, text = `${g.title}: ${money(g.price)} on Team SPIDERx Gear Swap`;
    if (navigator.share) { try { await navigator.share({ title: text, url }); } catch {} return; }
    try { await navigator.clipboard.writeText(url); sh.textContent = "✓ Link copied"; } catch { prompt("Copy this link:", url); }
  });
  root.querySelectorAll("[data-signin]").forEach((a) => a.addEventListener("click", () => { try { localStorage.setItem("spx-next", JSON.stringify({ url: "gear.html?item=" + g.id, at: Date.now() })); } catch {} }));
  root.querySelectorAll("[data-ph]").forEach((b) => b.addEventListener("click", () => { $("#gs-big").src = b.dataset.ph; root.querySelectorAll("[data-ph]").forEach((x) => x.classList.toggle("on", x === b)); }));
  const form = $("#gs-buy");
  if (form && (user || guestOk)) form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector("button[type=submit]"), label = btn.textContent; btn.disabled = true; btn.textContent = "Opening Stripe…";
    const r = await api({ action: "checkout", id: g.id, pickup: form.pickup.value }).catch(() => ({ ok: false }));
    if (r.ok && r.url) { try { sessionStorage.setItem("gs-sess-" + g.id, r.session || ""); } catch {} location.href = r.url; return; }
    $("#gs-err").textContent = r.error || "Couldn't start checkout. Try again."; btn.disabled = false; btn.textContent = label;
  });
  const of = $("#gs-offer");
  if (of) {
    of.amount.addEventListener("input", () => { const a = Math.round(+of.amount.value), s = $("#gs-offsum"); s.hidden = !(a > 0); if (a > 0) s.innerHTML = `<div><span>Your offer</span><span>${money(a)}</span></div><div><span>Service fee (${cfg.feePct}%)</span><span>${money(fee(a))}</span></div><div class="gs-tot"><span>If accepted, you pay</span><span>${money(a + fee(a))}</span></div>`; });
    of.addEventListener("submit", async (e) => {
      e.preventDefault();
      const a = Math.round(+of.amount.value), err = $("#gs-oerr");
      if (!(a >= 5 && a < g.price)) { err.textContent = `Offer between $5 and ${money(g.price - 1)}.`; return; }
      const btn = of.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Sending…";
      const r = await api({ action: "offer", id: g.id, amount: a, note: of.note.value.trim() }).catch(() => ({ ok: false }));
      if (r.ok && r.status === "declined") { err.textContent = r.msg; btn.disabled = false; btn.textContent = "Send offer"; return; }
      if (r.ok) return itemView(g.id);
      err.textContent = r.error || "Couldn't send. Try again."; btn.disabled = false; btn.textContent = "Send offer";
    });
  }
  root.querySelectorAll("[data-ofa]").forEach((b) => b.addEventListener("click", async () => {
    const act = b.dataset.ofa;
    if (act === "withdraw" && !confirm(accepted ? "Put it back on sale? Your accepted offer will be closed." : "Take back your offer?")) return;
    b.disabled = true;
    const r = await api({ action: act, offer: `${g.id}_${user.uid}` }).catch(() => ({ ok: false }));
    if (!r.ok) { alert(r.error || "Couldn't do that. Try again."); b.disabled = false; return; }
    const d = await getDoc(doc(db, "gear", g.id)).catch(() => null); if (d && d.exists()) { const i = items.findIndex((x) => x.id === g.id); const ng = { id: d.id, ...d.data() }; if (i >= 0) items[i] = ng; else items.push(ng); }
    itemView(g.id);
  }));
}

/* ---------- back from Stripe ---------- */
async function paidView(session) {
  root.innerHTML = `<p class="muted">Checking your payment…</p>`;
  let r = { ok: false };
  for (let i = 0; i < 4 && !r.ok; i++) { r = await api({ action: "confirm", session }).catch(() => ({ ok: false })); if (!r.ok) await new Promise((z) => setTimeout(z, 2500)); }
  if (!r.ok) { root.innerHTML = `<div class="gs-done"><h1>Almost there</h1><p>Stripe hasn't confirmed the payment yet. If you were charged, a coach will see it within the hour${user ? ` and it will show in <a href="myarchers.html?tab=gear">My Archers → Family → Gear</a>` : ""}. Keep your Stripe receipt email.</p></div>`; return; }
  const d = r;
  root.innerHTML = `<div class="gs-done"><div class="gs-okmark">✓</div><h1>It's yours!</h1><p><strong>${esc(d.title || "Your item")}</strong> · paid ${d.total ? money(d.total) : ""}</p>
    ${d.orderNo ? `<p class="gs-orderno">Order <strong>${esc(d.orderNo)}</strong></p>` : ""}
    ${user && d.ship ? `<p>📦 The shop ships it, usually within a week. You'll get the tracking number in My Archers and by email. When it arrives, tap <strong>I've got it</strong> in My Archers (Family → Gear).</p><div class="btn-row"><a class="btn btn-red" href="myarchers.html?tab=gear">Go to My Archers</a><a class="btn btn-outline" href="gear.html">Keep looking</a></div>`
    : user ? `<p>📍 Pick it up at <strong>${esc(d.pickup || "the shop you picked")}</strong>${d.where === "shop" ? ": it's there now. Show your receipt email at the counter." : ". The seller is bringing it in; we'll alert you when it's ready."} When you have it, tap <strong>I've got it</strong> in My Archers (Family → Gear) so the seller gets paid.</p>
    <p>Stripe emailed your receipt.</p><div class="btn-row"><a class="btn btn-red" href="myarchers.html?tab=gear">Go to My Archers</a><a class="btn btn-outline" href="gear.html">Keep looking</a></div>`
    : d.ship ? `<p>📦 The shop ships it, usually within a week. We'll email you the tracking number (order ${esc(d.orderNo || "")}).</p>`
    : d.where !== "shop" ? `<p>📍 You'll pick it up at <strong>${esc(d.pickup || "the shop")}</strong>. The seller is bringing it in; we'll email you when it's ready (usually within a few days). Show your receipt (order ${esc(d.orderNo || "")}) at the counter.</p>`
    : `<p>📍 Pick it up at <strong>${esc(d.pickup || "the shop you picked")}</strong>: show your receipt email (order ${esc(d.orderNo || "")}) at the counter. Stripe emailed it to you.</p>
    <p class="muted-s">The seller drops it off at the shop; we'll let you know if there's any delay. Questions? Reply to your receipt email.</p><div class="btn-row"><a class="btn btn-outline" href="gear.html">Keep looking</a></div>`}</div>`;
  history.replaceState(null, "", "gear.html");
}

/* ---------- mine ---------- */
const ST = { pending: ["Waiting for a coach", "pending"], live: ["For sale", "live"], reserved: ["Someone is paying", "hold"], sold: ["Sold", "sold"], declined: ["Not approved", "no"], removed: ["Taken down", "no"] };
const OST = { paid: ["Paid · waiting for hand-off", "hold"], received: ["Handed off · seller payout coming", "live"], paidout: ["Seller paid · done", "sold"] };
async function mineView() {
  if (!user) { root.innerHTML = needSignIn("gear.html?mine=1"); return; }
  root.innerHTML = `<p class="muted">Loading…</p>`;
  const [ls, buys, sales] = await Promise.all([
    getDocs(query(collection(db, "gear"), where("sellerUid", "==", user.uid))),
    getDocs(query(collection(db, "gearorders"), where("buyerUid", "==", user.uid))),
    getDocs(query(collection(db, "gearorders"), where("sellerUid", "==", user.uid))),
  ]);
  const L = ls.docs.map((d) => ({ id: d.id, ...d.data() })).filter((g) => g.status !== "removed").sort((a, b) => ((b.createdAt && b.createdAt.seconds) || 0) - ((a.createdAt && a.createdAt.seconds) || 0));
  const B = buys.docs.map((d) => ({ id: d.id, ...d.data() })), S = Object.fromEntries(sales.docs.map((d) => [d.id, d.data()]));
  const pill = ([t, k]) => `<span class="gs-pill gs-p-${k}">${t}</span>`;
  root.innerHTML = `<p><a href="gear.html" data-go="">← Gear Swap</a></p><div class="gs-head"><h1>My Gear Swap</h1><button class="btn btn-red" data-go="sell=1">＋ Sell your gear</button></div>
    <h2>My buys</h2>${B.length ? `<div class="gs-rows">${B.map((o) => `<div class="gs-row">${o.photo ? `<img src="${esc(o.photo)}" alt="">` : `<span class="gs-ri">🏷️</span>`}<div><strong>${esc(o.title)}</strong><span class="muted-s">${money(o.total)} · 📍 ${esc(o.pickup)}</span>${pill(OST[o.status] || ["", ""])}</div>
      ${o.status === "paid" ? `<button class="btn btn-red" data-got="${o.id}">I've got it</button>` : ""}</div>`).join("")}</div>` : `<p class="muted">Nothing bought yet.</p>`}
    <h2>My listings</h2>${L.length ? `<div class="gs-rows">${L.map((g) => { const o = S[g.id]; return `<div class="gs-row">${g.photos && g.photos[0] ? `<img src="${esc(g.photos[0])}" alt="">` : `<span class="gs-ri">${(CAT[g.cat] || CAT.other).i}</span>`}
      <div><strong>${esc(g.title)}</strong><span class="muted-s">${money(g.price)} · 📍 ${esc((g.pickup || []).join(", "))}</span>${o ? pill(OST[o.status] ? [{ paid: "Sold · hand-off at " + o.pickup, received: "Handed off · the team will pay you", paidout: "You've been paid ✓" }[o.status], OST[o.status][1]] : ["", ""]) : pill(ST[g.status] || ["", ""])}${g.status === "declined" && g.note ? `<span class="muted-s">Coach: ${esc(g.note)}</span>` : ""}</div>
      ${["pending", "live", "declined"].includes(g.status) ? `<span class="gs-acts"><button class="btn btn-outline" data-edit="${g.id}">Edit</button><button class="link-btn" data-rm="${g.id}">Take down</button></span>` : ""}</div>`; }).join("")}</div>` : `<p class="muted">You haven't listed anything.</p>`}
    <p class="muted-s">The team pays sellers by the way you picked (Zelle, Venmo or check) within about a week of the buyer tapping "I've got it". You get your full price; the buyer pays the ${cfg.feePct}% fee.</p>`;
  root.querySelectorAll("[data-got]").forEach((b) => b.addEventListener("click", async () => {
    if (!confirm("Do you have it in hand? This tells the team to pay the seller.")) return;
    b.disabled = true;
    try { await updateDoc(doc(db, "gearorders", b.dataset.got), { status: "received", receivedAt: serverTimestamp() }); mineView(); } catch { b.disabled = false; alert("Couldn't save. Try again."); }
  }));
  root.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", () => go("edit=" + b.dataset.edit)));
  root.querySelectorAll("[data-rm]").forEach((b) => b.addEventListener("click", async () => {
    const g = L.find((x) => x.id === b.dataset.rm);
    if (!confirm(`Take down "${g.title}"?`)) return;
    const { id, ...rest } = g;
    try { await setDoc(doc(db, "gear", id), { ...rest, status: "removed", updatedAt: serverTimestamp() }); mineView(); } catch { alert("Couldn't take it down. Try again."); }
  }));
}

/* ---------- sell / edit ---------- */
function resizeImage(file, max) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas");
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error("bad"))), "image/jpeg", 0.85); URL.revokeObjectURL(img.src);
    };
    img.onerror = () => reject(new Error("That file isn't a photo this browser can read."));
    img.src = URL.createObjectURL(file);
  });
}
async function sellView(editId) {
  if (!user) { root.innerHTML = needSignIn(editId ? "gear.html?mine=1" : "gear.html?sell=1"); return; }
  let g = { cat: "bow", hand: "Right", cond: "Like new", pickup: [], photos: [] }, priv = { payHow: "zelle", payTo: "", name: "" };
  try { const last = JSON.parse(localStorage.getItem("spx-gearpay") || "null"); if (last && last.uid === user.uid) priv = { ...priv, ...last.p }; } catch {}
  if (editId) {
    const [a, b] = await Promise.all([getDoc(doc(db, "gear", editId)), getDoc(doc(db, "gearpriv", editId)).catch(() => null)]);
    if (!a.exists() || a.data().sellerUid !== user.uid) { root.innerHTML = `<p>Can't edit that one. <a href="gear.html?mine=1">My listings</a></p>`; return; }
    g = a.data(); if (b && b.exists()) priv = b.data();
  }
  let photos = [...(g.photos || [])];
  const opt = (arr, v) => arr.map((x) => `<option${x === v ? " selected" : ""}>${x}</option>`).join("");
  root.innerHTML = `${embed ? "" : `<p><a href="gear.html" data-go="">← Gear Swap</a></p>`}<h2 class="gs-sellh">${editId ? "Edit your listing" : "Sell your gear"}</h2>
  <form class="gs-sell" id="gs-sell" novalidate>
    <div class="gs-f"><span class="gs-l">Photos (up to 6)</span><div class="gs-phs" id="gs-phs"></div><input type="file" id="gs-file" accept="image/*" multiple hidden></div>
    <div class="gs-2"><label class="gs-f"><span class="gs-l">What is it</span><select name="cat">${CATS.map(([k, n]) => `<option value="${k}"${g.cat === k ? " selected" : ""}>${n}</option>`).join("")}</select></label>
      <label class="gs-f"><span class="gs-l">Brand &amp; model</span><input name="title" maxlength="80" value="${esc(g.title || "")}" placeholder="Hoyt Ventum 30" required></label></div>
    <div class="gs-bowonly gs-2"><label class="gs-f"><span class="gs-l">Bow type</span><select name="bowType"><option value="">—</option>${opt(BOWS, g.bowType)}</select></label>
      <label class="gs-f"><span class="gs-l">Hand</span><select name="hand"><option value="">—</option>${opt(["Right", "Left"], g.hand)}</select></label>
      <label class="gs-f"><span class="gs-l">Draw weight</span><input name="drawWt" maxlength="20" value="${esc(g.drawWt || "")}" placeholder="50–60 lb"></label>
      <label class="gs-f"><span class="gs-l">Draw length</span><input name="drawLen" maxlength="20" value="${esc(g.drawLen || "")}" placeholder='28"'></label></div>
    <div class="gs-2"><label class="gs-f"><span class="gs-l">Condition</span><select name="cond">${opt(CONDS, g.cond)}</select></label>
      <label class="gs-f"><span class="gs-l">Includes</span><input name="includes" maxlength="120" value="${esc(g.includes || "")}" placeholder="Rest, stabilizer"></label></div>
    <label class="gs-f"><span class="gs-l">Anything else buyers should know</span><textarea name="desc" maxlength="1000" rows="3" placeholder="Outgrew it. Strings replaced in October.">${esc(g.desc || "")}</textarea></label>
    <label class="gs-f gs-price-f"><span class="gs-l">Your price</span><span class="gs-dollar">$<input name="price" type="number" min="5" max="5000" step="1" value="${g.price || ""}" required></span><span class="muted-s" id="gs-buyer"></span></label>
    <fieldset class="gs-f"><legend class="gs-l">Who can buy it</legend>
      <label class="gs-radio"><input type="radio" name="buyers" value="all"${g.buyers === "team" ? "" : " checked"}> Anyone (more buyers: other clubs, friends, Facebook)</label>
      <label class="gs-radio"><input type="radio" name="buyers" value="team"${g.buyers === "team" ? " checked" : ""}> SPIDERx families only</label></fieldset>
    <fieldset class="gs-f gs-offset"><legend class="gs-l">Offers</legend>
      <label class="gs-check"><input type="checkbox" name="acceptOffers"${g.acceptOffers === false ? "" : " checked"}> Let buyers make an offer</label>
      <label class="gs-f gs-floor"><span class="gs-l">Lowest I'll take (optional, private)</span><span class="gs-dollar">$<input name="floor" type="number" min="5" max="5000" step="1" value="${priv.floor || ""}"></span><span class="muted-s">Offers below this are turned down automatically. Buyers never see it.</span></label></fieldset>
    <fieldset class="gs-f"><legend class="gs-l">Drop it off at (your shop credit goes here too)</legend>
      ${SHOPS.map((l, i) => `<label class="gs-radio"><input type="radio" name="shop" value="${esc(l)}"${(g.shop || (g.pickup || [])[0] || priv.payTo || SHOPS[0]) === l ? " checked" : ""}> 📍 ${esc(l)}</label>`).join("")}
      <p class="muted-s">💳 You're paid in shop credit: your full price as credit at this shop once the buyer has it. Drop the item at the counter (say it's for Gear Swap) any time, or right after it sells. The shop handles pickup and shipping.</p></fieldset>
    <label class="gs-f"><span class="gs-l">Your name (for the shop credit)</span><input name="name" maxlength="80" value="${esc(priv.name || user.displayName || "")}" required autocomplete="name"></label>
    <p class="muted-s">Parents only, please. No broadheads or anything dangerous. The shop checks every listing before it goes up${editId ? ", and again after an edit" : ""}.</p>
    <p class="gs-err" id="gs-serr" role="alert"></p>
    <div class="btn-row"><button class="btn btn-red btn-lg" type="submit">${editId ? "Save and send for approval" : "Send for approval"}</button><button type="button" class="btn btn-outline" id="gs-cancel">Cancel</button></div>
  </form>`;
  const form = $("#gs-sell", root), phs = $("#gs-phs", root), file = $("#gs-file", root);
  $("#gs-cancel", root).addEventListener("click", () => (embed ? embed.done(false) : location.assign("myarchers.html?tab=gear")));
  const drawPh = () => { phs.innerHTML = photos.map((p, i) => `<div class="gs-pht"><img src="${esc(p)}" alt=""><button type="button" data-rmph="${i}" aria-label="Remove photo">×</button></div>`).join("") + (photos.length < 6 ? `<button type="button" class="gs-addph" id="gs-addph">＋<span>Add photos</span></button>` : "");
    phs.querySelectorAll("[data-rmph]").forEach((b) => b.addEventListener("click", () => { photos.splice(+b.dataset.rmph, 1); drawPh(); }));
    const a = $("#gs-addph"); if (a) a.addEventListener("click", () => file.click()); };
  drawPh();
  file.addEventListener("change", async () => {
    const fs = [...file.files].slice(0, 6 - photos.length); file.value = "";
    for (const f of fs) {
      phs.insertAdjacentHTML("beforeend", `<div class="gs-pht gs-up">Uploading…</div>`);
      try { const b = await resizeImage(f, 1400), r = sref(storage, `gear/${user.uid}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`); await uploadBytes(r, b, { contentType: "image/jpeg" }); photos.push(await getDownloadURL(r)); }
      catch (e) { $("#gs-serr").textContent = e.message && !/storage/.test(e.message) ? e.message : "A photo didn't upload. Try again."; }
      drawPh();
    }
  });
  const sync = () => {
    $(".gs-bowonly").hidden = form.cat.value !== "bow";
    $(".gs-floor").hidden = !form.acceptOffers.checked;
    const p = +form.price.value; $("#gs-buyer").textContent = p > 0 ? `You get ${money(p)}. Buyers pay ${money(p + fee(p))} (with the ${cfg.feePct}% service fee).` : "";
  };
  form.addEventListener("input", sync); form.addEventListener("change", sync); sync();
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#gs-serr"); err.textContent = "";
    const shop = (form.querySelector("[name=shop]:checked") || {}).value || "";
    const price = Math.round(+form.price.value);
    const v = (n) => form[n].value.trim();
    if (v("title").length < 3) return (err.textContent = "Add the brand and model.");
    if (!(price >= 5 && price <= 5000)) return (err.textContent = "Price should be between $5 and $5,000 (Gear Swap's minimum is $5).");
    if (!SHOPS.includes(shop)) return (err.textContent = "Pick the shop you'll drop it at.");
    if (!v("name")) return (err.textContent = "Add your name (for the shop credit).");
    const bow = form.cat.value === "bow";
    const last = v("name").split(/\s+/).pop() || "";
    const data = { sellerUid: user.uid, seller: last ? `${last[0].toUpperCase()}. family` : "A family", title: v("title"), cat: form.cat.value,
      bowType: bow ? form.bowType.value : "", hand: bow ? form.hand.value : "", drawWt: bow ? v("drawWt") : "", drawLen: bow ? v("drawLen") : "",
      cond: form.cond.value, includes: v("includes"), desc: v("desc"), price, pickup: [shop], shop, where: g.where || "archer", photos, acceptOffers: form.acceptOffers.checked, buyers: form.buyers.value === "team" ? "team" : "all", ship: !!g.ship, shipCost: g.ship ? g.shipCost || 0 : 0, status: "pending", updatedAt: serverTimestamp() };
    const floor = Math.round(+form.floor.value) || 0;
    if (form.acceptOffers.checked && floor && floor > price) return (err.textContent = "Your lowest price can't be more than your asking price.");
    const btn = form.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Sending…";
    try {
      let id = editId;
      if (id) await setDoc(doc(db, "gear", id), { ...data, createdAt: g.createdAt });
      else id = (await addDoc(collection(db, "gear"), { ...data, createdAt: serverTimestamp() })).id;
      await setDoc(doc(db, "gearpriv", id), { sellerUid: user.uid, name: v("name"), email: String(user.email || "").toLowerCase(), payHow: "credit", payTo: shop, ...(form.acceptOffers.checked && floor ? { floor } : {}) });
      try { localStorage.setItem("spx-gearpay", JSON.stringify({ uid: user.uid, p: { name: v("name"), payTo: shop } })); } catch {}
      api({ action: "submitted", id }).catch(() => {}); // tells the coaches it's waiting for approval
      if (embed) return embed.done(true, data.title, shop);
      root.innerHTML = `<div class="gs-done"><div class="gs-okmark">✓</div><h1>Sent for approval</h1><p>${esc(shop)} will look at <strong>${esc(data.title)}</strong> and put it up, usually within a day. Drop it at their counter any time (say it's for Gear Swap).</p><div class="btn-row"><a class="btn btn-red" href="gear.html?mine=1">My listings</a><a class="btn btn-outline" href="gear.html">Gear Swap</a></div></div>`;
      window.scrollTo(0, 0);
    } catch (x) { console.error(x); btn.disabled = false; btn.textContent = "Send for approval"; err.textContent = "Couldn't save. Check the fields and try again."; }
  });
}

/* ---------- routing ---------- */
async function route() {
  const p = new URLSearchParams(location.search);
  window.scrollTo(0, 0);
  try {
    if (p.get("paid")) return await paidView(p.get("paid"));
    if (p.get("item")) {
      if (p.get("back") === "1") {
        let sess = ""; try { sess = sessionStorage.getItem("gs-sess-" + p.get("item")) || ""; sessionStorage.removeItem("gs-sess-" + p.get("item")); } catch {}
        if (user) await api({ action: "release", id: p.get("item") }).catch(() => {});
        else if (sess) await api({ action: "release", id: p.get("item"), session: sess }).catch(() => {});
      }
      await loadItems(); return await itemView(p.get("item"));
    }
    // Your listings, buys and the sell form live in My Archers → Family → Gear.
    if (p.get("mine")) return location.replace("myarchers.html?tab=gear");
    if (p.get("sell")) return location.replace("myarchers.html?tab=family&sell=1#gear");
    if (p.get("edit")) return location.replace(`myarchers.html?tab=family&gearedit=${encodeURIComponent(p.get("edit"))}#gear`);
    await loadItems(); browse();
  } catch (e) { console.error(e); root.innerHTML = `<p>Something went wrong loading Gear Swap. <a href="gear.html">Try again</a></p>`; }
}
// My Archers opens the sell form in place (Family → Gear).
export async function openSell(el, u, editId, done) {
  root = el; user = u; embed = { done };
  await loadCfg();
  await sellView(editId || null);
}
if (root) {
root.addEventListener("click", (e) => {
  const a = e.target.closest("[data-go]"); if (a) { e.preventDefault(); go(a.dataset.go); return; }
  const c = e.target.closest("[data-cat]"); if (c) { filt.cat = c.dataset.cat; browse(); }
});
root.addEventListener("change", (e) => { const s = e.target.closest("[data-f]"); if (s) { filt[s.dataset.f] = s.value; browse(); } });
window.addEventListener("popstate", route);
let started = false;
await loadCfg();
onAuthStateChanged(auth, (u) => { user = u; if (!started) { started = true; route(); } });
}
