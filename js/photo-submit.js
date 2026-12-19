// Team SPIDERx — parents send an archer photo (photo.html).
// The archer is found the same way as Report a pin (scrambled keys of parent email/phone + name, site/memberKeys),
// so the roster itself is never read here. The photo is shrunk in the browser and saved to the coach-only
// "photosubs" collection. A coach approves it, and the site turns it into a Team SPIDERx card.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, collection, addDoc, doc, getDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import { loadImage, toCanvas, cutout, canvasToJpeg } from "./card-maker.js?v=4";
import { pcardHTML } from "./pcard.js?v=10";

const db = getFirestore(initializeApp(firebaseConfig));
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nameKey = (first, last) => String(`${first ?? ""}${last ?? ""}`).toLowerCase().normalize("NFD").replace(/[^a-z]/g, "");
function contactKey(v) {
  v = String(v || "").trim().toLowerCase();
  if (v.includes("@")) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : "";
  const d = v.replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : "";
}
async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

let found = null, photo = null; // photo: { canvas, w, h }

/* Examples at the top: Ellie's and Cole's photos shown as finished player cards. */
(async () => {
  try {
    const snap = await getDoc(doc(db, "site", "cutouts"));
    const map = snap.exists() && snap.data().data ? JSON.parse(snap.data().data) : {};
    document.querySelectorAll("[data-ex-src]").forEach((fig) => {
      const cut = map[fig.dataset.exSrc];
      if (!cut) return;
      fig.querySelector("img").outerHTML = pcardHTML({ tag: "div", name: fig.dataset.exName, sub: fig.dataset.exSub, badge: "Platinum", cut });
    });
  } catch { /* keep the plain photos */ }
})();

/* Step 1: find the archer */
$("#ph-find").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target.elements, err = $("#ph-find-error");
  err.hidden = true;
  const first = f.first.value.trim(), last = f.last.value.trim(), contact = contactKey(f.contact.value);
  const show = (m, el) => { err.textContent = m; err.hidden = false; el.focus(); };
  if (!contact) return show("Please enter your email or a 10-digit phone number.", f.contact);
  if (!first) return show("Please enter your archer's first name.", f.first);
  if (!last) return show("Please enter your archer's last name.", f.last);
  $("#ph-find-go").disabled = true;
  const key = await sha256(`spiderx-v1|${contact}|${nameKey(first, last)}`);
  let keys = [];
  try { const s = await getDoc(doc(db, "site", "memberKeys")); keys = (s.exists() && s.data().keys) || []; } catch { /* offline */ }
  $("#ph-find-go").disabled = false;
  if (!keys.includes(key)) return show(`We couldn't find ${first} ${last} with that email or phone. Check the spelling, try the other parent's email or phone, or ask a coach.`, f.first);
  found = { first, last, key, contact: f.contact.value.trim() };
  e.target.hidden = true;
  $("#ph-found").innerHTML = `✓ <strong>${esc(first)} ${esc(last)}</strong> <button type="button" class="link-btn" id="ph-change">Change</button>`;
  $("#ph-found").hidden = false;
  $("#ph-step2").hidden = false;
  $("#ph-change").addEventListener("click", () => location.reload());
});

/* Step 2: the photo */
function check(ok, text) { return `<li class="${ok === true ? "ph-ok" : ok === "warn" ? "ph-warn" : "ph-bad"}">${ok === true ? "✓" : ok === "warn" ? "⚠" : "✗"} ${esc(text)}</li>`; }
$("#ph-file").addEventListener("change", async (e) => {
  const file = e.target.files[0], err = $("#ph-send-error");
  err.hidden = true;
  if (!file) return;
  $("#ph-drop-text").textContent = "Opening the photo…";
  let img;
  try { img = await loadImage(file); } catch (ex) { $("#ph-drop-text").textContent = "That photo couldn't be opened. Try a JPG or PNG."; return; }
  const w = img.naturalWidth, h = img.naturalHeight;
  photo = { canvas: toCanvas(img, 1600), w, h };
  $("#ph-frame-img").src = img.src;
  $("#ph-frame").hidden = false;
  $("#ph-drop-text").textContent = "Choose a different photo";
  const checks = [
    h > w ? check(true, "Tall photo (phone held upright)") : check("warn", "This photo is wide. A tall photo (phone held upright) works best."),
    h >= 1200 ? check(true, `Big enough (${w} × ${h})`) : h >= 800 ? check("warn", `A little small (${w} × ${h}). It may look blurry.`) : check(false, `Too small (${w} × ${h}). Please send the original photo, at least 1200 pixels tall.`)
  ];
  $("#ph-checks").innerHTML = checks.join("");
  photo.tooSmall = h < 800;
  $("#ph-step3").hidden = false;
  // Card preview
  $("#ph-card").innerHTML = `<p class="muted-s">Making a preview of the card…</p>`;
  try {
    const r = await cutout(photo.canvas);
    $("#ph-card").innerHTML = pcardHTML({ tag: "div", name: `${found.first} ${found.last}`, cut: r ? r.canvas.toDataURL("image/png") : "", full: r ? "" : photo.canvas.toDataURL("image/jpeg", 0.85) });
    if (!r) $("#ph-checks").insertAdjacentHTML("beforeend", check("warn", "We couldn't find your archer in this photo. A waist-up photo with a plain background works best."));
    else if (r.warnings.length) $("#ph-checks").insertAdjacentHTML("beforeend", r.warnings.map((t) => check("warn", t)).join(""));
  } catch {
    $("#ph-card").innerHTML = `<p class="muted-s">The preview couldn't be made on this device. Your coach will make the card.</p>`;
  }
  syncSend();
});
function syncSend() {
  const ticks = [...document.querySelectorAll("#ph-ticks input")];
  $("#ph-send").disabled = !(found && photo && !photo.tooSmall && ticks.every((t) => t.checked));
}
$("#ph-ticks").addEventListener("change", syncSend);

/* Step 3: send */
$("#ph-send").addEventListener("click", async () => {
  const err = $("#ph-send-error");
  err.hidden = true;
  if ($("#ph-send").disabled) return;
  $("#ph-send").disabled = true;
  $("#ph-send").textContent = "Sending…";
  try {
    const img = canvasToJpeg(photo.canvas, 850000);
    await addDoc(collection(db, "photosubs"), {
      key: found.key, first: found.first, last: found.last, contact: found.contact,
      img, w: photo.w, h: photo.h, status: "pending", source: "website", createdAt: serverTimestamp()
    });
  } catch (ex) {
    $("#ph-send").textContent = "Send to coach →";
    syncSend();
    err.textContent = "That didn't go through. Please try again, or email iamteamspiderx@gmail.com.";
    err.hidden = false;
    return;
  }
  $("#ph-form").hidden = true;
  $("#ph-done").hidden = false;
  $("#ph-done").scrollIntoView({ behavior: "smooth", block: "center" });
});

// Coming from My Archers: fill in the archer and parent email, and find the archer straight away.
try {
  const pre = JSON.parse(sessionStorage.getItem("spx-prefill") || "null");
  if (pre && pre.first) {
    sessionStorage.removeItem("spx-prefill");
    const f = $("#ph-find").elements;
    f.first.value = pre.first; f.last.value = pre.last || ""; f.contact.value = pre.contact || "";
    $("#ph-find").requestSubmit();
  }
} catch { /* storage blocked */ }
