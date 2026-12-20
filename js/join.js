// Team SPIDERx — online sign-up.
// Three paths, all ending up on the Coaches page's Sign-ups tab:
//  • New family: details → payment steps for OrgMyRange → coach confirms the payment.
//  • Current family, renewing: "Find my archer" matches them, then the same as a new family.
//  • Current family, already paying: "Find my archer", then plan + details → a coach verifies in OrgMyRange.
// "Find my archer" never reads the roster (it's coach-only). Coaches publish scrambled fingerprints
// (SHA-256 of parent email/phone + archer name) to site/memberKeys, and we compare against those.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, collection, addDoc, doc, getDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const db = getFirestore(initializeApp(firebaseConfig));
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const ORGMYRANGE = "https://orgmyrange.com/texas_archery/cgi-bin/reservation_login.cgi";
const PRICES = { monthly: [30, 50, 65], yearly: [300, 500, 650] };
const MAX = 3;
const BOWS = ["Compound", "Recurve", "Barebow", "Fixed Pins / Bowhunter", "Not sure yet"];
const thisYear = new Date().getFullYear();

// Must match the Coaches page (coaches.js memberKey).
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
const memberKey = (contact, first, last) => sha256(`spiderx-v1|${contact}|${nameKey(first, last)}`);

function membershipName(plan, count) {
  const n = Math.min(Math.max(count, 1), 3);
  return plan === "yearly" ? `New Yearly Team SPIDERx (${n} Archer)` : `New Team SPIDERx (${n} Archer)`;
}
const joinNames = (names) => names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1] : names[0];

/* ---------------- State ---------------- */
let mode = "new";          // "new" | "renew" | "existing"
let found = [];            // [{first, last, key}] archers matched by Find my archer
let foundContact = "";     // the email/phone they used to find them
let keysCache = null;

/* ---------------- Step 0: find my archer ---------------- */
async function memberKeys() {
  if (keysCache) return keysCache;
  try {
    const snap = await getDoc(doc(db, "site", "memberKeys"));
    keysCache = new Set((snap.exists() && snap.data().keys) || []);
  } catch { keysCache = new Set(); }
  return keysCache;
}
const findForm = $("#find-form");
const findErr = $("#find-error");
const result = $("#find-result");

findForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  findErr.hidden = true;
  const f = findForm.elements;
  const first = f.first.value.trim(), last = f.last.value.trim();
  const contact = contactKey(f.contact.value);
  const showErr = (m, el) => { findErr.textContent = m; findErr.hidden = false; el.focus(); };
  if (!first) return showErr("Please enter your archer's first name.", f.first);
  if (!last) return showErr("Please enter your archer's last name.", f.last);
  if (!contact) return showErr("Please enter your email or a 10-digit phone number.", f.contact);
  const btn = $("#find-submit");
  btn.disabled = true;
  const key = await memberKey(contact, first, last);
  const keys = await memberKeys();
  btn.disabled = false;
  if (keys.has(key)) {
    if (!found.some((a) => a.key === key)) found.push({ first, last, key });
    foundContact = f.contact.value.trim();
    showFound();
  } else {
    showNotFound(first, last, f.contact.value.trim());
  }
});

function showFound() {
  findForm.hidden = true;
  const list = found.map((a) => `<li><span class="found-tick" aria-hidden="true">✓</span> We found <strong>${esc(a.first)} ${esc(a.last)}</strong> on Team SPIDERx.</li>`).join("");
  result.innerHTML = `<div class="join-panel join-found">
      <ul class="found-list">${list}</ul>
      ${found.length < MAX ? `<p class="muted-s">Brother or sister on the same membership? <button type="button" class="link-btn" id="find-another">+ Find another archer</button></p>` : ""}
      <fieldset class="join-choice"><legend>What would you like to do?</legend>
        <label class="join-plan"><input type="radio" name="path" value="renew"><span><strong>Start or renew my membership</strong><span class="muted-s">Shows the payment steps for OrgMyRange</span></span></label>
        <label class="join-plan"><input type="radio" name="path" value="existing"><span><strong>I think I'm already paying</strong><span class="muted-s">A coach will check it in OrgMyRange</span></span></label>
      </fieldset>
      <p id="path-error" class="join-error" role="alert" hidden></p>
      <button type="button" class="btn btn-red btn-lg" id="path-continue">Continue →</button>
    </div>`;
  $("#find-another") && $("#find-another").addEventListener("click", () => {
    findForm.hidden = false;
    findForm.elements.first.value = "";
    findForm.elements.last.value = "";
    findForm.elements.first.focus();
  });
  $("#path-continue").addEventListener("click", () => {
    const pick = (document.querySelector('input[name="path"]:checked') || {}).value;
    if (!pick) { $("#path-error").textContent = "Please choose one."; $("#path-error").hidden = false; return; }
    startForm(pick);
  });
  result.querySelector(".found-list").focus?.();
}
function showNotFound(first, last, contact) {
  result.innerHTML = `<div class="join-panel">
      <p class="join-big">We couldn't find that archer.</p>
      <p>No problem. Check the spelling, or try the other email or phone you might have given us. Otherwise, sign up as a new family and a coach will sort it out.</p>
      <div class="join-row"><button type="button" class="btn btn-outline" id="nf-retry">Try again</button><button type="button" class="btn btn-red" id="nf-new">Sign up as new →</button></div>
    </div>`;
  $("#nf-retry").addEventListener("click", () => { result.innerHTML = ""; findForm.elements.first.focus(); });
  $("#nf-new").addEventListener("click", () => startForm("new", { first, last, contact }));
}
$("#find-skip").addEventListener("click", () => startForm("new"));
// "Can't sign in?" opens the old Find my archer form (for families without a login yet).
$("#find-toggle") && $("#find-toggle").addEventListener("click", (e) => {
  const open = findForm.hidden;
  findForm.hidden = !open;
  e.currentTarget.setAttribute("aria-expanded", String(open));
  if (open) findForm.elements.first.focus();
});

/* ---------------- Step 1: details ---------------- */
const list = $("#join-archers");
function archerFields(i, a = {}) {
  const locked = mode === "existing";
  return `<fieldset class="join-archer" data-i="${i}" ${a.key ? `data-key="${esc(a.key)}"` : ""}>
    <legend>Archer ${i + 1}</legend>
    <div class="join-grid join-grid-archer${locked ? " join-grid-locked" : ""}">
      <label class="jfield"><span>First name</span><input name="first" autocomplete="off" required maxlength="60" value="${esc(a.first)}" ${a.key ? "readonly" : ""}></label>
      <label class="jfield"><span>Last name</span><input name="last" autocomplete="off" required maxlength="60" value="${esc(a.last)}" ${a.key ? "readonly" : ""}></label>
      ${locked ? "" : `<label class="jfield"><span>Birth year</span><input name="birthYear" inputmode="numeric" required pattern="\\d{4}" maxlength="4" placeholder="e.g. 2013"></label>
      <label class="jfield"><span>Bow style</span><select name="bow" required><option value="">Choose…</option>${BOWS.map((b) => `<option>${b}</option>`).join("")}</select></label>`}
    </div>
    ${i && !a.key ? `<button type="button" class="link-btn danger join-remove" data-remove="${i}">Remove archer ${i + 1}</button>` : ""}
  </fieldset>`;
}
const archerCount = () => list.querySelectorAll(".join-archer").length;
function renumber() {
  list.querySelectorAll(".join-archer").forEach((fs, i) => {
    fs.dataset.i = i;
    fs.querySelector("legend").textContent = `Archer ${i + 1}`;
    const rm = fs.querySelector(".join-remove");
    if (rm) { rm.dataset.remove = i; rm.textContent = `Remove archer ${i + 1}`; }
  });
  $("#join-add").hidden = mode === "existing" || archerCount() >= MAX;
  updatePlan();
}
function addArcher() {
  if (archerCount() >= MAX) return;
  list.insertAdjacentHTML("beforeend", archerFields(archerCount()));
  renumber();
  list.lastElementChild.querySelector("input").focus();
}
list.addEventListener("click", (e) => {
  const rm = e.target.closest("[data-remove]");
  if (!rm) return;
  rm.closest(".join-archer").remove();
  renumber();
  $("#join-add").focus();
});
$("#join-add").addEventListener("click", addArcher);

const currentPlan = () => (document.querySelector('input[name="plan"]:checked') || {}).value || "monthly";
function updatePlan() {
  const n = Math.max(1, Math.min(archerCount(), 3));
  $("#price-monthly").textContent = `$${PRICES.monthly[n - 1]} a month`;
  $("#price-yearly").textContent = `$${PRICES.yearly[n - 1]} paid once for the year`;
  $("#join-membership").textContent = membershipName(currentPlan(), n);
}
document.querySelectorAll('input[name="plan"]').forEach((r) => r.addEventListener("change", updatePlan));

function startForm(path, prefill = {}) {
  mode = path;
  $("#join-find").hidden = true;
  $("#join-step1").hidden = false;
  const existing = mode === "existing";
  const names = found.map((a) => a.first);
  $("#form-title").textContent = existing ? `Confirm ${joinNames(names)}'s membership` : mode === "renew" ? "Renew your membership" : "Sign up for Team SPIDERx";
  $("#form-lede").textContent = existing
    ? "Tell us how you pay and check your details. A coach will confirm it in OrgMyRange and send the team WhatsApp invite."
    : mode === "renew"
      ? "Check your archers' details, then pay for the membership in OrgMyRange. We'll walk you through the payment on the next screen."
      : "Two steps: tell us about your archer here, then pay for the membership in OrgMyRange. We'll walk you through the payment on the next screen.";
  $("#jh-plan").textContent = existing ? "How are you paying?" : "Membership";
  $("#plan-existing-note").hidden = !existing;
  // New sign-ups are monthly only (2026–2027 packet). Families already paying yearly can still say so.
  $("#plan-yearly-opt").hidden = !existing;
  if (!existing) form.elements.plan.value = "monthly";
  $("#pick-label").textContent = existing ? "A coach will look for" : "In OrgMyRange you'll choose";
  $("#account-field").hidden = !existing;
  $("#pay-section").hidden = mode !== "new";
  $("#who-section").hidden = mode !== "new";
  if (mode === "new") form.elements.who.value = "youth";
  syncWho();
  if (mode === "new") { form.elements.pay.value = "online"; }
  syncPay();
  list.innerHTML = (found.length && mode !== "new" ? found : [{ first: prefill.first, last: prefill.last }]).map((a, i) => archerFields(i, a)).join("");
  renumber();
  const f = form.elements;
  const contact = prefill.contact || foundContact;
  if (contact) (contact.includes("@") ? f.email : f.phone).value = contact;
  window.scrollTo({ top: 0 });
  $("#form-title").focus?.();
}

/* ---------------- New sign-ups: youth or adult archer? ---------------- */
const isAdultJoin = () => mode === "new" && ((document.querySelector('input[name="who"]:checked') || {}).value === "adult");
function syncWho() {
  const adult = isAdultJoin();
  $("#archers-section").hidden = adult;
  $("#adult-section").hidden = !adult;
  $("#jh-parent").textContent = adult ? "Your details" : "Parent or guardian";
  if (adult) form.elements.plan.value = "monthly";
  updatePlan();
}
document.querySelectorAll('input[name="who"]').forEach((r) => r.addEventListener("change", syncWho));

/* ---------------- New sign-ups: how will you pay? ---------------- */
const payChoice = () => mode === "new" ? ((document.querySelector('input[name="pay"]:checked') || {}).value || "online") : "";
function syncPay() {
  const pay = payChoice();
  $("#payhow-field").hidden = pay !== "already";
  $("#pick-label").textContent = mode === "existing" || pay === "already" ? "A coach will look for" : pay === "unsure" ? "Your membership" : "In OrgMyRange you'll choose";
  $("#join-submit").textContent = mode === "existing" || pay === "already" || pay === "unsure" ? "Send to a coach →" : "Continue to payment →";
}
document.querySelectorAll('input[name="pay"]').forEach((r) => r.addEventListener("change", syncPay));

/* ---------------- Submit ---------------- */
// Coaches can replace the registration packet (Coaches → Sign-ups); site/packet points to the current PDF.
getDoc(doc(db, "site", "packet")).then((snap) => {
  const url = snap.exists() && snap.data().url;
  if (url) document.querySelectorAll("[data-packet]").forEach((l) => { l.href = url; });
}).catch(() => {});
// The team's locations come from Coaches Corner, so the list stays current when coaches add one.
getDoc(doc(db, "site", "corner")).then((snap) => {
  const sel = $("#join-loc"); if (!sel || !snap.exists()) return;
  const locs = (JSON.parse(snap.data().data || "{}").locations || []).map((l) => String(l.name || "").trim()).filter(Boolean);
  if (!locs.length) return;
  const esc2 = (v) => String(v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  sel.innerHTML = `<option value="">Choose a location…</option>${locs.map((n) => `<option>${esc2(n)}</option>`).join("")}<option value="">Not sure yet</option>`;
}).catch(() => {});
const form = $("#join-form");
const err = $("#join-error");
function fail(msg, el) { err.textContent = msg; err.hidden = false; if (el) el.focus(); }
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  err.hidden = true;
  if ($("#join-website").value) return; // spam trap: real people never see this field
  const archers = [];
  const adult = isAdultJoin();
  for (const fs of adult ? [] : list.querySelectorAll(".join-archer")) {
    const get = (n) => fs.querySelector(`[name="${n}"]`);
    const first = get("first").value.trim(), last = get("last").value.trim();
    if (!first) return fail("Please enter each archer's first name.", get("first"));
    if (!last) return fail("Please enter each archer's last name.", get("last"));
    const a = { first, last };
    if (fs.dataset.key) a.key = fs.dataset.key;
    if (mode !== "existing") {
      const yr = Number(get("birthYear").value.trim());
      if (!Number.isInteger(yr) || yr < 1990 || yr > thisYear) return fail("Please enter each archer's birth year, like 2013.", get("birthYear"));
      if (!get("bow").value) return fail("Please choose a bow style for each archer (or \"Not sure yet\").", get("bow"));
      a.birthYear = yr;
      a.bow = get("bow").value;
    }
    archers.push(a);
  }
  const f = form.elements;
  const parentFirst = f.parentFirst.value.trim(), parentLast = f.parentLast.value.trim();
  const email = f.email.value.trim(), phone = f.phone.value.trim();
  if (!parentFirst || !parentLast) return fail("Please enter the parent or guardian's name.", parentFirst ? f.parentLast : f.parentFirst);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Please enter a valid email address.", f.email);
  if (phone.replace(/\D/g, "").length < 10) return fail("Please enter a mobile phone number.", f.phone);
  let adultData = null;
  if (adult) {
    const bd = f.adultBday.value, y = Number(bd.slice(0, 4));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(bd) || y > thisYear - 18 || y < thisYear - 100) return fail("Please pick your birthday. Adult archers are 18 or older.", f.adultBday);
    if (!f.adultG.value) return fail("Please choose men or women.", f.adultG);
    if (!f.adultBow.value) return fail("Please choose your bow style.", f.adultBow);
    archers.push({ first: parentFirst, last: parentLast, bow: f.adultBow.value });
    adultData = { adult: true, birthDate: bd, gender: f.adultG.value };
  }
  if (!f.waiver.checked) return fail("Please read and agree to the registration packet to continue.", f.waiver);

  const plan = currentPlan();
  const membership = membershipName(plan, archers.length);
  const data = {
    kind: mode, archers, parentFirst, parentLast, email, phone, plan, membership,
    waiver: true, photoOk: f.photoOk.checked, textOk: f.textOk.checked,
    status: mode === "existing" ? "verify" : "pending", source: "website", createdAt: serverTimestamp()
  };
  if (mode === "existing" && f.accountName.value.trim()) data.accountName = f.accountName.value.trim().slice(0, 80);
  if (f.teamLoc && f.teamLoc.value) data.teamLoc = f.teamLoc.value.slice(0, 60);
  if (adultData) Object.assign(data, adultData);
  const pay = payChoice();
  if (pay) data.pay = pay;
  if (pay === "already") data.payHow = f.payHow.value === "shop" ? "shop" : "phone";
  const btn = $("#join-submit");
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Saving…";
  try {
    await addDoc(collection(db, "signups"), data);
  } catch (ex) {
    btn.disabled = false;
    btn.textContent = label;
    return fail("Sorry, we couldn't save this. Please try again, or email IamTeamSPIDERx@gmail.com.", btn);
  }
  if (mode === "existing" || pay === "already" || pay === "unsure") showThanks({ parentFirst, archers, pay, payHow: data.payHow });
  else showPay({ parentFirst, archers, membership, plan });
});

function setSteps(i) {
  document.querySelectorAll(".join-steps li").forEach((li, n) => { li.classList.toggle("is-current", n === i); li.classList.toggle("is-done", n < i); });
}
function showThanks({ parentFirst, archers, pay = "", payHow = "" }) {
  $("#join-step1").hidden = true;
  $("#join-thanks").hidden = false;
  setSteps(2);
  $("#thanks-title").textContent = `Thanks, ${parentFirst}. You're all set for now`;
  const names = joinNames(archers.map((a) => a.first));
  $("#thanks-lede").textContent = pay === "already"
    ? `We told the coaches you already pay ${payHow === "shop" ? "at the shop" : "by phone"}. Once a coach confirms ${names}'s membership, you can sign in to My Archers with the email you just used.`
    : pay === "unsure"
      ? `A coach will call or text you about payment for ${names}. Once that's sorted, you can sign in to My Archers with the email you just used.`
      : `A coach will confirm ${names}'s membership in OrgMyRange and email you our team WhatsApp invite. If we can't find a payment, we'll reach out with how to start one.`;
  $("#thanks-steps").hidden = !pay;
  $("#thanks-ma").hidden = !pay;
  window.scrollTo({ top: 0 });
  $("#thanks-title").focus();
}
function showPay({ parentFirst, archers, membership, plan }) {
  const price = PRICES[plan][Math.min(archers.length, 3) - 1];
  $("#join-step1").hidden = true;
  $("#join-step2").hidden = false;
  $("#pay-title").textContent = `Thanks, ${parentFirst}. Now pay for the membership`;
  $("#pay-lede").textContent = `We've got ${joinNames(archers.map((a) => a.first))}'s details. Payment happens in OrgMyRange.`;
  $("#pay-membership").textContent = membership;
  $("#pay-price").textContent = plan === "yearly" ? `$${price} for the year` : `$${price} a month, 12-month commitment`;
  $("#pay-step4").innerHTML = `Pick <strong>${esc(membership)}</strong> and finish checkout.`;
  setSteps(1);
  window.scrollTo({ top: 0 });
  $("#pay-title").focus();
}
$("#pay-print").addEventListener("click", () => window.print());
$("#pay-open").href = ORGMYRANGE;
