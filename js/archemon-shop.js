// Team SPIDERx — order an Archémon card (archemon.html).
// Settings live in shop/archemon (coaches with money access turn ordering on or off and paste the Stripe link).
// A family fills in the form with a photo; the order (cardorders/{id}) and the photo (cardphotos/{id}, coach-only)
// are saved first, then the family pays on Stripe with the order number attached (client_reference_id).
// A coach designs the card and uploads a proof (cardproofs/{id}); the family approves it, or asks for one change,
// on archemon.html?order={id}. Once approved the order is locked and goes to print.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, doc, getDoc, collection, writeBatch, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { firebaseConfig } from "./firebase-config.js";
import { loadImage, toCanvas, canvasToJpeg } from "./card-maker.js?v=4";

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app); // a signed-in coach can preview the form while ordering is off
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const root = $("#shop-root");
const params = new URLSearchParams(location.search);
const LS = "spx-card-order";
const money = (n) => "$" + (+n || 0).toFixed(2).replace(/\.00$/, "");
const fmtDate = (d) => d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
const toDate = (t) => (t && t.toDate ? t.toDate() : t ? new Date(t) : null);
const LOCKED = ["approved", "printing", "ready", "done"];

let shop = null;
async function loadShop() {
  try { const s = await getDoc(doc(db, "shop", "archemon")); shop = s.exists() ? s.data() : {}; } catch { shop = {}; }
  return shop;
}
const turnaround = () => (shop && shop.turnaround) || "2–3 weeks";

/* ---------- An order: status, proof, approve ---------- */
const STEPS = [
  ["new", "Ordered", "We're checking your payment."],
  ["paid", "Card being designed", "A coach is making your card from your photo."],
  ["proof", "Proof ready", "Check the card below and approve it, or ask for a change."],
  ["approved", "Approved · locked", "Your card can't be changed now. It goes to print."],
  ["printing", "Printing", ""],
  ["ready", "Ready to pick up", "Pick up at practice, Texas Archery, or a team event."],
  ["done", "Picked up", ""]
];
const stepOf = (st) => (st === "change" ? 1 : Math.max(0, STEPS.findIndex((s) => s[0] === st)));

async function showOrder(id) {
  root.innerHTML = `<section class="wrap shop-order"><p class="muted">Loading your order…</p></section>`;
  let o;
  try { const s = await getDoc(doc(db, "cardorders", id)); o = s.exists() ? { id, ...s.data() } : null; } catch { o = null; }
  if (!o) { root.innerHTML = `<section class="wrap shop-order"><div class="shop-box"><h2 class="shop-h">Order not found</h2><p class="muted">Check the link in your email, or ask a coach.</p></div></section>`; return; }
  await loadShop();
  let proof = null;
  if (["proof", "change"].includes(o.status) || LOCKED.includes(o.status)) {
    try { const p = await getDoc(doc(db, "cardproofs", id)); proof = p.exists() ? p.data() : null; } catch { /* none yet */ }
  }
  const at = stepOf(o.status);
  const approved = toDate(o.approvedAt);
  const days = +(shop && shop.days) || 21;
  const readyBy = approved ? new Date(approved.getTime() + days * 864e5) : null;
  const track = STEPS.map(([k, label, sub], i) => {
    const cls = i < at || (i === at && LOCKED.includes(o.status) && k !== "ready") ? "done" : i === at ? "now" : "todo";
    let small = i === at ? sub : "";
    if (k === "new" && o.createdAt) small = `${fmtDate(toDate(o.createdAt))} · ${o.qty || 1} pack${(o.qty || 1) > 1 ? "s" : ""}${i === at ? " · " + sub : ""}`;
    if (k === "paid" && o.status === "change") small = "You asked for a change. A coach is updating your card.";
    if (k === "approved" && approved) small = `${fmtDate(approved)} by ${esc(o.approvedName || "")}`;
    if (k === "printing" && readyBy && i >= at) small = `Ready about ${fmtDate(readyBy)} (${esc(turnaround())} after approval)`;
    return `<li class="${cls}"><div>${i === at && cls === "now" ? `<strong>${label}</strong>` : label}${small ? `<small>${small}</small>` : ""}</div></li>`;
  }).join("");
  const canChange = (o.changes || 0) < 1;
  const proofBox = proof && proof.img ? `<figure class="shop-proof"><img src="${esc(proof.img)}" alt="Proof of ${esc(o.cardName || o.archer)}'s Archémon card"></figure>` : "";
  let act = "";
  if (o.status === "proof") act = `
    <p>Look closely at the <strong>name, spelling and photo</strong>. Once you approve, the card <strong>can't be changed</strong> and goes to print. It's ready about ${esc(turnaround())} later.</p>
    <div class="shop-acts"><button type="button" class="btn btn-red" id="so-approve">Approve for print</button>${canChange ? `<button type="button" class="btn btn-outline" id="so-change">Request a change</button>` : ""}</div>
    ${canChange ? `<p class="muted-s">One change is included.</p>` : `<p class="muted-s">You've used your free change. For more changes, talk to a coach.</p>`}
    <form id="so-approve-f" class="shop-confirm" hidden>
      <h3>Approve for print?</h3>
      <p>This is final. The card <strong>can't be changed</strong> after you approve.</p>
      <label class="shop-chk"><input type="checkbox" id="so-ok" required> Name, spelling and photo are correct</label>
      <label class="shop-f"><span>Your name</span><input id="so-name" maxlength="80" required autocomplete="name"></label>
      <div class="shop-acts"><button class="btn btn-red" type="submit">Yes, approve</button><button type="button" class="btn btn-outline" data-back>Go back</button></div>
    </form>
    <form id="so-change-f" class="shop-confirm" hidden>
      <h3>What should change?</h3>
      <textarea id="so-note" maxlength="400" required placeholder="e.g. Please spell it “Elliana”, or use a different photo"></textarea>
      <div class="shop-acts"><button class="btn btn-red" type="submit">Send to coach</button><button type="button" class="btn btn-outline" data-back>Go back</button></div>
    </form>
    <p class="form-error" id="so-err" hidden></p>`;
  else if (o.status === "change") act = `<p class="shop-note">You asked: “${esc(o.changeNote || "")}”. A coach will email a new proof.</p>`;
  else if (LOCKED.includes(o.status)) act = `<p class="shop-lock">🔒 Approved ${fmtDate(approved)}. Locked and ${o.status === "approved" ? "going to print" : o.status === "printing" ? "printing" : o.status === "ready" ? "printed: ready to pick up" : "picked up"}.${readyBy && ["approved", "printing"].includes(o.status) ? ` Ready about ${fmtDate(readyBy)}.` : ""}</p>`;
  root.innerHTML = `<section class="wrap shop-order"><div class="shop-box">
    <p class="eyebrow">Archémon card order</p>
    <h2 class="shop-h">${esc(o.cardName || o.archer)}</h2>
    <div class="shop-grid"><ol class="shop-track">${track}</ol><div class="shop-side">${proofBox}${act}</div></div>
    <p class="muted-s">Order ${esc(id)} · questions? Email <a href="mailto:iamteamspiderx@gmail.com">iamteamspiderx@gmail.com</a></p>
  </div></section>`;
  const err = (t) => { const e = $("#so-err"); if (e) { e.textContent = t; e.hidden = false; } };
  const show = (f) => { ["#so-approve-f", "#so-change-f"].forEach((s) => { const el = $(s); if (el) el.hidden = s !== f; }); };
  $("#so-approve")?.addEventListener("click", () => show("#so-approve-f"));
  $("#so-change")?.addEventListener("click", () => show("#so-change-f"));
  root.querySelectorAll("[data-back]").forEach((b) => b.addEventListener("click", () => show("")));
  $("#so-approve-f")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try { await updateDoc(doc(db, "cardorders", id), { status: "approved", approvedAt: serverTimestamp(), approvedName: $("#so-name").value.trim().slice(0, 80) }); showOrder(id); }
    catch { err("That didn't save. Reload the page and try again."); }
  });
  $("#so-change-f")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try { await updateDoc(doc(db, "cardorders", id), { status: "change", changeNote: $("#so-note").value.trim().slice(0, 400), changeAt: serverTimestamp(), changes: (o.changes || 0) + 1 }); showOrder(id); }
    catch { err("That didn't save. Reload the page and try again."); }
  });
}

/* ---------- The order form ---------- */
let photo = null;
function showForm(preview) {
  const price = +shop.price || 0, maxQ = Math.min(+shop.maxQty || 5, 10);
  const test = /\/test_/.test(shop.link || "");
  root.innerHTML = `<section class="wrap shop-order" id="order"><div class="shop-box">
    ${preview ? `<p class="shop-banner">Coach preview: ordering is ${shop.on ? "on" : "<strong>off</strong>"} for families.${test ? " Stripe is in <strong>test</strong> mode: use card 4242 4242 4242 4242." : ""}</p>` : test ? `<p class="shop-banner">Test mode: no real payments.</p>` : ""}
    <p class="eyebrow">Get your own</p>
    <h2 class="shop-h">Order your Archémon card</h2>
    <p class="muted">Send a photo and we'll design your card. You'll get a proof by email to approve before it's printed.${price ? ` <strong class="shop-price">${money(price)} per pack${shop.packText ? ` (${esc(shop.packText)})` : ""}</strong>` : ""}</p>
    <form id="sf" class="shop-form" novalidate>
      <div class="shop-row">
        <label class="shop-f"><span>Archer's name</span><input id="sf-archer" maxlength="80" required autocomplete="off"></label>
        <label class="shop-f"><span>Name on the card</span><input id="sf-card" maxlength="40" required placeholder="e.g. Ellie B."></label>
      </div>
      <div class="shop-row">
        <label class="shop-f"><span>Parent or guardian email <small>(the proof goes here)</small></span><input id="sf-email" type="email" maxlength="120" required autocomplete="email"></label>
        <label class="shop-f"><span>How many packs</span><select id="sf-qty">${Array.from({ length: maxQ }, (_, i) => `<option value="${i + 1}">${i + 1}${price ? ` · ${money(price * (i + 1))}` : ""}</option>`).join("")}</select></label>
      </div>
      <div class="shop-f"><span>Photo for the card</span>
        <label class="shop-drop"><input type="file" id="sf-photo" accept="image/*" hidden><span id="sf-drop">📷 <strong>Choose a photo</strong> · JPG or PNG, the bigger the better</span></label>
        <img id="sf-prev" class="shop-prev" alt="" hidden>
        <ul class="shop-tips"><li>Standing, waist up, in the team jersey</li><li>Bow in hand is great, but nothing covering the face</li><li>A plain background works best</li><li>No filters or stickers</li></ul>
      </div>
      <label class="shop-f"><span>Anything you'd like on the card? <small>(optional)</small></span><input id="sf-notes" maxlength="300" placeholder="e.g. nickname, favorite pin"></label>
      <label class="shop-chk"><input type="checkbox" id="sf-ack"> <span>I understand: after I <strong>approve the proof</strong>, the card <strong>can't be changed</strong> and goes to print. Cards are ready <strong>${esc(turnaround())} after approval</strong>.</span></label>
      <p class="form-error" id="sf-err" hidden></p>
      <button class="btn btn-red" type="submit" id="sf-go">Continue to payment →</button>
      <p class="muted-s">You'll pay on Stripe's secure page. On that page, pick the same number of packs. Your order and photo are saved first.</p>
    </form>
  </div></section>`;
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
  $("#sf").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#sf-err"), fail = (t) => { err.textContent = t; err.hidden = false; };
    err.hidden = true;
    const archer = $("#sf-archer").value.trim(), cardName = $("#sf-card").value.trim(), email = $("#sf-email").value.trim().toLowerCase();
    if (!archer || !cardName) return fail("Enter the archer's name and the name for the card.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Enter a parent or guardian email. The proof is sent there.");
    if (!photo) return fail("Add a photo for the card.");
    if (!$("#sf-ack").checked) return fail("Tick the box to say you understand the card can't be changed after you approve it.");
    if (!shop.link && !preview) return fail("Ordering isn't open yet. Please try again later.");
    const go = $("#sf-go");
    go.disabled = true; go.textContent = "Saving your order…";
    try {
      const ref = doc(collection(db, "cardorders"));
      const b = writeBatch(db);
      b.set(ref, { archer, cardName, email, qty: +$("#sf-qty").value, notes: $("#sf-notes").value.trim(), status: "new", changes: 0, createdAt: serverTimestamp() });
      b.set(doc(db, "cardphotos", ref.id), { img: canvasToJpeg(photo.canvas, 850000), createdAt: serverTimestamp() });
      await b.commit();
      try { localStorage.setItem(LS, ref.id); } catch { /* */ }
      if (shop.link) location.href = shop.link + (shop.link.includes("?") ? "&" : "?") + "client_reference_id=" + encodeURIComponent(ref.id) + "&prefilled_email=" + encodeURIComponent(email);
      else { history.replaceState(null, "", "?order=" + ref.id); showOrder(ref.id); }
    } catch {
      go.disabled = false; go.textContent = "Continue to payment →";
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
