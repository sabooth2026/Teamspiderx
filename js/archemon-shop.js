// Team SPIDERx — order an Archémon card (archemon.html).
// Settings live in shop/archemon: prices (first set, each extra set, shipping), the most sets per order, card styles
// (name + sample picture), and one Stripe payment link for each number of sets × pickup/shipped, so the family is sent
// to a link with the exact amount and can't pay the wrong one.
// The order (cardorders/{id}), photo (cardphotos/{id}) and shipping address (cardaddr/{id}) are saved first, then the
// family pays on Stripe with the order id attached (client_reference_id). A coach uploads 1–2 versions of the card
// (cardproofs/{id}); the family picks one and approves it (locked from then on) or asks for a tweak (as many as they
// like). After printing the coach adds the tracking number, or marks it ready to pick up at Texas Archery.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, doc, getDoc, collection, writeBatch, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { firebaseConfig } from "./firebase-config.js";
import { loadImage, toCanvas, canvasToJpeg } from "./card-maker.js?v=4";

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
getAuth(app); // a signed-in coach can place a preview order while ordering is off
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const root = $("#shop-root");
const params = new URLSearchParams(location.search);
const LS = "spx-card-order";
const money = (n) => "$" + ((+n || 0) % 1 ? (+n).toFixed(2) : String(+n || 0));
const fmtDate = (d) => d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
const toDate = (t) => (t && t.toDate ? t.toDate() : t ? new Date(t) : null);
const LOCKED = ["approved", "printing", "shipped", "ready", "done"];
const PICKUP = "Texas Archery";
const TRACK = {
  USPS: (n) => "https://tools.usps.com/go/TrackConfirmAction?tLabels=" + encodeURIComponent(n),
  UPS: (n) => "https://www.ups.com/track?tracknum=" + encodeURIComponent(n),
  FedEx: (n) => "https://www.fedex.com/fedextrack/?trknbr=" + encodeURIComponent(n)
};

let shop = {};
async function loadShop() {
  try { const s = await getDoc(doc(db, "shop", "archemon")); shop = s.exists() ? s.data() : {}; } catch { shop = {}; }
  return shop;
}
const turnaround = () => shop.turnaround || "2–3 weeks";
const priceFirst = () => +shop.priceFirst || 0, priceExtra = () => +shop.priceExtra || 0, shipFee = () => (shop.shipFee == null ? 6.99 : +shop.shipFee);
const setsPrice = (n) => priceFirst() + priceExtra() * Math.max(0, n - 1);
const totalOf = (n, ship) => Math.round((setsPrice(n) + (ship ? shipFee() : 0)) * 100) / 100;
const styles = () => (Array.isArray(shop.styles) ? shop.styles.filter((s) => s && s.on !== false && s.name) : []);

/* ---------- One order: pick a version, approve, track ---------- */
async function showOrder(id) {
  root.innerHTML = `<section class="wrap shop-order"><p class="muted">Loading your order…</p></section>`;
  let o;
  try { const s = await getDoc(doc(db, "cardorders", id)); o = s.exists() ? { id, ...s.data() } : null; } catch { o = null; }
  if (!o) { root.innerHTML = `<section class="wrap shop-order"><div class="shop-box"><h2 class="shop-h">Order not found</h2><p class="muted">Check the link in your email, or ask a coach.</p></div></section>`; return; }
  await loadShop();
  let proof = null;
  if (o.status !== "new" && o.status !== "paid") { try { const p = await getDoc(doc(db, "cardproofs", id)); proof = p.exists() ? p.data() : null; } catch { /* none */ } }
  const ship = o.delivery === "ship";
  const appr = toDate(o.approvedAt), days = +shop.days || 21;
  const readyBy = appr ? new Date(appr.getTime() + days * 864e5) : null;
  const steps = [
    ["paid", "Ordered & paid", `${o.sets || 1} set${(o.sets || 1) > 1 ? "s" : ""} · ${money(o.total)}${o.createdAt ? " · " + fmtDate(toDate(o.createdAt)) : ""}`],
    ["design", "Card being designed", o.status === "change" ? "You asked for a tweak. New versions are on the way." : ""],
    ["proof", "Versions ready: pick your favorite", ""],
    ["approved", "Approved · locked", appr ? `${fmtDate(appr)} · Version ${esc(o.approvedVersion || "A")}` : ""],
    ["printing", "Printing", readyBy && ["approved", "printing"].includes(o.status) ? `Ready about ${fmtDate(readyBy)}` : ""],
    ship ? ["shipped", "Shipped", o.tracking ? `${esc(o.carrier || "")} ${esc(o.tracking)}` : ""] : ["ready", `Ready to pick up at ${PICKUP}`, ""],
    ["done", ship ? "Delivered" : "Picked up", ""]
  ];
  const at = { new: 0, paid: 1, change: 1, proof: 2, approved: 3, printing: 4, shipped: 5, ready: 5, done: 6 }[o.status] ?? 0;
  const track = steps.map(([, label, sub], i) => {
    const cls = i < at || o.status === "done" ? "done" : i === at ? (o.status === "new" ? "now" : "now") : "todo";
    const sub2 = i === 0 && o.status === "new" ? "We're checking your payment." : sub;
    return `<li class="${cls}"><div>${i === at && o.status !== "done" ? `<strong>${label}</strong>` : label}${sub2 ? `<small>${sub2}</small>` : ""}</div></li>`;
  }).join("");
  const vers = proof ? [["A", proof.vA], ["B", proof.vB]].filter((v) => v[1]) : [];
  let side = "";
  if (o.status === "proof" && vers.length) {
    side = `<h3 class="shop-h3">${vers.length > 1 ? "Pick your favorite" : "Your card"}</h3>
      <p>Check the <strong>name, spelling and photo</strong>. <strong>Once you approve, the card can't be changed.</strong></p>
      <div class="shop-vers">${vers.map(([k, img], i) => `<label class="shop-ver"><input type="radio" name="ver" value="${k}"${i === 0 ? " checked" : ""}><img src="${esc(img)}" alt="Version ${k} of ${esc(o.cardName)}'s card"><span>Version ${k}</span></label>`).join("")}</div>
      <div class="shop-acts"><button type="button" class="btn btn-red" id="so-approve">Approve ${vers.length > 1 ? "this version" : "for print"}</button><button type="button" class="btn btn-outline" id="so-tweak">I'd like a tweak</button></div>
      <form id="so-approve-f" class="shop-confirm" hidden>
        <h3>Approve Version <span id="so-v">A</span>?</h3>
        <p>This is final. The card <strong>can't be changed</strong> after you approve. It's ${ship ? "shipped" : `ready at ${PICKUP}`} about ${esc(turnaround())} later.</p>
        <label class="shop-chk"><input type="checkbox" required> Name, spelling and photo are correct</label>
        <label class="shop-f"><span>Your name</span><input id="so-name" maxlength="80" required autocomplete="name"></label>
        <div class="shop-acts"><button class="btn btn-red" type="submit">Yes, approve</button><button type="button" class="btn btn-outline" data-back>Go back</button></div>
      </form>
      <form id="so-tweak-f" class="shop-confirm" hidden>
        <h3>I'd like a tweak</h3>
        <p class="muted-s">Tell us which version is closest and what to change. We'll send new versions.</p>
        <div class="shop-acts">${vers.map(([k]) => `<label class="shop-chip"><input type="radio" name="close" value="${k}"${k === "A" ? " checked" : ""}> Closest: Version ${k}</label>`).join("")}<label class="shop-chip"><input type="radio" name="close" value="none"> Neither</label></div>
        <textarea id="so-note" maxlength="400" required placeholder="e.g. Make the name a little bigger, use the photo with the bow up"></textarea>
        <div class="shop-acts"><button class="btn btn-red" type="submit">Send to coach</button><button type="button" class="btn btn-outline" data-back>Go back</button></div>
      </form>
      <p class="form-error" id="so-err" hidden></p>`;
  } else if (o.status === "change") {
    side = `<p class="shop-note">You asked for a tweak${o.closest && o.closest !== "none" ? ` (closest: Version ${esc(o.closest)})` : ""}: “${esc(o.changeNote || "")}”. We'll email you when new versions are ready.</p>`;
  } else if (LOCKED.includes(o.status)) {
    const img = proof && (o.approvedVersion === "B" ? proof.vB : proof.vA);
    side = `<p class="shop-lock">🔒 You approved <strong>Version ${esc(o.approvedVersion || "A")}</strong>${appr ? ` on ${fmtDate(appr)}` : ""}. It's locked and can't be changed.</p>
      ${img ? `<figure class="shop-proof"><img src="${esc(img)}" alt="${esc(o.cardName)}'s approved card"></figure>` : ""}
      ${ship && o.tracking ? `<div class="shop-trk"><span aria-hidden="true">📦</span><div><small>${esc(o.carrier || "")} tracking number</small><b>${esc(o.tracking)}</b></div>${TRACK[o.carrier] ? `<a class="btn btn-red" href="${TRACK[o.carrier](o.tracking)}" target="_blank" rel="noopener">Track package ↗</a>` : ""}</div>` : ""}
      ${!ship && o.status === "ready" ? `<p class="shop-note">Your cards are ready to pick up at <strong>${PICKUP}</strong>.</p>` : ""}`;
  } else {
    side = `<p class="muted">${o.status === "new" ? "Thanks for your order! Once your payment is confirmed, we'll start on your card." : "We're designing your card. We'll email you when it's ready to look at."}</p>`;
  }
  root.innerHTML = `<section class="wrap shop-order"><div class="shop-box">
    <p class="eyebrow">Archémon card order</p>
    <h2 class="shop-h">${esc(o.cardName || o.archer)}</h2>
    <div class="shop-grid"><ol class="shop-track">${track}</ol><div class="shop-side">${side}</div></div>
    <p class="muted-s">${ship ? "Shipping" : `Pick up at ${PICKUP}`} · Order ${esc(id)} · Questions? Email <a href="mailto:iamteamspiderx@gmail.com">iamteamspiderx@gmail.com</a></p>
  </div></section>`;
  const err = (t) => { const e = $("#so-err"); if (e) { e.textContent = t; e.hidden = false; } };
  const show = (f) => { ["#so-approve-f", "#so-tweak-f"].forEach((s) => { const el = $(s); if (el) el.hidden = s !== f; }); };
  const picked = () => (root.querySelector('input[name="ver"]:checked') || {}).value || "A";
  $("#so-approve")?.addEventListener("click", () => { $("#so-v").textContent = picked(); show("#so-approve-f"); });
  $("#so-tweak")?.addEventListener("click", () => show("#so-tweak-f"));
  root.querySelectorAll("[data-back]").forEach((b) => b.addEventListener("click", () => show("")));
  $("#so-approve-f")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try { await updateDoc(doc(db, "cardorders", id), { status: "approved", approvedAt: serverTimestamp(), approvedName: $("#so-name").value.trim().slice(0, 80), approvedVersion: picked() }); showOrder(id); }
    catch { err("That didn't save. Reload the page and try again."); }
  });
  $("#so-tweak-f")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const closest = (root.querySelector('input[name="close"]:checked') || {}).value || "none";
    try { await updateDoc(doc(db, "cardorders", id), { status: "change", changeNote: $("#so-note").value.trim().slice(0, 400), closest, changeAt: serverTimestamp(), tweaks: (o.tweaks || 0) + 1 }); showOrder(id); }
    catch { err("That didn't save. Reload the page and try again."); }
  });
}

/* ---------- The order form ---------- */
let photo = null;
function showForm(preview) {
  const maxS = Math.min(Math.max(+shop.maxSets || 3, 1), 5);
  const st = styles();
  const test = Object.values(shop.links || {}).some((l) => /\/test_/.test(l || ""));
  const linkFor = (n, ship) => (shop.links || {})[n + (ship ? "s" : "p")] || "";
  root.innerHTML = `<section class="wrap shop-order" id="order"><div class="shop-box">
    ${preview ? `<p class="shop-banner">Coach preview: ordering is ${shop.on ? "on" : "<strong>off</strong>"} for families.${test ? " Stripe is in <strong>test</strong> mode: use card 4242 4242 4242 4242." : ""}</p>` : test ? `<p class="shop-banner">Test mode: no real payments.</p>` : ""}
    <p class="eyebrow">Get your own</p>
    <h2 class="shop-h">Order your Archémon card</h2>
    <p class="muted">Send a photo and we'll design your card. You'll get 1–2 versions to pick from and approve before it's printed.</p>
    <div class="shop-pricebar"><span>Price</span><strong>${money(priceFirst())}</strong><em>first set</em>${maxS > 1 ? `<strong>${money(priceExtra())}</strong><em>each extra set</em>` : ""}${shop.packText ? `<em>· ${esc(shop.packText)} per set</em>` : ""}</div>
    <form id="sf" class="shop-form" novalidate>
      <div class="shop-row">
        <label class="shop-f"><span>Archer's name</span><input id="sf-archer" maxlength="80" required autocomplete="off"></label>
        <label class="shop-f"><span>Name on the card</span><input id="sf-card" maxlength="40" required placeholder="e.g. Ellie B."></label>
      </div>
      <label class="shop-f"><span>Parent or guardian email <small>(the card versions go here)</small></span><input id="sf-email" type="email" maxlength="120" required autocomplete="email"></label>
      <div class="shop-f"><span>How many sets</span><div class="shop-sets">${Array.from({ length: maxS }, (_, i) => `<label class="shop-opt"><input type="radio" name="sets" value="${i + 1}"${i === 0 ? " checked" : ""}><b>${i + 1} set${i ? "s" : ""}</b><strong>${money(setsPrice(i + 1))}</strong>${i ? `<small>${money(priceFirst())}${" + " + money(priceExtra())}${i > 1 ? " × " + i : ""}</small>` : shop.packText ? `<small>${esc(shop.packText)}</small>` : ""}</label>`).join("")}</div></div>
      <div id="sf-styles"></div>
      <div class="shop-f"><span>How do you want it?</span><div class="shop-sets shop-two">
        <label class="shop-opt"><input type="radio" name="del" value="pickup" checked><b>Pick up</b><strong>Free</strong><small>at ${PICKUP}</small></label>
        <label class="shop-opt"><input type="radio" name="del" value="ship"><b>Ship it</b><strong>+${money(shipFee())}</strong><small>to your address</small></label></div></div>
      <div id="sf-addr" class="shop-addr" hidden>
        <label class="shop-f"><span>Name for the package</span><input id="sa-name" maxlength="80" autocomplete="name"></label>
        <label class="shop-f"><span>Street address</span><input id="sa-1" maxlength="120" autocomplete="address-line1"></label>
        <label class="shop-f"><span>Apartment, suite <small>(optional)</small></span><input id="sa-2" maxlength="80" autocomplete="address-line2"></label>
        <div class="shop-row3"><label class="shop-f"><span>City</span><input id="sa-city" maxlength="60" autocomplete="address-level2"></label>
        <label class="shop-f"><span>State</span><input id="sa-state" maxlength="20" value="TX" autocomplete="address-level1"></label>
        <label class="shop-f"><span>ZIP</span><input id="sa-zip" maxlength="10" inputmode="numeric" autocomplete="postal-code"></label></div>
      </div>
      <div class="shop-f"><span>Photo for the card</span>
        <label class="shop-drop"><input type="file" id="sf-photo" accept="image/*" hidden><span id="sf-drop">📷 <strong>Choose a photo</strong> · JPG or PNG, the bigger the better</span></label>
        <img id="sf-prev" class="shop-prev" alt="" hidden>
        <ul class="shop-tips"><li>Standing, waist up, in the team jersey</li><li>Bow in hand is great, but nothing covering the face</li><li>A plain background works best</li><li>No filters or stickers</li></ul>
      </div>
      <label class="shop-f"><span>Anything you'd like on the card? <small>(optional)</small></span><input id="sf-notes" maxlength="300" placeholder="e.g. nickname, favorite pin"></label>
      <label class="shop-chk"><input type="checkbox" id="sf-ack"> <span>I understand: after I <strong>approve</strong> a version, the card <strong>can't be changed</strong> and goes to print. It's ready <strong>${esc(turnaround())} after approval</strong>.</span></label>
      <div class="shop-total"><span id="sf-sum"></span><strong id="sf-total"></strong></div>
      <p class="form-error" id="sf-err" hidden></p>
      <button class="btn btn-red" type="submit" id="sf-go">Continue to payment →</button>
      <p class="muted-s">You'll pay on Stripe's secure page. The amount is already set there. Your order and photo are saved first.</p>
    </form>
  </div></section>`;
  const form = $("#sf");
  const sets = () => +(form.querySelector('input[name="sets"]:checked') || {}).value || 1;
  const ship = () => (form.querySelector('input[name="del"]:checked') || {}).value === "ship";
  const picks = [];
  const drawStyles = () => {
    if (!st.length) { $("#sf-styles").innerHTML = ""; return; }
    const n = sets();
    $("#sf-styles").innerHTML = Array.from({ length: n }, (_, i) => `<div class="shop-f"><span>Card style${n > 1 ? ` · Set ${i + 1}` : ""}</span><div class="shop-styles">${st.map((s, j) =>
      `<label class="shop-sty"><input type="radio" name="sty${i}" value="${esc(s.name)}"${(picks[i] || st[0].name) === s.name || (!picks[i] && j === 0) ? " checked" : ""}>${s.img ? `<img src="${esc(s.img)}" alt="">` : ""}<span>${esc(s.name)}</span></label>`).join("")}</div></div>`).join("");
  };
  const sync = () => {
    $("#sf-addr").hidden = !ship();
    const n = sets(), t = totalOf(n, ship());
    const chosen = st.length ? Array.from({ length: n }, (_, i) => (form.querySelector(`input[name="sty${i}"]:checked`) || {}).value).filter(Boolean) : [];
    chosen.forEach((v, i) => (picks[i] = v));
    $("#sf-sum").textContent = `${n} set${n > 1 ? "s" : ""}${chosen.length ? " · " + chosen.join(" + ") : ""} · ${ship() ? "shipped" : "pick up at " + PICKUP}`;
    $("#sf-total").textContent = "Total " + money(t);
    $("#sf-go").textContent = `Continue to payment → ${money(t)}`;
  };
  form.addEventListener("change", (e) => { if (e.target.name === "sets") drawStyles(); sync(); });
  drawStyles(); sync();
  $("#sf-photo").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    $("#sf-drop").textContent = "Opening the photo…";
    try {
      const img = await loadImage(f);
      photo = { canvas: toCanvas(img, 1600) };
      $("#sf-prev").src = img.src; $("#sf-prev").hidden = false;
      $("#sf-drop").innerHTML = "✓ Photo added · <strong>choose a different one</strong>";
    } catch { photo = null; $("#sf-drop").textContent = "That photo couldn't be opened. Try a JPG or PNG."; }
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#sf-err"), fail = (t) => { err.textContent = t; err.hidden = false; };
    err.hidden = true;
    const archer = $("#sf-archer").value.trim(), cardName = $("#sf-card").value.trim(), email = $("#sf-email").value.trim().toLowerCase();
    const n = sets(), sh = ship(), total = totalOf(n, sh);
    const sty = st.length ? Array.from({ length: n }, (_, i) => (form.querySelector(`input[name="sty${i}"]:checked`) || {}).value || st[0].name) : [];
    if (!archer || !cardName) return fail("Enter the archer's name and the name for the card.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Enter a parent or guardian email. The card versions are sent there.");
    const addr = sh ? { name: $("#sa-name").value.trim(), line1: $("#sa-1").value.trim(), line2: $("#sa-2").value.trim(), city: $("#sa-city").value.trim(), state: $("#sa-state").value.trim(), zip: $("#sa-zip").value.trim() } : null;
    if (addr && (!addr.name || !addr.line1 || !addr.city || !addr.state || !/^\d{5}(-?\d{4})?$/.test(addr.zip))) return fail("Fill in the shipping address: name, street, city, state and a 5-digit ZIP.");
    if (!photo) return fail("Add a photo for the card.");
    if (!$("#sf-ack").checked) return fail("Tick the box to say you understand the card can't be changed after you approve it.");
    const link = linkFor(n, sh);
    if (!link && !preview) return fail("That option isn't open for orders yet. Please email iamteamspiderx@gmail.com.");
    const go = $("#sf-go");
    go.disabled = true; go.textContent = "Saving your order…";
    try {
      const ref = doc(collection(db, "cardorders"));
      const b = writeBatch(db);
      b.set(ref, { archer, cardName, email, sets: n, styles: sty, delivery: sh ? "ship" : "pickup", total, notes: $("#sf-notes").value.trim(), status: "new", tweaks: 0, createdAt: serverTimestamp() });
      b.set(doc(db, "cardphotos", ref.id), { img: canvasToJpeg(photo.canvas, 850000), createdAt: serverTimestamp() });
      if (addr) b.set(doc(db, "cardaddr", ref.id), { ...addr, createdAt: serverTimestamp() });
      await b.commit();
      try { localStorage.setItem(LS, ref.id); } catch { /* */ }
      if (link) location.href = link + (link.includes("?") ? "&" : "?") + "client_reference_id=" + encodeURIComponent(ref.id) + "&prefilled_email=" + encodeURIComponent(email);
      else { history.replaceState(null, "", "?order=" + ref.id); showOrder(ref.id); }
    } catch {
      go.disabled = false; sync();
      fail("That didn't save. Please try again, or email iamteamspiderx@gmail.com.");
    }
  });
}

(async () => {
  if (!root) return;
  const id = params.get("order") || (params.has("paid") ? (() => { try { return localStorage.getItem(LS); } catch { return ""; } })() : "");
  if (id) return showOrder(id);
  await loadShop();
  const preview = params.get("shop") === "preview";
  if (shop.on || preview) showForm(preview);
})();
