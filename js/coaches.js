// Team SPIDERx — Coaches area (Firebase Auth + Firestore + Storage)
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendEmailVerification, sendPasswordResetEmail, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp, orderBy, query, arrayUnion, arrayRemove, where, deleteField
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getStorage, ref as sref, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js";
import { firebaseConfig, HEAD_ADMIN_UID } from "./firebase-config.js";
import { pcardHTML } from "./pcard.js?v=16";
import { titleIndex, titleKey, applyTitleTweaks, bestIndex, bestLines, bowTag } from "./titles.js?v=6";
import { stateCode, stateOptions } from "./states.js?v=1";
import { PINS, CHART_KEYS, mergeChart, fmtReq, parseReq, highestPin, needText, jerseyFor, badgeFor, columnFor, distancesFor, INDOOR_DISTANCES, indoorDistLabel, isTenYards, TEN_YARD_MAX, SIXTY_ROUND, SIXTY_MAX, sixtyBow } from "./pins-core.js?v=6";
import { fourhPdfFromLink, parseFourhPdf, fourhRank, fourhCat } from "./fourh.js?v=3";
import { BE_API, eosGet, computeResults, publicRows, nameKey, tfaaSeasons, tfaaSeason, parseAsaLink, asaMenus, parseIanseoLink, computeIanseo, tfaaBestOnly } from "./results-core.js?v=11";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = (v) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const slug = (v) => norm(v).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const isAdmin = () => auth.currentUser && auth.currentUser.uid === HEAD_ADMIN_UID;
/* ---------- Money access ----------
   Dollar amounts (team fee, range fee, fee-waived reason) live in money/{rosterId}, readable only by the head admin
   and coaches with "Can see money" switched on (coaches/{email}.money), plus the archer's own family on My Archers.
   Other coaches see paid / not paid, plans and dates, but no amounts or totals. */
let canMoney = false;
let canAll = false;
let canSend = false; // "Can send alerts": the Send an alert tab (coaches/{email}.alerts) // "Can see all results": the All results tab and the saved full field (coaches/{email}.allres)
const MONEY_KEYS = ["teamFee", "rangeFee", "waiveReason"];
// Merge the money docs into the roster (money people), or make sure no amounts are on screen (everyone else).
async function mergeMoney() {
  if (!canMoney) { for (const a of roster) for (const k of MONEY_KEYS) delete a[k]; return; }
  try {
    const snap = await getDocs(collection(db, "money"));
    const m = new Map(snap.docs.map((d) => [d.id, d.data()]));
    for (const a of roster) { const x = m.get(a.id); if (x) for (const k of MONEY_KEYS) if (x[k] !== undefined) a[k] = x[k]; }
  } catch { /* no access */ }
}
// Write roster fields; any amounts go to money/{id} instead (money people only), and never onto the roster.
function putRoster(batch, id, fields, merge = true) {
  const m = {};
  for (const k of MONEY_KEYS) if (k in fields) { m[k] = fields[k]; delete fields[k]; }
  if (canMoney && merge) for (const k of MONEY_KEYS) fields[k] = deleteField();
  batch.set(doc(db, "roster", id), fields, merge ? { merge: true } : {});
  if (canMoney && Object.keys(m).length) batch.set(doc(db, "money", id), { ...m, updatedAt: serverTimestamp(), updatedBy: auth.currentUser.email }, { merge: true });
}

function flash(msg, kind = "ok") {
  const el = $("#flash");
  el.textContent = msg;
  el.className = "flash flash-" + kind;
  el.hidden = false;
  clearTimeout(flash.t);
  flash.t = setTimeout(() => (el.hidden = true), 6000);
}

/* ---------------- Auth ---------------- */
function showView(name) {
  $$(".view").forEach((v) => (v.hidden = v.id !== name));
}

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("#login-email").value.trim();
  const pw = $("#login-password").value;
  try {
    if ($("#login-form").dataset.mode === "signup") {
      const name = $("#login-name").value.trim();
      if (!name) { $("#login-name").focus(); return flash("Add your name so the head admin knows who's asking.", "err"); }
      const phone = waNorm($("#login-phone").value);
      if (!phone) { $("#login-phone").focus(); return flash("Add your cell number, like (281) 555-0123. It's the number we use for the team WhatsApp.", "err"); }
      pendingName = name; pendingPhone = phone;
      const cred = await createUserWithEmailAndPassword(auth, email, pw);
      await requestCoach(cred.user, name, phone);
      setMode("signin");
    } else {
      await signInWithEmailAndPassword(auth, email, pw);
    }
  } catch (err) {
    flash(friendlyAuthError(err), "err");
  }
});

function setMode(mode) {
  const f = $("#login-form");
  f.dataset.mode = mode;
  $("#login-title").textContent = mode === "signup" ? "Create your coach account" : "Coach sign in";
  $("#login-submit").textContent = mode === "signup" ? "Request coach access" : "Sign in";
  $("#login-name-wrap").hidden = mode !== "signup";
  $("#login-name").required = mode === "signup";
  $("#login-phone-wrap").hidden = mode !== "signup";
  $("#login-phone").required = mode === "signup";
  $("#login-note").textContent = mode === "signup" ? "The head admin approves every new coach. You're in as soon as you're approved." : "New coaches: create an account to ask for access. The head admin approves every coach.";
  $("#toggle-mode").textContent = mode === "signup" ? "Already have an account? Sign in" : "First time? Create your coach account";
  $("#login-password").autocomplete = mode === "signup" ? "new-password" : "current-password";
}
$("#toggle-mode").addEventListener("click", () => setMode($("#login-form").dataset.mode === "signup" ? "signin" : "signup"));
$("#forgot").addEventListener("click", async () => {
  const email = $("#login-email").value.trim();
  if (!email) return flash("Type your email first, then click Forgot password.", "err");
  try { await sendPasswordResetEmail(auth, email); flash("Password reset email sent."); }
  catch (err) { flash(friendlyAuthError(err), "err"); }
});
$("#signout").addEventListener("click", () => { try { localStorage.removeItem("spx-coach"); } catch { /* */ } signOut(auth); });
$("#resend").addEventListener("click", async () => {
  try { await sendEmailVerification(auth.currentUser); flash("Verification email sent."); } catch (err) { flash(err.message, "err"); }
});
/* Coach access requests (coachreqs/{email}): a new coach asks; the head admin approves or rejects in Manage coaches. */
let pendingName = "", pendingPhone = "";
async function requestCoach(user, name, phone) {
  const email = user.email.toLowerCase();
  await setDoc(doc(db, "coachreqs", email), { name: String(name).slice(0, 80), ...(phone ? { phone } : {}), email, uid: user.uid, status: "new", verified: !!user.emailVerified, createdAt: serverTimestamp() });
  return showPending(user);
}
async function showPending(user) {
  const email = user.email.toLowerCase();
  let req = null;
  try { const s = await getDoc(doc(db, "coachreqs", email)); req = s.exists() ? s.data() : null; } catch { /* */ }
  if (req && req.status === "new" && !!req.verified !== !!user.emailVerified) {
    try { await setDoc(doc(db, "coachreqs", email), { verified: !!user.emailVerified }, { merge: true }); } catch { /* */ }
  }
  const box = $("#denied-body"), first = esc(String((req && req.name) || pendingName || "").split(/\s+/)[0]);
  const step = (state, label, sub) => `<li><span class="creq-d ${state}">${state === "done" ? "✓" : state === "now" ? "•" : ""}</span><span>${label}${sub ? `<br><span class="muted-s">${sub}</span>` : ""}</span></li>`;
  if (req && req.status === "rejected") {
    box.innerHTML = `<div class="creq-icon creq-no" aria-hidden="true">✕</div><h1 class="auth-title">Not approved</h1>
      <p>Your request to be a coach wasn't approved, so this account can't open the coach dashboard.</p>
      <p class="muted-s">Think that's a mistake? Contact Team SPIDERx at <a href="mailto:IamTeamSPIDERx@gmail.com">IamTeamSPIDERx@gmail.com</a>.</p>
      <button type="button" class="btn btn-outline" data-creq-out>Sign out</button>`;
  } else if (req) {
    box.innerHTML = `<div class="creq-icon creq-ok" aria-hidden="true">✓</div><h1 class="auth-title">Sent for approval</h1>
      <p>Thanks${first ? `, ${first}` : ""}. Your request to be a Team SPIDERx coach went to the head admin. You'll get into the coach dashboard as soon as it's approved.</p>
      <ol class="creq-steps">${step("done", "Account created")}${step("now", "<strong>Waiting for approval</strong>", "Nothing else to do. Check back any time.")}</ol>
      <div class="auth-links"><button type="button" class="link-btn" data-creq-check>Check again</button><button type="button" class="link-btn" data-creq-out>Sign out</button></div>`;
  } else {
    box.innerHTML = `<h1 class="auth-title">Ask for coach access</h1>
      <p><strong>${esc(user.email)}</strong> isn't a coach yet. Send a request and the head admin will approve or reject it.</p>
      <label class="field"><span>Your name</span><input id="creq-name" type="text" autocomplete="name" maxlength="80" value="${esc(pendingName)}"></label>
      <label class="field"><span>Cell phone <span class="muted-s">(for the team WhatsApp)</span></span><input id="creq-phone" type="tel" autocomplete="tel" maxlength="20" placeholder="(281) 555-0123" value="${esc(fmtPhone(pendingPhone))}"></label>
      <button type="button" class="btn btn-red" data-creq-send>Request coach access</button>
      <div class="auth-links"><button type="button" class="link-btn" data-creq-out>Sign out</button></div>`;
  }
  showView("denied-view");
}
$("#denied-body").addEventListener("click", async (e) => {
  const u = auth.currentUser;
  if (e.target.closest("[data-creq-out]")) return signOut(auth);
  if (!u) return;
  if (e.target.closest("[data-creq-resend]")) { try { await sendEmailVerification(u); flash("Confirmation email sent."); } catch (err) { flash(friendlyAuthError(err), "err"); } return; }
  if (e.target.closest("[data-creq-check]")) { await u.reload().catch(() => {}); await u.getIdToken(true).catch(() => {}); return location.reload(); }
  if (e.target.closest("[data-creq-send]")) {
    const name = $("#creq-name").value.trim();
    if (!name) { $("#creq-name").focus(); return flash("Add your name so the head admin knows who's asking.", "err"); }
    const phone = waNorm($("#creq-phone").value);
    if (!phone) { $("#creq-phone").focus(); return flash("Add your cell number, like (281) 555-0123. It's the number we use for the team WhatsApp.", "err"); }
    try { pendingName = name; pendingPhone = phone; await requestCoach(u, name, phone); } catch (err) { flash("Couldn't send the request: " + err.message, "err"); }
  }
});

function friendlyAuthError(err) {
  const c = err.code || "";
  if (c.includes("invalid-credential") || c.includes("wrong-password") || c.includes("user-not-found")) return "Email or password is incorrect.";
  if (c.includes("email-already-in-use")) return "That email already has an account. Sign in instead.";
  if (c.includes("weak-password")) return "Password must be at least 6 characters.";
  if (c.includes("too-many-requests")) return "Too many attempts. Wait a minute and try again.";
  return err.message || "Something went wrong.";
}

onAuthStateChanged(auth, async (user) => {
  if (!user) return showView("login-view");
  canMoney = isAdmin(); canAll = isAdmin(); canSend = isAdmin();
  if (!isAdmin()) {
    // A coach is someone on the coach list (only coaches can read it): approved from a request (this exact account),
    // or added by email (that email confirmed). Anyone else sees their access request.
    let coach = false;
    try { const cs = await getDoc(doc(db, "coaches", user.email.toLowerCase())); coach = cs.exists(); canMoney = !!(coach && cs.data().money === true); canAll = !!(coach && cs.data().allres === true); canSend = !!(coach && cs.data().alerts === true); } catch { coach = false; }
    if (!coach) return showPending(user);
  }
  $("#who").textContent = user.email + (isAdmin() ? " · Head admin" : "");
  $$(".admin-only").forEach((el) => (el.hidden = !isAdmin()));
  $$(".money-only").forEach((el) => (el.hidden = !canMoney));
  $$(".allres-only").forEach((el) => (el.hidden = !canAll));
  $$(".send-only").forEach((el) => (el.hidden = !canSend));
  loadTeamLocs().catch(() => {});
  showView("app-view");
  // This browser belongs to a coach: show the waiting count on the "Coaches" menu link on every page.
  try { localStorage.setItem("spx-coach", "1"); } catch { /* */ }
  openTab(location.hash.replace("#", "") || "inbox");
  if ((location.hash.replace("#", "") || "inbox") !== "roster") { loadAccess().catch(() => {}); loadEventReqs().catch(() => {}); loadFamilyTournaments().catch(() => {}); }
  if (location.hash !== "#signups") loadSignups().catch(() => {}); // fills the "Sign-ups" count on the tab
  if (location.hash !== "#pins") loadPinCount().catch(() => {});
  if (canMoney && location.hash !== "#shop") loadShopOrders().catch(() => {});
  if (location.hash !== "#gear") loadGear(true).catch(() => {});
  if (canAll && location.hash !== "#allres") loadPastQ().catch(() => {});
  if (location.hash !== "#photos") loadPhotoSubs(false).catch(() => {});
  loadAccReqs().catch(() => {});
  loadMsgs().catch(() => {});
  if (isAdmin() && location.hash !== "#coaches") loadCoachReqs().catch(() => {});
});

/* ---------------- Tabs ---------------- */
// Sections: each tab belongs to a group (the top row); the group's tabs show in the second row.
const TAB_ALIAS = { settings: "teampage", "": "inbox" };
const groupOf = (tab) => (document.querySelector(`.ctab[data-tab="${CSS.escape(tab)}"]`) || {}).dataset?.group || "archers";
function openTab(name) {
  name = TAB_ALIAS[name] ?? name;
  if (!document.querySelector(`.ctab[data-tab="${CSS.escape(name)}"]`)) name = "inbox";
  if (name === "coaches" && !isAdmin()) name = "inbox";
  if ((name === "shop" || name === "income") && !canMoney) name = "inbox";
  if (name === "allres" && !canAll) name = "inbox";
  if (name === "sendalert" && !canSend) name = "inbox";
  const g = groupOf(name);
  csCurrent(name);
  $$(".cgroup").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.group === g)));
  $$(".csub .ctab").forEach((b) => { b.classList.toggle("in-group", b.dataset.group === g); b.setAttribute("aria-selected", String(b.dataset.tab === name)); });
  $(".csub").classList.toggle("csub-one", $$(`.csub .ctab[data-group="${g}"]`).filter((b) => !b.hidden).length < 2);
  $$(".cpanel").forEach((p) => (p.hidden = p.id !== "panel-" + name));
  history.replaceState(null, "", "#" + name);
  lastInGroup[g] = name;
  setTimeout(groupState, 0);
  ({ inbox: loadInbox, roster: loadRoster, signups: loadSignups, events: loadEvents, pins: loadPins, tournaments: () => { loadTournaments(); loadRefreshLog(); }, photos: loadPhotos, coaches: loadCoaches, shop: loadShop, corner: loadCorner, logins: loadAccess,
    teampage: loadRoster, challenges: loadRoster, prices: loadPrices, themes: loadThemes, income: loadRoster, allres: loadAllRes, gear: loadGear, sendalert: loadSendAlert, members: loadMembers, stats: loadStats, payments: loadPayments }[name] || (() => {}))();
}
// A group opens the tab you last used in it (or its first tab).
const lastInGroup = {};
$$(".ctab").forEach((b) => b.addEventListener("click", () => openTab(b.dataset.tab)));
$$(".cgroup").forEach((b) => b.addEventListener("click", () => {
  const g = b.dataset.group;
  const tabs = $$(`.csub .ctab[data-group="${g}"]`).filter((t) => !t.hidden);
  openTab(lastInGroup[g] && tabs.some((t) => t.dataset.tab === lastInGroup[g]) ? lastInGroup[g] : (tabs[0] || {}).dataset?.tab || "inbox");
}));
// Red counts on each group = the counts on its tabs; Inbox = everything waiting.
function groupState() {
  const n = (b) => (b && !b.hidden && !(b.closest(".ctab") || {}).hidden ? parseInt(b.textContent, 10) || 0 : 0);
  for (const g of ["archers", "money", "tourn", "web", "admin"]) {
    const t = $$(`.csub .ctab[data-group="${g}"] .tab-badge`).filter((x) => x.id !== "mem-badge").reduce((s2, b) => s2 + n(b), 0);
    const el = document.getElementById("g-" + g); if (el) { el.textContent = t; el.hidden = !t; }
  }
  const all = inboxItems().reduce((s2, x) => s2 + x.n, 0);
  $("#g-inbox").textContent = all; $("#g-inbox").hidden = !all;
}
function moreState() { groupState(); }
new MutationObserver(() => { groupState(); if (!$("#panel-inbox").hidden) renderInbox(); }).observe(document.querySelector(".csub"), { subtree: true, attributes: true, attributeFilter: ["hidden"], childList: true, characterData: true });
$("#panel-members").addEventListener("click", (e) => { const c = e.target.closest("[data-click]"); if (c) { const t = document.querySelector(c.dataset.click); if (t) t.click(); } });


/* ---------------- Left menu ----------------
   Every page in one list (the .ctab buttons), grouped by job. "Find a page" filters by name and common words;
   "/" jumps to it. On phones the menu folds behind ☰. Website settings start folded unless one of them is open. */
function csCurrent(name) {
  const b = document.querySelector(`.ctab[data-tab="${CSS.escape(name)}"]`);
  const cur = document.getElementById("cs-current");
  if (cur && b) { const c = b.cloneNode(true); c.querySelectorAll(".cs-ic, .tab-badge").forEach((x) => x.remove()); cur.textContent = c.textContent.trim() || "Menu"; }
  const web = document.getElementById("cs-web");
  if (web && b && web.contains(b)) csFold(true);
  document.body.classList.remove("cs-open");
  const t = document.getElementById("cs-toggle"); if (t) t.setAttribute("aria-expanded", "false");
  csQuick(name);
}
// Phones: a row of shortcut buttons under the menu bar for the pages used most (only ones this coach can open).
const CS_QUICK = ["inbox", "roster", "payments", "signups", "events", "tournaments", "stats"];
function csQuick(cur) {
  const box = document.getElementById("cs-quick"); if (!box) return;
  box.innerHTML = CS_QUICK.map((n) => document.querySelector(`#cside .ctab[data-tab="${n}"]`)).filter((b) => b && !b.hidden).map((b) => {
    const c = b.cloneNode(true); c.querySelectorAll(".tab-badge").forEach((x) => x.remove());
    const badge = b.querySelector(".tab-badge:not([hidden])");
    return `<button type="button" class="cs-q${b.dataset.tab === cur ? " on" : ""}" data-csq="${b.dataset.tab}">${c.innerHTML}${badge && badge.textContent.trim() ? `<span class="tab-badge">${esc(badge.textContent.trim())}</span>` : ""}</button>`;
  }).join("");
}
document.addEventListener("click", (e) => {
  const q = e.target.closest("[data-csq]"); if (q) { openTab(q.dataset.csq); window.scrollTo({ top: 0 }); return; }
  if (e.target.closest("#cs-close")) { document.body.classList.remove("cs-open"); document.getElementById("cs-toggle")?.setAttribute("aria-expanded", "false"); }
});
function csFold(open) {
  const web = document.getElementById("cs-web"), f = document.getElementById("cs-fold");
  if (!web || !f) return;
  web.hidden = !open; f.setAttribute("aria-expanded", String(open));
  try { localStorage.setItem("cs-web", open ? "1" : "0"); } catch { /* private mode */ }
}
(() => {
  const f = document.getElementById("cs-fold"), t = document.getElementById("cs-toggle"), q = document.getElementById("cs-find");
  if (!f) return;
  try { if (localStorage.getItem("cs-web") === "1") csFold(true); } catch { /* private mode */ }
  f.addEventListener("click", () => csFold(document.getElementById("cs-web").hidden));
  t.addEventListener("click", () => { const o = !document.body.classList.contains("cs-open"); document.body.classList.toggle("cs-open", o); t.setAttribute("aria-expanded", String(o)); if (o) setTimeout(() => q.focus(), 50); });
  document.addEventListener("click", (e) => { if (document.body.classList.contains("cs-open") && !e.target.closest("#cside, #cs-toggle")) { document.body.classList.remove("cs-open"); t.setAttribute("aria-expanded", "false"); } });
  const items = () => [...document.querySelectorAll("#cside .ctab")];
  const match = () => {
    const w = q.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    let any = 0;
    for (const b of items()) {
      const hay = (b.textContent + " " + (b.dataset.kw || "")).toLowerCase();
      const ok = !w.length || w.every((x) => hay.includes(x));
      b.classList.toggle("cs-miss", !ok); if (ok && !b.hidden) any++;
    }
    document.getElementById("cside").classList.toggle("cs-searching", !!w.length);
    if (w.length) document.getElementById("cs-web").hidden = false; else csFold((() => { try { return localStorage.getItem("cs-web") === "1"; } catch { return false; } })() || !!document.querySelector('#cs-web .ctab[aria-selected="true"]'));
    return any;
  };
  q.addEventListener("input", match);
  q.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); const b = items().find((x) => !x.hidden && !x.classList.contains("cs-miss")); if (b) { openTab(b.dataset.tab); q.value = ""; match(); q.blur(); } }
    if (e.key === "Escape") { q.value = ""; match(); q.blur(); }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
    const tg = e.target; if (tg && (tg.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName))) return;
    if (document.querySelector("dialog[open]")) return;
    e.preventDefault(); if (window.matchMedia("(max-width: 900px)").matches) { document.body.classList.add("cs-open"); t.setAttribute("aria-expanded", "true"); }
    q.focus();
  });
})();

/* ---------------- Payments ----------------
   Families who owe, left to right: Not paid → Payment email sent → Final notice → Paused.
   Saved on each archer in the family: payRemindedAt (payment email), payFinalAt + payPauseOn (final notice, pause
   7 days later), paused / pausedAt / pausedBy, unpausedAt. Paused families can't use My Archers (Firestore rules)
   and are left off the public Our Team page. Pausing and reactivating are always a coach's click. */
const PAY_DAYS = 7;
const todayYmd = () => ymd(new Date());
const famLead = (a) => { const f = [a, ...familyOf(a)].filter((x) => !x.parentArcher); return f.sort((x, y) => (x.id < y.id ? -1 : 1))[0] || a; };
function payFamilies() {
  const seen = new Set(), out = [];
  for (const a of roster) {
    if (seen.has(a.id) || a.parentArcher) continue;
    const fam = [a, ...familyOf(a)].filter((x) => !x.parentArcher);
    fam.forEach((k) => seen.add(k.id));
    const lead = famLead(a), paused = fam.some((k) => k.paused === true);
    const why = paused ? "" : fam.map(payReason).find(Boolean) || "";
    if (!paused && !why) continue;
    const final = fam.map((k) => k.payFinalAt).filter(Boolean).sort().pop() || "";
    const pauseOn = fam.map((k) => k.payPauseOn).filter(Boolean).sort().pop() || "";
    const sent = fam.map((k) => k.payRemindedAt).filter(Boolean).sort().pop() || "";
    const stage = paused ? "paused" : final ? "final" : sent ? "sent" : "new";
    out.push({ lead, fam, why, stage, final, pauseOn, sent, due: stage === "final" && pauseOn && pauseOn <= todayYmd(),
      pausedAt: fam.map((k) => k.pausedAt).filter(Boolean).sort().pop() || "", pausedBy: (fam.find((k) => k.pausedBy) || {}).pausedBy || "" });
  }
  return out;
}
function payBadge() {
  const b = document.getElementById("pay-badge"); if (!b || !roster.length) return;
  const n = payFamilies().filter((f) => f.due).length;
  b.textContent = n; b.hidden = !n; b.classList.toggle("tab-badge-warn", true);
  csQuick((document.querySelector('#cside .ctab[aria-selected="true"]') || {}).dataset?.tab);
}
const famNames = (f) => { const n = f.fam.map((k) => k.firstName); return (n.length > 1 ? n.slice(0, -1).join(", ") + " & " + n[n.length - 1] : n[0]) + " " + f.lead.lastName; };
const daysSince = (iso) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 864e5));
function finalMailUrl(a, pauseOn) {
  const kids = [a, ...familyOf(a)].filter((k) => !k.parentArcher);
  const names = kids.map((k) => k.firstName);
  const who = names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1] : names[0];
  const n = Math.min(kids.length, 3);
  const plan = a.plan === "yearly" ? "yearly" : "monthly";
  const mo = `New Team SPIDERx (${n} Archer)`, yr = `New Yearly Team SPIDERx (${n} Archer)`;
  const monthly = a.teamFee != null && plan === "monthly" ? `${money(a.teamFee)} a month` : `${PRICES.monthly[n - 1]} a month`;
  const yearly = a.teamFee != null && plan === "yearly" ? `${money(a.teamFee)} a year` : `${PRICES.yearly[n - 1]} a year`;
  const when = parseYmd(pauseOn).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  const planLines = plan === "yearly" ? `Membership: ${yr}, ${yearly}`
    : `Membership: ${mo}, ${monthly}\n\nYearly plans are available too: ${yr}, ${yearly}. Pay once and you're set for 12 months (that's 2 months free compared with monthly).`;
  const body = `Hi ${a.lastName} family,

We haven't received the Team SPIDERx membership payment for ${who} yet. This is a friendly final notice: if we don't receive payment by ${when}, we'll pause your My Archers access (practice log, scores and alerts).

If you've already paid, please let us know by replying to this email and we'll update your membership right away. Thank you!

Nothing will be deleted. As soon as payment comes in, we'll turn your access back on with everything right where you left it.

${planLines}

How to pay in OrgMyRange:
1. Open ${ORGMYRANGE}
2. If you've never logged in, choose "Forgot my username and password" to set up your account.
3. Go to "Gift Cards / Range Time / Memberships / Range Passes".
4. Click "Buy a Range Pass or Membership" and choose your plan.

If something's going on or you have questions, just reply to this email and we'll sort it out.

Thank you!
Team SPIDERx Coaches`;
  const subject = `Action needed: Team SPIDERx membership payment (My Archers access pauses ${parseYmd(pauseOn).toLocaleDateString("en-US", { month: "short", day: "numeric" })})`;
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(a.email || "")}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
async function loadPayments() { if (!roster.length) await loadRoster(); renderPayments(); }
function renderPayments() {
  const board = document.getElementById("pay-board"); if (!board) return;
  const fams = payFamilies(), by = (st) => fams.filter((f) => f.stage === st);
  const order = { expired: 0, unpaid: 1, soon: 2 };
  const sortF = (x, y) => (y.due - x.due) || ((order[x.why] ?? 3) - (order[y.why] ?? 3)) || x.lead.lastName.localeCompare(y.lead.lastName);
  const paidUp = roster.filter((a) => !a.parentArcher && !isAdultRec(a) && !a.paused && !payReason(a)).length;
  $("#pay-sum").innerHTML = [[roster.filter((a) => !a.parentArcher && !isAdultRec(a)).length, "archers"], [paidUp, "paid up"],
    [fams.filter((f) => f.stage !== "paused").length, "families not paid"], [fams.filter((f) => f.due).length, "ready to pause"], [by("paused").length, "paused"]]
    .map(([n, t]) => `<div><b>${n}</b>${t}</div>`).join("");
  const label = { expired: "Expired", soon: "Ends soon", unpaid: "Not confirmed" };
  const tag = (f) => f.why ? `<span class="pay-tag pay-${f.why}">${label[f.why]}</span>` : "";
  const amt = (f) => { if (!canMoney) return ""; const n = Math.min(f.fam.length, 3), pl = f.lead.plan === "yearly" ? "yearly" : "monthly"; return ` · ${pl} ${f.lead.teamFee != null ? money(f.lead.teamFee) : PRICES[pl][n - 1]}`; };
  const paidBtn = (f) => `<button type="button" class="btn btn-outline btn-sm" data-paydate="${esc(f.lead.id)}">✓ Paid</button>`;
  const noMail = (f) => !f.lead.email;
  const card = (f) => {
    const head = `<b><button type="button" class="link-btn pay-name" data-payopen="${esc(f.lead.id)}">${esc(famNames(f))}</button>${tag(f)}</b>`;
    const sent = f.sent ? `✉ Payment info sent ${fmtDate(new Date(f.sent), false)}` : "";
    if (f.stage === "new") return `<div class="pay-card">${head}<span class="pay-m">${f.fam.length} archer${f.fam.length === 1 ? "" : "s"}${amt(f)}${f.why === "expired" ? ` · ended ${fmtDate(parseYmd(expiryOf(f.lead)), false)}` : ""}</span>
      <div class="pay-acts">${noMail(f) ? `<span class="muted-s">No email on file</span>` : `<a class="btn btn-red btn-sm" href="${esc(payMailUrl(f.lead))}" target="_blank" rel="noopener" data-paymail="${esc(f.lead.id)}">✉ Send payment info</a>`}${paidBtn(f)}</div></div>`;
    if (f.stage === "sent") return `<div class="pay-card">${head}<span class="pay-m">${sent} (${daysSince(f.sent)} day${daysSince(f.sent) === 1 ? "" : "s"} ago) <button type="button" class="link-btn pay-undo" data-payundo="sent" data-rid="${esc(f.lead.id)}" title="Didn't actually send it? This takes the sent date off.">Undo</button></span>
      <div class="pay-acts">${noMail(f) ? `<span class="muted-s">No email on file</span>` : `<a class="btn btn-amber btn-sm" href="${esc(finalMailUrl(f.lead, ymd(new Date(Date.now() + PAY_DAYS * 864e5))))}" target="_blank" rel="noopener" data-payfinal="${esc(f.lead.id)}">⚠ Send final notice</a>`}<a class="btn btn-outline btn-sm" href="${esc(payMailUrl(f.lead))}" target="_blank" rel="noopener" data-paymail="${esc(f.lead.id)}">Resend</a>${paidBtn(f)}</div></div>`;
    if (f.stage === "final") {
      const start = new Date(f.final), end = f.pauseOn ? parseYmd(f.pauseOn) : new Date(start.getTime() + PAY_DAYS * 864e5);
      const total = Math.max(1, Math.round((end - new Date(start.toDateString())) / 864e5)), gone = Math.min(total, Math.max(0, Math.round((new Date(new Date().toDateString()) - new Date(start.toDateString())) / 864e5)));
      return `<div class="pay-card${f.due ? " pay-due" : ""}">${head}<span class="pay-m">${sent ? sent + " · " : ""}⚠ Final notice ${fmtDate(start, false)} <button type="button" class="link-btn pay-undo" data-payundo="final" data-rid="${esc(f.lead.id)}" title="Didn't actually send it? This takes the final notice off.">Undo</button></span>
        <div class="pay-bar" role="img" aria-label="Day ${gone} of ${total}"><i style="width:${Math.round((gone / total) * 100)}%"></i></div>
        <span class="pay-m${f.due ? " pay-now" : ""}">${f.due ? "Week is up: ready to pause" : `Day ${gone} of ${total} · pauses ${fmtDate(end, false)}`}</span>
        <div class="pay-acts">${f.due ? `<button type="button" class="btn btn-red btn-sm" data-paypause="${esc(f.lead.id)}">⏸ Pause access</button><button type="button" class="btn btn-outline btn-sm" data-payweek="${esc(f.lead.id)}">+1 week</button>` : ""}${paidBtn(f)}</div></div>`;
    }
    return `<div class="pay-card">${head}<span class="pay-m">Paused ${f.pausedAt ? fmtDate(new Date(f.pausedAt), false) : ""}${f.pausedBy ? " by " + esc(coachName(f.pausedBy)) : ""} · hidden from Our Team</span>
      <div class="pay-acts"><button type="button" class="btn btn-green btn-sm" data-payresume="${esc(f.lead.id)}">▶ Reactivate</button>${paidBtn(f)}</div></div>`;
  };
  const col = (st, title) => { const l = by(st).sort(sortF); return `<section class="pay-col pay-col-${st}"><h3>${title}<span class="pay-n">${l.length}</span></h3>${l.map(card).join("") || `<p class="muted-s pay-empty">Nobody here.</p>`}</section>`; };
  board.innerHTML = col("new", "Not paid") + col("sent", "Payment email sent") + col("final", "Final notice") + col("paused", "Paused");
}
const coachName = (email) => String(email || "").split("@")[0].replace(/[._]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
async function famSet(lead, fields) {
  const fam = [lead, ...familyOf(lead)].filter((k) => !k.parentArcher);
  const batch = writeBatch(db);
  fam.forEach((k) => putRoster(batch, k.id, fields));
  await batch.commit();
  return fam;
}
document.addEventListener("click", async (e) => {
  const fn = e.target.closest("[data-payfinal]");
  if (fn) {
    const a = roster.find((x) => x.id === fn.dataset.payfinal); if (!a) return;
    const when = new Date().toISOString(), on = ymd(new Date(Date.now() + PAY_DAYS * 864e5));
    famSet(a, { payFinalAt: when, payPauseOn: on }).then((fam) => { fam.forEach((k) => { k.payFinalAt = when; k.payPauseOn = on; }); renderPayments(); payBadge(); }).catch((err) => flash("Couldn't save the date: " + err.message, "err"));
    return;
  }
  const un = e.target.closest("[data-payundo]");
  if (un) {
    const a = roster.find((x) => x.id === un.dataset.rid); if (!a) return;
    const fin = un.dataset.payundo === "final";
    if (!confirm(fin ? `Take the final notice off the ${a.lastName} family?\n\nUse this if the email wasn't actually sent. They go back to "Payment info sent" and no pause date is set.` : `Take the "payment info sent" date off the ${a.lastName} family?\n\nUse this if the email wasn't actually sent. They go back to "Needs payment info".`)) return;
    const keys = fin ? ["payFinalAt", "payPauseOn"] : ["payRemindedAt"];
    try { const fam = await famSet(a, Object.fromEntries(keys.map((k) => [k, deleteField()]))); fam.forEach((k) => keys.forEach((x) => delete k[x])); renderPayments(); payBadge(); if (typeof renderRoster === "function") renderRoster(); flash(fin ? `OK: final notice taken off the ${a.lastName} family.` : `OK: sent date taken off the ${a.lastName} family.`); }
    catch (err) { flash("Couldn't undo: " + err.message, "err"); }
    return;
  }
  const op = e.target.closest("[data-payopen]");
  if (op) { const a = roster.find((x) => x.id === op.dataset.payopen); if (a) openArcher(a); return; }
  const pb = e.target.closest("[data-paydate]");
  if (pb && pb.closest("#panel-payments")) { await rosterClick(e); renderPayments(); payBadge(); return; }
  const wk = e.target.closest("[data-payweek]");
  if (wk) {
    const a = roster.find((x) => x.id === wk.dataset.payweek); if (!a) return;
    const on = ymd(new Date(Date.now() + PAY_DAYS * 864e5));
    try { const fam = await famSet(a, { payPauseOn: on }); fam.forEach((k) => { k.payPauseOn = on; }); renderPayments(); payBadge(); flash(`OK: ${a.lastName} family now pauses on ${fmtDate(parseYmd(on))}.`); }
    catch (err) { flash("Couldn't save: " + err.message, "err"); }
    return;
  }
  const ps = e.target.closest("[data-paypause]"), rs = e.target.closest("[data-payresume]");
  if (ps || rs) {
    const a = roster.find((x) => x.id === (ps || rs).dataset[ps ? "paypause" : "payresume"]); if (!a) return;
    const names = famNames({ fam: [a, ...familyOf(a)].filter((k) => !k.parentArcher), lead: a });
    if (ps && !confirm(`Pause My Archers for ${names}?\n\nTheir logins stop working and they're hidden from the Our Team page. Nothing is deleted. You can reactivate them any time from Payments or the Roster.`)) return;
    const me = String(auth.currentUser.email || "").toLowerCase(), now = new Date().toISOString();
    const fields = ps ? { paused: true, pausedAt: now, pausedBy: me } : { paused: deleteField(), unpausedAt: now, unpausedBy: me, payFinalAt: deleteField(), payPauseOn: deleteField() };
    (ps || rs).disabled = true;
    try {
      const fam = await famSet(a, fields);
      fam.forEach((k) => { if (ps) { k.paused = true; k.pausedAt = now; k.pausedBy = me; } else { delete k.paused; delete k.payFinalAt; delete k.payPauseOn; k.unpausedAt = now; } });
      renderPayments(); payBadge(); renderRoster();
      if (fam.some((k) => k.publicShow === true)) publishTeam().catch(() => {});
      // Paused: stop this family's phone alerts too (they can turn alerts back on after they're reactivated).
      if (ps) for (const k of fam) getDocs(query(collection(db, "pushsubs"), where("archers", "array-contains", k.id)))
        .then((q) => Promise.all(q.docs.map((d) => deleteDoc(d.ref)))).catch(() => {});
      flash(ps ? `Paused: ${names}. They'll see "Access paused" in My Archers.` : `Reactivated: ${names}. Their My Archers works again.`);
    } catch (err) { (ps || rs).disabled = false; flash("Couldn't save: " + err.message, "err"); }
  }
});

/* ---------------- Sign-ups (from the website's Join page) ----------------
   Families fill in the Join page, then pay in OrgMyRange. A coach checks the payment there and clicks
   "Paid → add to roster", which adds each archer to the roster (hidden from the public team page).
   "Send WhatsApp invite" then opens a welcome email in the coach's own mail app with the group link,
   which is kept in the coach-only "private/whatsapp" document. */
let signups = [];
let signupFilter = "action";
let waLink = null;
const FOLLOW_UP_DAYS = 5;

/* Registration packet: coaches upload a new PDF; site/packet points the Join page at it. */
async function loadPacket() {
  try {
    const snap = await getDoc(doc(db, "site", "packet"));
    if (!snap.exists()) return;
    const p = snap.data();
    $("#packet-open").href = p.url;
    const when = p.updatedAt && p.updatedAt.toDate ? p.updatedAt.toDate().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
    $("#packet-now").textContent = `Current: ${p.name || "registration packet"}${when ? `, uploaded ${when}` : ""}${p.by ? ` by ${p.by.split("@")[0]}` : ""}. Families read it on the Join page before signing up.`;
  } catch { /* keep the built-in packet */ }
}
$("#packet-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) return flash("Please upload a PDF. In Word: File → Save As → PDF.", "err");
  if (file.size > 10 * 1024 * 1024) return flash("That PDF is over 10 MB. Try saving it again with a smaller file size.", "err");
  if (!confirm(`Replace the registration packet on the website with "${file.name}"?`)) return;
  $("#packet-now").textContent = "Uploading…";
  try {
    const path = `site/docs/registration-${Date.now()}.pdf`;
    await uploadBytes(sref(storage, path), file, { contentType: "application/pdf" });
    const url = await getDownloadURL(sref(storage, path));
    await setDoc(doc(db, "site", "packet"), { url, name: file.name, path, by: auth.currentUser.email, updatedAt: serverTimestamp() });
    flash("Done. The Join page now links to the new registration packet.");
  } catch (err) {
    flash("Upload failed: " + err.message, "err");
  }
  loadPacket();
});
async function loadSignups() {
  loadPacket();
  const snap = await getDocs(query(collection(db, "signups"), orderBy("createdAt", "desc")));
  signups = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  if (roster.length) publishNameKeys().catch(() => {});
  if (!roster.length) await loadRoster();
  await buildKeyMap();
  renderSignups();
  if (canMoney && await carryPaidOnFile()) { await loadRoster(true); await loadSignups(); }
}
/* Payment already on file: a coach entered the membership and payment on the roster by hand before the family
   signed up. When every archer on a new sign-up matches a roster archer whose membership is current, the sign-up
   moves straight to "Paid · on roster": the family's contact details and photo release go onto the roster and the
   membership, dates and amounts the coach entered stay as they are. */
const paidOnFile = (r) => !!r && isMember(r) && expiryState(expiryOf(r)) !== "expired";
const onFileText = (r) => [r.feeWaived ? "Fee waived" : r.memberStatus === "verified" ? "Verified" : "Paid", r.plan, r.paidDate ? fmtDate(parseYmd(r.paidDate)) : ""].filter(Boolean).join(" · ");
let carrying = false;
async function carryPaidOnFile() {
  if (carrying) return false;
  carrying = true;
  try {
    const done = [];
    const batch = writeBatch(db);
    for (const s of signups) {
      if (s.status !== "pending" && s.status !== "verify") continue;
      const plan = (s.archers || []).map((a) => ({ a, match: rosterMatch(a) }));
      if (!plan.length || !plan.every((x) => paidOnFile(x.match))) continue;
      const when = signupDate(s).toLocaleDateString("en-US");
      const famId = plan.length > 1 ? (plan.map((x) => x.match.familyId).find(Boolean) || "fam-" + s.id) : "";
      for (const { a, match } of plan) {
        const fields = { phone: s.phone, email: s.email, photoRelease: !!s.photoOk, signupId: s.id, updatedAt: serverTimestamp(),
          notes: [match.notes, `Signed up online ${when}: ${s.membership || "membership"}. Payment was already on file.`].filter(Boolean).join(" ") };
        if (!s.adult) fields.parent = `${s.parentFirst} ${s.parentLast}`;
        if (famId) fields.familyId = famId;
        if (a.bow && !match.division) fields.division = bowToDivision(a.bow);
        if (s.teamLoc && !match.teamLoc) fields.teamLoc = s.teamLoc;
        batch.set(doc(db, "roster", match.id), fields, { merge: true });
      }
      const m0 = plan[0].match;
      batch.set(doc(db, "signups", s.id), { status: "paid", carried: true, feeWaived: !!m0.feeWaived, paidBy: auth.currentUser.email, paidAt: serverTimestamp(),
        ...(m0.paidDate ? { paidDate: m0.paidDate } : {}), expiresDate: expiryOf(m0) || "", rosterIds: plan.map((x) => x.match.id) }, { merge: true });
      done.push(`${s.parentFirst} ${s.parentLast}`);
    }
    if (!done.length) return false;
    await batch.commit();
    flash(`Payment was already on file for ${done.join(", ")}. ${done.length > 1 ? "They're" : "It's"} now Paid · on roster. Next: send the WhatsApp invite.`);
    return true;
  } catch (err) { flash("Couldn't move over a payment on file: " + err.message, "err"); return false; }
  finally { carrying = false; }
}
// Which roster entry a signed-up archer is: the fingerprint "Find my archer" matched, else a unique name match.
function rosterMatch(a) {
  if (a.key && keyToRoster.has(a.key)) return roster.find((r) => r.id === keyToRoster.get(a.key)) || null;
  const k = nameKey(a.first, a.last);
  const hits = roster.filter((r) => nameKey(r.firstName, r.lastName) === k);
  return hits.length === 1 ? hits[0] : null;
}
const signupDate = (s) => (s.createdAt && s.createdAt.toDate ? s.createdAt.toDate() : new Date());
function ago(d) {
  const days = Math.floor((Date.now() - d) / 864e5);
  if (days < 1) { const h = Math.floor((Date.now() - d) / 36e5); return h < 1 ? "Just now" : `${h} hour${h === 1 ? "" : "s"} ago`; }
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
const needsAction = (s) => s.status === "pending" || s.status === "paid" || s.status === "verify";
function renderSignups() {
  const n = signups.filter(needsAction).length;
  const badge = $("#signup-badge");
  badge.textContent = n;
  badge.hidden = !n;
  $$("#signup-filter [data-sf]").forEach((c) => c.setAttribute("aria-pressed", c.dataset.sf === signupFilter));
  const rows = signups.filter((s) => signupFilter === "all" || (signupFilter === "action" ? needsAction(s) : s.status === signupFilter));
  const pill = (s) => s.status === "pending" ? `<span class="spill spill-pending">Pending payment</span>`
    : s.status === "verify" ? `<span class="spill spill-verify">Existing member · verify</span>`
    : s.status === "paid" ? `<span class="spill spill-paid">${s.carried ? "Payment on file" : s.feeWaived ? "Fee waived" : s.kind === "existing" ? "Verified" : "Paid"} · on roster</span>` : `<span class="spill spill-sent">Invite sent</span>`;
  $("#signup-body").innerHTML = rows.length ? rows.map((s) => {
    const d = signupDate(s);
    const late = s.status === "pending" && Date.now() - d > FOLLOW_UP_DAYS * 864e5;
    const matches = (s.archers || []).map(rosterMatch);
    const archers = (s.archers || []).map((a, i) => `<div><strong>${esc(a.first)} ${esc(a.last)}</strong>${a.birthYear ? ` <span class="muted-s">${esc(a.birthYear)} · ${esc(a.bow)}</span>` : ""}${s.photoOk ? "" : ` <span class="nophoto-tag">No photo release</span>`}${s.status === "pending" || s.status === "verify" ? (matches[i] ? ` <div class="match-ok">✓ On the roster${paidOnFile(matches[i]) ? ` · payment on file (${esc(onFileText(matches[i]))})` : ""}</div>` : ` <div class="muted-s">New to the roster</div>`) : ""}</div>`).join("");
    const flags = [s.photoOk ? "Photo OK" : "No photo release", s.textOk ? "Text OK" : "No texts"].join(" · ");
    const anyMatch = matches.some(Boolean);
    const membership = s.kind === "existing"
      ? `Says <strong>${esc(s.plan)}</strong>: look for ${esc(s.membership)}${s.accountName ? `<div class="muted-s">OrgMyRange account: ${esc(s.accountName)}</div>` : ""}`
      : `${s.adult ? `<div><span class="parent-tag" style="margin:0">Adult archer</span></div>` : ""}${esc(s.membership)}${s.kind === "renew" ? `<div class="muted-s">Renewing</div>` : ""}${s.pay === "already" ? `<div><span class="spill spill-paid">Already paying · ${s.payHow === "shop" ? "at the shop" : "by phone"}</span></div>` : s.pay === "unsure" ? `<div><span class="spill spill-verify">Not sure how to pay · call or text</span></div>` : s.pay === "online" ? `<div class="muted-s">Paying online · check OrgMyRange</div>` : ""}`;
    // Approving a new member (Paid / Verified → roster) is for coaches who can see money.
    const approveNote = `<span class="muted-s">A coach who can see money approves this.</span>`;
    const next = s.status === "verify"
      ? `${canMoney ? `<button type="button" class="btn btn-red btn-sm" data-verify="${esc(s.id)}">Verified</button>` : approveNote}<button type="button" class="btn btn-outline btn-sm" data-notpaying="${esc(s.id)}">Not paying</button><button type="button" class="link-btn danger" data-sdel="${esc(s.id)}">Remove</button>`
      : s.status === "pending"
      ? `${canMoney ? `<button type="button" class="btn btn-red btn-sm" data-paid="${esc(s.id)}">${s.pay === "already" ? "Confirm" : "Paid"} → ${anyMatch ? "update" : "add to"} roster</button>` : approveNote}${s.pay === "already" ? "" : `<button type="button" class="btn btn-outline btn-sm" data-paysteps="${esc(s.id)}">${s.payStepsAt ? "Resend payment steps" : "Send payment steps"}</button>${s.payStepsAt && s.payStepsAt.toDate ? `<span class="muted-s">Steps sent ${s.payStepsAt.toDate().toLocaleDateString("en-US", { month: "short", day: "numeric" })}${s.payStepsBy ? " by " + esc(s.payStepsBy.split("@")[0]) : ""}</span>` : ""}`}<button type="button" class="link-btn danger" data-sdel="${esc(s.id)}">Remove</button>`
      : s.status === "paid"
        ? `<button type="button" class="btn btn-red btn-sm" data-invite="${esc(s.id)}">Send WhatsApp invite</button><button type="button" class="link-btn danger" data-sdel="${esc(s.id)}">Remove</button>`
        : `<span class="muted-s">Sent${s.invitedBy ? " by " + esc(s.invitedBy.split("@")[0]) : ""}${s.invitedAt && s.invitedAt.toDate ? " · " + s.invitedAt.toDate().toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""}</span><button type="button" class="link-btn" data-invite="${esc(s.id)}">Send again</button><button type="button" class="link-btn danger" data-sdel="${esc(s.id)}">Remove</button>`;
    return `<tr>
      <td class="signup-archers"><div class="su-loc${s.teamLoc ? "" : " su-loc-none"}">📍 ${s.teamLoc ? esc(s.teamLoc) : "No location picked"}</div>${archers}</td>
      <td><div>${esc(s.parentFirst)} ${esc(s.parentLast)}</div><div class="muted-s"><a href="mailto:${esc(s.email)}">${esc(s.email)}</a> · <a href="tel:${esc(s.phone)}">${esc(s.phone)}</a></div><div class="muted-s">${flags}</div></td>
      <td>${membership}</td>
      <td>${ago(d)}${late ? ` <span class="signup-late">· follow up</span>` : ""}</td>
      <td>${pill(s)}</td>
      <td><div class="signup-actions">${next}</div></td>
    </tr>`;
  }).join("") : `<tr><td colspan="6" class="empty">${signups.length ? "Nothing here right now." : "No sign-ups yet. Families sign up on the website's Join page."}</td></tr>`;
}
$("#signup-filter").addEventListener("click", (e) => {
  const c = e.target.closest("[data-sf]");
  if (c) { signupFilter = c.dataset.sf; renderSignups(); }
});

// Bow styles on the Join page → the roster's Division values.
const bowToDivision = (b) => ({ "Fixed Pins / Bowhunter": "Bowhunter", "Not sure yet": "" }[b] ?? b);

async function markPaid(s) {
  if (!roster.length) await loadRoster();
  await buildKeyMap();
  const plan = (s.archers || []).map((a) => ({ a, match: rosterMatch(a) }));
  const upd = plan.filter((x) => x.match).map((x) => `${x.match.firstName} ${x.match.lastName}`);
  const add = plan.filter((x) => !x.match).map((x) => `${x.a.first} ${x.a.last}`);
  const verb = s.kind === "existing" ? "Have you found" : "Have you seen";
  const what = [upd.length ? `Update on the roster: ${upd.join(", ")}` : "", add.length ? `Add to the roster: ${add.join(", ")}` : ""].filter(Boolean).join("\n");
  const onFile = plan.map((x) => x.match).find(paidOnFile);
  const dates = await askPaidDate({
    ...(onFile ? { initial: onFile.paidDate || "", expires: expiryOf(onFile) } : {}),
    title: s.kind === "existing" ? "Verify payment" : "Confirm payment",
    summary: `${verb} "${s.membership}" paid in OrgMyRange for ${s.parentFirst} ${s.parentLast}?\n\n${what}\nPhoto release: ${s.photoOk ? "yes" : "NO (their pictures won't be posted)"}${onFile ? `\n\nPayment on file for ${onFile.firstName}: ${onFileText(onFile)}. It's filled in below.` : ""}`,
    plan: s.plan, ok: s.kind === "existing" ? "Verified" : "Paid · add to roster", okWaived: "Fee waived · add to roster",
    money: onFile ? { plan: onFile.plan || s.plan || "", feeWaived: !!onFile.feeWaived, waiveReason: onFile.waiveReason || "", teamFee: onFile.teamFee ?? "", rangeFee: onFile.rangeFee ?? "", rangePlan: onFile.rangePlan || "" } : { plan: s.plan || "" }
  });
  if (!dates) return;
  const { paidDate, expiresDate } = dates;
  const mo = dates.money || {};
  const waived = !!mo.feeWaived;
  const status = waived ? "waived" : s.kind === "existing" ? "verified" : "paid";
  // Fee waived / amounts: dates, plans and waiver go on every archer; dollar amounts only on the first (a family plan is one fee).
  const money = (first) => ({ feeWaived: waived, ...(waived && mo.waiveReason ? { waiveReason: mo.waiveReason } : {}), plan: mo.plan || s.plan || "",
    ...(mo.rangePlan ? { rangePlan: mo.rangePlan } : {}),
    ...(first && !waived && mo.teamFee != null ? { teamFee: mo.teamFee } : {}), ...(first && mo.rangeFee != null ? { rangeFee: mo.rangeFee } : {}) });
  let firstDone = false;
  const used = new Set(roster.map((r) => r.id));
  const batch = writeBatch(db);
  const ids = [];
  const when = signupDate(s).toLocaleDateString("en-US");
  // Kids on one sign-up share one family plan: link them (joining any family one of them is already in).
  const famId = plan.length > 1 ? (plan.map((x) => x.match && x.match.familyId).find(Boolean) || "fam-" + s.id) : "";
  const fam = famId ? { familyId: famId } : {};
  for (const { a, match } of plan) {
    if (match) {
      const fields = {
        parent: `${s.parentFirst} ${s.parentLast}`, phone: s.phone, email: s.email,
        photoRelease: !!s.photoOk, signupId: s.id, updatedAt: serverTimestamp(),
        membership: s.membership, memberStatus: status, paidDate, expiresDate, ...money(!firstDone),
        memberCheckedBy: auth.currentUser.email, memberCheckedAt: serverTimestamp(),
        notes: [match.notes, `${s.kind === "existing" ? "Verified" : "Renewed"} online ${when}: ${s.membership}.`].filter(Boolean).join(" ")
      };
      Object.assign(fields, fam);
      firstDone = true;
      if (a.bow && !match.division) fields.division = bowToDivision(a.bow);
      if (s.teamLoc && !match.teamLoc) fields.teamLoc = s.teamLoc;
      putRoster(batch, match.id, fields);
      ids.push(match.id);
      continue;
    }
    const data = {
      firstName: a.first, lastName: a.last, division: bowToDivision(a.bow || ""), ...(s.teamLoc ? { teamLoc: s.teamLoc } : {}),
      parent: `${s.parentFirst} ${s.parentLast}`, phone: s.phone, email: s.email,
      notes: `${a.birthYear ? `Born ${a.birthYear}. ` : ""}Signed up online ${when}: ${s.membership}.`,
      photoRelease: !!s.photoOk, publicShow: false, badge: "", signupId: s.id, updatedAt: serverTimestamp(),
      membership: s.membership, memberStatus: status, paidDate, expiresDate, ...money(!firstDone),
      memberCheckedBy: auth.currentUser.email, memberCheckedAt: serverTimestamp(), ...fam,
      ...(s.adult ? { adult: true, birthDate: s.birthDate || "", birthYear: s.birthDate ? s.birthDate.slice(0, 4) : "", gender: s.gender || "", parent: "", photoRelease: false } : {}),
    };
    firstDone = true;
    const base = rosterId(data);
    let id = base, n = 2;
    while (used.has(id)) id = `${base}-${n++}`;
    used.add(id);
    ids.push(id);
    putRoster(batch, id, data, false);
  }
  batch.set(doc(db, "signups", s.id), { status: "paid", feeWaived: waived, paidBy: auth.currentUser.email, paidAt: serverTimestamp(), paidDate, expiresDate, rosterIds: ids }, { merge: true });
  await batch.commit();
  flash(`Done: ${[...upd, ...add].join(", ")} ${waived ? "on the roster, fee waived" : s.kind === "existing" ? "verified" : "on the roster"}. Next: send the WhatsApp invite.`);
  await loadRoster(true); // refreshes the public team page, member fingerprints and photo release list
  await loadSignups();
  if (ids.length) suggestPast(ids, "join form approved");
}

async function getWaLink() {
  if (waLink !== null) return waLink;
  try {
    const snap = await getDoc(doc(db, "private", "whatsapp"));
    waLink = (snap.exists() && snap.data().link) || "";
  } catch { waLink = ""; }
  return waLink;
}
function openWaSettings(note) {
  $("#wa-link").value = waLink || "";
  if (note) flash(note);
  $("#wa-dialog").showModal();
}
$("#wa-settings").addEventListener("click", async () => { await getWaLink(); openWaSettings(); });
$("#wa-cancel").addEventListener("click", () => $("#wa-dialog").close());
$("#wa-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const link = $("#wa-link").value.trim();
  if (!/^https:\/\/(chat\.whatsapp\.com|wa\.me)\//.test(link)) return flash("That doesn't look like a WhatsApp invite link (it should start with https://chat.whatsapp.com/).", "err");
  await setDoc(doc(db, "private", "whatsapp"), { link, updatedBy: auth.currentUser.email, updatedAt: serverTimestamp() });
  waLink = link;
  $("#wa-dialog").close();
  flash("WhatsApp invite link saved.");
});

function welcomeMessage(s, link) {
  const kids = (s.archers || []).map((a) => a.first);
  const who = kids.length > 1 ? kids.slice(0, -1).join(", ") + " and " + kids[kids.length - 1] : kids[0];
  return {
    subject: "Welcome to Team SPIDERx!",
    body: [
      `Hi ${s.parentFirst},`,
      "",
      `Welcome to Team SPIDERx! We've confirmed your membership for ${who}.`,
      "",
      "Please join our team WhatsApp group. It's where we share practice times, tournament info and team news:",
      link,
      "",
      "New archers take a 15-minute safety course before their first time on the shooting line. It's offered 15 minutes before scheduled team practices.",
      "",
      "See you on the range!",
      "Team SPIDERx Coaches"
    ].join("\n")
  };
}
// Payment steps for a family that hasn't paid yet (or that a coach couldn't verify in OrgMyRange).
const ORGMYRANGE = "https://orgmyrange.com/texas_archery/cgi-bin/reservation_login.cgi";
const PRICES = { monthly: ["$30", "$50", "$65"], yearly: ["$300", "$500", "$650"] };
function paymentMessage(s) {
  const kids = (s.archers || []).map((a) => a.first);
  const who = kids.length > 1 ? kids.slice(0, -1).join(", ") + " and " + kids[kids.length - 1] : kids[0];
  const n = Math.min(Math.max(kids.length, 1), 3);
  const plan = s.plan === "yearly" ? "yearly" : "monthly";
  const price = plan === "yearly" ? `${PRICES.yearly[n - 1]} for the year` : `${PRICES.monthly[n - 1]} a month`;
  return {
    subject: "Team SPIDERx: how to pay your membership",
    body: [
      `Hi ${s.parentFirst},`,
      "",
      s.kind === "existing"
        ? `Thanks for checking in! We looked in our payment system and couldn't find an active Team SPIDERx membership for ${who}. Here's how to set it up:`
        : `Thanks for signing up ${who} for Team SPIDERx! The last step is setting up your membership payment. Here's how:`,
      "",
      `1. Go to ${ORGMYRANGE}`,
      `2. First time? Choose "Forgot my username and password". It will walk you through setting up your login.`,
      "3. Once you're logged in, go to Gift Cards/Range Time/Memberships/Range Passes.",
      `4. Click "Buy a Range Pass or Membership" and choose: ${s.membership || `Team SPIDERx (${n} Archer)`}`,
      "",
      `Your plan: ${price} (${kids.length > 1 ? kids.length + " archers" : "1 archer"}).` + (plan === "monthly" ? " Monthly plans are a 12-month commitment, charged on the same day each month starting the day you pay." : " Your membership runs 12 months from the day you pay."),
      "",
      "Once we see your payment, we'll send you the invite to our team WhatsApp group.",
      "",
      "Questions? Just reply to this email.",
      "Team SPIDERx Coaches"
    ].join("\n")
  };
}
let inviteMode = "welcome";

// The invite window: the coach sends the message their own way (Gmail, mail app, WhatsApp, text, or copy),
// then confirms with "Mark as sent". Nothing is marked sent until they do.
let inviting = null;
function refreshInviteLinks() {
  const s = inviting;
  const subject = $("#invite-subject").value, body = $("#invite-body").value;
  const digits = String(s.phone || "").replace(/\D/g, "");
  const intl = digits.length === 10 ? "1" + digits : digits;
  $("#invite-gmail").href = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(s.email)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  $("#invite-mailapp").href = `mailto:${encodeURIComponent(s.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  $("#invite-wa").href = `https://wa.me/${intl}?text=${encodeURIComponent(body)}`;
  $("#invite-wa").hidden = digits.length < 10;
  $("#invite-sms").href = `sms:${digits}?&body=${encodeURIComponent(body)}`;
  $("#invite-sms").hidden = digits.length < 10;
}
function openMessage(s, mode, m) {
  inviting = s;
  inviteMode = mode;
  const pay = mode === "pay";
  $("#invite-title").textContent = pay ? "Send payment steps" : "Send the WhatsApp invite";
  $("#invite-done").textContent = pay ? (s.status === "verify" ? "Mark as sent · not paying" : "Mark as sent") : "Mark as sent";
  $("#invite-to").textContent = `${s.parentFirst} ${s.parentLast} · ${s.email} · ${s.phone}`;
  $("#invite-subject").value = m.subject;
  $("#invite-body").value = m.body;
  $("#invite-note").textContent = "";
  refreshInviteLinks();
  $("#invite-dialog").showModal();
}
function sendPaymentSteps(s) { openMessage(s, "pay", paymentMessage(s)); }
async function sendInvite(s) {
  const link = await getWaLink();
  if (!link) return openWaSettings("Add the team's WhatsApp invite link first, then click Send WhatsApp invite again.");
  openMessage(s, "welcome", welcomeMessage(s, link));
}
["#invite-subject", "#invite-body"].forEach((sel) => $(sel).addEventListener("input", refreshInviteLinks));
$("#invite-copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("#invite-body").value);
    $("#invite-note").textContent = "Message copied. Paste it into an email or text to " + inviting.parentFirst + ".";
  } catch {
    $("#invite-body").select();
    $("#invite-note").textContent = "Press Ctrl+C (or Cmd+C) to copy the selected message.";
  }
});
["#invite-gmail", "#invite-mailapp", "#invite-wa", "#invite-sms"].forEach((sel) => $(sel).addEventListener("click", () => {
  $("#invite-note").textContent = "When you've sent it, click Mark as sent. If nothing opened, try another way or Copy message.";
}));
$("#invite-cancel").addEventListener("click", () => { $("#invite-dialog").close(); inviting = null; });
$("#invite-done").addEventListener("click", async () => {
  const s = inviting;
  if (!s) return;
  if (inviteMode === "pay") {
    const fields = { status: "pending", payStepsBy: auth.currentUser.email, payStepsAt: serverTimestamp() };
    if (s.status === "verify") Object.assign(fields, { checkedBy: auth.currentUser.email, checkedAt: serverTimestamp() });
    await setDoc(doc(db, "signups", s.id), fields, { merge: true });
    $("#invite-dialog").close();
    inviting = null;
    flash(`Payment steps marked as sent to ${s.parentFirst} ${s.parentLast}. It's under Pending payment; click Paid once you see it in OrgMyRange.`);
    await loadSignups();
    return;
  }
  await setDoc(doc(db, "signups", s.id), { status: "invited", invitedBy: auth.currentUser.email, invitedAt: serverTimestamp() }, { merge: true });
  $("#invite-dialog").close();
  inviting = null;
  flash(`Marked as sent for ${s.parentFirst} ${s.parentLast}.`);
  await loadSignups();
});

$("#signup-body").addEventListener("click", async (e) => {
  const paid = e.target.closest("[data-paid]") || e.target.closest("[data-verify]"), inv = e.target.closest("[data-invite]"), del = e.target.closest("[data-sdel]"), np = e.target.closest("[data-notpaying]"), ps = e.target.closest("[data-paysteps]");
  const id = (paid || inv || del || np || ps || {}).dataset;
  if (!id) return;
  const s = signups.find((x) => x.id === (id.paid || id.verify || id.invite || id.sdel || id.notpaying || id.paysteps));
  if (!s) return;
  try {
    if (paid) { if (!canMoney) return flash("Only coaches who can see money can approve new members.", "err"); await markPaid(s); }
    if (np) sendPaymentSteps(s);
    if (ps) sendPaymentSteps(s);
    if (inv) await sendInvite(s);
    if (del) {
      const onRoster = s.status !== "pending" ? " Archers already added to the roster stay there; remove them on the Roster tab if needed." : "";
      if (!confirm(`Remove the sign-up for ${s.parentFirst} ${s.parentLast}? Use this for duplicates or families who never paid.${onRoster}`)) return;
      await deleteDoc(doc(db, "signups", s.id));
      flash("Sign-up removed.");
      await loadSignups();
    }
  } catch (err) { flash("Something went wrong: " + err.message, "err"); }
});

/* ---------------- Roster ---------------- */
let roster = [];
const FIELDS = [
  ["firstName", "First name"], ["lastName", "Last name"], ["gender", "Gender"], ["division", "Division"],
  ["ageClass", "Age class"], ["birthDate", "Birthday"], ["birthYear", "Birth year"], ["group", "Team group"], ["teamLoc", "Team location"], ["club", "Local range / club"], ["usaNumber", "USA Archery #"],
  ["parent", "Parent / guardian"], ["phone", "Phone"], ["email", "Email"], ["city", "City"], ["state", "State"], ["notes", "Notes"]
];
const HEADER_MAP = {
  "first name": "firstName", "last name": "lastName", gender: "gender", division: "division", "age class": "ageClass", "birth year": "birthYear", birthday: "birthDate",
  "target face": "group", "team group": "group", "local range or club": "club", club: "club", "team location": "teamLoc", "parent or guardian name": "parent",
  "parent / guardian": "parent", "phone number": "phone", phone: "phone", "email address": "email", email: "email",
  city: "city", state: "state", "usa archery #": "usaNumber", "usa archery number": "usaNumber", "member number": "usaNumber",
  "usa archery id": "usaNumber", notes: "notes"
};
/* ---------- Team location: which of the team's locations (Coaches Corner) an archer belongs to ----------
   Used for location alerts. "Local range / club" is what the family typed; teamLoc is the coaches' pick. */
let teamLocs = ["Texas Archery", "Griffin Archery", "Bayou Bowmen Archery"];
async function loadTeamLocs() {
  try { const s = await getDoc(doc(db, "site", "corner")); const j = JSON.parse((s.exists() && s.data().data) || "{}"); const l = (j.locations || []).map((x) => String(x.name || "").trim()).filter(Boolean); if (l.length) teamLocs = l; } catch { /* keep the defaults */ }
  return teamLocs;
}
const locLetters = (v) => String(v || "").toLowerCase().normalize("NFD").replace(/[^a-z]/g, "");
// "Texas Arxhery", "Spider X- Texas Archery" -> Texas Archery; "Griffan" -> Griffin Archery; "Bayou bowman" -> Bayou Bowmen Archery.
function guessLoc(club) {
  const c = locLetters(club);
  if (!c) return "";
  for (const name of teamLocs) {
    const full = locLetters(name), first = locLetters(String(name).split(/\s+/)[0]);
    if (c.includes(full.slice(0, 7))) return name;
    if (first.length >= 5 && !["texas", "south", "north", "spider"].includes(first) && c.includes(first.slice(0, 5))) return name;
  }
  return "";
}
function locOptions(sel, cur) {
  if (!sel) return;
  const list = [...teamLocs]; if (cur && !list.includes(cur)) list.push(cur);
  sel.innerHTML = `<option value="">Not set</option>${list.map((n) => `<option>${esc(n)}</option>`).join("")}`;
}
function locFilterButtons(counts) {
  const box = $("#rf-locs");
  if (!box) return;
  for (const n of teamLocs) counts["loc:" + n] = roster.filter((a) => a.teamLoc === n).length;
  if (box.dataset.sig !== teamLocs.join("|")) { box.innerHTML = teamLocs.map((n) => `<button type="button" class="dd-item" data-rf="loc:${esc(n)}" aria-pressed="false">📍 ${esc(n)}</button>`).join(""); box.dataset.sig = teamLocs.join("|"); }
  const fillable = roster.filter((a) => !a.teamLoc && guessLoc(a.club)).length, b = $("#loc-autofill");
  if (b) { b.hidden = !fillable; b.textContent = `📍 Fill team locations (${fillable})`; }
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("#loc-autofill");
  if (!b) return;
  const todo = roster.filter((a) => !a.teamLoc && guessLoc(a.club));
  if (!todo.length) return;
  const by = {}; for (const a of todo) { const g = guessLoc(a.club); by[g] = (by[g] || 0) + 1; }
  if (!confirm(`Set the team location for ${todo.length} archers from what their family typed?\n\n${Object.entries(by).map(([k, n]) => `${k}: ${n}`).join("\n")}\n\nThe ${roster.filter((a) => !a.teamLoc).length - todo.length} that don't match stay "Not set" for you to pick.`)) return;
  b.disabled = true;
  try {
    for (let i = 0; i < todo.length; i += 400) { const wb = writeBatch(db); for (const a of todo.slice(i, i + 400)) wb.set(doc(db, "roster", a.id), { teamLoc: guessLoc(a.club), updatedAt: serverTimestamp() }, { merge: true }); await wb.commit(); }
    for (const a of todo) a.teamLoc = guessLoc(a.club);
    flash(`Team location set for ${todo.length} archers. Filter "📍 Team location not set" shows the rest.`);
    renderRoster();
  } catch (err) { flash("Couldn't save: " + err.message, "err"); } finally { b.disabled = false; }
});

/* ---------- 📣 Send an alert (phone alerts to families; head admin + "Can send alerts" coaches) ---------- */
const alertPost = async (body) => {
  const tok = await auth.currentUser.getIdToken();
  const r = await fetch(ALERTS_URL + "/notify", { method: "POST", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(j.error || `the alerts service answered ${r.status}`);
  return j;
};
const sa = { to: "all", val: "", ids: [], link: "home", prevTimer: 0 };
const saAudience = () => (sa.to === "all" ? { kind: "all" } : sa.to === "ids" ? { kind: "ids", value: sa.ids } : { kind: sa.to, value: sa.val });
async function loadSendAlert() {
  if (!canSend) return;
  if (!roster.length) await loadRoster(true).catch(() => {});
  await loadTeamLocs();
  const groups = [...new Set(roster.map((a) => a.group).filter(Boolean))].sort(), divs = [...new Set(roster.map((a) => a.division).filter(Boolean))].sort();
  const cnt = (f) => roster.filter(f).length;
  const chip = (to, val, label, n) => `<button type="button" class="sa-chip${sa.to === to && (to === "all" || to === "ids" || sa.val === val) ? " on" : ""}" data-sa-to="${to}" data-sa-val="${esc(val)}">${label}${n != null ? ` <em>${n}</em>` : ""}</button>`;
  $("#sa-to").innerHTML = chip("all", "", "Everyone", roster.length) + teamLocs.map((n) => chip("loc", n, "📍 " + esc(n), cnt((a) => a.teamLoc === n))).join("")
    + `<select id="sa-group" class="sa-sel${sa.to === "group" ? " on" : ""}"><option value="">Team group…</option>${groups.map((g) => `<option${sa.to === "group" && sa.val === g ? " selected" : ""}>${esc(g)}</option>`).join("")}</select>`
    + `<select id="sa-div" class="sa-sel${sa.to === "division" ? " on" : ""}"><option value="">Division…</option>${divs.map((g) => `<option${sa.to === "division" && sa.val === g ? " selected" : ""}>${esc(g)}</option>`).join("")}</select>`
    + chip("ids", "", "Pick archers…", sa.ids.length || null);
  $("#sa-pick").hidden = sa.to !== "ids";
  if (sa.to === "ids") $("#sa-pick").innerHTML = roster.slice().sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`))
    .map((a) => `<label class="sa-pk"><input type="checkbox" value="${esc(a.id)}"${sa.ids.includes(a.id) ? " checked" : ""}> ${esc(a.firstName)} ${esc(a.lastName)}</label>`).join("");
  saPreview(); saPreviewCount(); loadAlertLog();
}
function saPreview() {
  const t = $("#sa-title").value.trim() || "Title", m = $("#sa-msg").value.trim() || "Your message";
  $("#sa-n").textContent = `${$("#sa-msg").value.length} / 180`;
  $("#sa-prev").innerHTML = `<div class="sa-nt"><img src="icon-192.png" alt="" width="30" height="30"><div><b>📣 ${esc(t)} <span>now</span></b><p>${esc(m)}</p></div></div>`;
}
function saPreviewCount() {
  clearTimeout(sa.prevTimer);
  $("#sa-sum").textContent = "Counting…";
  sa.prevTimer = setTimeout(async () => {
    try {
      const j = await alertPost({ kind: "announce", preview: true, to: saAudience() });
      const label = sa.to === "all" ? "everyone" : sa.to === "loc" ? `${sa.val} families` : sa.to === "ids" ? `${sa.ids.length} picked archer${sa.ids.length === 1 ? "" : "s"}` : `${sa.to === "group" ? "team group" : "division"} ${sa.val}`;
      $("#sa-sum").innerHTML = `Goes to <b>${esc(label)}</b> · <b>${j.families}</b> famil${j.families === 1 ? "y has" : "ies have"} alerts on (<b>${j.phones}</b> phone${j.phones === 1 ? "" : "s"}).${j.families ? "" : " Nobody here has alerts on yet."}`;
    } catch (err) { $("#sa-sum").textContent = "Couldn't count: " + err.message; }
  }, 350);
}
async function loadAlertLog() {
  let rows = [];
  try { rows = (await getDocs(query(collection(db, "alertlog"), orderBy("at", "desc")))).docs.slice(0, 15).map((d) => ({ id: d.id, ...d.data() })); } catch { /* */ }
  const when = (x) => { const d = x.sendAt ? new Date(x.sendAt) : x.at && x.at.toDate ? x.at.toDate() : null; return d ? d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : ""; };
  $("#sa-log").innerHTML = rows.length ? rows.map((x) => `<li><b>📣 ${esc(x.title)}</b><span class="muted-s">${esc(x.toLabel || "")} · ${x.status === "scheduled" ? `⏰ sends ${esc(when(x))}` : x.status === "cancelled" ? "cancelled" : `${x.phones || 0} phone${x.phones === 1 ? "" : "s"} · ${esc(when(x))}`} · ${esc(String(x.by || "").split("@")[0])}</span>${x.status === "scheduled" ? `<button type="button" class="link-btn danger" data-sa-cancel="${esc(x.id)}">Cancel</button>` : ""}</li>`).join("")
    : `<li class="muted-s">Nothing sent yet.</li>`;
}
document.addEventListener("input", (e) => { if (e.target.id === "sa-title" || e.target.id === "sa-msg") saPreview(); });
document.addEventListener("change", (e) => {
  if (e.target.id === "sa-group" || e.target.id === "sa-div") { if (!e.target.value) return; sa.to = e.target.id === "sa-group" ? "group" : "division"; sa.val = e.target.value; loadSendAlert(); }
  if (e.target.closest && e.target.closest("#sa-pick")) { sa.ids = [...document.querySelectorAll("#sa-pick input:checked")].map((x) => x.value); $$("#sa-to [data-sa-to='ids'] em").forEach((x) => (x.textContent = sa.ids.length)); saPreviewCount(); }
  if (e.target.id === "sa-when") $("#sa-at").hidden = e.target.value !== "later";
});
document.addEventListener("click", async (e) => {
  const c = e.target.closest("[data-sa-to]");
  if (c) { sa.to = c.dataset.saTo; sa.val = c.dataset.saVal || ""; return loadSendAlert(); }
  const lk = e.target.closest("[data-sa-link]");
  if (lk) { sa.link = lk.dataset.saLink; $$("[data-sa-link]").forEach((x) => x.classList.toggle("on", x === lk)); $("#sa-url").hidden = sa.link !== "url"; return; }
  const cx = e.target.closest("[data-sa-cancel]");
  if (cx) { try { await alertPost({ kind: "cancel", id: cx.dataset.saCancel }); flash("Scheduled alert cancelled."); loadAlertLog(); } catch (err) { flash("Couldn't cancel: " + err.message, "err"); } return; }
  if (!e.target.closest("#sa-send")) return;
  const title = $("#sa-title").value.trim(), body = $("#sa-msg").value.trim();
  if (!title || !body) return flash("Add a title and a message.", "err");
  if (sa.to === "ids" && !sa.ids.length) return flash("Pick at least one archer.", "err");
  let link = sa.link;
  if (link === "url") { link = $("#sa-url").value.trim(); if (!/^https:\/\/\S+$/.test(link)) return flash("Links must start with https://", "err"); }
  let sendAt = 0;
  if ($("#sa-when").value === "later") { sendAt = new Date($("#sa-at").value).getTime(); if (!sendAt || sendAt < Date.now() + 5 * 60e3) return flash("Pick a time at least a few minutes from now.", "err"); }
  const toLabel = sa.to === "all" ? "Everyone" : sa.to === "ids" ? `${sa.ids.length} archer${sa.ids.length === 1 ? "" : "s"}` : sa.val;
  const btn = e.target.closest("#sa-send"); btn.disabled = true;
  try {
    const pre = await alertPost({ kind: "announce", preview: true, to: saAudience() });
    if (!confirm(sendAt ? `Schedule "${title}" for ${new Date(sendAt).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}?\n\nRight now that's ${pre.phones} phone${pre.phones === 1 ? "" : "s"} (${toLabel}).` : `Send "${title}" to ${pre.phones} phone${pre.phones === 1 ? "" : "s"} now (${toLabel})?`)) return;
    const j = await alertPost({ kind: "announce", to: saAudience(), toLabel, title: title.slice(0, 60), body: body.slice(0, 180), link, sendAt });
    flash(j.scheduled ? "Scheduled. It goes out within the hour after the time you picked." : `Sent to ${j.phones} phone${j.phones === 1 ? "" : "s"}.`);
    $("#sa-title").value = ""; $("#sa-msg").value = ""; saPreview(); loadAlertLog();
  } catch (err) { flash("Couldn't send: " + err.message, "err"); } finally { btn.disabled = false; }
});

const rosterId = (a) => slug(`${a.firstName} ${a.lastName} ${a.division}`) || "archer-" + Date.now();

// My Archers (parent sign-in): each roster entry carries loginEmail, the parent email in lower case.
// The database only lets a signed-in parent read the roster entries whose loginEmail is their own email.
async function syncLoginEmails() {
  const batch = writeBatch(db);
  let n = 0;
  for (const a of roster) {
    const want = String(a.email || "").trim().toLowerCase();
    const ok = want.includes("@") ? want : "";
    if ((a.loginEmail || "") === ok) continue;
    a.loginEmail = ok;
    batch.set(doc(db, "roster", a.id), { loginEmail: ok }, { merge: true });
    if (++n >= 400) break;
  }
  if (n) await batch.commit();
}
/* Pin history, auto-pin notes and the OrgMyRange undo copy live in rosterhist/{id}, off the main roster record.
   Until the old copies are removed from roster, both are combined here. */
const stableKey = (o) => JSON.stringify(o && typeof o === "object" ? Object.keys(o).sort().map((k) => [k, o[k] && o[k].seconds != null ? o[k].seconds : o[k]]) : o);
function histMerge(a, h) {
  if (!h) return a;
  if (Array.isArray(h.pinLog) && h.pinLog.length) { const seen = new Set(), out = [];
    for (const e of [...(a.pinLog || []), ...h.pinLog]) { const k = stableKey(e); if (!seen.has(k)) { seen.add(k); out.push(e); } }
    a.pinLog = out; }
  if (Array.isArray(h.pinAuto) && h.pinAuto.length) a.pinAuto = [...new Set([...(a.pinAuto || []), ...h.pinAuto])];
  if (h.omPrev && h.omImportId && h.omImportId === a.omImportId) a.omPrev = h.omPrev;
  return a;
}
async function loadRoster(republish) {
  if (!loadRoster.settingsDone) { loadRoster.settingsDone = true; await loadTeamSettings(); }
  const snap = await getDocs(collection(db, "roster"));
  roster = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => norm(a.lastName + a.firstName).localeCompare(norm(b.lastName + b.firstName)));
  try { const hs = new Map((await getDocs(collection(db, "rosterhist"))).docs.map((d) => [d.id, d.data()])); for (const a of roster) histMerge(a, hs.get(a.id)); } catch { /* none yet */ }
  await mergeMoney();
  if (!loadRoster.backfilled) { loadRoster.backfilled = true; if (await backfillMembership().catch(() => false)) return loadRoster(republish); }
  await syncLoginEmails().catch(() => {});
  await cutMapGet().catch(() => {});
  renderRoster();
  if (!$("#panel-members").hidden) renderMembers();
  if (!$("#panel-inbox").hidden) renderInbox();
  // After an edit or removal, refresh the public copy so a changed name or a removed archer doesn't linger.
  if (republish) await publishTeam().catch(() => flash("The public team page didn't update. Try again.", "err"));
  publishPublicKeys().then(() => photoSubs.length && refreshPendingPhotos()).catch(() => {});
  if (!loadRoster.reqsDone) { loadRoster.reqsDone = true; processTourReqs().catch(() => {}); loadEventReqs().catch(() => {}); loadFamilyTournaments().catch(() => {}); }
  loadAccess().catch(() => {});
  loadLeaderboard().catch(() => {});
  if (!loadRoster.tpDone) { loadRoster.tpDone = true; autoTournamentPins().catch(() => {}); }
  if (!loadRoster.stDone) { loadRoster.stDone = true; syncPublicStates().catch(() => {}); }
  if (!loadRoster.ccDone) { loadRoster.ccDone = true; loadCoachChallenges().then(renderCoachChallenges).catch(() => {}); }
}
// Tournaments parents sent from My Archers (live-scoring ones). Added to Tournaments and published to the
// Results page (every SPIDERx archer's score) as soon as a coach opens this page.
async function processTourReqs() { await loadFamilyTournaments(); }
// Approve one live-scoring tournament a family sent: add it to Tournaments and publish every SPIDERx archer's score.
async function approveTourReq(r) {
  const id = `${r.source}-${r.extId}`;
  const tsnap = await getDoc(doc(db, "tournaments", id));
  if (tsnap.exists()) { await setDoc(doc(db, "tourreqs", r.id), { status: "exists", doneAt: serverTimestamp() }, { merge: true }); return `${r.name} was already in Tournaments.`; }
  const { meta, sections } = await pullResults({ id, name: r.name, source: r.source, extId: r.extId });
  const t = { id, source: r.source, extId: String(r.extId), name: (meta && meta.name) || r.name, location: (meta && meta.location) || r.location || "",
    startDate: (meta && meta.startDate) || r.startDate || "", endDate: (meta && meta.endDate) || "" };
  await setDoc(doc(db, "tournaments", id), { source: t.source, extId: t.extId, name: t.name, location: t.location, startDate: t.startDate, endDate: t.endDate,
    addedBy: "parent: " + (r.email || "") + " · approved by " + auth.currentUser.email, addedAt: serverTimestamp() });
  await publishResults(t, sections);
  $("#pub-tools").hidden = true;
  await setDoc(doc(db, "tourreqs", r.id), { status: "added", doneAt: serverTimestamp(), doneBy: auth.currentUser.email }, { merge: true });
  return `Approved: ${t.name} is in Tournaments and on the Results page.`;
}

// Sign-ups marked Paid/Verified before the Membership column existed never wrote the membership onto the
// roster. Copy it over once per visit for any linked archer that is still missing it.
async function backfillMembership() {
  const snap = await getDocs(collection(db, "signups"));
  const byId = new Map(roster.map((r) => [r.id, r]));
  const batch = writeBatch(db);
  let n = 0;
  for (const d of snap.docs) {
    const s = d.data();
    if (s.status !== "paid" && s.status !== "invited") continue;
    for (const id of s.rosterIds || []) {
      const r = byId.get(id);
      if (!r || r.memberStatus || r.unpaidAt) continue; // a coach set this archer to Not paid: leave it that way
      batch.set(doc(db, "roster", id), {
        membership: s.membership || "", plan: s.plan || "", memberStatus: s.kind === "existing" ? "verified" : "paid",
        memberCheckedBy: s.paidBy || auth.currentUser.email, memberCheckedAt: s.paidAt || serverTimestamp(),
        ...(s.paidDate ? { paidDate: s.paidDate } : {}), ...(s.expiresDate ? { expiresDate: s.expiresDate } : {})
      }, { merge: true });
      n++;
    }
  }
  if (n) await batch.commit();
  return n > 0;
}

/* ---------- Public fingerprints ----------
   "Find my archer" on the Join page and the photo release both work from scrambled keys (SHA-256), so the
   public site never sees the roster:
   • site/memberKeys: one key per (parent email or phone, archer name) pair.
   • site/photoblock: one key per archer whose parent did NOT give a photo release; the public pages swap
     those archers' photos for the spider logo. */
const KEY_SALT = "spiderx-v1";
async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function contactKeys(a) {
  const out = new Set();
  String(a.email || "").toLowerCase().split(/[\s,;/]+/).forEach((e) => { if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) out.add(e); });
  String(a.phone || "").split(/[,;/]|\bor\b/i).forEach((p) => { const d = p.replace(/\D/g, ""); if (d.length >= 10) out.add(d.slice(-10)); });
  return [...out];
}
const photoNk = (a) => {
  const w = `${a.firstName || ""} ${a.lastName || ""}`.trim().split(/\s+/);
  return w[0] ? (w[0] + w[w.length - 1]).toLowerCase().normalize("NFD").replace(/[^a-z]/g, "") : "";
};
let keyToRoster = new Map();
async function buildKeyMap() {
  const m = new Map();
  for (const a of roster) for (const c of contactKeys(a)) m.set(await sha256(`${KEY_SALT}|${c}|${nameKey(a.firstName, a.lastName)}`), a.id);
  keyToRoster = m;
  return m;
}
async function publishPublicKeys() {
  const m = await buildKeyMap();
  const blocked = await Promise.all(roster.filter((a) => a.photoRelease === false && photoNk(a)).map((a) => sha256("photo|" + photoNk(a))));
  await Promise.all([
    setDoc(doc(db, "site", "memberKeys"), { keys: [...m.keys()], updatedAt: serverTimestamp() }),
    setDoc(doc(db, "site", "photoblock"), { keys: [...new Set(blocked)], updatedAt: serverTimestamp() }),
    setDoc(doc(db, "site", "pinlevels"), { levels: pinLevelsFor(m), updatedAt: serverTimestamp() }),
    publishNameKeys()
  ]);
}
/* Scrambled archer names (roster, other names an archer goes by, and sign-ups still being processed) for the
   My Archers "Request access" form: a family asking for an archer who isn't on the team is sent to Join the team. */
async function publishNameKeys() {
  if (!roster.length) return;
  const names = new Set();
  for (const a of roster) {
    names.add(nameKey(a.firstName, a.lastName));
    for (const al of Array.isArray(a.resAlias) ? a.resAlias : []) names.add(nameKey(al, ""));
    if (a.nickname) names.add(nameKey(a.nickname, a.lastName));
  }
  for (const sg of signups || []) if (sg && !["declined", "removed"].includes(sg.status)) for (const x of sg.archers || []) names.add(nameKey(x.first, x.last));
  names.delete("");
  const keys = [...new Set(await Promise.all([...names].map((n) => sha256(`${KEY_SALT}|name|${n}`))))].sort();
  const old = await getDoc(doc(db, "site", "nameKeys")).catch(() => null);
  if (old && old.exists() && JSON.stringify(old.data().keys || []) === JSON.stringify(keys)) return;
  await setDoc(doc(db, "site", "nameKeys"), { keys, updatedAt: serverTimestamp() });
}

const BADGES = ["Elite", "Gold", "Platinum"]; // order shown to coaches
// Membership confirmed through the Sign-ups tab (Paid or Verified), with plan and date.
const isMember = (a) => a.memberStatus === "verified" || a.memberStatus === "paid" || a.memberStatus === "waived";
const money = (n) => (n == null || n === "" || isNaN(+n)) ? "" : "$" + (+n % 1 ? (+n).toFixed(2) : String(+n));
const perPlan = (p) => p === "monthly" ? "/mo" : p === "yearly" ? "/yr" : "";
/* ---------- Date paid ----------
   Stored as "YYYY-MM-DD" (paidDate) on the roster and the sign-up. Monthly plans charge on that day each month
   for 12 months; yearly plans renew a year later. */
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseYmd = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ""); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
const fmtDate = (d, year = true) => d.toLocaleDateString("en-US", year ? { month: "short", day: "numeric", year: "numeric" } : { month: "short", day: "numeric" });
function addMonths(d, n) { const day = d.getDate(); const r = new Date(d.getFullYear(), d.getMonth() + n, 1); r.setDate(Math.min(day, new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate())); return r; }
function nextCharge(d) { const today = new Date(); today.setHours(0, 0, 0, 0); for (let i = 0; i < 12; i++) { const c = addMonths(d, i); if (c >= today) return c; } return null; }
function scheduleText(plan, v) {
  const d = parseYmd(v);
  if (!d) return "";
  if (plan === "yearly") return `Renews ${fmtDate(addMonths(d, 12))}.`;
  if (plan === "monthly") {
    const last = addMonths(d, 11), nxt = nextCharge(d);
    return `Charges on the ${ordinal(d.getDate())} of each month${d.getDate() > 28 ? " (or the last day of shorter months)" : ""}: 12 payments, the last one ${fmtDate(last)}.${nxt ? ` Next: ${fmtDate(nxt)}.` : " All 12 payments are done."}`;
  }
  return "";
}
let paidResolve = null, paidMoney = false;
// Membership end: a year from the date paid unless a coach sets another date.
const defaultExpiry = (paid) => { const d = parseYmd(paid); return d ? ymd(addMonths(d, 12)) : ""; };
// Monthly payments are recurring: assume each month's charge went through, so a "paid through" date that has passed
// rolls forward a month at a time to the current period. The head admin confirms with the OrgMyRange import every few weeks.
function rollPaid(d, cap) {
  if (!d) return null;
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  let x = new Date(d), i = 0;
  while (x < t0 && i++ < 60) { const day = x.getDate(); x = new Date(x.getFullYear(), x.getMonth() + 1, 1); x.setDate(Math.min(day, new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate())); }
  if (cap && x > cap) x = new Date(cap);
  return x;
}
const expiryOf = (a) => a.expiresDate || defaultExpiry(a.paidDate);
const EXPIRING_DAYS = 30;
function expiryState(v) {
  const d = parseYmd(v);
  if (!d) return "";
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.round((d - today) / 864e5);
  return days < 0 ? "expired" : days <= EXPIRING_DAYS ? "soon" : "ok";
}
// Resolves to { paidDate, expiresDate } or null when cancelled.
function askPaidDate({ title, summary = "", plan = "", initial = "", expires = "", ok = "Save", okWaived = "", family = [], money: m = null }) {
  $("#paid-money").hidden = !m;
  paidMoney = !!m;
  if (m) {
    $("#paid-waived").checked = !!m.feeWaived;
    $("#paid-waive-reason").value = m.waiveReason || "";
    $("#paid-fee").value = m.teamFee ?? "";
    $("#paid-plan").value = m.plan || "";
    $("#paid-range").value = m.rangeFee ?? "";
    $("#paid-range-plan").value = m.rangePlan || "";
  }
  $("#paid-range-wrap").hidden = !canMoney;
  $("#paid-money-note").textContent = canMoney ? "Amounts are seen only by coaches with money access, never on the website. The family checkbox above copies the dates, plans and fee waived, not the amounts."
    : "Dollar amounts are entered by coaches with money access.";
  const waiveUi = () => {
    const w = !!m && $("#paid-waived").checked;
    $("#paid-fee-wrap").hidden = w || !canMoney; $("#paid-reason-wrap").hidden = !w || !canMoney;
    $("#paid-date-label").textContent = w ? "Membership starts" : "Date paid (first payment in OrgMyRange)";
    if (okWaived) $("#paid-ok").textContent = w ? okWaived : ok;
  };
  $("#paid-waived").onchange = waiveUi;
  waiveUi();
  $("#paid-family-wrap").hidden = !family.length;
  $("#paid-family").checked = true;
  $("#paid-family-names").textContent = family.join(", ");
  $("#paid-title").textContent = title;
  $("#paid-summary").textContent = summary;
  $("#paid-summary").hidden = !summary;
  const today = ymd(new Date());
  $("#paid-date").value = initial || today;
  $("#paid-date").max = today;
  // The end date follows the paid date until the coach changes it by hand.
  let custom = !!expires && expires !== defaultExpiry(initial || today);
  $("#paid-expires").value = expires || defaultExpiry($("#paid-date").value);
  $("#paid-ok").textContent = ok;
  waiveUi();
  const hint = () => {
    $("#paid-hint").textContent = scheduleText(plan, $("#paid-date").value) || (plan ? "" : "No plan on file (monthly or yearly), so there's no schedule to show.");
    const st = expiryState($("#paid-expires").value);
    $("#paid-exp-hint").textContent = custom ? "Custom end date." + (st === "expired" ? " This date has already passed." : "") : "A year from the date paid. Change it if their membership ends on a different day.";
    $("#paid-exp-reset").hidden = !custom;
  };
  $("#paid-date").oninput = () => { if (!custom) $("#paid-expires").value = defaultExpiry($("#paid-date").value); hint(); };
  $("#paid-expires").oninput = () => { custom = $("#paid-expires").value !== defaultExpiry($("#paid-date").value); hint(); };
  $("#paid-exp-reset").onclick = () => { custom = false; $("#paid-expires").value = defaultExpiry($("#paid-date").value); hint(); };
  hint();
  $("#paid-dialog").showModal();
  return new Promise((res) => { paidResolve = res; });
}
function closePaid(v) { $("#paid-dialog").close(); const r = paidResolve; paidResolve = null; if (r) r(v); }
$("#paid-cancel").addEventListener("click", () => closePaid(null));
$("#paid-dialog").addEventListener("cancel", () => closePaid(null));
$("#paid-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = $("#paid-date").value, x = $("#paid-expires").value;
  if (!parseYmd(v)) { $("#paid-date").focus(); return; }
  if (!parseYmd(x) || x <= v) { $("#paid-exp-hint").textContent = "The end date has to be after the date paid."; $("#paid-expires").focus(); return; }
  const out = { paidDate: v, expiresDate: x, applyFamily: !$("#paid-family-wrap").hidden && $("#paid-family").checked };
  if (paidMoney) {
    const num = (id) => { const t = $(id).value.trim(); return t === "" ? null : Math.round(parseFloat(t) * 100) / 100; };
    out.money = canMoney ? { feeWaived: $("#paid-waived").checked, waiveReason: $("#paid-waive-reason").value.trim(), teamFee: num("#paid-fee"),
      plan: $("#paid-plan").value, rangeFee: num("#paid-range"), rangePlan: $("#paid-range-plan").value }
      : { feeWaived: $("#paid-waived").checked, plan: $("#paid-plan").value, rangePlan: $("#paid-range-plan").value };
  }
  closePaid(out);
});

// "Email to pay": a ready-to-send Gmail message with the OrgMyRange payment steps. The coach reviews and sends it.
const isAdultRec = (a) => !!(a && (a.parentArcher || a.adult));
function payReason(a) {
  if (a.parentArcher) return "";
  if (!isMember(a)) return "unpaid";
  if (a.feeWaived) return "";
  const st = expiryState(expiryOf(a));
  return st === "expired" ? "expired" : st === "soon" ? "soon" : "";
}
function payMailUrl(a) {
  const kids = [a, ...familyOf(a)];
  const names = kids.map((k) => k.firstName);
  const who = names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1] : names[0];
  const n = Math.min(kids.length, 3);
  const plan = a.plan === "yearly" ? "yearly" : "monthly";
  const amount = a.teamFee != null ? `${money(a.teamFee)}${plan === "yearly" ? " a year" : " a month"}` : `${PRICES[plan][n - 1]}${plan === "yearly" ? " a year" : " a month"}`;
  const pkg = plan === "yearly" ? `New Yearly Team SPIDERx (${n} Archer)` : `New Team SPIDERx (${n} Archer)`;
  const exp = expiryOf(a), why = payReason(a);
  const line = why === "expired" ? `${who}'s Team SPIDERx membership ended on ${fmtDate(parseYmd(exp))}. To keep shooting with the team, please renew it.`
    : why === "soon" ? `${who}'s Team SPIDERx membership ends on ${fmtDate(parseYmd(exp))}. Please renew it before then so there's no gap.`
    : `We don't have a membership payment on file for ${who} yet. Please complete it so ${names.length > 1 ? "they're" : (a.firstName + " is")} all set on the team.`;
  const body = `Hi,

${line}

Membership: ${pkg}, ${amount}

How to pay in OrgMyRange:
1. Open ${ORGMYRANGE}
2. If you've never logged in, choose "Forgot my username and password" to set up your account.
3. Go to "Gift Cards / Range Time / Memberships / Range Passes".
4. Click "Buy a Range Pass or Membership" and choose "${pkg}".

Once it's paid, just reply to this email and we'll update ${names.length > 1 ? "their" : a.firstName + "'s"} membership.

Thank you!
Team SPIDERx Coaches`;
  const subject = why === "unpaid" ? `Team SPIDERx membership payment for ${who}` : `Time to renew ${who}'s Team SPIDERx membership`;
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(a.email || "")}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
function payMailLink(a) {
  if (!payReason(a) || !a.email) return "";
  const sent = a.payRemindedAt ? ` <span class="muted-s">· emailed ${fmtDate(new Date(a.payRemindedAt))}</span>` : "";
  return `<a class="linkbtn pay-mail" href="${esc(payMailUrl(a))}" target="_blank" rel="noopener" data-paymail="${esc(a.id)}">✉ Email to pay</a>${sent}`;
}
function memberCell(a) {
  if (a.parentArcher) return `<span class="member-parent">Adult · parent · free</span><div class="muted-s">Added on My Archers</div>`;
  if (!isMember(a)) return `<span class="muted-s">Not confirmed</span><button type="button" class="linkbtn" data-paydate="${esc(a.id)}">+ Set membership</button>${payMailLink(a)}`;
  const famN = familyOf(a).length;
  const plan = (a.plan === "yearly" ? "Yearly" : a.plan === "monthly" ? "Monthly" : "") + (famN ? ` family plan (${famN + 1} archers)` : "");
  const by = a.memberCheckedBy ? " by " + a.memberCheckedBy.split("@")[0] : "";
  const d = parseYmd(a.paidDate);
  const exp = expiryOf(a), st = expiryState(exp);
  let line, btn, expLine = "";
  if (d) {
    const extra = a.plan === "monthly" ? `bills the ${ordinal(d.getDate())}` : "";
    line = [plan, `${a.feeWaived ? "since" : "paid"} ${fmtDate(d)}`, extra].filter(Boolean).join(" · ");
    btn = `<button type="button" class="linkbtn" data-paydate="${esc(a.id)}" title="${esc(scheduleText(a.plan, a.paidDate))}">Edit membership</button>`;
  } else {
    line = [plan, "date paid not set"].filter(Boolean).join(" · ");
    btn = `<button type="button" class="linkbtn linkbtn-warn" data-paydate="${esc(a.id)}">+ Add dates</button>`;
  }
  if (exp) expLine = `<div class="exp exp-${st}">${st === "expired" ? "Expired" : "Expires"} ${fmtDate(parseYmd(exp))}${st === "soon" ? " · soon" : ""}</div>`;
  if (a.rangePaidThrough && parseYmd(a.rangePaidThrough)) {
    const rc = parseYmd(a.rangePaidThrough), rp = rollPaid(rc);
    expLine += `<div class="exp" title="Range monthly. Last confirmed by the OrgMyRange import: ${fmtDate(rc)}">Range paid through ${fmtDate(rp)}${rp > rc ? ` <span class="muted-s">· auto-pay, confirmed ${fmtDate(rc)}</span>` : ""}</div>`;
  }
  if (a.plan === "monthly" && a.paidThrough && parseYmd(a.paidThrough)) {
    const pc = parseYmd(a.paidThrough), pt = rollPaid(pc, parseYmd(expiryOf(a)));
    expLine = `<div class="exp" title="Monthly. Last confirmed by the OrgMyRange import: ${fmtDate(pc)}">Paid through ${fmtDate(pt)}${pt > pc ? ` <span class="muted-s">· auto-pay, confirmed ${fmtDate(pc)}</span>` : ""}</div>` + expLine;
  }
  const head = st === "expired" ? `<span class="member-exp">⚠ Expired</span>` : `<span class="member-ok" title="${esc((a.membership || "") + (by ? " · confirmed" + by : ""))}">✓ ${a.memberStatus === "verified" ? "Verified" : "Paid"}</span>`;
  const team = a.feeWaived ? `Team <strong>$0</strong> <span class="muted-s">(waived)</span>` : a.teamFee != null ? `Team <strong>${money(a.teamFee)}${perPlan(a.plan)}</strong>` : "";
  const range = a.rangeFee != null ? `Range <strong>${money(a.rangeFee)}${perPlan(a.rangePlan)}</strong>` : "";
  const amounts = team || range ? `<div class="mem-amt">${[team, range].filter(Boolean).join(" · ")}</div>` : "";
  const head2 = a.feeWaived && st !== "expired" ? `<span class="member-waived" title="${esc(a.waiveReason || "")}">✓ Fee waived</span>${a.waiveReason ? `<div class="muted-s">${esc(a.waiveReason)}</div>` : ""}` : head;
  const unpaid = canMoney && !a.feeWaived ? `<button type="button" class="linkbtn linkbtn-warn mem-unpaid" data-unpaid="${esc(a.id)}" title="Set this archer back to not paid">✕ Not paid</button>` : "";
  return `${head2}<div class="muted-s">${esc(line)}</div>${amounts}${expLine}${btn}${unpaid}${payMailLink(a)}`;
}
/* ---------- Families ----------
   Siblings on one family plan share a familyId. The site suggests siblings when archers share a parent email,
   phone or parent name; a coach confirms (Link) or dismisses (Not siblings, saved in notFamily). */
const familyOf = (a) => (a && a.familyId ? roster.filter((x) => x.id !== a.id && x.familyId === a.familyId) : []);
function contactSigs(a) {
  const out = [];
  const e = norm(a.email);
  if (e.includes("@")) out.push("e:" + e);
  const ph = String(a.phone || "").replace(/\D/g, "").slice(-10);
  if (ph.length === 10) out.push("p:" + ph);
  const pn = norm(a.parent);
  if (pn.includes(" ")) out.push("n:" + pn);
  return out;
}
function siblingSuggestions(a) {
  const mine = new Set(contactSigs(a));
  if (!mine.size) return [];
  return roster.filter((x) => x.id !== a.id && !(a.familyId && x.familyId === a.familyId)
    && !(a.notFamily || []).includes(x.id) && !(x.notFamily || []).includes(a.id)
    && contactSigs(x).some((k) => mine.has(k)));
}
const MEMBER_FIELDS = ["memberStatus", "plan", "membership", "paidDate", "expiresDate", "memberCheckedBy", "memberCheckedAt", "feeWaived", "rangePlan"];
// Make every archer in ids (plus anyone already in their families) one family. Archers without a confirmed
// membership pick up the family's membership and dates.
async function linkFamily(ids, keepId = "") {
  const all = new Set(ids);
  const fids = [...new Set(ids.map((id) => (roster.find((x) => x.id === id) || {}).familyId).filter(Boolean))];
  for (const f of fids) roster.filter((x) => x.familyId === f).forEach((x) => all.add(x.id));
  const members = [...all].map((id) => roster.find((x) => x.id === id)).filter(Boolean);
  const fid = keepId || fids[0] || "fam-" + Date.now().toString(36);
  const src = members.filter(isMember).sort((x, y) => String(y.paidDate || "").localeCompare(String(x.paidDate || "")))[0];
  const batch = writeBatch(db);
  const copied = [];
  for (const m of members) {
    const f = { familyId: fid, updatedAt: serverTimestamp() };
    if (src && m !== src && !isMember(m)) {
      for (const k of MEMBER_FIELDS) if (src[k] !== undefined) f[k] = src[k];
      copied.push(m.firstName);
    }
    batch.set(doc(db, "roster", m.id), f, { merge: true });
    Object.assign(m, f);
  }
  await batch.commit();
  renderRoster();
  publishPublicKeys().catch(() => {});
  return { members, copied, src };
}
async function unlinkFamily(ids) {
  const batch = writeBatch(db);
  for (const id of ids) {
    batch.set(doc(db, "roster", id), { familyId: "", updatedAt: serverTimestamp() }, { merge: true });
    const m = roster.find((x) => x.id === id);
    if (m) m.familyId = "";
  }
  await batch.commit();
}
async function notSiblings(aId, bId) {
  const batch = writeBatch(db);
  batch.set(doc(db, "roster", aId), { notFamily: arrayUnion(bId) }, { merge: true });
  batch.set(doc(db, "roster", bId), { notFamily: arrayUnion(aId) }, { merge: true });
  await batch.commit();
  for (const [x, y] of [[aId, bId], [bId, aId]]) {
    const m = roster.find((r) => r.id === x);
    if (m) m.notFamily = [...(m.notFamily || []), y];
  }
  renderRoster();
}
function familyCell(a) {
  const fam = familyOf(a);
  const sugg = siblingSuggestions(a);
  let html = "";
  if (fam.length) html += `<div class="fam">Family: ${fam.map((x) => esc(x.firstName)).join(", ")} <button type="button" class="linkbtn linkbtn-inline" data-fam-edit="${esc(a.id)}">Edit</button></div>`;
  for (const x of sugg) {
    const aA = isAdultRec(a), xA = isAdultRec(x), nm = `<strong>${esc(x.firstName)} ${esc(x.lastName)}</strong>`;
    const ask = aA && !xA ? `Parent of ${nm}?` : !aA && xA ? `Parent: ${nm}?` : aA && xA ? `Same family? ${nm}` : `Sibling? ${nm}`;
    html += `<div class="fam-sug">${ask} <button type="button" class="linkbtn linkbtn-inline" data-fam-link="${esc(a.id)}" data-fam-with="${esc(x.id)}">Link</button> · <button type="button" class="linkbtn linkbtn-inline linkbtn-muted" data-fam-no="${esc(a.id)}" data-fam-with="${esc(x.id)}">${aA || xA ? "Not family" : "Not siblings"}</button></div>`;
  }
  return html;
}

// Edit family: pick the siblings by hand.
let famEditing = null;
let rosterGroup = (() => { try { return localStorage.getItem("spx-roster-group") || "fam"; } catch { return "fam"; } })();
document.addEventListener("click", (e) => {
  const b = e.target.closest("#roster-group [data-rg]");
  if (!b) return;
  rosterGroup = b.dataset.rg;
  try { localStorage.setItem("spx-roster-group", rosterGroup); } catch { /* private mode */ }
  renderRoster();
});
function openFamily(a) {
  famEditing = a;
  $("#family-title").textContent = `Family: ${a.firstName} ${a.lastName}`;
  $("#family-search").value = "";
  famChecked = new Set(familyOf(a).map((x) => x.id));
  renderFamilyList();
  $("#family-dialog").showModal();
}
let famChecked = new Set();
function renderFamilyList() {
  const a = famEditing;
  const q = norm($("#family-search").value);
  const sugg = new Set(siblingSuggestions(a).map((x) => x.id));
  const list = roster.filter((x) => x.id !== a.id)
    .filter((x) => famChecked.has(x.id) || sugg.has(x.id) || (q && norm(x.firstName + " " + x.lastName).includes(q)))
    .sort((x, y) => (famChecked.has(y.id) - famChecked.has(x.id)) || (sugg.has(y.id) - sugg.has(x.id)));
  $("#family-list").innerHTML = list.length ? list.map((x) => `<label class="fam-row"><input type="checkbox" data-fam-pick="${esc(x.id)}" ${famChecked.has(x.id) ? "checked" : ""}> <span><strong>${esc(x.firstName)} ${esc(x.lastName)}</strong>${sugg.has(x.id) ? ` <span class="fam-tag">same parent contact</span>` : ""}${x.familyId && x.familyId !== a.familyId ? ` <span class="muted-s">(in another family)</span>` : ""}</span></label>`).join("")
    : `<p class="muted-s">${q ? "No archers match." : "Search for a brother or sister to add."}</p>`;
}
$("#family-search").addEventListener("input", renderFamilyList);
$("#family-list").addEventListener("change", (e) => {
  const c = e.target.closest("[data-fam-pick]");
  if (!c) return;
  if (c.checked) famChecked.add(c.dataset.famPick); else famChecked.delete(c.dataset.famPick);
});
$("#family-cancel").addEventListener("click", () => { $("#family-dialog").close(); famEditing = null; });
$("#family-save").addEventListener("click", async () => {
  const a = famEditing;
  if (!a) return;
  const before = familyOf(a).map((x) => x.id);
  const removed = before.filter((id) => !famChecked.has(id));
  try {
    if (removed.length) await unlinkFamily(removed);
    if (famChecked.size) {
      const { members, copied, src } = await linkFamily([a.id, ...famChecked], a.familyId || "");
      flash(`Family saved: ${members.map((x) => x.firstName).join(", ")}.${copied.length && src ? ` ${copied.join(", ")} now share${copied.length === 1 ? "s" : ""} ${src.firstName}'s membership and dates.` : ""}`);
    } else {
      if (a.familyId) await unlinkFamily([a.id, ...before]);
      renderRoster();
      flash(`${a.firstName} isn't linked to a family.`);
    }
  } catch (err) { flash("Couldn't save the family: " + err.message, "err"); }
  $("#family-dialog").close();
  famEditing = null;
});

let rosterFilter = "all";
// Same list families see in My Archers' "Finish your info" card: birthday, state, a WhatsApp number.
const missingInfo = (a) => a.parentArcher ? [] : [!/^\d{4}-\d{2}-\d{2}$/.test(String(a.birthDate || "")) && "birthday", !a.state && "state",
  !(Array.isArray(a.whatsapp) && a.whatsapp.some((c) => c && c.phone)) && "WhatsApp"].filter(Boolean);
// Roster → Monthly income: what current members pay per month (yearly payments spread over 12 months).
const perMonth = (amt, plan) => (amt == null || isNaN(+amt) ? 0 : plan === "yearly" ? +amt / 12 : +amt);
const activeMember = (a) => isMember(a) && expiryState(expiryOf(a)) !== "expired";
const feeCovered = (a) => a.feeWaived || a.teamFee != null || familyOf(a).some((f) => f.teamFee != null);
function renderMoney() {
  const box = $("#money-body");
  if (!box || !canMoney) return;
  const act = roster.filter(activeMember);
  const t = { mo: 0, yrPaid: 0, yrN: 0, moN: 0 }, r = { mo: 0, yrPaid: 0, yrN: 0, moN: 0 };
  const add = (o, amt, plan) => {
    if (amt == null || isNaN(+amt)) return;
    if (plan === "yearly") { o.yrPaid += +amt; o.yrN++; } else { o.mo += +amt; o.moN++; }
  };
  for (const a of act) { if (!a.feeWaived) add(t, a.teamFee, a.plan); add(r, a.rangeFee, a.rangePlan); }
  const monthOf = (o) => o.mo + o.yrPaid / 12, yearOf = (o) => o.mo * 12 + o.yrPaid;
  const waived = act.filter((a) => a.feeWaived).length;
  const missing = act.filter((a) => !feeCovered(a)).length;
  const $f = (n) => "$" + Math.round(n).toLocaleString("en-US");
  const split = (o) => [o.moN ? `${$f(o.mo)}/mo from ${o.moN} monthly plan${o.moN > 1 ? "s" : ""}` : "", o.yrN ? `${$f(o.yrPaid)} paid yearly by ${o.yrN} plan${o.yrN > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ") || "No amounts entered yet";
  const tile = (label, o, sub, cls = "") => `<div class="money-tile ${cls}"><span>${label}</span>
      <div class="money-pair"><strong>${$f(monthOf(o))}<small>/mo</small></strong><strong class="money-yr">${$f(yearOf(o))}<small>/yr</small></strong></div><em>${sub}</em></div>`;
  const tot = { mo: t.mo + r.mo, yrPaid: t.yrPaid + r.yrPaid };
  box.innerHTML = `<div class="money-tiles">
      ${tile("Team SPIDERx fees", t, split(t))}
      ${tile("Range fees", r, split(r))}
      ${tile("Total", tot, `Monthly plans ${$f(tot.mo)}/mo + yearly plans ${$f(tot.yrPaid)}/yr`, "money-total")}
    </div>
    <p class="muted-s money-note">${act.length} current member${act.length === 1 ? "" : "s"} · ${waived} fee waived${missing ? ` · <strong class="money-miss">${missing} with no team fee entered</strong> <button type="button" class="linkbtn linkbtn-inline" data-money-missing>Show them</button> (open Edit membership to add the amount)` : " · every member has an amount entered"}. /mo spreads yearly payments over 12 months; /yr is a full year of every plan. Expired memberships aren't counted.</p>`;
}

function renderRoster() {
  if (document.getElementById("panel-payments") && !$("#panel-payments").hidden) setTimeout(renderPayments, 0);
  payBadge();
  renderMoney();
  const q = norm($("#roster-search").value);
  const pass = (a) => rosterFilter === "all" || (rosterFilter === "shown" ? a.publicShow === true : rosterFilter === "hidden" ? a.publicShow !== true
    : rosterFilter === "member" ? isMember(a) : rosterFilter === "nomember" ? !isMember(a)
    : rosterFilter === "expiring" ? isMember(a) && ["soon", "expired"].includes(expiryState(expiryOf(a)))
    : rosterFilter === "noamount" ? activeMember(a) && !feeCovered(a)
    : rosterFilter === "family" ? familyOf(a).length > 0 : rosterFilter === "siblings" ? siblingSuggestions(a).length > 0
    : rosterFilter === "usa" ? a.usaTeam === true : rosterFilter === "photo" ? hasPhoto(a) : rosterFilter === "nophoto" ? !hasPhoto(a)
    : rosterFilter === "waived" ? a.feeWaived === true && isMember(a) : rosterFilter === "adults" ? isAdultRec(a)
    : rosterFilter === "missing" ? missingInfo(a).length > 0 : rosterFilter === "paused" ? a.paused === true
    : rosterFilter === "noloc" ? !a.teamLoc : rosterFilter.startsWith("loc:") ? a.teamLoc === rosterFilter.slice(4) : a.badge === rosterFilter);
  const rows = roster.filter((a) => pass(a) && (!q || norm([a.firstName, a.lastName, a.division, a.ageClass, a.group, a.club, a.badge].join(" ")).includes(q)));
  const shown = roster.filter((a) => a.publicShow === true).length;
  $("#team-pub-count").textContent = `${shown} of ${roster.length} archer${roster.length === 1 ? "" : "s"} shown`;
  const counts = { all: roster.length, shown, hidden: roster.length - shown };
  for (const b of BADGES) counts[b] = roster.filter((a) => a.badge === b).length;
  counts.member = roster.filter(isMember).length;
  counts.nomember = roster.length - counts.member;
  counts.family = roster.filter((a) => familyOf(a).length > 0).length;
  counts.usa = roster.filter((a) => a.usaTeam === true).length;
  counts.photo = roster.filter(hasPhoto).length;
  counts.nophoto = roster.length - counts.photo;
  counts.waived = roster.filter((a) => a.feeWaived === true && isMember(a)).length;
  counts.adults = roster.filter(isAdultRec).length;
  counts.noloc = roster.filter((a) => !a.teamLoc).length;
  locFilterButtons(counts);
  counts.siblings = roster.filter((a) => siblingSuggestions(a).length > 0).length;
  counts.expiring = roster.filter((a) => isMember(a) && ["soon", "expired"].includes(expiryState(expiryOf(a)))).length;
  $$("#roster-filter [data-rf]").forEach((c) => { c.setAttribute("aria-pressed", c.dataset.rf === rosterFilter); c.dataset.n = counts[c.dataset.rf]; });
  const fb = $(`#roster-filter [data-rf="${CSS.escape(rosterFilter)}"]`);
  $("#filter-n").textContent = rosterFilter === "all" ? "" : " · 1";
  $("#filter-chip").hidden = rosterFilter === "all";
  $("#filter-chip").innerHTML = rosterFilter === "all" ? "" : `<button type="button" class="filter-chip" data-rf="all" aria-label="Clear filter">${esc(fb ? fb.textContent.trim() : rosterFilter)} ✕</button>`;
  $("#roster-count").textContent = `${roster.length} archer${roster.length === 1 ? "" : "s"}`;
  // Group by family (default): kids first, then any parent who shoots, indented under them. A–Z is the plain list.
  const byFam = rosterGroup !== "az";
  $$("#roster-group [data-rg]").forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.rg === "fam") === byFam)));
  const nameKey = (a) => norm(`${a.lastName} ${a.firstName}`);
  let list = rows.map((a) => ({ a, cls: "" }));
  if (byFam) {
    const groups = new Map(), loose = [];
    for (const a of rows) {
      const key = a.familyId && familyOf(a).length ? "f:" + a.familyId : null;
      if (!key && a.parentArcher) { loose.push(a); continue; }
      const k = key || "s:" + a.id;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(a);
    }
    const ordered = [...groups.values()].map((g) => {
      const kids = g.filter((a) => !isAdultRec(a)).sort((x, y) => nameKey(x).localeCompare(nameKey(y)));
      const adults = g.filter(isAdultRec).sort((x, y) => nameKey(x).localeCompare(nameKey(y)));
      return { kids, adults, key: nameKey(kids[0] || adults[0]) };
    }).sort((x, y) => x.key.localeCompare(y.key));
    list = [];
    for (const g of ordered) {
      const all = [...g.kids, ...g.adults], multi = all.length > 1;
      if (multi) {
        const ln = [...new Set(all.map((a) => a.lastName).filter(Boolean))].join(" / ");
        const nk = g.kids.length, na = g.adults.length;
        list.push({ head: `${ln} family · ${[nk ? `${nk} archer${nk > 1 ? "s" : ""}` : "", na ? `${na} ${g.kids.length ? `parent${na > 1 ? "s" : ""} who shoot${na > 1 ? "" : "s"}` : `adult${na > 1 ? "s" : ""}`}` : ""].filter(Boolean).join(" · ")}` });
      }
      all.forEach((a, i) => list.push({ a, cls: [multi && i === 0 ? "fg-first" : "", !multi ? "fg-solo" : "", g.kids.length && isAdultRec(a) ? "fg-ind" : ""].filter(Boolean).join(" ") }));
    }
    if (loose.length) {
      list.push({ head: "Not linked to a family yet · tap Family to link them to their kids" });
      loose.sort((x, y) => nameKey(x).localeCompare(nameKey(y))).forEach((a) => list.push({ a, cls: "fg-loose" }));
    }
  }
  $("#roster-body").innerHTML = rows.length ? list.map(({ a, cls, head }) => head ? `<tr class="fg-head"><td colspan="11">${esc(head)}</td></tr>` : `
    <tr class="${cls}">
      <td><div class="rname">${photoThumb(a)}<div><strong>${esc(a.firstName)} ${esc(a.lastName)}</strong>${a.division ? `<span class="rdiv">${esc(a.division)}</span>` : ""}${a.parentArcher ? ` <span class="parent-tag">Adult · parent</span>` : a.adult ? ` <span class="parent-tag">Adult</span>` : ""}${a.photoRelease === false ? ` <span class="nophoto-tag">No photo release</span>` : ""}<div>${photoTag(a)}</div></div></div>${familyCell(a)}</td>
      <td>${memberCell(a)}</td>
      <td><span class="switch-wrap"><button type="button" class="switch" role="switch" aria-checked="${a.publicShow === true}" data-show="${esc(a.id)}" aria-label="Show ${esc(a.firstName)} ${esc(a.lastName)} on the public team page"><span></span></button>${a.publicShow === true ? "Shown" : "Hidden"}</span></td>
      <td><span class="switch-wrap"><button type="button" class="switch switch-usa" role="switch" aria-checked="${a.usaTeam === true}" data-usa="${esc(a.id)}" aria-label="${esc(a.firstName)} ${esc(a.lastName)} is on Team USA"><span></span></button>${a.usaTeam === true ? `<img class="usa-star-sm" src="images/team-usa-star.webp" alt="">${esc(a.usaYear || "")}` : "No"}</span></td>
      <td><select class="pr-select pr-${a.photoRelease === true ? "yes" : a.photoRelease === false ? "no" : "unknown"}" data-pr="${esc(a.id)}" aria-label="Photo release for ${esc(a.firstName)} ${esc(a.lastName)}"><option value="" ${a.photoRelease == null ? "selected" : ""}>Not on file</option><option value="yes" ${a.photoRelease === true ? "selected" : ""}>Photo OK</option><option value="no" ${a.photoRelease === false ? "selected" : ""}>No photo release</option></select></td>
      <td class="td-badge"><span class="badge-pick" role="radiogroup" aria-label="Badge for ${esc(a.firstName)} ${esc(a.lastName)}">${BADGES.map((b) => `<button type="button" role="radio" class="badge-btn badge-${b.toLowerCase()}" aria-checked="${a.badge === b}" data-badge="${b}" data-aid="${esc(a.id)}">${b}</button>`).join("")}</span></td>
      <td>${esc(a.division)}</td><td>${esc(a.group)}</td>
      <td>${esc(a.parent)}</td>
      <td>${a.phone ? `<a href="tel:${esc(a.phone)}">${esc(a.phone)}</a>` : ""}</td>
      <td class="row-actions"><button class="link-btn" data-edit="${esc(a.id)}">Edit</button><button class="link-btn" data-score="${esc(a.id)}">+ Score</button><button class="link-btn" data-fam-edit="${esc(a.id)}">Family</button>${a.email ? `<a class="link-btn" href="myarchers.html?view=${encodeURIComponent(a.id)}" target="_blank" rel="noopener">Parent view ↗</a>` : ""}<button class="link-btn danger" data-del="${esc(a.id)}">Remove</button></td>
    </tr>`).join("") : `<tr><td colspan="11" class="empty">${roster.length ? "No archers match." : "No archers yet. Import a file or add one."}</td></tr>`;
}
$("#roster-search").addEventListener("input", renderRoster);

/* ---------- Public team page ----------
   Coaches pick who appears (off by default) and give each archer at most one badge.
   Only the names, division and badge of archers switched on are copied to the public
   "site/team" document; the rest of the roster never leaves the coach-only collection. */
let teamSettings = { nameMode: "full", detail: "full", pinsShow: false, pinsBoard: true, pinsTeam: true };
async function loadTeamSettings() {
  try {
    const snap = await getDoc(doc(db, "site", "team"));
    if (snap.exists()) teamSettings = { ...teamSettings, ...(snap.data().settings || {}) };
  } catch (e) { /* first use */ }
  $("#team-name-mode").value = teamSettings.nameMode;
  $("#team-detail").value = teamSettings.detail;
}
function publicName(a) {
  const first = String(a.firstName || "").trim(), last = String(a.lastName || "").trim();
  return teamSettings.nameMode === "initial" ? `${first} ${last ? last[0].toUpperCase() + "." : ""}`.trim() : `${first} ${last}`.trim();
}
// Roster photo status: on their card (uploaded or built-in), a parent photo waiting, or none.
const defaultPhoto = (a) => (window.DEFAULT_PHOTOS || {})["elite-" + slug(`${a.firstName} ${a.lastName}`)];
// The new player-card image (the archer cut out of their photo), same choice as the Our Team page.
function cutOf(a) {
  const m = cutMapCache || {};
  return (a.photoUrl && (a.cutUrl || m[a.photoUrl])) || m[defaultPhoto(a)] || "";
}
const hasPhoto = (a) => !!cutOf(a);
let pendingPhotoIds = new Set();
const CAM = `<svg class="cam" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M4 7h3l2-3h6l2 3h3v13H4z"/><circle cx="12" cy="13" r="4"/></svg>`;
function photoThumb(a) {
  if (hasPhoto(a)) return `<span class="rthumb rthumb-ok rthumb-cut"><img src="${esc(cutOf(a))}" alt="" loading="lazy"></span>`;
  return `<span class="rthumb ${pendingPhotoIds.has(a.id) ? "rthumb-wait" : ""}">${CAM}</span>`;
}
function photoTag(a) {
  const wait = pendingPhotoIds.has(a.id);
  if (hasPhoto(a)) return `<span class="ptag ptag-ok">${CAM} Photo on card${wait ? " · new one waiting" : ""}</span>`;
  if (wait) return `<span class="ptag ptag-wait">${CAM} Parent photo waiting</span>`;
  return `<span class="ptag">${CAM} No photo</span>`;
}
// Photo used for an archer: one a coach uploaded on the roster, else their Elite card, else the spider logo.
function archerPhoto(a) {
  return a.photoUrl || (window.DEFAULT_PHOTOS || {})["elite-" + slug(`${a.firstName} ${a.lastName}`)] || "images/spider-logo.png";
}
// Public page order: Platinum, Gold, Elite, then archers with no badge; alphabetical within each.
const PUBLIC_RANK = { Platinum: 0, Gold: 1, Elite: 2 };
// Titles for the player cards (World / National / HLSR 1st places), from the public results.
async function loadTitleMap() {
  try {
    const pubs = tfaaBestOnly((await getDocs(collection(db, "results"))).docs.map((d) => { try { return JSON.parse(d.data().data); } catch { return null; } }).filter(Boolean));
    teamBests = bestIndex(pubs);
    return titleIndex(pubs);
  } catch { teamBests = new Map(); return new Map(); }
}
let teamBests = new Map(); // name key -> best scores (titles.js), for the open spots on the card
async function teamArchers() {
  const tmap = await loadTitleMap();
  return roster.filter((a) => a.publicShow === true && !isAdultRec(a) && a.paused !== true).map((a) => {
    const noPhoto = a.photoRelease === false; // no photo release: the public page shows the spider logo
    const o = { name: publicName(a), badge: BADGES.includes(a.badge) ? a.badge : "", photo: noPhoto ? "" : a.photoUrl || "", photoKey: noPhoto ? "" : "elite-" + slug(`${a.firstName} ${a.lastName}`) };
    if (noPhoto) o.noPhoto = true;
    if (!noPhoto && a.photoUrl && a.cutUrl) o.cut = a.cutUrl;
    if (!noPhoto && a.cardFit) o.fit = a.cardFit;
    if (a.usaTeam) o.usa = { y: a.usaYear || "", d: a.usaDivision || "" };
    if (Array.isArray(a.records) && a.records.length) o.rec = a.records;
    if (Array.isArray(a.accomp) && a.accomp.length) o.acc = a.accomp.slice(0, 3);
    // Titles, then best scores for whatever spots are left (the card puts the family's own lines before the best scores).
    const tk = titleKey(a.firstName, a.lastName);
    const ti = applyTitleTweaks([...(tmap.get(tk) || []), ...bestLines(teamBests.get(tk), lbBow(a.division) === "Fixed Pins" ? "Bowhunter" : lbBow(a.division), 10)], a.tiHide, a.tiEdit);
    if (ti && ti.length) o.ti = ti;
    if (teamSettings.detail === "full") o.division = a.division || "";
    if (stateCode(a.state)) o.st = stateCode(a.state);
    // Pins (only when a coach switches "Show archers' pins on the website" on)
    if (teamSettings.pinsShow) {
      const pi = Number.isInteger(a.pinIndoor) ? a.pinIndoor : -1, po = Number.isInteger(a.pinOutdoor) ? a.pinOutdoor : -1;
      if (pi >= 0) o.pi = pi;
      if (po >= 0) o.po = po;
      if (!o.division && a.division) o.bow = a.division;
    }
    return o;
  }).sort((x, y) => (PUBLIC_RANK[x.badge] ?? 3) - (PUBLIC_RANK[y.badge] ?? 3) || x.name.localeCompare(y.name));
}
async function publishTeam(archers) {
  if (!Array.isArray(archers)) archers = await teamArchers();
  await setDoc(doc(db, "site", "team"), {
    settings: teamSettings,
    data: JSON.stringify({ v: 1, settings: teamSettings, archers, updated: new Date().toISOString() }),
    updatedAt: serverTimestamp()
  });
}
async function updateArchers(ids, fields, msg) {
  const batch = writeBatch(db);
  for (const id of ids) batch.set(doc(db, "roster", id), fields, { merge: true });
  await batch.commit();
  for (const a of roster) if (ids.includes(a.id)) Object.assign(a, fields);
  renderRoster();
  try { await publishTeam(); await publishPublicKeys(); if (msg) flash(msg); }
  catch (err) { flash("Saved, but the public website didn't update: " + err.message, "err"); }
}
$("#roster-body").addEventListener("click", (e) => {
  const sw = e.target.closest("[data-show]");
  if (sw) {
    const a = roster.find((x) => x.id === sw.dataset.show);
    if (isAdultRec(a)) return flash(`${a.firstName} ${a.lastName} is an adult archer. Adults are never shown on the website.`, "err");
    const on = a.publicShow !== true;
    return updateArchers([a.id], { publicShow: on }, `${a.firstName} ${a.lastName} ${on ? "is now shown" : "is now hidden"} on the team page.`);
  }
  const usa = e.target.closest("[data-usa]");
  if (usa) {
    const a = roster.find((x) => x.id === usa.dataset.usa);
    const on = a.usaTeam !== true;
    const fields = { usaTeam: on };
    if (on && !a.usaYear) fields.usaYear = String(new Date().getFullYear());
    return updateArchers([a.id], fields, on
      ? `${a.firstName} ${a.lastName} is on Team USA${a.publicShow ? ": the Team USA star now shows on their Our Team photo." : ". Switch them on for the team page to show it."}`
      : `${a.firstName} ${a.lastName}: Team USA removed.`);
  }
  const bb = e.target.closest("[data-badge]");
  if (bb) {
    const a = roster.find((x) => x.id === bb.dataset.aid);
    const badge = a.badge === bb.dataset.badge ? "" : bb.dataset.badge; // click the current badge again to clear it
    return updateArchers([a.id], { badge }, badge ? `${a.firstName} ${a.lastName}: ${badge} badge.` : `${a.firstName} ${a.lastName}: badge removed.`);
  }
});
$("#roster-body").addEventListener("change", (e) => {
  const sel = e.target.closest("[data-pr]");
  if (!sel) return;
  const a = roster.find((x) => x.id === sel.dataset.pr);
  const v = sel.value === "yes" ? true : sel.value === "no" ? false : null;
  const msg = v === false ? `${a.firstName} ${a.lastName}: no photo release. Their pictures are now hidden on the website.`
    : v === true ? `${a.firstName} ${a.lastName}: photo release on file.` : `${a.firstName} ${a.lastName}: photo release marked not on file.`;
  updateArchers([a.id], { photoRelease: v }, msg);
});
$("#roster-body").addEventListener("keydown", (e) => {
  const bb = e.target.closest("[data-badge]");
  if (!bb || !["ArrowLeft", "ArrowRight"].includes(e.key)) return;
  const sibs = [...bb.parentElement.children], i = sibs.indexOf(bb);
  sibs[(i + (e.key === "ArrowRight" ? 1 : sibs.length - 1)) % sibs.length].focus();
  e.preventDefault();
});
$("#roster-body").addEventListener("change", async (e) => {
  const input = e.target.closest("[data-photo-aid]");
  if (!input || !input.files[0]) return;
  const a = roster.find((x) => x.id === input.dataset.photoAid);
  const label = input.closest(".photo-up");
  label.firstChild.textContent = "Uploading…";
  try {
    const blob = await resizeImage(input.files[0], 900);
    const stamp = Date.now(), path = `site/team-${a.id}-${stamp}.jpg`;
    await uploadBytes(sref(storage, path), blob, { contentType: "image/jpeg" });
    const url = await getDownloadURL(sref(storage, path));
    label.firstChild.textContent = "Making the card…";
    const cutUrl = await uploadCutout(input.files[0], `site/cut/team-${a.id}-${stamp}`).catch(() => "");
    await updateArchers([a.id], { photoUrl: url, cutUrl }, cutUrl ? `Photo updated for ${a.firstName} ${a.lastName}.` : `Photo updated for ${a.firstName} ${a.lastName}. The archer couldn't be cut out of this photo, so the whole photo is shown.`);
  } catch (err) {
    flash("Upload failed: " + err.message, "err");
    renderRoster();
  }
});
$("#roster-filter").addEventListener("click", (e) => {
  const c = e.target.closest("[data-rf]");
  if (c) { rosterFilter = c.dataset.rf; $("#filter-dd").open = false; renderRoster(); }
});
$("#filter-chip").addEventListener("click", (e) => { if (e.target.closest("[data-rf]")) { rosterFilter = "all"; renderRoster(); } });
// Close the drop-down menus when you pick something or click elsewhere.
document.addEventListener("click", (e) => {
  for (const d of document.querySelectorAll("details.dd[open], details.ctab-more[open]")) {
    if (!d.contains(e.target) || (e.target.closest(".dd-item, .ctab") && !e.target.closest("label"))) d.open = false;
  }
});
// Tapping a roster row (not a switch, button, link or menu) opens the archer.
$("#roster-body").addEventListener("click", (e) => {
  if (e.target.closest("button, a, select, input, label, .badge-pick, .switch-wrap")) return;
  const tr = e.target.closest("tr"), b = tr && tr.querySelector("[data-edit]");
  if (b) openArcher(roster.find((x) => x.id === b.dataset.edit));
});
$("#team-show-all").addEventListener("click", () => {
  const ids = roster.filter((a) => a.publicShow !== true).map((a) => a.id);
  if (!ids.length) return flash("Everyone is already shown.");
  if (!confirm(`Show all ${roster.length} archers on the public team page?`)) return;
  updateArchers(ids, { publicShow: true }, `All ${roster.length} archers are now shown.`);
});
$("#team-hide-all").addEventListener("click", () => {
  const ids = roster.filter((a) => a.publicShow === true).map((a) => a.id);
  if (!ids.length) return flash("Nobody is shown right now.");
  if (!confirm(`Hide all ${ids.length} archers from the public team page?`)) return;
  updateArchers(ids, { publicShow: false }, "Everyone is now hidden from the team page.");
});
for (const [sel, key] of [["#team-name-mode", "nameMode"], ["#team-detail", "detail"]]) {
  $(sel).addEventListener("change", async (e) => {
    teamSettings[key] = e.target.value;
    try { await publishTeam(); flash("Team page updated."); } catch (err) { flash(err.message, "err"); }
  });
}

async function rosterClick(e) {
  const fe = e.target.closest("[data-fam-edit]"), fl = e.target.closest("[data-fam-link]"), fn = e.target.closest("[data-fam-no]");
  if (fe) { const a = roster.find((x) => x.id === fe.dataset.famEdit); if (a) openFamily(a); return; }
  const sc = e.target.closest("[data-score]");
  if (sc) { const a = roster.find((x) => x.id === sc.dataset.score); if (a) openScore(a); return; }
  if (fl || fn) {
    const el = fl || fn;
    const a = roster.find((x) => x.id === (el.dataset.famLink || el.dataset.famNo)), b = roster.find((x) => x.id === el.dataset.famWith);
    if (!a || !b) return;
    try {
      if (fn) { await notSiblings(a.id, b.id); flash(`Got it: ${a.firstName} and ${b.firstName} won't be suggested again.`); return; }
      const { members, copied, src } = await linkFamily([a.id, b.id]);
      flash(`Linked as a family: ${members.map((x) => x.firstName).join(", ")}.${copied.length && src ? ` ${copied.join(", ")} now share${copied.length === 1 ? "s" : ""} ${src.firstName}'s membership and dates.` : ""}`);
    } catch (err) { flash("Couldn't save: " + err.message, "err"); }
    return;
  }
  const up = e.target.closest("[data-unpaid]");
  if (up) {
    const a = roster.find((x) => x.id === up.dataset.unpaid); if (!a) return;
    if (!canMoney) return flash("Only coaches who can see money can change payments.", "err");
    const fam = familyOf(a).filter(isMember);
    if (!confirm(`Set ${a.firstName} ${a.lastName} back to NOT PAID?\n\nTheir paid date and end date are taken off (kept in the history so you can put them back with Edit membership). They'll show on the Payments tab as needing payment.`)) return;
    const withFam = fam.length && confirm(`Also set ${fam.map((x) => x.firstName).join(", ")} (same family) to not paid?\n\nOK = the whole family · Cancel = just ${a.firstName}`);
    const targets = withFam ? [a, ...fam] : [a];
    try {
      const batch = writeBatch(db);
      for (const x of targets) putRoster(batch, x.id, { memberStatus: deleteField(), paidDate: deleteField(), expiresDate: deleteField(), paidThrough: deleteField(),
        unpaidPrev: { memberStatus: x.memberStatus || "", paidDate: x.paidDate || "", expiresDate: x.expiresDate || "" },
        unpaidAt: serverTimestamp(), unpaidBy: auth.currentUser.email, memberCheckedBy: deleteField(), memberCheckedAt: deleteField() });
      await batch.commit();
      await loadRoster(true);
      flash(`OK: ${targets.map((x) => x.firstName).join(", ")} set to not paid.`);
    } catch (err) { flash("Couldn't save: " + err.message, "err"); }
    return;
  }
  const pd = e.target.closest("[data-paydate]");
  if (pd) {
    const a = roster.find((x) => x.id === pd.dataset.paydate);
    if (!a) return;
    const fam = familyOf(a);
    const v = await askPaidDate({ title: `Membership: ${a.firstName} ${a.lastName}`, summary: a.membership || "", plan: a.plan, initial: a.paidDate || "", expires: a.expiresDate || "", family: fam.map((x) => x.firstName),
      money: { feeWaived: a.feeWaived, waiveReason: a.waiveReason, teamFee: a.teamFee, plan: a.plan, rangeFee: a.rangeFee, rangePlan: a.rangePlan } });
    if (!v) return;
    const mo = v.money;
    const shared = { paidDate: v.paidDate, expiresDate: v.expiresDate, feeWaived: mo.feeWaived,
      plan: mo.plan || deleteField(), rangePlan: mo.rangePlan || deleteField() };
    const targets = v.applyFamily ? [a, ...fam] : [a];
    const status = (x) => mo.feeWaived ? "waived" : x.memberStatus === "waived" || !isMember(x) ? "paid" : x.memberStatus;
    const batch = writeBatch(db);
    for (const x of targets) {
      const f = { ...shared, memberStatus: status(x), payFinalAt: deleteField(), payPauseOn: deleteField() };
      if (!isMember(x)) { f.memberCheckedBy = auth.currentUser.email; f.memberCheckedAt = serverTimestamp(); }
      if (canMoney) {
        f.waiveReason = mo.feeWaived && mo.waiveReason ? mo.waiveReason : deleteField();
        if (x === a) { f.teamFee = mo.feeWaived || mo.teamFee == null ? deleteField() : mo.teamFee; f.rangeFee = mo.rangeFee == null ? deleteField() : mo.rangeFee; }
      }
      putRoster(batch, x.id, f);
    }
    await batch.commit();
    await loadRoster(true);
    flash(`Saved for ${targets.map((x) => x.firstName).join(", ")}: ${mo.feeWaived ? "fee waived" : "paid"}, membership ends ${fmtDate(parseYmd(v.expiresDate))}.`);
    return;
  }
  const edit = e.target.dataset.edit, del = e.target.dataset.del;
  if (edit) openArcher(roster.find((a) => a.id === edit));
  if (del) {
    const a = roster.find((x) => x.id === del);
    if (!confirm(`Remove ${a.firstName} ${a.lastName} from the roster?`)) return;
    await deleteDoc(doc(db, "roster", del));
    deleteDoc(doc(db, "rosterhist", del)).catch(() => {});
    flash(`${a.firstName} ${a.lastName} removed.`);
    loadRoster(true);
  }
}
$("#roster-body").addEventListener("click", rosterClick);

/* Player card framing (Roster → Edit): zoom and move the archer inside their card. Saved as cardFit {z, x, y}. */
let cutMapCache = null, cardFit = { z: 1, x: 0, y: 0 }, cardArcher = null, pendingPhoto = null;
async function cutMapGet() {
  if (!cutMapCache) {
    const snap = await getDoc(doc(db, "site", "cutouts"));
    cutMapCache = snap.exists() && snap.data().data ? JSON.parse(snap.data().data) : {};
  }
  return cutMapCache;
}
async function archerCut(a) {
  if (a.photoUrl && a.cutUrl) return a.cutUrl;
  const m = await cutMapGet();
  const def = (window.DEFAULT_PHOTOS || {})["elite-" + slug(`${a.firstName} ${a.lastName}`)];
  return (a.photoUrl && m[a.photoUrl]) || (def && m[def]) || "";
}
// Coach picked a new photo in Roster → Edit: cut the archer out now, show it in the card to frame, upload on Save.
function showPendingCard(cutSrc) {
  const f = $("#archer-form"), a = cardArcher;
  const name = [f.elements.firstName.value.trim(), f.elements.lastName.value.trim()].filter(Boolean).join(" ") || "Archer";
  $("#card-adjust").hidden = false;
  $("#card-adjust-preview").innerHTML = pcardHTML({ tag: "div", st: a ? stateCode(a.state) : "", name: a ? publicName(a) : name, sub: f.elements.division?.value || (a && (a.division || a.bow)) || "",
    pi: a ? lvl(a.pinIndoor) : 0, po: a ? lvl(a.pinOutdoor) : 0, badge: a && a.badge, usa: a && a.usaTeam ? { y: a.usaYear || "" } : null, rec: a && a.records, acc: a && a.accomp, cut: cutSrc });
  applyFit();
}
$("#archer-photo").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  const note = $("#archer-photo-note");
  note.textContent = "Cutting the archer out of the photo…";
  try {
    const cm = await cardMaker();
    const img = await cm.loadImage(file);
    const r = await cm.cutout(img);
    if (!r) { pendingPhoto = null; note.textContent = "Couldn't find the archer in this photo. Try one where they're standing, waist up, against a plain background."; return; }
    pendingPhoto = { file, canvas: r.canvas };
    cardFit = { z: 1, x: 0, y: 0 };
    showPendingCard(r.canvas.toDataURL("image/png"));
    const warn = (r.warnings || []).filter(Boolean);
    note.textContent = `New photo ready. Zoom and move the archer in the card below, then click Save.${warn.length ? " Note: " + warn.join(" ") : ""}`;
  } catch (err) {
    pendingPhoto = null;
    note.textContent = "That photo couldn't be read: " + err.message;
  }
});
async function showCardAdjust(a) {
  const box = $("#card-adjust");
  box.hidden = true;
  cardArcher = a || null;
  cardFit = { z: 1, x: 0, y: 0, ...((a && a.cardFit) || {}) };
  if (!a || a.photoRelease === false) return;
  const cut = await archerCut(a);
  if (!cut || cardArcher !== a) return;
  box.dataset.cut = cut;
  box.hidden = false;
  $("#card-adjust-preview").innerHTML = pcardHTML({ tag: "div", st: stateCode(a.state), name: publicName(a), sub: a.division || a.bow || "",
    pi: lvl(a.pinIndoor), po: lvl(a.pinOutdoor), badge: a.badge, usa: a.usaTeam ? { y: a.usaYear || "" } : null, rec: a.records, acc: a.accomp, cut });
  applyFit();
}
function applyFit() {
  cardFit.z = Math.min(1.8, Math.max(0.6, cardFit.z));
  cardFit.x = Math.min(45, Math.max(-45, cardFit.x));
  cardFit.y = Math.min(45, Math.max(-45, cardFit.y));
  const el = $("#card-adjust-preview .pcard-cut");
  if (el) el.style.transform = `translate(${cardFit.x}%, ${cardFit.y}%) scale(${cardFit.z})`;
  $("#card-zoom").value = cardFit.z;
  const def = cardFit.z === 1 && !cardFit.x && !cardFit.y;
  $("#card-adjust-note").textContent = def ? "Automatic placement." : `Zoom ${Math.round(cardFit.z * 100)}%. Click Save to keep it.`;
}
$("#card-zoom").addEventListener("input", (e) => { cardFit.z = +e.target.value; applyFit(); });
$("#card-reset").addEventListener("click", () => { cardFit = { z: 1, x: 0, y: 0 }; applyFit(); });
$("#card-adjust").addEventListener("click", (e) => {
  const b = e.target.closest("[data-nudge]");
  if (!b) return;
  const [dx, dy] = b.dataset.nudge.split(",").map(Number);
  cardFit.x += dx; cardFit.y += dy; applyFit();
});
(() => {
  let drag = null;
  const box = $("#card-adjust-preview");
  box.addEventListener("pointerdown", (e) => {
    const photo = e.target.closest(".pcard-photo"), cut = box.querySelector(".pcard-cut");
    if (!photo || !cut) return;
    drag = { sx: e.clientX, sy: e.clientY, x: cardFit.x, y: cardFit.y, w: cut.offsetWidth || 1, h: cut.offsetHeight || 1, photo };
    photo.classList.add("dragging");
    photo.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  box.addEventListener("pointermove", (e) => {
    if (!drag) return;
    cardFit.x = drag.x + ((e.clientX - drag.sx) / drag.w) * 100;
    cardFit.y = drag.y + ((e.clientY - drag.sy) / drag.h) * 100;
    applyFit();
  });
  const end = () => { if (drag) { drag.photo.classList.remove("dragging"); drag = null; } };
  box.addEventListener("pointerup", end);
  box.addEventListener("pointercancel", end);
})();

// Records on the player card: one per line, "World, 18m Round · Recurve U18 · 596, 2025" (year optional).
const recToText = (list) => (Array.isArray(list) ? list : []).map((r) => [r.lv === "world" ? "World" : "National", r.t, r.y].filter(Boolean).join(", ")).join("\n");
function recFromText(text) {
  const list = [];
  for (const line of String(text || "").split(/\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^(world|national|usa)\s*[,:\-–]\s*(.+?)(?:\s*,\s*((?:19|20)\d\d))?$/i.exec(line);
    if (!m) return { bad: line.slice(0, 60) };
    list.push({ lv: /world/i.test(m[1]) ? "world" : "national", t: m[2].trim().slice(0, 80), ...(m[3] ? { y: m[3] } : {}) });
  }
  return { list: list.slice(0, 12) };
}
function openArcher(a) {
  const f = $("#archer-form");
  f.reset();
  f.dataset.id = a ? a.id : "";
  $("#archer-title").textContent = a ? `Edit ${a.firstName} ${a.lastName}` : "Add archer";
  locOptions(f.elements.teamLoc, a ? a.teamLoc : "");
  for (const [k] of FIELDS) f.elements[k].value = a ? a[k] || "" : "";
  const gl = a && !a.teamLoc ? guessLoc(a.club) : "";
  if (gl) f.elements.teamLoc.value = gl;
  $("#a-locnote").textContent = gl ? `Suggested from "${a.club}". Save to keep it.` : "";
  f.elements.state.innerHTML = stateOptions(a ? a.state : ""); // "Texas", "tx" or "TX" all pick Texas
  f.elements.usaTeam.checked = !!(a && a.usaTeam);
  f.elements.photoRel.value = a && a.photoRelease === true ? "yes" : a && a.photoRelease === false ? "no" : "";
  f.elements.usaYear.value = (a && a.usaYear) || "";
  f.elements.usaDivision.value = (a && a.usaDivision) || "";
  f.elements.recText.value = recToText(a && a.records);
  const acc = (a && Array.isArray(a.accomp)) ? a.accomp : [];
  [0, 1, 2].forEach((i) => { f.elements["acc" + i].value = acc[i] || ""; });
  accReqBox(a);
  if ($("#a-past-fs")) $("#a-past-fs").hidden = !canAll;
  // Automatic lines (titles / best scores) the family removed or reworded: a coach can put them back.
  const tH = (a && Array.isArray(a.tiHide)) ? a.tiHide.length : 0, tE = (a && a.tiEdit && typeof a.tiEdit === "object") ? Object.keys(a.tiEdit).length : 0;
  $("#a-tiset").hidden = !(tH || tE);
  $("#a-tiset").innerHTML = tH || tE ? `The family ${[tH && `removed ${tH}`, tE && `reworded ${tE}`].filter(Boolean).join(" and ")} automatic line${tH + tE === 1 ? "" : "s"} (titles or best scores). <label class="check" style="display:inline-flex;gap:6px;margin-left:6px"><input type="checkbox" name="tiReset"> Put them back as they come from results</label>` : "";
  const ek = (a && a.eosKeys) || [];
  $("#a-eos").innerHTML = ek.length ? ek.map((k) => `<div class="eos-code"><code>${esc(k)}</code><button type="button" class="link-btn danger" data-eos-unlink="${esc(k)}">Unlink</button></div>`).join("")
    : `<p class="muted-s" style="margin:0">No code yet. It's saved automatically the first time this archer's name matches on an Eyes on Score event.</p>`;
  $("#a-eos").dataset.id = (a && a.id) || "";
  f.elements.waText.value = waToText(a && a.whatsapp);
  pendingPhoto = null;
  $("#archer-photo-note").textContent = "Standing, waist up, team jersey on. The archer is cut out of the background for their player card. Then zoom and move them below and click Save.";
  $("#archer-photo-now").textContent = !a ? "Add a photo now or later." : hasPhoto(a) ? `${a.firstName} has a player card photo. Upload a new one to replace it.` : `${a.firstName} doesn't have a photo yet.`;
  if (a && a.photoRelease === false) $("#archer-photo-now").textContent += " No photo release on file, so it won't show on the website.";
  showCardAdjust(a).catch(() => { $("#card-adjust").hidden = true; });
  $("#archer-dialog").showModal();
}
$("#add-archer").addEventListener("click", () => openArcher(null));
$("#archer-cancel").addEventListener("click", () => $("#archer-dialog").close());
$("#archer-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const data = Object.fromEntries(FIELDS.map(([k]) => [k, f.elements[k].value.trim()]));
  if (!data.firstName || !data.lastName) return flash("First and last name are required.", "err");
  if (data.birthDate && !/^\d{4}-\d{2}-\d{2}$/.test(data.birthDate)) return flash("Birthday must be a date.", "err");
  if (data.birthDate) data.birthYear = data.birthDate.slice(0, 4);
  const wa = waFromText(f.elements.waText.value);
  if (wa.bad) return flash(`WhatsApp: couldn't read "${wa.bad}". Use: Mom, Sarah, (281) 555-0123`, "err");
  data.whatsapp = wa.list;
  const id = f.dataset.id || rosterId(data);
  data.usaTeam = f.elements.usaTeam.checked;
  data.photoRelease = f.elements.photoRel.value === "yes" ? true : f.elements.photoRel.value === "no" ? false : null;
  data.usaYear = f.elements.usaYear.value.trim().slice(0, 4);
  data.usaDivision = f.elements.usaDivision.value.trim().slice(0, 60);
  const rec = recFromText(f.elements.recText.value);
  if (rec.bad) return flash(`Records: couldn't read "${rec.bad}". Start each line with World or National, e.g. National, 18m Round · Recurve U18 · 596, 2025`, "err");
  data.records = rec.list;
  data.accomp = [0, 1, 2].map((i) => f.elements["acc" + i].value.trim().slice(0, 40)).filter(Boolean);
  if (f.elements.tiReset && f.elements.tiReset.checked) { data.tiHide = []; data.tiEdit = {}; }
  if (!$("#card-adjust").hidden && (pendingPhoto || (cardArcher && cardArcher.id === id))) {
    const def = cardFit.z === 1 && !cardFit.x && !cardFit.y;
    data.cardFit = def ? deleteField() : { z: +cardFit.z.toFixed(2), x: +cardFit.x.toFixed(1), y: +cardFit.y.toFixed(1) };
  }
  if (pendingPhoto) {
    const btn = f.querySelector('button[type="submit"]'), label = btn.textContent;
    btn.disabled = true; btn.textContent = "Uploading photo…";
    try {
      const cm = await cardMaker();
      const stamp = Date.now(), path = `site/team-${id}-${stamp}.jpg`;
      await uploadBytes(sref(storage, path), await resizeImage(pendingPhoto.file, 900), { contentType: "image/jpeg" });
      data.photoUrl = await getDownloadURL(sref(storage, path));
      const blob = await cm.cutoutBlob(pendingPhoto.canvas);
      const cpath = `site/cut/team-${id}-${stamp}.${blob.type === "image/webp" ? "webp" : "png"}`;
      await uploadBytes(sref(storage, cpath), blob, { contentType: blob.type });
      data.cutUrl = await getDownloadURL(sref(storage, cpath));
    } catch (err) {
      btn.disabled = false; btn.textContent = label;
      return flash("Photo upload failed: " + err.message, "err");
    }
    btn.disabled = false; btn.textContent = label;
    pendingPhoto = null;
  }
  const accRq = accmReqs.find((r) => r.id === id);
  const isNew = !roster.some((r) => r.id === id);
  await setDoc(doc(db, "roster", id), { ...data, ...tiFields(accRq), updatedAt: serverTimestamp() }, { merge: true });
  $("#archer-dialog").close();
  flash(`${data.firstName} ${data.lastName} saved.`);
  if (isNew) { roster.push({ id, ...data }); suggestPast([id], "added"); }
  if (accmReqs.some((r) => r.id === id)) {
    await setDoc(doc(db, "accreqs", id), { status: "ok", doneBy: auth.currentUser.email, doneAt: serverTimestamp() }, { merge: true }).catch(() => {});
    loadAccReqs().catch(() => {});
  }
  loadRoster(true);
});

// Import CSV / Excel
let pendingImport = [];
// Import: new archers go straight in; possible duplicates (same name as someone on the roster,
// or listed twice in the file) are shown and the coach chooses Skip or Add for each one.
$("#import-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  if (!roster.length) await loadRoster();
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false });
  const onRoster = new Map(roster.map((r) => [nameKey(r.firstName, r.lastName), r]));
  const inFile = new Map();
  pendingImport = [];
  for (const row of rows) {
    const a = {};
    for (const [h, v] of Object.entries(row)) {
      const key = HEADER_MAP[norm(h)];
      if (key && String(v).trim() && String(v).trim() !== "-") a[key] = String(v).trim();
    }
    if (!a.firstName || !a.lastName) continue;
    a.firstName = titleCase(a.firstName); a.lastName = titleCase(a.lastName);
    const k = nameKey(a.firstName, a.lastName);
    const dupOf = onRoster.has(k) ? { where: "roster", other: onRoster.get(k) } : inFile.has(k) ? { where: "file", other: inFile.get(k) } : null;
    if (!inFile.has(k)) inFile.set(k, a);
    pendingImport.push({ a, dupOf, choice: dupOf ? null : "add" });
  }
  importFileName = file.name;
  importRowCount = rows.length;
  renderImport();
  $("#import-dialog").showModal();
});
let importFileName = "", importRowCount = 0;
const archerLine = (a) => [a.division, a.ageClass, a.club].filter(Boolean).map(esc).join(" · ") || "No division listed";
function renderImport() {
  const fresh = pendingImport.filter((x) => !x.dupOf);
  const dups = pendingImport.filter((x) => x.dupOf);
  const undecided = dups.filter((x) => !x.choice).length;
  const adding = pendingImport.filter((x) => x.choice === "add").length;
  $("#import-summary").innerHTML = `<strong>${esc(importFileName)}</strong>: ${importRowCount} rows. ` +
    `<strong>${fresh.length}</strong> new archer${fresh.length === 1 ? "" : "s"}` +
    (dups.length ? `, <strong>${dups.length}</strong> possible duplicate${dups.length === 1 ? "" : "s"}.` : ".");
  $("#import-preview").innerHTML = fresh.length
    ? fresh.map((x) => `<li><span class="tag-new">New</span> ${esc(x.a.firstName)} ${esc(x.a.lastName)} · ${archerLine(x.a)}</li>`).join("")
    : `<li class="muted-s">No new archers in this file.</li>`;
  $("#import-dups-wrap").hidden = !dups.length;
  $("#import-dups").innerHTML = dups.map((x) => {
    const i = pendingImport.indexOf(x);
    const where = x.dupOf.where === "roster" ? "Already on the roster" : "Listed earlier in this file";
    return `<li class="dup-item">
      <div class="dup-who"><strong>${esc(x.a.firstName)} ${esc(x.a.lastName)}</strong>
        <span class="muted-s">In file: ${archerLine(x.a)}</span>
        <span class="muted-s">${where}: ${archerLine(x.dupOf.other)}</span></div>
      <div class="dup-choice" role="radiogroup" aria-label="${esc(x.a.firstName)} ${esc(x.a.lastName)}">
        <label><input type="radio" name="dup-${i}" value="skip" data-dup="${i}" ${x.choice === "skip" ? "checked" : ""}> Skip</label>
        <label><input type="radio" name="dup-${i}" value="add" data-dup="${i}" ${x.choice === "add" ? "checked" : ""}> Add</label>
      </div></li>`;
  }).join("");
  $("#import-confirm").disabled = undecided > 0 || !adding;
  $("#import-confirm").textContent = undecided ? `Choose for ${undecided} duplicate${undecided === 1 ? "" : "s"}` : `Import ${adding} archer${adding === 1 ? "" : "s"}`;
}
$("#import-dups").addEventListener("change", (e) => {
  const i = e.target.dataset.dup;
  if (i === undefined) return;
  pendingImport[+i].choice = e.target.value;
  renderImport();
});
$("#dups-skip-all").addEventListener("click", () => { pendingImport.forEach((x) => { if (x.dupOf) x.choice = "skip"; }); renderImport(); });
$("#dups-add-all").addEventListener("click", () => { pendingImport.forEach((x) => { if (x.dupOf) x.choice = "add"; }); renderImport(); });
const titleCase = (s) => s.replace(/\b([a-z])/g, (m) => m.toUpperCase());
$("#import-cancel").addEventListener("click", () => $("#import-dialog").close());
$("#import-confirm").addEventListener("click", async () => {
  const toAdd = pendingImport.filter((x) => x.choice === "add");
  const used = new Set(roster.map((r) => r.id));
  const writes = toAdd.map(({ a }) => {
    const base = rosterId(a);
    let id = base, n = 2;
    while (used.has(id)) id = `${base}-${n++}`; // an added duplicate becomes its own entry, never overwrites
    used.add(id);
    return [id, a];
  });
  for (let i = 0; i < writes.length; i += 400) {
    const batch = writeBatch(db);
    for (const [id, a] of writes.slice(i, i + 400)) batch.set(doc(db, "roster", id), { ...a, updatedAt: serverTimestamp() });
    await batch.commit();
  }
  const skipped = pendingImport.filter((x) => x.choice === "skip").length;
  $("#import-dialog").close();
  flash(`Imported ${writes.length} archer${writes.length === 1 ? "" : "s"}` + (skipped ? `, skipped ${skipped} duplicate${skipped === 1 ? "" : "s"}.` : "."));
  if (writes.length) loadRoster(true).then(() => suggestPast(writes.map(([id]) => id), "imported")).catch(() => {});
  loadRoster();
});

$("#export-roster").addEventListener("click", () => {
  const ws = XLSX.utils.json_to_sheet(roster.map((a) => ({ ...Object.fromEntries(FIELDS.map(([k, label]) => [label, a[k] || ""])), "WhatsApp": waToText(a.whatsapp).replace(/\n/g, "; ") })));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Roster");
  XLSX.writeFile(wb, "SPIDERx roster.xlsx");
});

/* ---------------- Tournaments ---------------- */
let tournaments = [];

/* Tournaments families entered themselves on My Archers (archerlog, type "tournament").
   Approve = publish that archer's score on the public Results page (results/fam-<entry id>).
   Keep private = take it off this list (the family still sees it). Reviewed ids live in site/famreviewed. */
let famEntries = [], famReviewed = [], famReqs = [];
async function loadFamilyTournaments() {
  const [rq, snap, rev, pub] = await Promise.all([
    getDocs(query(collection(db, "tourreqs"), where("status", "==", "pending"))).catch(() => null),
    getDocs(query(collection(db, "archerlog"), where("type", "==", "tournament"))),
    getDoc(doc(db, "site", "famreviewed")).catch(() => null),
    getDocs(collection(db, "results")).catch(() => null)
  ]);
  famReviewed = (rev && rev.exists() && rev.data().ids) || [];
  famReqs = rq ? rq.docs.map((d) => ({ id: d.id, ...d.data() })) : [];
  // A family score merged into another family's entry for the same tournament is listed in that entry's famIds.
  const published = new Set(pub ? pub.docs.flatMap((d) => { if (!d.id.startsWith("fam-")) return [d.id]; try { return [d.id, ...(JSON.parse(d.data().data).famIds || []).map((x) => "fam-" + x)]; } catch { return [d.id]; } }) : []);
  famEntries = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
    .filter((l) => !published.has("fam-" + l.id) && !famReviewed.includes(l.id))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const n = famEntries.length + famReqs.length;
  $("#famt-box").hidden = !n;
  $("#famt-badge").textContent = n;
  $("#famt-badge").hidden = !n;
  const SRC = { be: "Between Ends", eos: "Eyes on Score", eosa: "Eyes on Score (archive)" };
  const who = (l) => { const a = roster.find((r) => r.id === l.rosterId); return a ? `${a.firstName} ${a.lastName}` : "An archer"; };
  const total = (l) => (l.rounds || []).reduce((t, n) => t + (+n || 0), 0);
  $("#famt-list").innerHTML = famReqs.map((r) => `<li>
    <div><strong>${esc(r.name)}</strong> <span class="tag">Live scoring</span> <span class="muted-s">${esc(r.startDate || "")}${r.location ? " · " + esc(r.location) : ""} · ${esc(SRC[r.source] || r.source)}</span>
      <div class="muted-s">Sent by ${esc(r.email || "a parent")}${(() => { const a = roster.find((x) => x.id === r.rosterId); return a ? ` (${esc(a.firstName)} ${esc(a.lastName)})` : ""; })()}. Approve pulls every SPIDERx archer's score and puts it on the Results page.</div></div>
    <div class="row-actions"><button class="btn btn-red btn-sm" data-treq-ok="${esc(r.id)}">Approve</button><button class="link-btn danger" data-treq-no="${esc(r.id)}">Decline</button></div></li>`).join("") + famEntries.map((l) => `<li>
    <div><strong>${esc(who(l))}</strong> · ${esc(l.name)} <span class="muted-s">${esc(fmtDate(parseYmd(l.date) || new Date()))}${l.location ? " · " + esc(l.location) : ""}</span>
      <div class="muted-s">${esc([l.program === "outdoor" ? "Outdoor" : "Indoor", l.bow, l.division].filter(Boolean).join(" · "))} · Score <strong>${total(l)}</strong>${(l.rounds || []).length > 1 ? ` (${l.rounds.join(" + ")})` : ""}${l.xs != null ? ` · ${l.xs} X's` : ""}${l.place ? ` · ${ordinal(l.place)}${l.of ? ` of ${l.of}` : ""} place` : ""}</div>
      <div class="famt-link">${/^https?:\/\//i.test(l.link || "") ? `🔗 <a href="${esc(l.link)}" target="_blank" rel="noopener noreferrer">${esc((() => { try { const u = new URL(l.link); return u.hostname.replace(/^www\./, "") + (u.pathname.length > 1 ? u.pathname.slice(0, 40) + (u.pathname.length > 40 ? "…" : "") : ""); } catch { return l.link.slice(0, 60); } })())} ↗</a> <span class="muted-s">check the scores match</span>` : `<span class="pin-warn">No results link given</span>`}</div></div>
    <div class="row-actions"><button class="btn btn-red btn-sm" data-famt-ok="${esc(l.id)}">Approve</button><button class="link-btn" data-famt-no="${esc(l.id)}">Keep private</button></div></li>`).join("");
}
$("#famt-list").addEventListener("click", async (ev) => {
  const tok = ev.target.closest("[data-treq-ok]"), tno = ev.target.closest("[data-treq-no]");
  if (tok || tno) {
    const r = famReqs.find((x) => x.id === (tok ? tok.dataset.treqOk : tno.dataset.treqNo));
    if (!r) return;
    const btn = tok || tno; btn.disabled = true;
    try {
      if (tno) { await setDoc(doc(db, "tourreqs", r.id), { status: "declined", doneAt: serverTimestamp(), doneBy: auth.currentUser.email }, { merge: true }); flash(`Declined ${r.name}.`); }
      else { flash("Pulling results…"); flash(await approveTourReq(r)); if (tournaments.length || $("#tourn-list").children.length) loadTournaments(); }
    } catch (err) { flash("Couldn't approve: " + err.message, "err"); btn.disabled = false; }
    loadFamilyTournaments().catch(() => {});
    return;
  }
  const ok = ev.target.closest("[data-famt-ok]"), no = ev.target.closest("[data-famt-no]");
  const l = famEntries.find((x) => x.id === (ok || no || {}).dataset?.[ok ? "famtOk" : "famtNo"]);
  if (!l) return;
  try {
    if (no) {
      famReviewed = [...new Set([...famReviewed, l.id])].slice(-2000);
      await setDoc(doc(db, "site", "famreviewed"), { ids: famReviewed, updatedAt: serverTimestamp() });
      flash("Kept private. The family still sees it on My Archers.");
    } else {
      const a = roster.find((r) => r.id === l.rosterId);
      const rr = (l.rounds || []).map(Number);
      const tot = rr.reduce((t, n) => t + n, 0);
      const row = { name: a ? `${a.firstName} ${a.lastName}` : "SPIDERx archer", cat: [l.bow, l.division].filter(Boolean).join(" · "),
        total: tot, inner: l.xs ?? 0, tens: 0, arrows: 1, rank: l.place || null, of: l.of || null, ...(rr.length > 1 ? { rs: rr.map((n) => [n, 0]) } : {}) };
      const payload = {
        v: 1, id: "fam-" + l.id, source: "family", extId: l.id, name: l.name, location: l.location || "", startDate: l.date, endDate: l.date,
        onHome: false, status: "final", season: "", groupOverride: "", org: l.org || "",
        sections: [{ name: "Scores (entered by family, approved by a coach)", innerLabel: "Xs", bracket: false, rows: [row] }],
        keys: [a ? nameKey(a.firstName, a.lastName) : l.rosterId], updated: new Date().toISOString()
      };
      if (l.link) payload.link = l.link;
      row.fid = l.id;
      // Same tournament (same date and name, ignoring spaces and capitals) already approved for another family:
      // add this archer's score to that entry, so the tournament shows and counts once.
      const tkey = (n) => String(n || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      let merged = null;
      for (const d of (await getDocs(collection(db, "results"))).docs) {
        if (!d.id.startsWith("fam-")) continue;
        try { const p = JSON.parse(d.data().data); if (p.startDate === l.date && tkey(p.name) === tkey(l.name)) { merged = { id: d.id, p }; break; } } catch { /* */ }
      }
      if (merged) {
        const p = merged.p, k = a ? nameKey(a.firstName, a.lastName) : l.rosterId;
        const sec = p.sections[0];
        sec.rows = sec.rows.filter((r) => nameKey(r.name, "") !== nameKey(row.name, "")).concat(row);
        p.famIds = [...new Set([...(p.famIds || [String(p.extId || p.id.slice(4))]), l.id])];
        p.keys = [...new Set([...(p.keys || []), k])];
        if (!p.link && l.link) p.link = l.link;
        if (!p.location && l.location) p.location = l.location;
        p.updated = new Date().toISOString();
        await setDoc(doc(db, "results", merged.id), { data: JSON.stringify(p), updatedAt: serverTimestamp() });
        flash(`Approved: ${row.name} added to ${p.name} on the Results page, with ${sec.rows.length - 1} other SPIDERx archer${sec.rows.length === 2 ? "" : "s"}.`);
      } else {
        payload.famIds = [l.id];
        await setDoc(doc(db, "results", "fam-" + l.id), { data: JSON.stringify(payload), updatedAt: serverTimestamp() });
        flash(`Approved: ${row.name} · ${l.name} is on the Results page.`);
      }
      if ($("#famres-box")) loadFamResults().catch(() => {});
    }
  } catch (err) { flash("Couldn't save: " + err.message, "err"); }
  loadFamilyTournaments().catch(() => {});
});
async function loadTournaments() {
  if (!roster.length) await loadRoster();
  loadFamilyTournaments().catch(() => {});
  loadFamResults().catch(() => {});
  renderEosReview().catch(() => {});
  const snap = await getDocs(query(collection(db, "tournaments"), orderBy("startDate", "desc")));
  tournaments = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  $("#tourn-list").innerHTML = tournaments.length ? tournaments.map((t) => `
    <li class="tourn-item">
      <button class="tourn-open" data-open="${esc(t.id)}">
        <span class="tourn-name">${esc(t.name)}</span>
        <span class="tourn-meta">${esc(t.startDate || "")} · ${esc(t.location || "")} · ${{ be: "Between Ends", eosa: "Eyes on Score (archive)", eos: "Eyes on Score", tfaa: "Texas Field Archery", asa: "ASA", ianseo: "Ianseo", "4h": "Texas 4-H (results PDF)", eosweb: "eyesonscore.com (saved copy)", lfaa: "Louisiana Field Archery (saved copy)", s3da: "S3DA (saved copy)" }[t.source] || ""}</span>
      </button>
      ${fullBadge(t)}${["eosweb", "lfaa", "4h", "s3da"].includes(t.source) ? "" : `<button class="link-btn" data-tref="${esc(t.id)}" title="Pull just this tournament again and update its public results">↻ Update</button>`}<button class="link-btn danger" data-tdel="${esc(t.id)}">Remove</button>
    </li>`).join("") : `<li class="empty">No tournaments yet. Add one above.</li>`;
  filterTournaments();
  { const dl = document.getElementById("tourn-dl"); if (dl) dl.hidden = !canAll; }
  if (canAll && !fullIdx) loadFullIdx().then(() => { document.querySelectorAll("#tourn-list [data-fullfor]").forEach((x) => { const t = tournaments.find((y) => y.id === x.dataset.fullfor); if (t) x.outerHTML = fullBadge(t); }); }).catch(() => {});
}
// Search the tournaments already added (and the family-entered ones): every word must match the name, date, place or source.
// What's kept privately for a tournament: the whole field, or (older copies) only our archers.
function fullBadge(t) {
  if (!canAll) return "";
  const f = fullIdx && fullIdx[t.id];
  if (!fullIdx) return `<span class="fullpill" data-fullfor="${esc(t.id)}"></span>`;
  if (f) return `<span class="fullpill is-full" data-fullfor="${esc(t.id)}" title="Every archer saved privately for coaches">Full field · ${Number(f.n).toLocaleString()}</span>`;
  return FULL_SAVED_ONLY.has(t.source) ? `<span class="fullpill" data-fullfor="${esc(t.id)}" title="An older saved copy: only our archers were kept">Our archers only</span>`
    : `<span class="fullpill" data-fullfor="${esc(t.id)}" title="Tap ↻ Update (or Refresh all) to save every archer">Our archers only · ↻ Update to save all</span>`;
}
function filterTournaments() {
  const words = norm($("#tourn-search").value).split(" ").filter(Boolean);
  let shown = 0, total = 0;
  for (const li of document.querySelectorAll("#tourn-list > li.tourn-item, #famres-list > li.tourn-item")) {
    total++;
    const t = norm(li.textContent);
    const hit = words.every((w) => t.includes(w));
    li.hidden = !hit;
    if (hit) shown++;
  }
  $("#tourn-search-n").textContent = words.length ? `${shown} of ${total}` : "";
}
$("#tourn-search").addEventListener("input", filterTournaments);
// Family-entered results a coach approved (results/fam-*).
async function loadFamResults() {
  const snap = await getDocs(collection(db, "results"));
  const list = snap.docs.filter((d) => d.id.startsWith("fam-")).map((d) => { try { return { id: d.id, ...JSON.parse(d.data().data) }; } catch { return null; } }).filter(Boolean)
    .sort((x, y) => String(y.startDate || "").localeCompare(String(x.startDate || "")));
  $("#famres-box").hidden = !list.length;
  $("#famres-count").textContent = list.length ? `· ${list.length}` : "";
  $("#famres-list").innerHTML = list.map((p) => {
    const rows = (p.sections || []).flatMap((x) => x.rows || []);
    const link = /^https?:\/\//i.test(p.link || "") ? p.link : "";
    return `<li class="tourn-item famres-item"><div><span class="tourn-name">${esc(p.name)}</span>
      <span class="tourn-meta">${esc(p.startDate || "")}${p.location ? " · " + esc(p.location) : ""} · ${rows.map((r) => `${esc(r.name)} <strong>${esc(r.total)}</strong>${r.inner ? ` · ${esc(r.inner)}X` : ""}`).join(", ")}</span>
      <span class="tourn-meta">${link ? `🔗 <a href="${esc(link)}" target="_blank" rel="noopener noreferrer">${esc(link.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60))} ↗</a>` : "No results link"} · <a href="results.html?t=${encodeURIComponent(p.id)}" target="_blank" rel="noopener">On the Results page ↗</a></span></div>
      <button class="link-btn danger" data-famres-rm="${esc(p.id)}">Remove from Results</button></li>`;
  }).join("");
  filterTournaments();
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-famres-rm]");
  if (!b) return;
  if (!confirm("Take this off the Results page? Every family score in it goes back to \"Sent by families\", where you can approve it again or keep it private.")) return;
  try { await deleteDoc(doc(db, "results", b.dataset.famresRm)); flash("Removed from the Results page. It's back in Sent by families."); }
  catch (err) { flash("Couldn't remove: " + err.message, "err"); }
  loadFamResults().catch(() => {}); loadFamilyTournaments().catch(() => {});
});

$("#tourn-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const src = $("#tourn-source").value;
  const input = $("#tourn-input").value.trim();
  if (src === "eos") return addEosFromInput(input);
  if (src === "asa") return addAsaFromInput(input);
  if (src === "ianseo") return addIanseoFromInput(input);
  const m = input.match(/tournament\/(\d+)/) || input.match(/^(\d+)$/);
  let tid = m && m[1];
  try {
    if (!tid) {
      const list = await fetch(`${BE_API}/tournaments/`).then((r) => r.json());
      const hits = list.filter((t) => norm(t.tournament_name).includes(norm(input)));
      if (!hits.length) return flash("No Between Ends tournament matches that name.", "err");
      if (hits.length > 1) {
        hits.sort((a, b) => b.start_date.localeCompare(a.start_date));
        $("#tourn-pick").innerHTML = hits.slice(0, 15).map((t) =>
          `<li><button class="link-btn" data-pick="${t.id}">${esc(t.tournament_name)}</button> <span class="muted-s">${esc(t.start_date)} · ${esc(t.location)}</span></li>`).join("");
        $("#tourn-pick-wrap").hidden = false;
        return;
      }
      tid = hits[0].id;
    }
    await addBeTournament(tid);
  } catch (err) { flash("Couldn't reach Between Ends: " + err.message, "err"); }
});
$("#tourn-pick").addEventListener("click", (e) => {
  if (e.target.dataset.pick) { $("#tourn-pick-wrap").hidden = true; addBeTournament(e.target.dataset.pick); }
  if (e.target.dataset.pickEos) {
    $("#tourn-pick-wrap").hidden = true;
    if (e.target.dataset.eosSrc === "archive") addEosArchive(e.target.dataset.pickEos);
    else addEosTournament(e.target.dataset.pickEos);
  }
});

// Eyes on Score search: live, upcoming and completed tournaments, archived events included.
// Everything that matches is listed, newest first, so a coach can pick the right one.
async function eosSearchAll(term) {
  const q = encodeURIComponent(term);
  const seen = new Set(), hits = [];
  const add = (t) => { const k = (t.source || "live") + ":" + t.id; if (!seen.has(k)) { seen.add(k); hits.push(t); } };
  for (const status of ["live", "upcoming", "completed"]) {
    for (let page = 1; page <= 5; page++) {
      const d = await eosGet(`/tournaments/public?status=${status}&search=${q}&page=${page}&limit=20`).catch(() => null);
      if (!d) break;
      (d.items || []).forEach(add);
      if (!d.items || d.items.length < 20 || page * 20 >= (d.total || 0)) break;
    }
  }
  return hits.sort((a, b) => String(b.startDate || "").localeCompare(String(a.startDate || "")));
}
async function addEosFromInput(input) {
  try {
    const m = input.match(/(?:register|tournaments?|scoreboard|live)\/(\d+)/i) || input.match(/^(\d+)$/);
    if (m) return addEosTournament(m[1]);
    if (input.length < 2) return flash("Type at least 2 letters of the tournament name.", "err");
    $("#tourn-pick").innerHTML = `<li class="muted-s">Searching Eyes on Score…</li>`;
    $("#tourn-pick-wrap").hidden = false;
    const hits = await eosSearchAll(input);
    if (!hits.length) { $("#tourn-pick-wrap").hidden = true; return flash("No Eyes on Score tournament matches that name.", "err"); }
    const tag = (t) => t.source === "archive" ? "Archive" : t.phase === "live" ? "Live now" : t.phase === "upcoming" ? "Upcoming" : "Completed";
    $("#tourn-pick").innerHTML = `<li class="muted-s">${hits.length} match${hits.length === 1 ? "" : "es"} for “${esc(input)}”, newest first.</li>` + hits.map((t) =>
      `<li><button class="link-btn" data-pick-eos="${t.id}" data-eos-src="${t.source === "archive" ? "archive" : "live"}">${esc(t.tournamentName)}</button>
       <span class="muted-s">${esc(String(t.startDate || "").slice(0, 10))} · ${esc(t.venue || t.clubName || "")}</span> <span class="tag-src tag-${tag(t).toLowerCase().replace(/\s+/g, "-")}">${tag(t)}</span></li>`).join("");
  } catch (err) { flash(err.message, "err"); }
}

/* Texas Field Archery: Season -> Location -> Tournament menus (lists load live from texasfieldarchery.org). */
const tfaa = { seasons: null, items: [], loc: "", pick: "" };
const fmtDay = (iso) => { const d = new Date(iso + "T12:00:00"); return isNaN(d) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); };
const fmtRange = (a, b) => {
  if (!a) return "";
  if (!b || a === b) return fmtDay(a);
  const [y1, m1] = a.split("-"), [y2, m2] = b.split("-");
  const A = new Date(a + "T12:00:00"), B = new Date(b + "T12:00:00");
  if (y1 === y2 && m1 === m2) return `${A.toLocaleDateString("en-US", { month: "short" })} ${A.getDate()}–${B.getDate()}, ${y1}`;
  return `${A.toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${fmtDay(b)}`;
};
// Ianseo: paste the competition link (ianseo.net/Details.php?toId=…). Name, place and dates come from Ianseo.
async function addIanseoFromInput(input) {
  const id = parseIanseoLink(input);
  if (!id) return flash("Paste the Ianseo competition link (it has toId= in it).", "err");
  try {
    flash("Reading the competition from Ianseo…");
    const { meta } = await computeIanseo(id, () => false);
    await setDoc(doc(db, "tournaments", "ianseo-" + id), { source: "ianseo", extId: id, name: meta.name, location: meta.location,
      startDate: meta.startDate, endDate: meta.endDate, organizer: meta.organizer || "", addedBy: auth.currentUser.email, addedAt: serverTimestamp() });
    $("#tourn-input").value = "";
    flash(`Added ${meta.name}. Pulling every division…`);
    await loadTournaments();
    showResults("ianseo-" + id);
  } catch (err) { flash("Couldn't reach Ianseo: " + err.message, "err"); }
}
// ASA: paste the asaarchery.com event-scores link (Year + Tournament chosen there); give the first day of the event.
async function addAsaFromInput(input) {
  const p = parseAsaLink(input);
  if (!p) return flash("Paste the link from asaarchery.com/scores/event-scores (pick the Year and Tournament there first).", "err");
  const date = $("#tourn-asa-date").value;
  if (!date) { $("#tourn-asa-date").focus(); return flash("Pick the first day of the ASA event (the ASA page doesn't list dates).", "err"); }
  try {
    let { year, tournament, event } = p;
    if (!tournament) {
      const m = await asaMenus(year);
      tournament = ((m.tournaments || []).find((t) => t.selected) || (m.tournaments || [])[0] || {}).id;
      year = year || ((m.years || []).find((y) => y.selected) || {}).id || date.slice(0, 4);
      event = event || ((m.events || []).find((e) => e.selected) || {}).id || "pro-am";
    }
    if (!tournament) return flash("Couldn't read the tournament from that link.", "err");
    year = year || date.slice(0, 4); event = event || "pro-am";
    const m = await asaMenus(year);
    const tn = ((m.tournaments || []).find((t) => t.id === String(tournament)) || {}).name || "Pro/Am";
    const extId = `${year}-${tournament}-${event}`, id = "asa-" + extId;
    await setDoc(doc(db, "tournaments", id), { source: "asa", extId, name: `${year} ASA ${tn}${event !== "pro-am" ? " (" + event.replace(/-/g, " ") + ")" : ""}`,
      location: "", startDate: date, endDate: "", addedBy: auth.currentUser.email, addedAt: serverTimestamp() });
    $("#tourn-input").value = ""; $("#tourn-asa-date").value = "";
    flash(`Added ${year} ASA ${tn}. Pulling every class…`);
    await loadTournaments();
    showResults(id);
  } catch (err) { flash("Couldn't reach ASA: " + err.message, "err"); }
}
function onSourceChange() {
  const isA = $("#tourn-source").value === "asa";
  $("#tourn-asa-date").hidden = !isA;
  const isI = $("#tourn-source").value === "ianseo";
  $("#tourn-input").placeholder = isA ? "Paste the asaarchery.com event-scores link" : isI ? "Paste the ianseo.net competition link" : "Paste a tournament link or ID, or type its name";
  const isF = $("#tourn-source").value === "4h";
  const isT = $("#tourn-source").value === "tfaa";
  $("#tourn-input").hidden = isT || isF;
  $("#tourn-input").required = !isT && !isF;
  $("#tourn-submit").hidden = isT || isF;
  $("#fourh-picker").hidden = !isF;
  $("#tfaa-picker").hidden = !isT;
  $("#tourn-pick-wrap").hidden = true;
  if (isT) tfaaInit();
}
$("#tourn-source").addEventListener("change", onSourceChange);
async function tfaaInit() {
  if (tfaa.seasons) return;
  try {
    tfaa.seasons = await tfaaSeasons();
    $("#tfaa-season").innerHTML = tfaa.seasons.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join("");
    await tfaaLoadSeason(tfaa.seasons[0] && tfaa.seasons[0].id);
  } catch (err) {
    tfaa.seasons = null;
    $("#tfaa-summary").textContent = "Couldn't load the TFAA list: " + err.message;
  }
}
$("#tfaa-season").addEventListener("change", (e) => tfaaLoadSeason(e.target.value));
async function tfaaLoadSeason(id) {
  if (!id) return;
  $("#tfaa-loc").disabled = true;
  $("#tfaa-shoots").innerHTML = `<p class="muted-s">Loading tournaments…</p>`;
  try { tfaa.items = await tfaaSeason(id); } catch (err) { $("#tfaa-shoots").innerHTML = `<p class="empty">Couldn't load this season: ${esc(err.message)}</p>`; return; }
  // Hosts ordered by their most recent posted tournament (newest first); hosts with nothing posted yet
  // follow, ordered by their next scheduled shoot.
  const info = {};
  for (const i of tfaa.items) {
    const x = info[i.loc] || (info[i.loc] = { loc: i.loc, total: 0, posted: 0, lastPosted: "", nextUp: "" });
    x.total++;
    if (i.id) { x.posted++; if (i.startDate > x.lastPosted) x.lastPosted = i.startDate; }
    else if (!x.nextUp || i.startDate < x.nextUp) x.nextUp = i.startDate;
  }
  const hosts = Object.values(info).sort((a, b) =>
    (b.lastPosted ? 1 : 0) - (a.lastPosted ? 1 : 0) ||
    (a.lastPosted ? b.lastPosted.localeCompare(a.lastPosted) : a.nextUp.localeCompare(b.nextUp)) ||
    a.loc.localeCompare(b.loc));
  const short = (iso) => iso ? new Date(iso + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
  $("#tfaa-loc").innerHTML = hosts.map((h) => `<option value="${esc(h.loc)}">${esc(h.loc)} · ${h.lastPosted ? "latest " + short(h.lastPosted) : "next " + short(h.nextUp)} (${h.posted} of ${h.total} posted)</option>`).join("");
  const locs = hosts.map((h) => h.loc);
  $("#tfaa-loc").disabled = !locs.length;
  $("#tfaa-loc-note").textContent = locs.length ? `${locs.length} hosts, most recent results first` : "No tournaments listed for this season.";
  tfaaPickLoc(locs[0] || "");
}
$("#tfaa-loc").addEventListener("change", (e) => tfaaPickLoc(e.target.value));
function tfaaPickLoc(loc) {
  tfaa.loc = loc;
  $("#tfaa-loc").value = loc;
  const first = tfaa.items.filter((i) => i.loc === loc && i.id).sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
  tfaa.pick = first ? first.id : "";
  tfaaRender();
}
function tfaaRender() {
  const shoots = tfaa.items.filter((i) => i.loc === tfaa.loc).sort((a, b) => a.startDate.localeCompare(b.startDate));
  $("#tfaa-shoots").innerHTML = shoots.map((i) => i.id
    ? `<button type="button" class="tfaa-opt${i.id === tfaa.pick ? " is-picked" : ""}" role="option" aria-selected="${i.id === tfaa.pick}" data-tfaa="${esc(i.id)}">
        <span class="tfaa-opt-main"><strong>${esc(i.name)}</strong><span class="muted-s">${esc(fmtRange(i.startDate, i.endDate))}</span></span>
        <span class="tfaa-posted">Results posted</span></button>`
    : `<div class="tfaa-opt is-waiting" role="option" aria-disabled="true">
        <span class="tfaa-opt-main"><strong>${esc(i.name)}</strong><span class="muted-s">${esc(fmtRange(i.startDate, i.endDate))}</span></span>
        <span class="muted-s">Not posted yet</span></div>`).join("") || `<p class="muted-s">No tournaments for this location.</p>`;
  const chosen = tfaa.items.find((i) => i.id && i.id === tfaa.pick);
  const added = chosen && tournaments.some((t) => t.id === "tfaa-" + chosen.id);
  $("#tfaa-add").disabled = !chosen || added;
  $("#tfaa-summary").textContent = !chosen ? "No results posted for this location yet. Pick another location."
    : added ? `${chosen.name} is already in your tournaments.`
    : `Adds ${chosen.name} (${fmtRange(chosen.startDate, chosen.endDate)}) and pulls SPIDERx results from texasfieldarchery.org/results/${chosen.id}`;
}
$("#tfaa-shoots").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tfaa]");
  if (b) { tfaa.pick = b.dataset.tfaa; tfaaRender(); }
});
$("#tfaa-add").addEventListener("click", async () => {
  const i = tfaa.items.find((x) => x.id && x.id === tfaa.pick);
  if (!i) return;
  $("#tfaa-add").disabled = true;
  try {
    await setDoc(doc(db, "tournaments", "tfaa-" + i.id), {
      source: "tfaa", extId: String(i.id), name: i.name, location: i.loc, startDate: i.startDate, endDate: i.endDate,
      season: ($("#tfaa-season").selectedOptions[0] || {}).textContent || "",
      addedBy: auth.currentUser.email, addedAt: serverTimestamp()
    });
    flash(`Added ${i.name}.`);
    await loadTournaments();
    tfaaRender();
    showResults("tfaa-" + i.id);
  } catch (err) { flash(err.message, "err"); tfaaRender(); }
});

async function addEosArchive(id) {
  try {
    const d = await eosGet(`/archive/events/${id}/results`);
    const ev = d.event || {};
    await setDoc(doc(db, "tournaments", "eosa-" + id), {
      source: "eosa", extId: String(id), name: ev.name || "Archived tournament", location: ev.venue || "",
      startDate: ((ev.days || [])[0] || {}).date || "", endDate: ((ev.days || []).slice(-1)[0] || {}).date || "",
      addedBy: auth.currentUser.email, addedAt: serverTimestamp()
    });
    $("#tourn-input").value = "";
    flash(`Added ${ev.name || "tournament"}.`);
    await loadTournaments();
    showResults("eosa-" + id);
  } catch (err) { flash(err.message, "err"); }
}

async function addEosTournament(id) {
  try {
    const sb = await eosGet(`/tournaments/${id}/scoreboard`);
    const t = sb.tournament;
    await setDoc(doc(db, "tournaments", "eos-" + t.id), {
      source: "eos", extId: String(t.id), name: t.tournamentName, location: t.venue || "",
      startDate: (t.startDate || "").slice(0, 10), endDate: "", addedBy: auth.currentUser.email, addedAt: serverTimestamp()
    });
    $("#tourn-input").value = "";
    flash(`Added ${t.tournamentName}.`);
    await loadTournaments();
    showResults("eos-" + t.id);
  } catch (err) { flash(err.message, "err"); }
}

async function addBeTournament(tid) {
  const t = await fetch(`${BE_API}/tournaments/${tid}`).then((r) => r.json());
  await setDoc(doc(db, "tournaments", "be-" + t.id), {
    source: "be", extId: String(t.id), name: t.tournament_name, location: t.location || "",
    startDate: t.start_date || "", endDate: t.end_date || "", addedBy: auth.currentUser.email, addedAt: serverTimestamp()
  });
  $("#tourn-input").value = "";
  flash(`Added ${t.tournament_name}.`);
  await loadTournaments();
  showResults("be-" + t.id);
}

$("#tourn-list").addEventListener("click", async (e) => {
  const open = e.target.closest("[data-open]"), del = e.target.dataset.tdel;
  if (open) showResults(open.dataset.open);
  if (del) {
    const t = tournaments.find((x) => x.id === del);
    if (!confirm(`Remove ${t.name} from your tournament list?`)) return;
    await deleteDoc(doc(db, "tournaments", del));
    await deleteDoc(doc(db, "results", del)).catch(() => {});
    $("#results").hidden = true;
    loadTournaments();
  }
});

function matchRoster(fnm, lnm) {
  const key = nameKey(fnm, lnm);
  return roster.find((a) => nameKey(a.firstName, a.lastName) === key) || roster.find((a) => (a.resAlias || []).includes(key));
}
/* Eyes on Score athlete codes (athleteKey): the same person keeps the same code at every event. The first time an
   archer matches by name, the code is saved on the roster (eosKeys). After that a row with a saved code finds the
   archer even when the name is typed differently, as long as the names are close (siblings registered with one
   email share a code, so the code alone is never enough). Matches to check go to eosmatch/{id}. */
const eosLetters = (v) => String(v || "").toLowerCase().normalize("NFD").replace(/[^a-z]/g, "");
function eosNameClose(r, f, l) {
  const rf = eosLetters(r.firstName), rl = eosLetters(r.lastName), ff = eosLetters(f), fl = eosLetters(l);
  const lastOk = rl === fl || (rl.length > 3 && fl.length > 3 && (rl.startsWith(fl) || fl.startsWith(rl)));
  const firstOk = rf === ff || (rf.length >= 2 && ff.length >= 2 && (rf.startsWith(ff.slice(0, 3)) || ff.startsWith(rf.slice(0, 3))));
  return lastOk && firstOk;
}
function eosMatcher(t) {
  const links = [];
  const fn = (f, l, key, ak) => {
    const a = matchRoster(f, l);
    if (a) {
      if (ak && !(a.eosKeys || []).includes(ak) && !(a.eosNot || []).includes(ak))
        links.push({ a, ak, kind: roster.some((o) => o !== a && (o.eosKeys || []).includes(ak)) ? "family" : "name", listedAs: `${f} ${l}` });
      return true;
    }
    if (!ak) return false;
    const nk = nameKey(f, l);
    const c = roster.filter((r) => (r.eosKeys || []).includes(ak) && !(r.eosNot || []).includes(ak) && !(r.eosNotNames || []).includes(nk) && eosNameClose(r, f, l));
    if (c.length !== 1) return false;
    links.push({ a: c[0], ak, kind: "code", listedAs: `${f} ${l}` });
    return `${c[0].firstName} ${c[0].lastName}`;
  };
  return { fn, links, t };
}
async function flushEos(m) {
  if (!m.links.length) return;
  const seen = new Set();
  try { (await getDocs(collection(db, "eosmatch"))).docs.forEach((d) => seen.add(d.id)); } catch { /* */ }
  const b = writeBatch(db);
  let n = 0;
  for (const x of m.links) {
    if (x.kind !== "code" && !(x.a.eosKeys || []).includes(x.ak)) {
      b.set(doc(db, "roster", x.a.id), { eosKeys: arrayUnion(x.ak) }, { merge: true });
      x.a.eosKeys = [...(x.a.eosKeys || []), x.ak]; n++;
    }
    const id = x.kind === "code" ? `${x.ak}_${x.a.id}_${nameKey(x.listedAs, "")}` : `${x.ak}_${x.a.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    b.set(doc(db, "eosmatch", id), { ak: x.ak, rosterId: x.a.id, rosterName: `${x.a.firstName} ${x.a.lastName}`, listedAs: x.listedAs, kind: x.kind,
      event: (m.t && m.t.name) || "", eventId: (m.t && m.t.id) || "", status: x.kind === "name" ? "ok" : "new", at: serverTimestamp() });
    n++;
  }
  if (n) { await b.commit(); if ($("#eos-review")) renderEosReview().catch(() => {}); }
}
// Pull results for a tournament, matching archers by name and Eyes on Score code.
async function pullResults(t) {
  const m = eosMatcher(t);
  // Pull every archer (not only ours): the whole field is kept in a private, coaches-only copy (fullres/{id}) so a
  // new archer's history can be found later even if the results site goes offline. The public copy stays ours only.
  const hits = new Map();
  const out = await computeResults(t.source, t.extId, (f, l, key, ak) => { const h = m.fn(f, l, key, ak); if (h) hits.set(key, h); return true; });
  try { await flushEos(m); } catch { /* matching still worked */ }
  t._fullP = saveFull(t, out).catch(() => {});
  out.sections = out.sections.map((s) => ({ ...s, rows: s.rows.filter((r) => hits.has(r.key)).map((r) => canonRow(r, hits.get(r.key))) }));
  return out;
}
// A row matched by an Eyes on Score code (hit = roster name) or by a confirmed other spelling (roster resAlias)
// carries the roster name, and keeps the name typed at the event as listedAs.
function canonRow(r, hit) {
  const k = nameKey(r.name, "");
  let nm = typeof hit === "string" ? hit : "";
  if (!nm && !roster.some((a) => nameKey(a.firstName, a.lastName) === k)) { const a = roster.find((x) => (x.resAlias || []).includes(k)); if (a) nm = `${a.firstName} ${a.lastName}`; }
  if (!nm || nameKey(nm, "") === k) return r;
  return { ...r, name: nm, listedAs: r.name, ...(r.key === k ? { key: nameKey(nm, "") } : {}) };
}

/* ---------- Full results: every archer at each tournament, kept privately for coaches (fullres/{id}) ---------- */
const FULL_SAVED_ONLY = new Set(["eosweb", "lfaa", "4h", "s3da"]); // saved copies of old pages: nothing to pull again
const slimRow = (r) => { const o = { n: r.name, c: r.cat || "", t: r.total || 0 }; for (const [a, b] of [["inner", "i"], ["tens", "te"], ["arrows", "a"], ["rank", "r"], ["of", "o"], ["finish", "f"], ["rs", "rs"], ["nr", "nr"], ["key", "k"]]) if (r[a]) o[b] = r[a]; return o; };
const fatRow = (o) => ({ name: o.n, cat: o.c, total: o.t, inner: o.i || 0, tens: o.te || 0, arrows: o.a || 0, rank: o.r || null, of: o.o || null, ...(o.f ? { finish: o.f } : {}), ...(o.rs ? { rs: o.rs } : {}), ...(o.nr ? { nr: o.nr } : {}), key: o.k || nameKey(o.n, "") });
let fullIdx = null; // tournament id -> { n: archers, at }
const fullCache = new Map();
async function loadFullIdx() {
  if (fullIdx) return fullIdx;
  try { const s = await getDoc(doc(db, "fullres", "_index")); fullIdx = s.exists() ? (s.data().t || {}) : {}; } catch { fullIdx = {}; }
  return fullIdx;
}
async function saveFull(t, out) {
  if (!t || !t.id || !out || !Array.isArray(out.sections)) return;
  const sections = out.sections.map((s) => ({ name: s.name, innerLabel: s.innerLabel || "", bracket: !!s.bracket, rows: (s.rows || []).map(slimRow) }));
  const count = new Set(sections.flatMap((s) => s.rows.map((r) => nameKey(r.n, "")))).size;
  if (!count) return;
  const json = JSON.stringify({ v: 1, at: new Date().toISOString(), sections });
  const SIZE = 700000, parts = Math.ceil(json.length / SIZE);
  const b = writeBatch(db);
  for (let i = 0; i < parts; i++) b.set(doc(db, "fullres", i ? `${t.id}__${i}` : t.id), { json: json.slice(i * SIZE, (i + 1) * SIZE), ...(i ? {} : { parts, count, name: t.name || "", at: serverTimestamp() }) });
  b.set(doc(db, "fullres", "_index"), { t: { [t.id]: { n: count, at: new Date().toISOString() } } }, { merge: true });
  await b.commit();
  fullCache.set(t.id, JSON.parse(json));
  if (fullIdx) fullIdx[t.id] = { n: count, at: new Date().toISOString() };
}
async function loadFull(id) {
  if (fullCache.has(id)) return fullCache.get(id);
  const s = await getDoc(doc(db, "fullres", id));
  if (!s.exists()) return null;
  const d = s.data();
  let json = d.json || "";
  for (let i = 1; i < (d.parts || 1); i++) { const x = await getDoc(doc(db, "fullres", `${id}__${i}`)); json += x.exists() ? x.data().json || "" : ""; }
  try { const v = JSON.parse(json); fullCache.set(id, v); return v; } catch { return null; }
}
// Past results for archers just added to the roster: searches every saved full copy.
async function findPast(a, pubById) {
  const key = nameKey(a.firstName, a.lastName), al = new Set(a.resAlias || []);
  const idx = await loadFullIdx(), out = [];
  for (const t of tournaments) {
    if (!idx[t.id]) continue;
    const pub = pubById.get(t.id);
    if (pub && (pub.sections || []).some((s) => (s.rows || []).some((r) => nameKey(r.name, "") === key))) continue; // already in Results
    const full = await loadFull(t.id).catch(() => null);
    if (!full) continue;
    const exact = [], maybe = [];
    for (const s of full.sections) for (const o of s.rows) {
      const k = nameKey(o.n, "");
      if (k === key || al.has(k)) exact.push({ s, o });
      else { const [f, ...l] = String(o.n).trim().split(/\s+/); if (l.length && eosNameClose(a, f, l.join(" ")) && !roster.some((x) => nameKey(x.firstName, x.lastName) === k)) maybe.push({ s, o }); }
    }
    if (exact.length) out.push({ t, kind: "exact", hits: exact });
    else if (maybe.length) out.push({ t, kind: "maybe", hits: maybe });
  }
  return out;
}
let pastFound = []; // [{ a, items }]
async function suggestPast(ids, why = "") {
  if (!canAll) return queuePast(ids, why);
  try {
    if (!tournaments.length) { const snap = await getDocs(query(collection(db, "tournaments"), orderBy("startDate", "desc"))); tournaments = snap.docs.map((d) => ({ id: d.id, ...d.data() })); }
    const pubById = new Map();
    (await getDocs(collection(db, "results"))).docs.forEach((d) => { try { pubById.set(d.id, JSON.parse(d.data().data || "{}")); } catch { /* */ } });
    pastFound = [];
    for (const id of ids) {
      const a = roster.find((r) => r.id === id);
      if (!a) continue;
      const items = await findPast(a, pubById);
      if (items.length) pastFound.push({ a, items });
    }
    if (!pastFound.length) { if (ids.length === 1 && $("#past-dialog").dataset.manual) flash("No past results found in the saved tournaments."); return; }
    renderPast();
    $("#past-dialog").showModal();
  } catch (err) { console.warn("past results", err); } finally { delete $("#past-dialog").dataset.manual; }
}
function renderPast() {
  const sum = (it) => {
    const q = it.hits.find((h) => !h.s.bracket) || it.hits[0], b = it.hits.find((h) => h.s.bracket);
    const r = fatRow(q.o);
    return [r.cat, r.rank ? `${ordinal(r.rank)}${r.of ? " of " + r.of : ""}` : "", r.total ? `${r.total}${r.inner ? " · " + r.inner + "X" : ""}` : "", b && b.o.f ? b.o.f : ""].filter(Boolean).join(" · ");
  };
  $("#past-body").innerHTML = pastFound.map(({ a, items }, ai) => {
    const ex = items.filter((x) => x.kind === "exact"), mb = items.filter((x) => x.kind === "maybe");
    const row = (it, i, on) => `<label class="past-r"><input type="checkbox" data-past="${ai}:${items.indexOf(it)}"${on ? " checked" : ""}>
      <span><b>${esc(it.t.name)}</b>${it.kind === "maybe" ? ` <span class="past-maybe">"${esc(it.hits[0].o.n)}"</span>` : ""}</span><span>${esc(sum(it))}</span><span class="muted-s">${esc(it.t.startDate || "")}</span></label>`;
    return `<section class="past-a"><h3>🔎 Found ${items.length} past result${items.length === 1 ? "" : "s"} for ${esc(a.firstName)} ${esc(a.lastName)}</h3>
      ${ex.length ? `<div class="past-g"><div class="past-gh">✅ Exact name match <span class="rf-n">${ex.length}</span><button type="button" class="link-btn past-selall" data-pastsel="${ai}:exact">Select all</button></div>${ex.map((it, i) => row(it, i, true)).join("")}</div>` : ""}
      ${mb.length ? `<div class="past-g"><div class="past-gh">🤔 Maybe ${esc(a.firstName)} · check these <span class="rf-n">${mb.length}</span><button type="button" class="link-btn past-selall" data-pastsel="${ai}:maybe">Select all</button></div>${mb.map((it, i) => row(it, i, false)).join("")}<p class="muted-s past-note">A similar name. Left unticked until you check. Ticking one also links that spelling to ${esc(a.firstName)} for future refreshes.</p></div>` : ""}
    </section>`;
  }).join("");
  const n = document.querySelectorAll("#past-body input:checked").length;
  $("#past-add").textContent = `Add ${n} result${n === 1 ? "" : "s"}`;
  $("#past-add").disabled = !n;
  const all = document.querySelectorAll("#past-body input[type=checkbox]").length;
  if ($("#past-all")) $("#past-all").textContent = `Add all ${all}`;
}
const confirmMaybe = (n) => confirm(`"Add all" includes ${n} "maybe" result${n === 1 ? "" : "s"} listed under a similar name, not the exact name. Add ${n === 1 ? "it" : "them"} too?`);
const pastCount = () => { const n = document.querySelectorAll("#past-body input:checked").length; $("#past-add").textContent = `Add ${n} result${n === 1 ? "" : "s"}`; $("#past-add").disabled = !n; };
async function addPast() {
  const picks = [...document.querySelectorAll("#past-body input:checked")].map((x) => x.dataset.past.split(":").map(Number));
  if (!picks.length) return;
  $("#past-add").disabled = true; $("#past-add").textContent = "Adding…";
  let n = 0;
  try {
    for (const [ai, ii] of picks) {
      const { a } = pastFound[ai], it = pastFound[ai].items[ii], t = it.t, full = await loadFull(t.id);
      const nm = `${a.firstName} ${a.lastName}`;
      if (it.kind === "maybe") {
        const k = nameKey(it.hits[0].o.n, "");
        await setDoc(doc(db, "roster", a.id), { resAlias: arrayUnion(k) }, { merge: true });
        a.resAlias = [...(a.resAlias || []), k];
      }
      const prev = await readPublic(t.id);
      const payload = prev || { v: 1, id: t.id, source: t.source, extId: t.extId, name: t.name, location: t.location || "", startDate: t.startDate || "", endDate: t.endDate || "",
        onHome: true, status: "auto", season: t.season || "", groupOverride: "", ...(t.organizer && /\bNFAA|Field Archery Association/i.test(t.organizer) ? { org: "nfaa" } : {}), ...(t.source === "4h" ? { org: "4h" } : {}), sections: [], keys: [], alias: {} };
      payload.sections = payload.sections || []; payload.keys = payload.keys || []; payload.alias = payload.alias || {};
      for (const { s, o } of it.hits) {
        const r = fatRow(o);
        let sec = payload.sections.find((x) => x.name === s.name);
        if (!sec) { sec = { name: s.name, innerLabel: s.innerLabel || "", bracket: !!s.bracket, rows: [] }; payload.sections.push(sec); }
        const pr = publicRows([nameKey(r.name, "") === nameKey(nm, "") ? r : { ...r, name: nm, listedAs: r.name }])[0];
        if (!sec.rows.some((x) => x.name === pr.name && (x.cat || "") === (pr.cat || ""))) sec.rows.push(pr);
        if (!payload.keys.includes(r.key)) payload.keys.push(r.key);
        if (pr.listedAs) payload.alias[nameKey(pr.listedAs, "")] = nm;
      }
      payload.updated = new Date().toISOString();
      await writePublic(t.id, payload, false);
      n++;
    }
    $("#past-dialog").close();
    flash(`Added ${n} past result${n === 1 ? "" : "s"}. They show in Results, My Archers, pins and the player card.`);
    autoTournamentPins().catch(() => {});
    loadRoster(true).catch(() => {});
  } catch (err) { flash("Couldn't add: " + err.message, "err"); $("#past-add").disabled = false; renderPast(); }
}
if ($("#past-dialog")) {
  $("#past-body").addEventListener("change", () => { const n = document.querySelectorAll("#past-body input:checked").length; $("#past-add").textContent = `Add ${n} result${n === 1 ? "" : "s"}`; $("#past-add").disabled = !n; });
  $("#past-add").addEventListener("click", addPast);
  // "Select all" on a group ticks (or, if all are ticked, unticks) that group; "Add all" ticks everything and adds.
  $("#past-body").addEventListener("click", (e) => {
    const b = e.target.closest("[data-pastsel]"); if (!b) return;
    e.preventDefault();
    const boxes = [...b.closest(".past-g").querySelectorAll("input[type=checkbox]")], on = !boxes.every((x) => x.checked);
    boxes.forEach((x) => { x.checked = on; }); b.textContent = on ? "Clear all" : "Select all"; pastCount();
  });
  if ($("#past-all")) $("#past-all").addEventListener("click", () => {
    const maybes = [...document.querySelectorAll("#past-body .past-maybe")].length;
    if (maybes && !confirmMaybe(maybes)) return;
    document.querySelectorAll("#past-body input[type=checkbox]").forEach((x) => { x.checked = true; }); pastCount(); addPast();
  });
  $("#past-skip").addEventListener("click", () => $("#past-dialog").close());
}
/* ---------- All results tab (head admin + "Can see all results" coaches) ----------
   Coaches without that switch never read the saved full field: a new archer they add goes to pastq/{rosterId}
   ("New archers to check"), and someone with access reviews the matches. */
async function queuePast(ids, why) {
  const b = writeBatch(db);
  let n = 0;
  for (const id of ids) {
    const a = roster.find((r) => r.id === id);
    if (!a) continue;
    b.set(doc(db, "pastq", id), { name: `${a.firstName || ""} ${a.lastName || ""}`.trim(), why: why || "added", by: auth.currentUser.email, at: serverTimestamp() });
    n++;
  }
  if (n) await b.commit().catch((err) => console.warn("past queue", err));
}
let pastQ = [];
async function loadPastQ() {
  if (!canAll) return;
  pastQ = (await getDocs(collection(db, "pastq"))).docs.map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => ((b.at && b.at.seconds) || 0) - ((a.at && a.at.seconds) || 0));
  const bd = $("#pastq-badge");
  if (bd) { bd.textContent = pastQ.length; bd.hidden = !pastQ.length; }
  groupState();
  renderPastQ();
}
function renderPastQ() {
  const box = $("#pastq-box");
  if (!box) return;
  box.hidden = !pastQ.length;
  const when = (x) => x.at && x.at.toDate ? x.at.toDate().toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
  const WHY = { added: "added", "join form approved": "join form approved", imported: "imported" };
  box.innerHTML = `<div class="ar-gh"><span>🆕</span><h3 class="h3">New archers to check</h3><span class="rf-n">${pastQ.length}</span></div>
    <p class="muted-s ar-gp">Added by coaches who can't see all results. Check each one for past results from the saved tournaments.</p>
    ${pastQ.map((x) => { const on = roster.some((r) => r.id === x.id); return `<div class="ar-q"><b>${esc(x.name)}</b><span class="muted-s">${esc(WHY[x.why] || x.why || "")}${x.by ? " by " + esc(String(x.by).split("@")[0]) : ""}${when(x) ? " · " + esc(when(x)) : ""}${on ? "" : " · no longer on the roster"}</span>
      ${on ? `<button type="button" class="btn btn-red btn-sm" data-pq-check="${esc(x.id)}">Check</button>` : ""}<button type="button" class="link-btn" data-pq-done="${esc(x.id)}">Dismiss</button></div>`; }).join("")}`;
}
document.addEventListener("click", async (e) => {
  const ck = e.target.dataset && e.target.dataset.pqCheck, dn = e.target.dataset && e.target.dataset.pqDone;
  if (!ck && !dn) return;
  const id = ck || dn;
  if (ck) {
    if (!roster.length) await loadRoster(true).catch(() => {});
    e.target.disabled = true; e.target.textContent = "Checking…";
    $("#past-dialog").dataset.manual = "1";
    await suggestPast([id]);
  }
  try { await deleteDoc(doc(db, "pastq", id)); } catch (err) { return flash("Couldn't update the list: " + err.message, "err"); }
  pastQ = pastQ.filter((x) => x.id !== id);
  const bd = $("#pastq-badge"); if (bd) { bd.textContent = pastQ.length; bd.hidden = !pastQ.length; }
  renderPastQ();
});

let allLoaded = null; // Promise of [{ t, full }]
function loadAllFull() {
  if (allLoaded) return allLoaded;
  allLoaded = (async () => {
    if (!tournaments.length) { const snap = await getDocs(query(collection(db, "tournaments"), orderBy("startDate", "desc"))); tournaments = snap.docs.map((d) => ({ id: d.id, ...d.data() })); }
    fullIdx = null;
    const idx = await loadFullIdx(), list = tournaments.filter((t) => idx[t.id]), out = [];
    for (let i = 0; i < list.length; i += 8) {
      const part = await Promise.all(list.slice(i, i + 8).map((t) => loadFull(t.id).then((full) => (full ? { t, full } : null)).catch(() => null)));
      out.push(...part.filter(Boolean));
      const note = $("#ar-note"); if (note) note.textContent = `Loading saved tournaments… ${Math.min(i + 8, list.length)} of ${list.length}`;
    }
    return out;
  })();
  allLoaded.catch(() => { allLoaded = null; });
  return allLoaded;
}
async function loadAllRes() {
  if (!canAll) return;
  loadPastQ().catch(() => {});
  if (!roster.length) loadRoster(true).catch(() => {});
  const all = await loadAllFull().catch((err) => { $("#ar-note").textContent = "Couldn't load the saved tournaments: " + err.message; return null; });
  if (!all) return;
  const n = all.reduce((a, x) => a + ((fullIdx && fullIdx[x.t.id] && fullIdx[x.t.id].n) || 0), 0);
  $("#ar-note").textContent = `${all.length} saved tournaments · ${n.toLocaleString()} archer entries. Type a full or partial name.`;
}
const arOrg = (t) => t.source === "asa" ? "ASA" : t.source === "s3da" ? "S3DA" : t.source === "4h" ? "Texas 4-H"
  : (t.source === "tfaa" || t.source === "lfaa" || /\bNFAA|Field Archery/i.test(`${t.organizer || ""} ${t.name || ""}`)) ? "NFAA / field" : /vegas/i.test(t.name || "") ? "Vegas" : "USA Archery";
let arPeople = new Map();
/* ---------- Scouting report: one archer's history narrowed to a kind of event, set against each field ---------- */
const scout = { key: "", q: "all", range: "all", custom: null };
const SC_USA = (t) => t.source === "be" || /USA Archery|\bUSATS?\b|JOAD|Target Series/i.test(t.name || "");
// USA Archery season: Sept–Aug, named by the year it ends in. TFAA league season: Jul–Jun.
const scUsaSeason = (d) => { const y = +String(d || "").slice(0, 4), m = +String(d || "").slice(5, 7); return y ? (m >= 9 ? y + 1 : y) : 0; };
const scTfaaSeason = (t) => { if (t.season) return String(t.season).replace(/\s*season$/i, ""); const y = +String(t.startDate || "").slice(0, 4), m = +String(t.startDate || "").slice(5, 7); return y ? (m >= 7 ? `${y}–${y + 1}` : `${y - 1}–${y}`) : ""; };
const scYear = (t) => String(t.startDate || "").slice(0, 4);
const SC_Q = [
  ["Seasons", [["usa", "📅 USA Archery season", "Sept–Aug", SC_USA, (t) => { const y = scUsaSeason(t.startDate); return y ? [String(y), `${y} season (Sept ${y - 1} – Aug ${y})`] : null; }],
    ["tfaas", "🏹 TFAA league season", "Jul–Jun", (t) => t.source === "tfaa", (t) => { const n = scTfaaSeason(t); return n ? [n, `${n} season`] : null; }]]],
  ["Nationals", [["usain", "🇺🇸 USA Indoor Nationals", "", (t) => /Indoor Nationals/i.test(t.name || "") && SC_USA(t)],
    ["joad", "🎯 JOAD Target Nationals & U.S. Open", "", (t) => /Target Nationals|U\.?\s?S\.? Open/i.test(t.name || "")],
    ["usats", "USATS events", "", (t) => /\bUSATS?\b|Target Series/i.test(t.name || "")],
    ["nat", "🏆 All national events", "", (t) => /national/i.test(t.name || "")]]],
  ["Big events", [["vegas", "🎰 Vegas Shoot", "", (t) => /vegas shoot/i.test(t.name || "")], ["hlsr", "🐂 HLSR", "indoor + 3D", (t) => /HLSR/i.test(t.name || "")],
    ["ringer", "💍 Texas Ringer", "", (t) => /ringer/i.test(t.name || "")], ["aggie", "👍 Aggie Invitational", "", (t) => /aggie/i.test(t.name || "")]]],
  ["Texas", [["tsaa", "⭐ TSAA · Texas State Archery Association", "state indoor + outdoor", (t) => t.source !== "tfaa" && /TSAA|Texas State Archery|Texas State (Indoor|Outdoor)|State (Indoor|Outdoor) Championship/i.test(t.name || "")],
    ["tfaa", "TFAA shoots", "", (t) => t.source === "tfaa"], ["sywa", "SYWAT / SYWAB", "", (t) => /SYWA[TB]/i.test(t.name || "")]]],
  ["Youth programs", [["s3da", "S3DA", "our archers only", (t) => t.source === "s3da" || /S3DA/i.test(t.name || "")], ["4h", "Texas 4-H", "our archers only", (t) => t.source === "4h" || /4-H/i.test(t.name || "")]]],
  ["Shortcuts", [["all", "Everything", "", () => true], ["last5", "Last 5 tournaments", "", () => true], ["podium", "Podiums only", "", () => true], ["svl", "This USA season vs last", "", () => true]]],
];
const SC_BY = new Map(SC_Q.flatMap(([, l]) => l.map((x) => [x[0], x])));
const scType = (t, cap) => /3D/i.test(t.name || "") ? "3D" : /indoor|vegas|ringer|lancaster/i.test(t.name || "") || t.source === "tfaa" ? "Indoor" : /outdoor|target nationals|u\.?s\.? open|field/i.test(t.name || "") || cap > 900 ? "Outdoor" : cap && cap <= 600 ? "Indoor" : "Outdoor";
const SC_BUCKETS = [150, 240, 300, 330, 360, 420, 600, 720, 900, 1200, 1440];
// One entry per tournament: the archer's main row, their division's field in that event, and the round it was shot on.
function scoutEvents(key) {
  const p = arPeople.get(key);
  if (!p) return [];
  const byT = new Map();
  for (const h of p.rows) { if (!byT.has(h.t.id)) byT.set(h.t.id, []); byT.get(h.t.id).push(h); }
  return [...byT.values()].map((hits) => {
    const q = hits.find((h) => !h.s.bracket) || hits[0], b = hits.find((h) => h.s.bracket && h.o.f), t = q.t, me = fatRow(q.o);
    const field = q.s.rows.filter((o) => (o.c || "") === (q.o.c || "") && o.t > 0).map(fatRow);
    const cap = Math.max(0, ...field.map((r) => r.total)) || Math.max(0, ...q.s.rows.map((o) => o.t || 0)); // the division's own round (youth often shoot fewer arrows)
    const bucket = SC_BUCKETS.find((x) => cap <= x) || Math.ceil(cap / 100) * 100;
    const tot = field.map((r) => r.total).sort((x, y) => y - x);
    const avg = tot.length ? Math.round(tot.reduce((x, y) => x + y, 0) / tot.length) : 0;
    const top10 = tot.length ? tot[Math.max(0, Math.ceil(tot.length * 0.1) - 1)] : 0;
    const third = field.find((r) => r.rank === 3);
    const ours = field.filter((r) => r.key !== me.key).map((r) => { const k = nameKey(r.name, ""); return { r, a: roster.find((a) => nameKey(a.firstName, a.lastName) === k || (a.resAlias || []).includes(k)) }; }).filter((x) => x.a);
    return { t, me, fin: b ? b.o.f : "", field, avg, top10, third, cap, round: `${bucket} round`, type: scType(t, cap), bow: bowTag(me.cat), ours };
  }).sort((a, b) => String(b.t.startDate || "").localeCompare(String(a.t.startDate || "")));
}
function scoutOpen(key) { Object.assign(scout, { key, q: "all", range: "all", custom: null }); scoutDraw(); $("#ar-out").scrollIntoView({ behavior: "smooth", block: "start" }); }
function scoutCustomRead() {
  const v = (id) => ($(id) || {}).value || "";
  return { name: v("#sc-name").trim(), org: v("#sc-org"), type: v("#sc-type"), bow: v("#sc-bow"), from: v("#sc-from"), to: v("#sc-to") };
}
// Which events, and the choices for "last event / a year / all years".
function scoutPick(all) {
  const Q = SC_BY.get(scout.q);
  let evs = all, title = "Everything", years = [];
  if (scout.q === "custom" && scout.custom) {
    const c = scout.custom, w = norm(c.name).split(" ").filter(Boolean);
    evs = all.filter((e) => (!w.length || w.every((x) => norm(e.t.name).includes(x))) && (!c.org || arOrg(e.t) === c.org) && (!c.type || e.type === c.type) && (!c.bow || e.bow === c.bow)
      && (!c.from || String(e.t.startDate || "") >= c.from) && (!c.to || String(e.t.startDate || "") <= c.to));
    title = [c.name && `"${c.name}"`, c.org, c.type, c.bow, (c.from || c.to) && `${c.from || "…"} to ${c.to || "…"}`].filter(Boolean).join(" · ") || "Everything";
    return { evs, title, years };
  }
  if (!Q) return { evs, title, years };
  title = Q[1].replace(/^\p{Extended_Pictographic}\S*\s/u, "");
  if (scout.q === "last5") return { evs: all.slice(0, 5), title, years };
  if (scout.q === "podium") return { evs: all.filter((e) => e.me.rank && e.me.rank <= 3), title, years };
  if (scout.q === "svl") return { evs: all.filter((e) => SC_USA(e.t)), title, years, svl: true };
  evs = all.filter((e) => Q[3](e.t));
  const yk = Q[4] || ((t) => { const y = scYear(t); return y ? [y, y] : null; });
  const ym = new Map(); for (const e of evs) { const y = yk(e.t); if (y) ym.set(y[0], y[1]); }
  years = [...ym.entries()].sort((a, b) => String(b[0]).localeCompare(String(a[0])));
  if (scout.range === "last") evs = evs.slice(0, 1);
  else if (scout.range !== "all") { evs = evs.filter((e) => { const y = yk(e.t); return y && y[0] === scout.range; }); title += " · " + (ym.get(scout.range) || scout.range); }
  return { evs, title, years };
}
function scoutSummary(evs) {
  // Averages only within one round: a 300 NFAA round and a 900 Vegas round are never mixed.
  const by = new Map();
  for (const e of evs) { if (!e.me.total) continue; const k = e.round + " · " + (e.bow || "bow"); if (!by.has(k)) by.set(k, []); by.get(k).push(e); }
  return [...by.entries()].sort((a, b) => b[1].length - a[1].length).map(([k, l]) => {
    const tot = l.map((e) => e.me.total), avg = Math.round(tot.reduce((x, y) => x + y, 0) / tot.length);
    const best = l.reduce((m, e) => (e.me.total > m.me.total || (e.me.total === m.me.total && (e.me.inner || 0) > (m.me.inner || 0)) ? e : m), l[0]);
    const chron = [...l].sort((a, b) => String(a.t.startDate || "").localeCompare(String(b.t.startDate || "")));
    const trend = l.length > 1 ? chron[chron.length - 1].me.total - chron[0].me.total : null;
    const pc = l.filter((e) => e.me.rank && e.me.of > 1).map((e) => e.me.rank / e.me.of);
    const pct = pc.length ? Math.max(1, Math.round(100 * pc.reduce((x, y) => x + y, 0) / pc.length)) : null;
    const lastPod = chron.slice().reverse().find((e) => e.third && e.me.rank > 3);
    return { k, l, avg, best, trend, pct, pods: l.filter((e) => e.me.rank && e.me.rank <= 3).length, gap: lastPod ? lastPod.third.total - lastPod.me.total : null, chron };
  });
}
function scoutH2H(evs, me) {
  const m = new Map();
  for (const e of evs) for (const { r, a } of e.ours) {
    if (!e.me.rank || !r.rank) continue;
    const x = m.get(a.id) || { a, w: 0, l: 0 };
    if (e.me.rank < r.rank) x.w++; else if (e.me.rank > r.rank) x.l++;
    m.set(a.id, x);
  }
  return [...m.values()].sort((x, y) => (y.w + y.l) - (x.w + x.l)).slice(0, 6);
}
function scoutBlock(sm) {
  const f = (n) => (n > 0 ? "+" : "") + n;
  return `<div class="sc-grp"><p class="lab">${esc(sm.k)} · ${sm.l.length} event${sm.l.length === 1 ? "" : "s"}</p><div class="sc-tiles">
    <div class="sc-t"><b>${sm.avg}</b><span>Average score</span></div>
    <div class="sc-t"><b>${sm.best.me.total}${sm.best.me.inner ? `<small> · ${sm.best.me.inner}X</small>` : ""}</b><span>Best · ${esc(scYear(sm.best.t))}</span></div>
    <div class="sc-t"><b class="${sm.trend == null ? "" : sm.trend >= 0 ? "sc-up" : "sc-dn"}">${sm.trend == null ? "–" : f(sm.trend)}</b><span>${sm.trend == null ? "One event" : `${esc(scYear(sm.chron[0].t))} → ${esc(scYear(sm.chron[sm.chron.length - 1].t))}`}</span></div>
    <div class="sc-t"><b>${sm.pct == null ? "–" : "Top " + sm.pct + "%"}</b><span>Average finish in division</span></div>
    <div class="sc-t"><b>${sm.pods}</b><span>Podium${sm.pods === 1 ? "" : "s"}${sm.gap != null ? ` · ${sm.gap} pts short of 3rd last time` : ""}</span></div>
  </div></div>`;
}
function scoutTable(evs) {
  return `<div class="sc-tbl"><div class="sc-r sc-h"><span>Event</span><span>Division</span><span>Place</span><span>Score</span><span>Rounds</span><span>Field avg</span><span>vs top 10%</span></div>
    ${evs.map((e) => { const r = e.me, w = e.top10 ? Math.max(4, Math.min(100, Math.round(100 * r.total / e.top10))) : 0;
      return `<div class="sc-r"><span><b>${esc(e.t.name)}</b><small class="muted-s">${esc(e.t.startDate || "")} · ${esc(e.round)}</small></span><span>${esc(r.cat || "")}</span><span>${r.rank ? `${ordinal(r.rank)}${r.of ? " of " + r.of : ""}` : "–"}${e.fin ? `<small class="muted-s">${esc(e.fin)}</small>` : ""}</span>
        <span><b>${r.total || "–"}</b>${r.inner ? ` · ${r.inner}X` : ""}</span><span class="muted-s">${Array.isArray(r.rs) && r.rs.length > 1 ? r.rs.map((x) => (Array.isArray(x) ? x[0] : x)).join(" / ") : ""}</span>
        <span>${e.avg || "–"}${e.field.length > 1 ? `<small class="muted-s">${e.field.length} in division</small>` : ""}</span><span>${w ? `<span class="sc-bar" title="Top 10% shot ${e.top10}+"><i style="width:${w}%"></i></span><small class="muted-s">top 10% ${e.top10}+</small>` : ""}</span></div>`; }).join("")}</div>`;
}
function scoutDraw() {
  const p = arPeople.get(scout.key);
  if (!p) return;
  const all = scoutEvents(scout.key), pick = scoutPick(all), evs = pick.evs;
  const divs = [...new Set(all.map((e) => e.me.cat).filter(Boolean))];
  const bows = [...new Set(all.map((e) => e.bow).filter(Boolean))], orgs = [...new Set(all.map((e) => arOrg(e.t)))];
  const c = scout.custom || {};
  const chipQ = (x) => { const n = x[0] === "last5" || x[0] === "all" || x[0] === "podium" || x[0] === "svl" ? null : all.filter((e) => x[3](e.t)).length;
    return `<button type="button" class="sc-chip${scout.q === x[0] ? " on" : ""}${n === 0 ? " dim" : ""}" data-sc-q="${x[0]}">${esc(x[1])}${x[2] ? ` <i>${esc(x[2])}</i>` : ""}${n != null ? ` <em>${n}</em>` : ""}</button>`; };
  let body;
  if (!evs.length) body = `<p class="muted-s">No events for ${esc(p.name)} in this report.${SC_BY.get(scout.q) && /our archers only/.test(SC_BY.get(scout.q)[2]) ? " These are older saved copies that only kept our archers." : ""}</p>`;
  else if (pick.svl) {
    const cur = Math.max(...evs.map((e) => scUsaSeason(e.t.startDate))), a = evs.filter((e) => scUsaSeason(e.t.startDate) === cur), b = evs.filter((e) => scUsaSeason(e.t.startDate) === cur - 1);
    const side = (l, y) => `<div><h4 class="sc-sub">${y} season · ${l.length} event${l.length === 1 ? "" : "s"}</h4>${l.length ? scoutSummary(l).map(scoutBlock).join("") : `<p class="muted-s">No events.</p>`}</div>`;
    body = `<div class="sc-two">${side(a, cur)}${side(b, cur - 1)}</div>${scoutTable(evs.filter((e) => scUsaSeason(e.t.startDate) >= cur - 1))}`;
  } else {
    const h2h = scoutH2H(evs);
    body = scoutSummary(evs).map(scoutBlock).join("") + scoutTable(evs)
      + (h2h.length ? `<div class="sc-card"><p class="lab">Against our archers · same division, same event</p><p>${h2h.map((x) => `<b>${esc(x.a.firstName)} ${esc(x.a.lastName)}</b>: ${esc(String(p.name).split(/\s+/)[0])} ${x.w}–${x.l}`).join(" · ")}</p><p class="muted-s">Wins are finishing ahead in the same division at the same event.</p></div>` : "");
  }
  const showRange = pick.years.length > 0 && scout.q !== "custom";
  $("#ar-out").innerHTML = `<div class="sc">
    <div class="sc-top"><button type="button" class="btn btn-outline btn-sm" id="sc-back">⬅ Back to search</button><h3 class="sc-nm">${esc(p.name)}</h3><span class="muted-s">${esc(divs.slice(0, 3).join(" · "))} · ${all.length} tournament${all.length === 1 ? "" : "s"}</span></div>
    <div class="sc-q">${SC_Q.map(([g, l]) => `<div class="sc-qrow"><span class="sc-ql">${esc(g)}</span><div class="sc-chips">${l.map(chipQ).join("")}</div></div>`).join("")}</div>
    <details class="sc-own"${scout.q === "custom" ? " open" : ""}><summary>Or build your own</summary><div class="sc-form">
      <input id="sc-name" placeholder="Event name contains…" value="${esc(c.name || "")}">
      <select id="sc-org"><option value="">Any organization</option>${orgs.map((o) => `<option${c.org === o ? " selected" : ""}>${esc(o)}</option>`).join("")}</select>
      <select id="sc-type"><option value="">Indoor, outdoor or 3D</option>${["Indoor", "Outdoor", "3D"].map((o) => `<option${c.type === o ? " selected" : ""}>${o}</option>`).join("")}</select>
      <select id="sc-bow"><option value="">Any bow</option>${bows.map((o) => `<option${c.bow === o ? " selected" : ""}>${esc(o)}</option>`).join("")}</select>
      <label>From <input type="date" id="sc-from" value="${esc(c.from || "")}"></label><label>To <input type="date" id="sc-to" value="${esc(c.to || "")}"></label>
      <button type="button" class="btn btn-red btn-sm" id="sc-run">Run</button></div></details>
    <div class="sc-head"><h3 class="h3">${esc(pick.title)}</h3><span class="muted-s">${evs.length} event${evs.length === 1 ? "" : "s"}</span>
      ${showRange ? `<select id="sc-range" aria-label="Which events"><option value="all"${scout.range === "all" ? " selected" : ""}>All years</option><option value="last"${scout.range === "last" ? " selected" : ""}>Last event</option>${pick.years.map(([k, l]) => `<option value="${esc(k)}"${scout.range === k ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>` : ""}
      <span class="sc-sp"></span><button type="button" class="btn btn-outline btn-sm" id="sc-copy">📋 Copy</button><button type="button" class="btn btn-outline btn-sm" id="sc-print">🖨 Print</button></div>
    <div id="sc-body">${body}</div>
    <p class="muted-s">Based on the ${all.length} saved tournaments ${esc(String(p.name).split(/\s+/)[0])} appears in. Events we never added aren't counted. Coaches only: never on the website.</p>
  </div>`;
}
function scoutText() {
  const p = arPeople.get(scout.key), all = scoutEvents(scout.key), pick = scoutPick(all);
  const lines = [`Scouting report: ${p.name} · ${pick.title} (${pick.evs.length} events)`];
  for (const sm of scoutSummary(pick.evs)) lines.push(`${sm.k}: average ${sm.avg}, best ${sm.best.me.total}${sm.best.me.inner ? " · " + sm.best.me.inner + "X" : ""} (${scYear(sm.best.t)})${sm.trend != null ? `, trend ${sm.trend >= 0 ? "+" : ""}${sm.trend}` : ""}${sm.pct != null ? `, top ${sm.pct}% on average` : ""}, ${sm.pods} podiums`);
  for (const e of pick.evs) lines.push(`- ${e.t.startDate || ""} ${e.t.name}: ${e.me.cat || ""}, ${e.me.rank ? ordinal(e.me.rank) + (e.me.of ? " of " + e.me.of : "") : ""}, ${e.me.total || ""}${e.me.inner ? " · " + e.me.inner + "X" : ""} (field avg ${e.avg || "–"})`);
  return lines.join("\n");
}
async function scoutCopy() { try { await navigator.clipboard.writeText(scoutText()); flash("Report copied. Coaches only: please don't post it."); } catch { flash("Couldn't copy here.", "err"); } }
function scoutPrint() {
  const w = window.open("", "_blank");
  if (!w) return flash("Allow pop-ups to print.", "err");
  w.document.write(`<!doctype html><title>Scouting report</title><style>body{font:13px system-ui;margin:24px;color:#000}pre{white-space:pre-wrap;font:13px/1.5 system-ui}</style><pre>${esc(scoutText())}</pre><p style="color:#666">Team SPIDERx coaches only.</p>`);
  w.document.close(); w.focus(); w.print();
}
async function arSearch(q) {
  const out = $("#ar-out");
  const words = norm(q).split(" ").filter(Boolean);
  if (!words.length) { out.innerHTML = ""; return; }
  out.innerHTML = `<p class="muted-s">Searching…</p>`;
  const all = await loadAllFull();
  const qk = nameKey(q, ""), parts = q.trim().split(/\s+/), probe = parts.length > 1 ? { firstName: parts[0], lastName: parts.slice(1).join(" ") } : null;
  const people = new Map(); // nameKey -> { name, kind, rows: [] }
  for (const { t, full } of all) for (const s of full.sections) for (const o of s.rows) {
    const k = nameKey(o.n, "");
    let kind = "";
    if (k === qk) kind = "exact";
    else { const nw = norm(o.n).split(" "); if (words.every((w) => nw.some((x) => x.startsWith(w)))) kind = "part";
      else if (probe) { const [f, ...l] = String(o.n).trim().split(/\s+/); if (l.length && eosNameClose(probe, f, l.join(" "))) kind = "maybe"; } }
    if (!kind) continue;
    if (!people.has(k)) people.set(k, { name: o.n, kind, rows: [] });
    people.get(k).rows.push({ t, s, o });
  }
  const rank = { exact: 0, part: 1, maybe: 2 };
  arPeople = people;
  const list = [...people.entries()].sort((a, b) => rank[a[1].kind] - rank[b[1].kind] || new Set(b[1].rows.map((r) => r.t.id)).size - new Set(a[1].rows.map((r) => r.t.id)).size).slice(0, 40);
  if (!list.length) { out.innerHTML = `<p class="muted-s">No one by that name in the saved tournaments.</p>`; return; }
  const more = people.size > list.length ? `<p class="muted-s">Showing 40 of ${people.size} names. Type more of the name to narrow it down.</p>` : "";
  out.innerHTML = more + list.map(([k, p], i) => arPerson(k, p, list.length <= 3 || (i === 0 && p.kind === "exact"))).join("");
}
function arPerson(k, p, open) {
  const byT = new Map();
  for (const h of p.rows) { if (!byT.has(h.t.id)) byT.set(h.t.id, { t: h.t, hits: [] }); byT.get(h.t.id).hits.push(h); }
  const evs = [...byT.values()].sort((a, b) => String(b.t.startDate || "").localeCompare(String(a.t.startDate || "")));
  const best = new Map(); let pods = 0; const bows = new Map();
  const lines = evs.map(({ t, hits }) => {
    const q = hits.find((h) => !h.s.bracket) || hits[0], b = hits.find((h) => h.s.bracket && h.o.f), r = fatRow(q.o);
    if (r.rank && r.rank <= 3) pods++;
    if (r.cat) bows.set(r.cat, (bows.get(r.cat) || 0) + 1);
    const org = arOrg(t), cur = best.get(org);
    if (r.total && (!cur || r.total > cur.r.total || (r.total === cur.r.total && (r.inner || 0) > (cur.r.inner || 0)))) best.set(org, { r, t });
    return `<div class="ar-r"><b>${esc(t.name)}</b><span>${esc(r.cat || "")}</span><span>${r.rank ? `${ordinal(r.rank)}${r.of ? " of " + r.of : ""}` : ""}${r.total ? `${r.rank ? " · " : ""}${r.total}${r.inner ? " · " + r.inner + "X" : ""}` : ""}${b ? ` · ${esc(b.o.f)}` : ""}</span><span class="muted-s">${esc(t.startDate || "")}</span></div>`;
  }).join("");
  const onR = roster.find((a) => nameKey(a.firstName, a.lastName) === k || (a.resAlias || []).includes(k));
  const tiles = [...best.entries()].slice(0, 3).map(([org, { r, t }]) => `<div class="ar-bt"><b>${r.total}${r.inner ? " · " + r.inner + "X" : ""}</b><span>Best ${esc(org)}</span><small>${esc(t.name)}</small></div>`).join("")
    + `<div class="ar-bt"><b>${pods}</b><span>Podium${pods === 1 ? "" : "s"}</span><small>${evs.length} tournament${evs.length === 1 ? "" : "s"}</small></div>`;
  const pill = p.kind === "maybe" ? `<span class="past-maybe">maybe · similar spelling</span>` : "";
  return `<details class="ar-p"${open ? " open" : ""}><summary><span class="ar-nm">${esc(p.name)}</span> ${pill}<span class="rf-n">${evs.length}</span>${onR ? `<span class="spill spill-paid">On roster</span>` : ""}<button type="button" class="btn btn-red btn-sm" data-ar-scout="${esc(k)}">📊 Scouting report</button></summary>
    <div class="ar-bests">${tiles}</div>
    <div class="ar-r ar-h"><span>Tournament</span><span>Division</span><span>Place · score</span><span>Date</span></div>${lines}
    ${onR ? "" : `<div class="ar-act"><button type="button" class="btn btn-red btn-sm" data-ar-add="${esc(p.name)}">＋ Add ${esc(String(p.name).split(/\s+/)[0])} to the roster</button><span class="muted-s">Opens Add archer with the name filled in. After you save, these results are offered to add.</span></div>`}
  </details>`;
}
if ($("#ar-form")) {
  $("#ar-out").addEventListener("change", (e) => { if (e.target.id === "sc-range") { scout.range = e.target.value; scoutDraw(); } });
  $("#ar-form").addEventListener("submit", (e) => { e.preventDefault(); arSearch($("#ar-q").value).catch((err) => { $("#ar-out").innerHTML = `<p class="muted-s">Couldn't search: ${esc(err.message)}</p>`; }); });
  $("#ar-out").addEventListener("click", (e) => {
    const sc = e.target.closest("[data-ar-scout]");
    if (sc) { e.preventDefault(); return scoutOpen(sc.dataset.arScout); }
    if (e.target.closest("#sc-back")) { e.preventDefault(); return arSearch($("#ar-q").value); }
    const qb = e.target.closest("[data-sc-q]");
    if (qb) { scout.q = qb.dataset.scQ; scout.range = "all"; scout.custom = null; return scoutDraw(); }
    if (e.target.closest("#sc-run")) { scout.q = "custom"; scout.custom = scoutCustomRead(); return scoutDraw(); }
    if (e.target.closest("#sc-copy")) return scoutCopy();
    if (e.target.closest("#sc-print")) return scoutPrint();
    const nm = e.target.dataset && e.target.dataset.arAdd;
    if (!nm) return;
    const [f, ...l] = nm.trim().split(/\s+/);
    openArcher(null);
    const fm = $("#archer-form");
    fm.elements.firstName.value = f.charAt(0).toUpperCase() + f.slice(1).toLowerCase();
    fm.elements.lastName.value = l.join(" ").replace(/\b([a-z])([a-z']*)/gi, (m, a, b) => a.toUpperCase() + b.toLowerCase());
  });
}
let eosAll = false;
async function renderEosReview() {
  const box = $("#eos-review");
  if (!box) return;
  let items = [];
  try { items = (await getDocs(collection(db, "eosmatch"))).docs.map((d) => ({ id: d.id, ...d.data() })); } catch { box.hidden = true; return; }
  const open = items.filter((x) => x.status === "new"), auto = items.filter((x) => x.status === "ok" && x.kind === "name");
  box.hidden = !open.length && !auto.length;
  const WHY = { code: ["Same code", "different spelling"], family: ["Family code", "matched by name"], name: ["Name + class", "code saved"] };
  const row = (x) => `<li class="eos-row"><span><strong>${esc(x.listedAs)}</strong><span class="muted-s">${esc(x.event)}</span></span>
    <span><strong>${esc(x.rosterName)}</strong>${x.kind === "family" ? `<span class="muted-s">shares a code with a family member</span>` : ""}</span>
    <span><span class="spill ${x.kind === "code" ? "spill-paid" : "spill-pending"}">${WHY[x.kind][0]}</span><span class="muted-s">${WHY[x.kind][1]}</span></span>
    <span class="eos-acts">${x.status === "new" ? `<button type="button" class="btn btn-sm ${x.kind === "code" ? "btn-red" : "btn-outline"}" data-em-ok="${esc(x.id)}">${x.kind === "code" ? "Same archer" : "OK"}</button>` : ""}<button type="button" class="btn btn-sm btn-outline" data-em-no="${esc(x.id)}">${x.kind === "code" ? "No" : "Wrong archer"}</button></span></li>`;
  box.innerHTML = `<h3 class="evreq-h">Eyes on Score matches to check <span class="muted-s">· ${open.length}</span></h3>
    <p class="muted-s" style="margin:0 0 6px">Eyes on Score gives each archer a code that stays the same at every event. Exact name matches go straight through; these are the ones worth a look.</p>
    <ul class="eos-list">${open.map(row).join("") || `<li class="muted-s">Nothing to check.</li>`}</ul>
    ${auto.length ? `<button type="button" class="link-btn" id="eos-all">${eosAll ? "Hide" : "Show"} ${auto.length} linked automatically</button>${eosAll ? `<ul class="eos-list">${auto.map(row).join("")}</ul>` : ""}` : ""}`;
}
document.addEventListener("click", async (e) => {
  if (e.target.id === "eos-all") { eosAll = !eosAll; return renderEosReview(); }
  const okId = e.target.dataset && e.target.dataset.emOk, noId = e.target.dataset && e.target.dataset.emNo;
  if (!okId && !noId) return;
  try {
    const s = await getDoc(doc(db, "eosmatch", okId || noId));
    if (!s.exists()) return;
    const x = s.data();
    if (okId) await setDoc(doc(db, "eosmatch", okId), { status: "ok", checkedBy: auth.currentUser.email, checkedAt: serverTimestamp() }, { merge: true });
    else {
      const b = writeBatch(db);
      b.set(doc(db, "eosmatch", noId), { status: "no", checkedBy: auth.currentUser.email, checkedAt: serverTimestamp() }, { merge: true });
      b.set(doc(db, "roster", x.rosterId), x.kind === "code" ? { eosNotNames: arrayUnion(nameKey(x.listedAs, "")) } : { eosKeys: arrayRemove(x.ak), eosNot: arrayUnion(x.ak) }, { merge: true });
      await b.commit();
      const a = roster.find((r) => r.id === x.rosterId);
      if (a) { if (x.kind === "code") a.eosNotNames = [...(a.eosNotNames || []), nameKey(x.listedAs, "")]; else { a.eosKeys = (a.eosKeys || []).filter((k) => k !== x.ak); a.eosNot = [...(a.eosNot || []), x.ak]; } }
      flash(`Unlinked. Open ${x.event || "the tournament"} and it will update without ${x.listedAs}.`);
    }
    renderEosReview();
  } catch (err) { flash("Couldn't save: " + err.message, "err"); }
});

let currentResults = null;
async function showResults(id, quiet) {
  const t = tournaments.find((x) => x.id === id);
  if (!t) return;
  currentResults = id;
  const box = $("#results");
  box.hidden = false;
  $("#results-title").textContent = t.name;
  $("#results-meta").textContent = `${t.startDate}${t.location ? " · " + t.location : ""}`;
  if (!quiet) {
    $("#pub-tools").hidden = true;
    $("#results-body").innerHTML = `<p class="muted-s">Loading results…</p>`;
    box.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  try {
    // Old eyesonscore.com web pages: copied once into the public results, nothing to pull again.
    if (t.source === "eosweb" || t.source === "lfaa" || t.source === "4h" || t.source === "s3da") {
      const p = await readPublic(t.id);
      if (!p) throw new Error("No saved copy of these results.");
      renderSections(p.sections || []);
      showPublicControls(p);
      return;
    }
    const { sections } = await pullResults(t);
    if (t._fullP) t._fullP.then(() => refreshFullPills([t.id]));
    applyRoundFix(t, sections);
    renderSections(sections);
    const d = await publishResults(t, sections);
    const line = diffLine(d);
    if (line) { $("#results-updated").innerHTML = `${esc($("#results-updated").textContent)} · <b class="rf-hit">${esc(line)}</b>`; }
    else if (d) $("#results-updated").textContent += " · nothing new";
  } catch (err) {
    $("#results-body").innerHTML = `<p class="empty">Couldn't load results: ${esc(err.message)}</p>`;
  }
}

// Some results (Eyes on Score archive) only publish each archer's total. A coach can type the round scores in;
// they're kept on the tournament (roundFix, by archer) and added every time the results are pulled.
function applyRoundFix(t, sections) {
  const fix = (t && t.roundFix) || {};
  for (const sec of sections) for (const r of sec.rows) {
    if (r.nr && !r.rs && Array.isArray(fix[r.key])) { r.rs = fix[r.key].map((n) => [n, 0]); r.rsFix = true; }
  }
  return sections;
}
let lastSections = [];
$("#results-body").addEventListener("submit", async (e) => {
  const f = e.target.closest("[data-rfix]");
  if (!f) return;
  e.preventDefault();
  const vals = [...f.querySelectorAll("input")].map((i) => Math.round(+i.value));
  const total = +f.dataset.total;
  if (vals.some((n) => !(n >= 0))) return flash("Enter a score for every round.", "err");
  const sum = vals.reduce((a, b) => a + b, 0);
  if (sum !== total) return flash(`Those rounds add up to ${sum}, but the total is ${total}. Check them and try again.`, "err");
  const t = tournaments.find((x) => x.id === currentResults);
  if (!t) return;
  t.roundFix = { ...(t.roundFix || {}), [f.dataset.rfix]: vals };
  try {
    await setDoc(doc(db, "tournaments", t.id), { roundFix: t.roundFix }, { merge: true });
    for (const sec of lastSections) for (const r of sec.rows) if (r.key === f.dataset.rfix) { r.rs = null; r.rsFix = false; }
    applyRoundFix(t, lastSections);
    renderSections(lastSections);
    await publishResults(t, lastSections);
    flash(`Saved: ${vals.join(" + ")}. My Archers now uses the real round scores.`);
  } catch (err) { flash("Couldn't save: " + err.message, "err"); }
});
function renderSections(sections) {
    lastSections = sections;
    const any = sections.some((s) => s.rows.length);
    $("#results-body").innerHTML = !any
      ? `<p class="empty">No SPIDERx archers found in this tournament. Names are matched against your roster.</p>`
      : sections.filter((s) => s.rows.length).map((s) => `
        <h4 class="results-event">${esc(s.name)}</h4>
        <div class="table-wrap"><table class="ctable">
          <thead><tr><th>Archer</th><th>Category</th><th>Rank</th><th>Score</th><th>${s.innerLabel}</th><th>10s</th><th>Arrows</th><th>Target</th></tr></thead>
          <tbody>${s.rows.sort((a, b) => (a.rank || 999) - (b.rank || 999)).map((r) => `
            <tr><td><strong>${esc(r.name)}</strong></td><td>${esc(r.cat)}</td>
            <td>${r.finish ? `<strong>${esc(r.finish)}</strong> <span class="muted-s">of ${r.of}</span>` : r.rank ? `<span class="rank${r.rank <= 3 ? " rank-" + r.rank : ""}">${r.rank}</span> <span class="muted-s">of ${r.of}</span>` : "—"}</td>
            <td><strong>${r.arrows ? r.total : "—"}</strong>${r.rs ? `<div class="muted-s">${r.rs.map((x) => x[0]).join(" + ")}${r.rsFix ? " · entered by coach" : ""}</div>` : r.nr ? `<div class="muted-s">${r.nr} rounds</div>` : ""}${r.nr && !s.bracket ? `
              <form class="rfix" data-rfix="${esc(r.key)}" data-total="${r.total}">${Array.from({ length: r.nr }, (_, i) => `<input type="number" min="0" max="720" inputmode="numeric" aria-label="Round ${i + 1}" value="${r.rs ? (r.rs[i] || [""])[0] : ""}">`).join("")}<button class="link-btn" type="submit">${r.rs ? "Update" : "Save rounds"}</button></form>` : ""}</td><td>${r.inner}</td><td>${r.finish ? "—" : r.tens}</td><td>${r.finish ? "—" : r.arrows}</td><td>${esc(r.target)}</td></tr>`).join("")}
          </tbody></table></div>`).join("");
    $("#results-updated").textContent = "Updated " + new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
}

/* Public copy of a tournament's results, shown on the homepage and the Results page.
   Holds only names, categories, places and scores: never targets or roster details. */
let publicCopy = null; // { id, payload }
async function readPublic(id) {
  if (publicCopy && publicCopy.id === id) return publicCopy.payload;
  try {
    const snap = await getDoc(doc(db, "results", id));
    return snap.exists() ? JSON.parse(snap.data().data || "{}") : null;
  } catch { return null; }
}
// Parent archers are shown on the public Results page with everyone else (head coach's choice, Dec 2026).
// The old split into presults/{rosterId} (family + coaches only) is kept below as splitPrivateOld, switched off.
// Adults' scores used to be split into presults (private). Everyone's scores are public now, so this passes the payload through.
async function splitPrivate(id, payload, full) {
  return payload;
}
async function splitPrivateOld(id, payload, full) {
  if (!roster.length) await loadRoster().catch(() => {});
  const pk = new Map(roster.filter(isAdultRec).map((a) => [nameKey(a.firstName, a.lastName), a.id]));
  if (!pk.size) return payload;
  const mine = new Map();
  const sections = (payload.sections || []).map((sec) => {
    const keep = [];
    for (const r of sec.rows || []) {
      const rid = pk.get(nameKey(r.name));
      if (!rid) { keep.push(r); continue; }
      const list = mine.get(rid) || [];
      let ps = list.find((x) => x.name === sec.name);
      if (!ps) { ps = { ...sec, rows: [] }; list.push(ps); }
      ps.rows.push(r);
      mine.set(rid, list);
    }
    return { ...sec, rows: keep };
  }).filter((sec) => sec.rows.length);
  for (const rid of new Set(pk.values())) {
    const secs = mine.get(rid);
    if (!secs && !full) continue;
    const ref = doc(db, "presults", rid);
    let entries = [];
    try { const sn = await getDoc(ref); if (sn.exists()) entries = JSON.parse(sn.data().data || "{}").entries || []; } catch { /* first one */ }
    const had = entries.some((e) => e.id === id);
    if (!secs && !had) continue;
    entries = entries.filter((e) => e.id !== id);
    if (secs) entries.push({ ...payload, id, onHome: false, sections: secs, keys: [...new Set(secs.flatMap((x) => x.rows.map((r) => nameKey(r.name))))] });
    await setDoc(ref, { data: JSON.stringify({ entries }), updatedAt: serverTimestamp() });
  }
  return { ...payload, sections, keys: [...new Set(sections.flatMap((x) => x.rows.map((r) => nameKey(r.name))))] };
}
async function writePublic(id, payload, full = false) {
  payload = await splitPrivate(id, payload, full);
  await setDoc(doc(db, "results", id), { data: JSON.stringify(payload), updatedAt: serverTimestamp() });
  publicCopy = { id, payload };
}
// Families' phone alerts: once a tournament is over (and for 10 days after), tell the alerts service its results are up.
// The service only alerts each archer once and checks who may hear about whom.
const ALERTS_URL = "https://spx-alerts-435362402938.us-central1.run.app";
function pushResults(t) {
  const end = t.endDate || t.startDate || "", now = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  if (!end || end > now || (Date.parse(now) - Date.parse(end)) / 864e5 > 10 || !auth.currentUser) return;
  auth.currentUser.getIdToken().then((tok) => fetch(ALERTS_URL + "/notify", { method: "POST", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" }, body: JSON.stringify({ kind: "results", id: t.id }) })).catch(() => {});
}
async function publishResults(t, sections) {
  const prev = await readPublic(t.id);
  const withRows = sections.filter((s) => s.rows.length);
  const payload = {
    v: 1, id: t.id, source: t.source, extId: t.extId, name: t.name, location: t.location || "",
    startDate: t.startDate || "", endDate: t.endDate || "",
    onHome: prev ? prev.onHome !== false : true, status: (prev && prev.status) || "auto",
    season: t.season || (prev && prev.season) || "", groupOverride: (prev && prev.groupOverride) || "",
    ...(t.organizer && /\bNFAA|Field Archery Association/i.test(t.organizer) ? { org: "nfaa" } : {}),
    ...(t.source === "4h" ? { org: "4h" } : {}),
    sections: withRows.map((s) => ({ name: s.name, innerLabel: s.innerLabel, bracket: !!s.bracket, rows: publicRows(s.rows) })),
    keys: [...new Set(withRows.flatMap((s) => s.rows.map((r) => r.key)))],
    // Names typed differently at the event, matched by the Eyes on Score code: lets the live Results page keep them.
    alias: Object.fromEntries(withRows.flatMap((s) => s.rows.filter((r) => r.listedAs).map((r) => [nameKey(r.listedAs, ""), r.name]))),
    updated: new Date().toISOString()
  };
  let saved = null;
  try { await writePublic(t.id, payload, true); saved = publicCopy && publicCopy.id === t.id ? publicCopy.payload : payload; autoTournamentPins().catch(() => {}); pushResults(t); } catch (err) { flash("Results loaded, but the public copy didn't save: " + err.message, "err"); }
  showPublicControls(publicCopy && publicCopy.id === t.id ? publicCopy.payload : payload);
  return saved ? resultsDiff(prev, saved) : null;
}
/* What a refresh found: compare the saved public copy before and after (parent archers are private on both sides). */
function resultsDiff(before, after) {
  const rowsOf = (p) => (p && p.sections || []).flatMap((s) => (s.rows || []).map((r) => ({ ...r, sec: s.name })));
  const was = rowsOf(before), now = rowsOf(after);
  const k = (r) => `${r.sec}|${r.name}|${r.cat || ""}`;
  const oldNames = new Set(was.map((r) => r.name)), newNames = new Set(now.map((r) => r.name));
  const place = (r) => r.finish || (r.rank ? String(r.rank) : "");
  const d = { added: [], scores: [], places: [], gone: [] };
  // The same archer can be listed twice in one round and category (signed up twice): pair identical rows first,
  // then the rest in order, so the two rows aren't compared with each other on every refresh.
  const same = (a, b) => (Number(a.total) || 0) === (Number(b.total) || 0) && (Number(a.inner) || 0) === (Number(b.inner) || 0) && place(a) === place(b);
  const pool = new Map();
  for (const r of was) { const l = pool.get(k(r)) || []; l.push(r); pool.set(k(r), l); }
  const pair = new Map();
  for (const r of now) { const l = pool.get(k(r)); const i = l ? l.findIndex((o) => same(o, r)) : -1; if (i >= 0) pair.set(r, l.splice(i, 1)[0]); }
  for (const r of now) { if (pair.has(r)) continue; const l = pool.get(k(r)); if (l && l.length) pair.set(r, l.shift()); }
  for (const r of now) {
    const o = pair.get(r);
    if (!o) { if (!oldNames.has(r.name)) d.added.push(r); continue; }
    if ((Number(r.total) || 0) !== (Number(o.total) || 0) || (Number(r.inner) || 0) !== (Number(o.inner) || 0)) d.scores.push({ r, o });
    if (place(r) !== place(o) && place(r)) d.places.push({ r, o });
  }
  for (const r of was) if (!newNames.has(r.name) && !d.gone.some((x) => x.name === r.name)) d.gone.push(r);
  // An archer is listed once in "new" even if they shot more than one event.
  d.added = d.added.filter((r, i, a) => a.findIndex((x) => x.name === r.name) === i);
  d.n = d.added.length + d.scores.length + d.places.length + d.gone.length;
  return d;
}
const placeTxt = (r) => r.finish ? String(r.finish) : r.rank ? ordinal(r.rank) : "—";
function diffLine(d) {
  if (!d || !d.n) return "";
  const nm = (list) => list.slice(0, 3).map((x) => (x.r || x).name.split(" ")[0]).join(", ") + (list.length > 3 ? "…" : "");
  return [d.added.length && `${d.added.length} new archer${d.added.length === 1 ? "" : "s"} (${nm(d.added)})`,
    d.scores.length && `${d.scores.length} score${d.scores.length === 1 ? "" : "s"} updated`,
    d.places.length && `${d.places.length} place${d.places.length === 1 ? "" : "s"} changed`,
    d.gone.length && `${d.gone.length} no longer listed (${nm(d.gone)})`].filter(Boolean).join(", ");
}
function showPublicControls(p) {
  $("#pub-tools").hidden = false;
  $("#pub-home").checked = p.onHome !== false;
  $("#pub-status").value = p.status || "auto";
  const go = p.groupOverride || "";
  $("#pub-group").value = go === "" ? "auto" : go === "none" ? "none" : "custom";
  $("#pub-group-name").hidden = !(go && go !== "none");
  $("#pub-group-name").value = go && go !== "none" ? go : "";
  $("#pub-note").textContent = p.sections.length
    ? "Visible on the public Results page" + (p.onHome !== false ? " and the homepage." : ".")
    : "No SPIDERx archers found yet, so nothing shows publicly.";
}
async function updatePublic(change) {
  if (!publicCopy || publicCopy.id !== currentResults) return;
  const payload = { ...publicCopy.payload, ...change };
  try { await writePublic(currentResults, payload); showPublicControls(payload); flash("Public results updated."); }
  catch (err) { flash(err.message, "err"); }
}
$("#pub-home").addEventListener("change", (e) => updatePublic({ onHome: e.target.checked }));
$("#pub-status").addEventListener("change", (e) => updatePublic({ status: e.target.value }));
// Season group on the public Results page: automatic (TFAA by season, USATS + JOAD Nationals by year),
// no group (shown under Other events), or a custom group name shared by several tournaments.
$("#pub-group").addEventListener("change", (e) => {
  const v = e.target.value;
  if (v === "custom") { $("#pub-group-name").hidden = false; $("#pub-group-name").focus(); return; }
  $("#pub-group-name").hidden = true;
  updatePublic({ groupOverride: v === "none" ? "none" : "" });
});
$("#pub-group-name").addEventListener("change", (e) => {
  const name = e.target.value.trim();
  if (name) updatePublic({ groupOverride: name.slice(0, 80) });
});

// Auto-refresh between ends (every 15 seconds while switched on)
let autoTimer = null;
$("#results-auto").addEventListener("change", (e) => {
  clearInterval(autoTimer);
  if (e.target.checked) autoTimer = setInterval(() => currentResults && !document.hidden && showResults(currentResults, true), 15000);
});
$("#results-refresh").addEventListener("click", () => currentResults && showResults(currentResults));

/* ---------------- Photos ---------------- */
const PHOTO_SLOTS = [
  { group: "Homepage", items: [["hero", "Hero (top of homepage)"], ["program-elite", "Team SPIDERx Elite card"], ["program-youth", "Team SPIDERx Program card"]] },
  { group: "About page", items: [["about-hero", "Top photo (More than a team)"], ["about-friends", "Instant friends card"]] },
  { group: "2026 USA Archery Team", items: ["Caelan Shanklin", "Micah Xie", "Connor Goehring", "Jewel Blakey", "Vivian Wong", "Hasan El-Abid"].map((n) => ["usa-" + slug(n), n]) },
  { group: "Team SPIDERx Elite roster", items: window.ELITE_ROSTER.map((n) => ["elite-" + slug(n), n]) }
];
let photoMap = {};

/* Player-card cut-outs: just the archer, cut out of the photo's background, for the Our Team cards. */
// Cut the archer out of an image (File, Blob, data URL or same-site URL), upload it, and return its URL ("" if no archer found).
async function uploadCutout(source, pathNoExt) {
  const cm = await cardMaker();
  const img = await cm.loadImage(source);
  const r = await cm.cutout(img);
  if (!r) return "";
  const blob = await cm.cutoutBlob(r.canvas);
  const path = `${pathNoExt}.${blob.type === "image/webp" ? "webp" : "png"}`;
  await uploadBytes(sref(storage, path), blob, { contentType: blob.type });
  return getDownloadURL(sref(storage, path));
}
// Make cut-outs for the built-in Elite / Team USA card photos (and any site photo replacements) that don't have one yet.
async function makeAllCutouts(btn) {
  const snap = await getDoc(doc(db, "site", "cutouts"));
  const map = snap.exists() && snap.data().data ? JSON.parse(snap.data().data) : {};
  const photos = (await getDoc(doc(db, "site", "photos"))).data() || {};
  const defaults = window.DEFAULT_PHOTOS || {};
  const keys = Object.keys(defaults).filter((k) => /^(elite|usa)-/.test(k));
  const sources = [...new Set(keys.map((k) => photos[k] || defaults[k]))].filter((src) => src && !map[src]);
  let done = 0, failed = 0;
  for (const src of sources) {
    btn.textContent = `Making cut-outs… ${done + failed + 1} of ${sources.length}`;
    try {
      const name = src.split("/").pop().replace(/\.[a-z]+$/i, "").replace(/[^a-z0-9-]/gi, "") || "photo";
      const url = await uploadCutout(src, `site/cut/${name}-${Date.now()}`);
      if (url) { map[src] = url; done++; } else failed++;
    } catch { failed++; }
    if ((done + failed) % 5 === 0) await setDoc(doc(db, "site", "cutouts"), { data: JSON.stringify(map), updatedAt: serverTimestamp() });
  }
  await setDoc(doc(db, "site", "cutouts"), { data: JSON.stringify(map), updatedAt: serverTimestamp() });
  cutMapCache = map; renderRoster();
  return { done, failed, total: sources.length };
}
$("#cut-all").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    const r = await makeAllCutouts(btn);
    flash(r.total ? `Player cards updated: ${r.done} made${r.failed ? `, ${r.failed} couldn't be cut out (they show the whole photo)` : ""}.` : "Every built-in photo already has a player-card cut-out.");
  } catch (err) { flash("Couldn't finish: " + err.message, "err"); }
  btn.disabled = false;
  btn.textContent = "Make player-card cut-outs";
});

/* Photos from parents (photo.html → "photosubs"): coach checks, the site makes the Team SPIDERx card. */
let photoSubs = [];
const cardMaker = () => import("./card-maker.js?v=4");
async function refreshPendingPhotos() {
  if (!roster.length) return;
  if (!keyToRoster.size) await buildKeyMap();
  pendingPhotoIds = new Set(photoSubs.map((p) => keyToRoster.get(p.key)).filter(Boolean));
  renderRoster();
}
function setPhotoBadge() {
  const n = photoSubs.length, b = $("#photo-badge");
  b.textContent = n; b.hidden = !n;
}
async function loadPhotoSubs(render = true) {
  const snap = await getDocs(query(collection(db, "photosubs"), where("status", "==", "pending")));
  photoSubs = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
  setPhotoBadge();
  refreshPendingPhotos().catch(() => {});
  if (render) renderPhotoSubs();
}
async function renderPhotoSubs() {
  const box = $("#psub-list");
  if (!photoSubs.length) { box.innerHTML = `<p class="muted-s">No photos waiting.</p>`; return; }
  if (!roster.length) await loadRoster();
  await buildKeyMap();
  box.innerHTML = photoSubs.map((p) => {
    const a = roster.find((r) => r.id === keyToRoster.get(p.key));
    const when = p.createdAt?.toDate ? p.createdAt.toDate() : null;
    const release = !a ? `<span class="pin-warn">Archer not found on the roster</span>`
      : a.photoRelease === false ? `<span class="pin-warn">⚠ No photo release: the website shows the spider logo instead of this photo.</span>`
      : `<span class="ph-ok">✓ Photo release OK</span>`;
    const size = p.h >= 1200 ? `<span class="ph-ok">✓ ${p.w} × ${p.h}</span>` : `<span class="ph-warn">⚠ Small: ${p.w} × ${p.h} (may look blurry)</span>`;
    return `<div class="psub" data-psub="${esc(p.id)}">
      <div><img src="${esc(p.img)}" alt="Photo sent by parent"><div class="muted-s">Sent by parent</div></div>
      <div class="psub-card"><p class="muted-s">Making the card…</p></div>
      <div><div class="psub-name">${esc(p.first)} ${esc(p.last)}</div>
        <div class="muted-s">${when ? ago(when) : ""}${p.contact ? " · " + esc(p.contact) : ""}</div>
        <div style="margin-top:8px; display:flex; flex-direction:column; gap:4px; font-size:14px">${release}${size}<span class="ph-ok">✓ Parent confirmed: standing, waist up, team jersey, plain background, OK to use</span><span class="psub-note"></span></div>
        <div class="psub-actions">${a ? `<button type="button" class="btn btn-red btn-sm" data-ps-ok="${esc(p.id)}">Approve card</button><button type="button" class="btn btn-outline btn-sm" data-ps-plain="${esc(p.id)}">Use photo as is</button>` : ""}<button type="button" class="btn btn-outline btn-sm" data-ps-no="${esc(p.id)}">Decline</button></div>
      </div></div>`;
  }).join("");
  for (const p of photoSubs) makeSubCard(p).catch(() => {});
}
// Preview of the player card this photo makes (the archer cut out, in the pin-level frame).
async function makeSubCard(p) {
  const el = document.querySelector(`[data-psub="${CSS.escape(p.id)}"] .psub-card`);
  if (!el) return;
  el.innerHTML = `<p class="muted-s">Making the card…</p>`;
  const a = roster.find((r) => r.id === keyToRoster.get(p.key));
  const cm = await cardMaker();
  const r = await cm.cutout(await cm.loadImage(p.img));
  el.innerHTML = pcardHTML({ tag: "div", st: a ? stateCode(a.state) : "", name: a ? publicName(a) : `${p.first} ${p.last}`, sub: a ? a.division || a.bow || "" : "",
    pi: a ? lvl(a.pinIndoor) : -1, po: a ? lvl(a.pinOutdoor) : -1, badge: a ? a.badge : "", usa: a && a.usaTeam ? { y: a.usaYear || "" } : null, rec: a && a.records,
    cut: r ? r.canvas.toDataURL("image/png") : "", full: r ? "" : p.img, fit: a && a.cardFit });
  p._fit = { z: 1, x: 0, y: 0, ...((a && a.cardFit) || {}) };
  if (r) {
    el.insertAdjacentHTML("beforeend", `<div class="psub-fit">
      <label>Zoom <input type="range" class="psub-zoom" min="0.6" max="1.8" step="0.02" value="${p._fit.z}"></label>
      <div class="nudge"><button type="button" class="btn btn-outline btn-sm" data-pnudge="0,-2">↑</button><button type="button" class="btn btn-outline btn-sm" data-pnudge="0,2">↓</button><button type="button" class="btn btn-outline btn-sm" data-pnudge="-2,0">←</button><button type="button" class="btn btn-outline btn-sm" data-pnudge="2,0">→</button><button type="button" class="link-btn" data-preset>Reset</button></div>
      <span class="muted-s">Drag the archer to move them.</span></div>`);
    psubApplyFit(p);
  }
  const note = document.querySelector(`[data-psub="${CSS.escape(p.id)}"] .psub-note`);
  if (note) note.innerHTML = (r ? r.warnings : ["The archer couldn't be cut out of this photo. Use \"Use photo as is\" or ask for a new photo."]).map((w) => `<span class="ph-warn">⚠ ${esc(w)}</span>`).join("<br>");
}
function psubApplyFit(p) {
  const f = p._fit;
  f.z = Math.min(1.8, Math.max(0.6, f.z)); f.x = Math.min(45, Math.max(-45, f.x)); f.y = Math.min(45, Math.max(-45, f.y));
  const box = document.querySelector(`[data-psub="${CSS.escape(p.id)}"]`);
  const cut = box && box.querySelector(".pcard-cut");
  if (cut) cut.style.transform = `translate(${f.x}%, ${f.y}%) scale(${f.z})`;
  const zoom = box && box.querySelector(".psub-zoom");
  if (zoom) zoom.value = f.z;
}
const psubOf = (el) => { const b = el.closest("[data-psub]"); return b && photoSubs.find((x) => x.id === b.dataset.psub); };
$("#psub-list").addEventListener("input", (e) => {
  if (!e.target.classList.contains("psub-zoom")) return;
  const p = psubOf(e.target);
  if (p && p._fit) { p._fit.z = +e.target.value; psubApplyFit(p); }
});
(() => {
  let drag = null;
  const list = $("#psub-list");
  list.addEventListener("pointerdown", (e) => {
    const photo = e.target.closest(".psub-card .pcard-photo");
    const p = photo && psubOf(photo), cut = photo && photo.querySelector(".pcard-cut");
    if (!p || !p._fit || !cut) return;
    drag = { p, photo, sx: e.clientX, sy: e.clientY, x: p._fit.x, y: p._fit.y, w: cut.offsetWidth || 1, h: cut.offsetHeight || 1 };
    photo.classList.add("dragging");
    photo.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  list.addEventListener("pointermove", (e) => {
    if (!drag) return;
    drag.p._fit.x = drag.x + ((e.clientX - drag.sx) / drag.w) * 100;
    drag.p._fit.y = drag.y + ((e.clientY - drag.sy) / drag.h) * 100;
    psubApplyFit(drag.p);
  });
  const end = () => { if (drag) { drag.photo.classList.remove("dragging"); drag = null; } };
  list.addEventListener("pointerup", end);
  list.addEventListener("pointercancel", end);
})();
$("#psub-list").addEventListener("click", (e) => {
  const n = e.target.closest("[data-pnudge]"), r = e.target.closest("[data-preset]");
  if (!n && !r) return;
  const p = psubOf(e.target);
  if (!p || !p._fit) return;
  if (r) p._fit = { z: 1, x: 0, y: 0 };
  else { const [dx, dy] = n.dataset.pnudge.split(",").map(Number); p._fit.x += dx; p._fit.y += dy; }
  psubApplyFit(p);
});
$("#psub-list").addEventListener("click", async (e) => {
  const ok = e.target.closest("[data-ps-ok]"), plain = e.target.closest("[data-ps-plain]"), no = e.target.closest("[data-ps-no]");
  const btn = ok || plain || no;
  if (!btn) return;
  const p = photoSubs.find((x) => x.id === (btn.dataset.psOk || btn.dataset.psPlain || btn.dataset.psNo));
  if (!p) return;
  const a = roster.find((r) => r.id === keyToRoster.get(p.key));
  try {
    if (no) {
      const reason = prompt(`Decline ${p.first}'s photo? Add a short reason (it goes in the email to the parent), e.g. "too far away, please send a waist-up photo".`, "");
      if (reason === null) return;
      await setDoc(doc(db, "photosubs", p.id), { status: "declined", reason: reason.trim().slice(0, 200), img: deleteField(), decidedBy: auth.currentUser.email, decidedAt: serverTimestamp() }, { merge: true });
      photoSubs = photoSubs.filter((x) => x.id !== p.id);
      refreshPendingPhotos().catch(() => {});
      setPhotoBadge(); renderPhotoSubs();
      if (/@/.test(p.contact || "")) {
        const body = `Hi,

Thanks for sending ${p.first}'s photo for the Team SPIDERx website. We weren't able to use this one${reason.trim() ? " because " + reason.trim() : ""}.

Please send a new one from ${location.origin}/photo.html : standing and facing the camera, waist up, in the team jersey, with a plain background.

Team SPIDERx Coaches`;
        window.open(`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(p.contact)}&su=${encodeURIComponent("Team SPIDERx photo")}&body=${encodeURIComponent(body)}`, "_blank", "noopener");
      }
      flash("Declined. A Gmail draft to the parent opened in a new tab.");
      return;
    }
    if (!a) return flash("That archer isn't on the roster.", "err");
    btn.disabled = true; btn.textContent = "Saving…";
    const cm = await cardMaker();
    const img = await cm.loadImage(p.img);
    const stamp = Date.now(), path = `site/team-${a.id}-${stamp}.jpg`;
    await uploadBytes(sref(storage, path), await cm.canvasToBlob(cm.toCanvas(img, 1200), 0.88), { contentType: "image/jpeg" });
    const url = await getDownloadURL(sref(storage, path));
    const cutUrl = ok ? await uploadCutout(p.img, `site/cut/team-${a.id}-${stamp}`).catch(() => "") : "";
    await setDoc(doc(db, "photosubs", p.id), { status: "approved", img: deleteField(), photoUrl: url, decidedBy: auth.currentUser.email, decidedAt: serverTimestamp() }, { merge: true });
    photoSubs = photoSubs.filter((x) => x.id !== p.id);
    refreshPendingPhotos().catch(() => {});
    setPhotoBadge(); renderPhotoSubs();
    const f = p._fit || { z: 1, x: 0, y: 0 }, plainFit = f.z === 1 && !f.x && !f.y;
    const cardFit = cutUrl && !plainFit ? { z: +f.z.toFixed(2), x: +f.x.toFixed(1), y: +f.y.toFixed(1) } : null;
    await updateArchers([a.id], { photoUrl: url, cutUrl, cardFit }, `${a.firstName} ${a.lastName}'s photo is on the Our Team page${a.publicShow ? "" : " (switch them on in the Roster tab to show it)"}.`);
  } catch (err) {
    flash("Couldn't save: " + err.message, "err");
    btn.disabled = false;
  }
});

async function loadPhotos() {
  loadPhotoSubs().catch((err) => { $("#psub-list").innerHTML = `<p class="muted-s">Couldn't load parent photos: ${esc(err.message)}</p>`; });
  const snap = await getDoc(doc(db, "site", "photos"));
  photoMap = (snap.exists() && snap.data()) || {};
  $("#photo-groups").innerHTML = PHOTO_SLOTS.map((g) => `
    <section class="photo-group"><h4>${esc(g.group)}</h4><div class="photo-grid">
      ${g.items.map(([key, label]) => `<div class="photo-cell">
        <label class="photo-slot">
          <span class="photo-thumb" style="background-image:url('${esc(photoMap[key] || window.DEFAULT_PHOTOS[key] || "")}')${photoMap[key + "__pos"] ? `;background-position:${esc(photoMap[key + "__pos"].split(",").slice(0, 2).map((n) => n + "%").join(" "))}` : ""}"></span>
          <span class="photo-label">${esc(label)}</span>
          <span class="photo-btn">${photoMap[key] ? "Replace" : "Upload"}</span>
          <input type="file" accept="image/*" data-slot="${esc(key)}" hidden>
        </label>${frameFor(key) && (photoMap[key] || window.DEFAULT_PHOTOS[key]) ? `<button type="button" class="link-btn photo-adj" data-adj="${esc(key)}" data-adj-label="${esc(label)}">⤧ Adjust${photoMap[key + "__pos"] ? " ✓" : ""}</button>` : ""}</div>`).join("")}
    </div></section>`).join("");
}

$("#photo-groups").addEventListener("change", async (e) => {
  const key = e.target.dataset.slot, file = e.target.files[0];
  if (!key || !file) return;
  const slotEl = e.target.closest(".photo-slot");
  slotEl.classList.add("uploading");
  try {
    const blob = await resizeImage(file, key.startsWith("elite-") ? 900 : 2000);
    const path = `site/${key}-${Date.now()}.jpg`;
    await uploadBytes(sref(storage, path), blob, { contentType: "image/jpeg" });
    const url = await getDownloadURL(sref(storage, path));
    await setDoc(doc(db, "site", "photos"), { [key]: url }, { merge: true });
    flash("Photo updated. It's live on the site now.");
    loadPhotos();
  } catch (err) {
    flash("Upload failed: " + err.message, "err");
    slotEl.classList.remove("uploading");
  }
});

function resizeImage(file, max) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not read image"))), "image/jpeg", 0.84);
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => reject(new Error("That file isn't an image this browser can read"));
    img.src = URL.createObjectURL(file);
  });
}

/* ---------------- Gear Swap ---------------- */
// gear (listings), gearorders (sales, written by the checkout service), gearpriv (how to pay the seller: money coaches only).
const GX_ST = { pending: "To approve", live: "For sale", reserved: "Someone paying", sold: "Sold", declined: "Declined", removed: "Taken down" };
let gx = { items: [], orders: [], priv: {}, cfg: { on: true, feePct: 5 }, view: "todo" };
async function loadGear(countOnly) {
  const [g, o, c, of] = await Promise.all([getDocs(collection(db, "gear")), getDocs(collection(db, "gearorders")), getDoc(doc(db, "site", "gear")).catch(() => null), getDocs(collection(db, "gearoffers")).catch(() => ({ docs: [] }))]);
  gx.offers = {};
  gx.offList = of.docs.map((d) => ({ id: d.id, ...d.data() }));
  gx.qs = (await getDocs(collection(db, "gearqs")).catch(() => ({ docs: [] }))).docs.map((d) => ({ id: d.id, ...d.data() })).filter((q) => q.status !== "deleted");
  of.docs.forEach((d) => { const x = d.data(); if (["open", "countered", "accepted"].includes(x.status)) gx.offers[x.gearId] = (gx.offers[x.gearId] || 0) + 1; });
  gx.items = g.docs.map((d) => ({ id: d.id, ...d.data() }));
  gx.orders = o.docs.map((d) => ({ id: d.id, ...d.data() }));
  try { const j = JSON.parse((c && c.exists() && c.data().data) || "{}"); gx.cfg = { on: j.on !== false, outside: j.outside !== false, feePct: Number.isFinite(+j.feePct) ? +j.feePct : 5 }; } catch { /* */ }
  const todo = gx.items.filter((x) => x.status === "pending").length + gx.orders.filter((x) => x.status === "paid").length + (canMoney ? gx.orders.filter((x) => x.status === "received").length : 0);
  const nPend = gx.items.filter((x) => x.status === "pending").length, nPaid = gx.orders.filter((x) => x.status === "paid").length;
  gx.goView = nPend ? "todo" : nPaid ? "sold" : "credit"; // where the Inbox "Open" goes on the Gear Swap manager page
  const b = $("#gear-badge"); b.textContent = todo; b.hidden = !todo; groupState();
  if (countOnly) return;
  // Who bought it (for the hand-off): every coach can see these.
  const waiting = gx.orders.filter((x) => x.status === "paid").map((x) => x.id);
  gx.buyer = Object.fromEntries(await Promise.all(waiting.map((id) => getDoc(doc(db, "gearorderpriv", id)).then((d) => [id, d.exists() ? d.data() : null]).catch(() => [id, null]))));
  if (canMoney) {
    const need = gx.orders.filter((x) => x.status === "received" || x.status === "paidout").map((x) => x.id);
    const got = await Promise.all(need.map((id) => getDoc(doc(db, "gearpriv", id)).then((d) => [id, d.exists() ? d.data() : null]).catch(() => [id, null])));
    gx.priv = Object.fromEntries(got);
  }
  drawGear();
}
function drawGear() {
  const when = (t) => (t && t.toDate ? t.toDate().toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
  const pend = gx.items.filter((x) => x.status === "pending"), live = gx.items.filter((x) => x.status === "live" || x.status === "reserved");
  const paid = gx.orders.filter((x) => x.status === "paid"), owed = gx.orders.filter((x) => x.status === "received"), done = gx.orders.filter((x) => x.status === "paidout");
  const ph = (p, cat) => p ? `<img class="gx-ph" src="${esc(p)}" alt="">` : `<span class="gx-ph">🏷️</span>`;
  const views = [["todo", `To approve ${pend.length}`], ["live", `For sale ${live.length}`], ["qs", `❓ Questions ${(gx.qs || []).filter((q) => q.status === "open").length}`], ["offers", `💬 Offers ${(gx.offList || []).filter((o) => ["open", "countered", "accepted"].includes(o.status)).length}`], ["paid", `Sold · awaiting pickup or delivery ${paid.length}`], ...(canMoney ? [["owed", `💸 To pay out ${owed.length}`], ["done", `Done ${done.length}`], ["set", "Settings"]] : [])];
  let body = "";
  if (gx.view === "todo") body = pend.length ? pend.map((g) => `<div class="gx-row">${ph((g.photos || [])[0])}<div class="gx-main"><strong>${esc(g.title)}</strong>
      <span class="muted-s">${esc([g.bowType, g.hand, g.drawWt, g.drawLen, g.cond].filter(Boolean).join(" · "))} · ${esc(g.seller)} · listed ${when(g.updatedAt || g.createdAt)}</span>
      ${g.desc ? `<span class="muted-s">“${esc(g.desc.slice(0, 200))}”</span>` : ""}<span class="muted-s">📍 ${esc((g.pickup || []).join(", "))} · ${(g.photos || []).length} photo${(g.photos || []).length === 1 ? "" : "s"} · <a href="gear.html?item=${g.id}" target="_blank" rel="noopener">Open</a></span></div>
      <strong class="gx-amt">${money(g.price)}</strong><span class="gx-acts"><button class="btn btn-red" data-gxok="${g.id}">Approve</button><button class="btn btn-outline" data-gxno="${g.id}">Decline</button></span></div>`).join("") : `<p class="muted">Nothing waiting.</p>`;
  if (gx.view === "live") body = live.length ? live.map((g) => `<div class="gx-row">${ph((g.photos || [])[0])}<div class="gx-main"><strong>${esc(g.title)}</strong><span class="muted-s">${GX_ST[g.status]}${gx.offers && gx.offers[g.id] ? ` · <strong>${gx.offers[g.id]} offer${gx.offers[g.id] > 1 ? "s" : ""}</strong>` : ""}${g.acceptOffers === false ? " · no offers" : ""} · ${esc(g.seller)} · 📍 ${esc((g.pickup || []).join(", "))} · <a href="gear.html?item=${g.id}" target="_blank" rel="noopener">Open</a></span></div>
      <strong class="gx-amt">${money(g.price)}</strong>${g.status === "live" ? `<span class="gx-acts"><button class="link-btn danger" data-gxdown="${g.id}">Take down</button></span>` : ""}</div>`).join("") : `<p class="muted">Nothing for sale right now.</p>`;
  if (gx.view === "qs") {
    const QS = { open: ["Waiting for the seller", "hold"], answered: ["Answered", "live"], hidden: ["Hidden by a coach", "no"] };
    const rows = (gx.qs || []).slice().sort((a, b) => ((b.createdAt && b.createdAt.seconds) || 0) - ((a.createdAt && a.createdAt.seconds) || 0)).slice(0, 80);
    body = rows.length ? `<p class="muted-s">Questions buyers asked sellers. Coaches don't need to answer; hide anything inappropriate (it disappears from the listing).</p>` + rows.map((q) => { const st = QS[q.status] || [q.status, "no"];
      return `<div class="gx-row"><div class="gx-main"><strong>${esc(q.title)}</strong><span>❓ ${esc(q.q)}</span>${q.a ? `<span class="muted-s">↳ ${esc(q.a)} ${q.pub ? "(shown on the listing)" : "(sent privately)"}</span>` : ""}
        <span class="muted-s"><span class="gs-pill gs-p-${st[1]}">${st[0]}</span> ${q.askerUid ? "from a SPIDERx family" : "from a visitor"} · ${when(q.createdAt)}</span></div>
        <span class="gx-acts">${q.status === "hidden" ? `<button class="btn btn-outline" data-gxqshow="${q.id}" data-was="${q.a ? "answered" : "open"}">Show again</button>` : `<button class="btn btn-outline" data-gxqhide="${q.id}">Hide</button>`}</span></div>`; }).join("") : `<p class="muted">No questions yet.</p>`;
  }
  if (gx.view === "offers") {
    const OS = { open: ["Waiting for the seller", "hold"], countered: ["Seller countered", "hold"], accepted: ["Accepted · buyer paying", "live"], paid: ["Paid", "sold"], declined: ["Declined", "no"], expired: ["Ran out", "no"], withdrawn: ["Taken back", "no"], closed: ["Item sold to someone else", "no"] };
    const ts = (o) => ((o.answeredAt && o.answeredAt.seconds) || (o.createdAt && o.createdAt.seconds) || 0);
    const rows = (gx.offList || []).slice().sort((a, b) => (["open", "countered", "accepted"].includes(b.status) - ["open", "countered", "accepted"].includes(a.status)) || ts(b) - ts(a)).slice(0, 60);
    const hrs = (ms) => (ms ? `${Math.max(1, Math.round((ms - Date.now()) / 36e5))} h left` : "");
    body = rows.length ? `<p class="muted-s">Offers are between the two families; coaches don't need to do anything. Newest and open ones first.</p>` + rows.map((o) => { const st = OS[o.status] || [o.status, "no"]; const g = gx.items.find((x) => x.id === o.gearId) || {};
      return `<div class="gx-row">${ph(o.photo)}<div class="gx-main"><strong>${esc(o.title)}</strong>
        <span class="muted-s">Offer <strong>${money(o.amount)}</strong> on ${money(o.listPrice)}${o.counter ? ` · counter ${money(o.counter)}` : ""}${o.final ? ` · agreed ${money(o.final)}` : ""} · seller ${esc(g.seller || "a family")}${o.auto ? " · auto-declined (below the seller's lowest price)" : ""}</span>
        ${o.note ? `<span class="muted-s">“${esc(o.note)}”</span>` : ""}
        <span class="muted-s"><span class="gs-pill gs-p-${st[1]}">${st[0]}</span> ${o.status === "open" || o.status === "countered" ? hrs(o.expiresAt) : o.status === "accepted" ? hrs(o.payBy) : when(o.answeredAt || o.createdAt)}</span></div></div>`; }).join("") : `<p class="muted">No offers yet.</p>`;
  }
  if (gx.view === "paid") body = paid.length ? paid.map((o) => `<div class="gx-row">${ph(o.photo)}<div class="gx-main"><strong>${esc(o.title)}</strong><span class="muted-s">${o.orderNo ? `<strong>${esc(o.orderNo)}</strong> · ` : ""}Paid ${when(o.paidAt)} · ${o.delivery === "ship" ? "<strong>shipped to the buyer</strong>" : `hand-off at <strong>${esc(o.pickup)}</strong>`} · seller ${esc(o.seller)}</span>
      <span class="muted-s">Buyer: <strong>${esc((gx.buyer[o.id] || {}).name || "(name not given)")}</strong>${o.guest ? ' <span class="gx-tag">outside the club</span>' : ""}${(gx.buyer[o.id] || {}).phone ? ` · 📞 <a href="tel:${esc(gx.buyer[o.id].phone)}">${esc(gx.buyer[o.id].phone)}</a>` : ""}${(gx.buyer[o.id] || {}).email ? ` · ${esc(gx.buyer[o.id].email)}` : ""}</span>
      ${o.delivery === "ship" ? (o.tracking ? `<span class="muted-s">📦 Shipped · tracking <strong>${esc(o.tracking)}</strong> · completes 10 days after shipping if nobody taps it</span>` : `<span class="muted-s">📦 Shipping · not shipped yet${o.paidAt && Date.now() - o.paidAt.toMillis() > 5 * 864e5 ? ' <span class="gx-tag gx-late">Late</span>' : ""}</span>`)
        : o.sellerHanded ? `<span class="muted-s">✓ Seller says it's dropped off at the shop</span>` : `<span class="muted-s">Not dropped off yet</span>`}</div>
      ${canMoney ? `<strong class="gx-amt">${money(o.total)}</strong>` : ""}<span class="gx-acts"><button class="btn btn-outline" data-gxgot="${o.id}">Handed off</button></span></div>`).join("") : `<p class="muted">No sales waiting for pickup.</p>`;
  if (gx.view === "owed" && canMoney) body = (owed.length ? `<p class="muted-s">Sellers to pay. Each one is paid the item price; the ${gx.cfg.feePct}% fee stays with the team (Stripe's card fee comes out of the team's share).</p>` + owed.map((o) => { const p = gx.priv[o.id] || {}; return `<div class="gx-row">${ph(o.photo)}<div class="gx-main"><strong>${esc(o.title)}</strong>
      <span class="muted-s">${esc(p.name || o.seller)} · ${esc({ zelle: "Zelle", venmo: "Venmo", check: "Check" }[p.payHow] || "?")}: <strong>${esc(p.payTo || "not given")}</strong>${p.email ? ` · ${esc(p.email)}` : ""}</span><span class="muted-s">Picked up ${when(o.receivedAt)} · buyer paid ${money(o.total)} (fee ${money(o.fee)})</span></div>
      <strong class="gx-amt">${money((o.price || 0) + (o.shipCost || 0))}</strong><span class="gx-acts"><button class="btn btn-red" data-gxpay="${o.id}">Mark paid</button></span></div>`; }).join("") : `<p class="muted">Nobody to pay right now.</p>`);
  if (gx.view === "done" && canMoney) body = done.length ? `<table class="gx-tbl"><thead><tr><th>Item</th><th>Seller</th><th>Paid out</th><th>Fee kept</th><th>How</th><th>When</th></tr></thead><tbody>${done.map((o) => { const p = gx.priv[o.id] || {}; return `<tr><td>${esc(o.title)}</td><td>${esc(p.name || o.seller)}</td><td>${money((o.price || 0) + (o.shipCost || 0))}</td><td>${money(o.fee)}</td><td>${esc(o.payoutHow || "")}${o.payoutNote ? ` · ${esc(o.payoutNote)}` : ""}</td><td>${when(o.payoutAt)}</td></tr>`; }).join("")}</tbody></table>
      <p class="muted-s">Totals: sellers paid ${money(done.reduce((s2, o) => s2 + (o.price || 0) + (o.shipCost || 0), 0))} · fees ${money(done.reduce((s2, o) => s2 + (o.fee || 0), 0))}</p>` : `<p class="muted">No finished sales yet.</p>`;
  if (gx.view === "set" && canMoney) body = `<form id="gx-set" class="gx-set"><label class="gx-sw"><input type="checkbox" name="on"${gx.cfg.on ? " checked" : ""}> Gear Swap is open (families can buy)</label>
      <label class="gx-sw"><input type="checkbox" name="outside"${gx.cfg.outside !== false ? " checked" : ""}> Buyers outside the club can Buy now (no account needed)</label>
      <label>Service fee <input type="number" name="fee" min="0" max="20" step="0.5" value="${gx.cfg.feePct}">% of the item, added on top for the buyer</label>
      <button class="btn btn-red" type="submit">Save</button></form>
      <p class="muted-s">Buy now needs the Stripe key set on the checkout service (head admin, one time). Families pick up at a team location; the team pays sellers by Zelle, Venmo or check.</p>`;
  // Gear Swap is now run by the shops (Texas Archery, Griffin Archery) on its own manager page.
  // Coaches get a read-only look; approving, shipping and shop credit happen in the manager page.
  $("#gx-body").innerHTML = `<div class="gx-mgr"><b>🏷️ Gear Swap is run by the shops now.</b> Approving listings, shipping, where each item is and shop credit all happen in the Gear Swap manager.
      <a class="btn btn-red btn-sm" href="gear-manage.html">Open Gear Swap manager →</a></div>
    <div class="gx-tabs">${views.filter(([k]) => !["owed", "set"].includes(k)).map(([k, n]) => `<button type="button" class="gs-chip${gx.view === k ? " on" : ""}" data-gxv="${k}">${n}</button>`).join("")}</div><div class="gx-ro">${["owed", "set"].includes(gx.view) ? "" : body}</div>`;
}
$("#panel-gear").addEventListener("click", async (e) => {
  const b = e.target.closest("button"); if (!b) return;
  const me = String(auth.currentUser?.email || "").toLowerCase();
  try {
    if (b.dataset.gxv) { gx.view = b.dataset.gxv; return drawGear(); }
    if (b.dataset.gxqhide) { await updateDoc(doc(db, "gearqs", b.dataset.gxqhide), { status: "hidden" }); flash("Hidden."); return loadGear(); }
    if (b.dataset.gxqshow) { await updateDoc(doc(db, "gearqs", b.dataset.gxqshow), { status: b.dataset.was }); return loadGear(); }
    if (b.dataset.gxok) { b.disabled = true; await updateDoc(doc(db, "gear", b.dataset.gxok), { status: "live", note: "", reviewedBy: me, reviewedAt: serverTimestamp() }); flash("Approved. It's on Gear Swap now."); return loadGear(); }
    if (b.dataset.gxno) { const note = prompt("Why? The seller sees this (for example: no broadheads, add a photo, price looks off)."); if (note == null) return; await updateDoc(doc(db, "gear", b.dataset.gxno), { status: "declined", note: note.slice(0, 200), reviewedBy: me, reviewedAt: serverTimestamp() }); flash("Declined."); return loadGear(); }
    if (b.dataset.gxdown) { if (!confirm("Take this listing down?")) return; await updateDoc(doc(db, "gear", b.dataset.gxdown), { status: "removed", reviewedBy: me, reviewedAt: serverTimestamp() }); return loadGear(); }
    if (b.dataset.gxgot) { if (!confirm("Did the buyer get it? Check the order number on their receipt with the shop. This moves it to the payout list.")) return; await updateDoc(doc(db, "gearorders", b.dataset.gxgot), { status: "received", receivedAt: serverTimestamp(), receivedBy: me }); flash("Marked handed off."); return loadGear(); }
    if (b.dataset.gxpay) {
      const o = gx.orders.find((x) => x.id === b.dataset.gxpay), p = gx.priv[o.id] || {};
      const how = prompt(`Paid ${p.name || o.seller} ${money((o.price || 0) + (o.shipCost || 0))}${o.shipCost ? ` (item ${money(o.price)} + shipping ${money(o.shipCost)})` : ""} for "${o.title}". How? (Zelle, Venmo, check or cash)`, { zelle: "Zelle", venmo: "Venmo", check: "Check" }[p.payHow] || "");
      if (!how) return;
      const note = prompt("Note (optional, e.g. check number):", "") || "";
      await updateDoc(doc(db, "gearorders", o.id), { status: "paidout", payoutHow: how.slice(0, 20), payoutNote: note.slice(0, 120), payoutAt: serverTimestamp(), payoutBy: me });
      flash("Marked paid."); return loadGear();
    }
  } catch (x) { console.error(x); flash("Couldn't save that. Try again.", "err"); }
});
$("#panel-gear").addEventListener("submit", async (e) => {
  if (e.target.id !== "gx-set") return;
  e.preventDefault();
  const f = e.target, pct = Math.min(20, Math.max(0, +f.fee.value || 0));
  try { await setDoc(doc(db, "site", "gear"), { data: JSON.stringify({ on: f.on.checked, outside: f.outside.checked, feePct: pct }) }); gx.cfg = { on: f.on.checked, outside: f.outside.checked, feePct: pct }; flash("Saved."); } catch { flash("Couldn't save.", "err"); }
});

/* ---------------- Coaches (head admin) ---------------- */
let creqShowRejected = false;
async function loadCoachReqs() {
  if (!isAdmin()) return;
  const all = (await getDocs(collection(db, "coachreqs"))).docs.map((d) => ({ id: d.id, ...d.data() }));
  const open = all.filter((x) => x.status === "new").sort((a, b) => ((b.createdAt && b.createdAt.seconds) || 0) - ((a.createdAt && a.createdAt.seconds) || 0));
  const rej = all.filter((x) => x.status === "rejected");
  const badge = $("#creq-badge");
  badge.hidden = !open.length; badge.textContent = open.length || "";
  const box = $("#creq-box");
  box.hidden = !open.length && !rej.length;
  const when = (x) => x.createdAt && x.createdAt.toDate ? x.createdAt.toDate().toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
  const row = (x, rejected) => `<li class="creq-row"><span><strong>${esc(x.name || x.email)}</strong><br><span class="muted-s">${esc(x.email)}${x.phone ? ` · ${esc(fmtPhone(x.phone))}` : ""}</span></span>
    <span class="muted-s">${rejected ? "Rejected" : `Asked ${esc(when(x))}`}</span>
    <span class="switch-wrap"><button type="button" class="switch" role="switch" aria-checked="false" data-creq-money="${esc(x.id)}" aria-label="${esc(x.name || x.email)} can see money"><span></span></button>Can see money</span>
    <span class="creq-acts"><button type="button" class="btn btn-sm creq-approve" data-creq-ok="${esc(x.id)}">Approve</button>${rejected ? "" : `<button type="button" class="btn btn-outline btn-sm" data-creq-no="${esc(x.id)}">Reject</button>`}</span></li>`;
  box.innerHTML = `<h3 class="evreq-h">Coach requests · ${open.length}</h3>
    <p class="muted-s" style="margin:0 0 6px">Only you see these. Approve to give access now; reject to keep them out.</p>
    <ul class="evreq-list">${open.map((x) => row(x, false)).join("") || `<li class="muted-s">No new requests.</li>`}</ul>
    ${rej.length ? `<button type="button" class="link-btn" data-creq-rej>${creqShowRejected ? "Hide" : "Show"} rejected (${rej.length})</button>${creqShowRejected ? `<ul class="evreq-list">${rej.map((x) => row(x, true)).join("")}</ul>` : ""}` : ""}`;
}
$("#creq-box").addEventListener("click", async (e) => {
  const sw = e.target.closest("[data-creq-money]");
  if (sw) { sw.setAttribute("aria-checked", sw.getAttribute("aria-checked") === "true" ? "false" : "true"); return; }
  if (e.target.closest("[data-creq-rej]")) { creqShowRejected = !creqShowRejected; return loadCoachReqs(); }
  const okId = e.target.dataset.creqOk, noId = e.target.dataset.creqNo;
  if (!okId && !noId) return;
  try {
    const s = await getDoc(doc(db, "coachreqs", okId || noId));
    if (!s.exists()) return loadCoachReqs();
    const x = s.data();
    if (okId) {
      const money = $(`[data-creq-money="${CSS.escape(okId)}"]`)?.getAttribute("aria-checked") === "true";
      const b = writeBatch(db);
      b.set(doc(db, "coaches", okId), { name: x.name || "", uid: x.uid || "", ...(x.phone ? { phone: x.phone } : {}), addedAt: serverTimestamp(), approvedFromRequest: true, ...(money ? { money: true } : {}) });
      b.delete(doc(db, "coachreqs", okId));
      await b.commit();
      flash(`${x.name || okId} is now a coach${money ? " and can see money" : ""}. They get in the next time they open the Coaches page.`);
    } else {
      if (!confirm(`Reject ${x.name || noId}'s request to be a coach? They won't be able to open the Coaches area.`)) return;
      await setDoc(doc(db, "coachreqs", noId), { status: "rejected", rejectedAt: serverTimestamp() }, { merge: true });
      flash(`${x.name || noId}'s request was rejected.`);
    }
  } catch (err) { flash("Couldn't save: " + err.message, "err"); }
  loadCoachReqs(); loadCoaches();
});
async function loadCoaches() {
  if (!isAdmin()) return;
  loadCoachReqs().catch(() => {});
  const snap = await getDocs(collection(db, "coaches"));
  const list = snap.docs.map((d) => ({ email: d.id, ...d.data() })).sort((a, b) => a.email.localeCompare(b.email));
  $("#coach-list").innerHTML = list.length ? list.map((c) => `
    <li><span><strong>${esc(c.name || c.email)}</strong> <span class="muted-s">${esc(c.email)}</span> <button type="button" class="link-btn coach-ph" data-cphone="${esc(c.email)}" data-cur="${esc(c.phone || "")}">${c.phone ? "📞 " + esc(fmtPhone(c.phone)) : "＋ Add phone"}</button></span>
    <span class="coach-acts" style="display:flex;gap:18px;align-items:center;flex-wrap:wrap"><span class="switch-wrap"><button type="button" class="switch" role="switch" aria-checked="${c.money === true}" data-cmoney="${esc(c.email)}" aria-label="${esc(c.name || c.email)} can see money"><span></span></button>${c.money === true ? "Can see money" : "No money access"}</span>
    <span class="switch-wrap"><button type="button" class="switch" role="switch" aria-checked="${c.alerts === true}" data-calerts="${esc(c.email)}" aria-label="${esc(c.name || c.email)} can send alerts"><span></span></button>${c.alerts === true ? "Can send alerts" : "No alerts"}</span>
    <span class="switch-wrap"><button type="button" class="switch" role="switch" aria-checked="${c.allres === true}" data-callres="${esc(c.email)}" aria-label="${esc(c.name || c.email)} can see all results"><span></span></button>${c.allres === true ? "Can see all results" : "Our archers' results only"}</span>
    <button class="link-btn danger" data-cdel="${esc(c.email)}">Remove</button></span></li>`).join("")
    : `<li class="empty">No coaches added yet.</li>`;
}
$("#coach-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("#coach-email").value.trim().toLowerCase();
  const name = $("#coach-name").value.trim();
  if (!email.includes("@")) return flash("Enter a valid email.", "err");
  const rawPhone = $("#coach-phone").value.trim(), phone = rawPhone ? waNorm(rawPhone) : "";
  if (rawPhone && !phone) { $("#coach-phone").focus(); return flash("That phone number doesn't look right. Use 10 digits, like (281) 555-0123.", "err"); }
  await setDoc(doc(db, "coaches", email), { name, ...(phone ? { phone } : {}), addedAt: serverTimestamp() }, { merge: true });
  e.target.reset();
  flash(`${name || email} added. Ask them to open this page and choose "Create your coach account" with ${email}.`);
  loadCoaches();
});
$("#coach-list").addEventListener("click", async (e) => {
  const cp = e.target.closest("[data-cphone]");
  if (cp) {
    const email = cp.dataset.cphone, v = prompt(`Cell phone for ${email} (used for the team WhatsApp). Leave empty to remove it.`, fmtPhone(cp.dataset.cur));
    if (v === null) return;
    const phone = v.trim() ? waNorm(v) : "";
    if (v.trim() && !phone) return flash("That phone number doesn't look right. Use 10 digits, like (281) 555-0123.", "err");
    try { await setDoc(doc(db, "coaches", email), { phone: phone || deleteField() }, { merge: true }); flash(phone ? `Saved ${fmtPhone(phone)} for ${email}.` : `Phone taken off ${email}.`); }
    catch (err) { flash("Couldn't save: " + err.message, "err"); }
    return loadCoaches();
  }
  const sb = e.target.closest("[data-calerts]");
  if (sb) {
    const on = sb.getAttribute("aria-checked") !== "true", email = sb.dataset.calerts;
    try {
      await setDoc(doc(db, "coaches", email), { alerts: on }, { merge: true });
      flash(on ? `${email} can now send phone alerts to families (after they reload the page).` : `${email} can no longer send alerts.`);
    } catch (err) { flash("Couldn't save: " + err.message, "err"); }
    return loadCoaches();
  }
  const ab = e.target.closest("[data-callres]");
  if (ab) {
    const on = ab.getAttribute("aria-checked") !== "true", email = ab.dataset.callres;
    try {
      await setDoc(doc(db, "coaches", email), { allres: on }, { merge: true });
      flash(on ? `${email} can now open the All results tab and look up any archer (after they reload the page).` : `${email} can no longer see all results. New archers they add go to your "New archers to check" list.`);
    } catch (err) { flash("Couldn't save: " + err.message, "err"); }
    return loadCoaches();
  }
  const mb = e.target.closest("[data-cmoney]");
  if (mb) {
    const on = mb.getAttribute("aria-checked") !== "true", email = mb.dataset.cmoney;
    try {
      await setDoc(doc(db, "coaches", email), { money: on }, { merge: true });
      flash(on ? `${email} can now see membership amounts, totals and sales (after they reload the page).` : `${email} can no longer see money.`);
    } catch (err) { flash("Couldn't save: " + err.message, "err"); }
    return loadCoaches();
  }
  const email = e.target.dataset.cdel;
  if (!email || !confirm(`Remove coach access for ${email}?`)) return;
  await deleteDoc(doc(db, "coaches", email));
  flash(`${email} can no longer access the Coaches area.`);
  loadCoaches();
});


/* ---------- Events ----------
   Stored as one public document, site/events, field "json" = [{id, name, start, end, place, org, link, notes, show}].
   Events are public information, so nothing private goes in here. The homepage reads it with js/events.js. */
let events = [];
let showPastEvents = false;
let editingEvent = null;
async function loadEvents() {
  try {
    const snap = await getDoc(doc(db, "site", "events"));
    events = snap.exists() ? JSON.parse(snap.data().json || "[]") : [];
  } catch (e) { events = []; }
  // Families who marked a tournament Registered in My Archers → My tournaments (names only; travel stays private).
  try {
    evRegs = new Map();
    for (const d of (await getDocs(collection(db, "tripregs"))).docs) { const r = d.data(); evRegs.set(r.key, [...(evRegs.get(r.key) || []), ...(r.names || [])]); }
  } catch { evRegs = new Map(); }
  renderEvents();
  loadEventReqs().catch(() => {});
}
/* Tournaments parents send from My Archers with a registration link. Approve = add to Events (shown on the website). */
let eventReqs = [], approvingReq = null;
async function loadEventReqs() {
  const snap = await getDocs(query(collection(db, "eventreqs"), where("status", "==", "pending")));
  eventReqs = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.start).localeCompare(String(b.start)));
  $("#evreq-box").hidden = !eventReqs.length;
  $("#evreq-badge").textContent = eventReqs.length;
  $("#evreq-badge").hidden = !eventReqs.length;
  $("#evreq-list").innerHTML = eventReqs.map((r) => `<li>
    <div><strong>${esc(r.name)}</strong> <span class="muted-s">${esc(evDateText(r))}${r.place ? " · " + esc(r.place) : ""}${r.org ? " · " + esc(r.org) : ""}</span>
      ${r.link ? `<div class="muted-s"><a href="${esc(r.link)}" target="_blank" rel="noopener">Registration link ↗</a></div>` : ""}
      ${r.notes ? `<div class="muted-s">${esc(r.notes)}</div>` : ""}<div class="muted-s">From ${esc(r.email || "a parent")}${String(r.id).startsWith("own-") ? " · shared from their My tournaments" : ""}</div></div>
    <div class="row-actions"><button class="btn btn-red btn-sm" data-evr-ok="${esc(r.id)}">Approve</button><button class="link-btn" data-evr-edit="${esc(r.id)}">Edit, then approve</button><button class="link-btn danger" data-evr-no="${esc(r.id)}">Decline</button></div></li>`).join("");
}
const reqToEvent = (r) => ({ name: r.name, start: r.start, end: r.end && r.end !== r.start ? r.end : "", place: r.place || "", org: r.org || "", link: r.link || "", notes: r.notes || "", show: true });
$("#evreq-list").addEventListener("click", async (ev) => {
  const ok = ev.target.closest("[data-evr-ok]"), ed = ev.target.closest("[data-evr-edit]"), no = ev.target.closest("[data-evr-no]");
  const id = (ok || ed || no || {}).dataset;
  if (!id) return;
  const r = eventReqs.find((x) => x.id === (id.evrOk || id.evrEdit || id.evrNo));
  if (!r) return;
  try {
    if (no) {
      await setDoc(doc(db, "eventreqs", r.id), { status: "declined", doneAt: serverTimestamp(), doneBy: auth.currentUser.email }, { merge: true });
      flash(`Declined ${r.name}.`);
    } else if (ok) {
      // Same id as the request: a family that shared it from My tournaments stays linked to the team event.
      if (!events.some((x) => x.id === r.id)) events = [...events, { id: r.id, ...reqToEvent(r) }];
      await saveEvents(`Approved: ${r.name} is on the website.`);
      await setDoc(doc(db, "eventreqs", r.id), { status: "approved", doneAt: serverTimestamp(), doneBy: auth.currentUser.email }, { merge: true });
    } else {
      approvingReq = r;
      openEvent({ id: "", ...reqToEvent(r) }, true);
      $("#event-title").textContent = "Check and approve";
      $("#ev-start").value = r.start || "";
      $("#ev-end").value = r.end || "";
      return;
    }
  } catch (err) { flash("Couldn't save: " + err.message, "err"); }
  loadEventReqs().catch(() => {});
});
const evEnd = (e) => e.end || e.start;
function evDateText(e) {
  const a = parseYmd(e.start), b = parseYmd(e.end);
  if (!a) return "";
  if (!b || e.end === e.start) return fmtDate(a);
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) return `${a.toLocaleDateString("en-US", { month: "short" })} ${a.getDate()}–${b.getDate()}, ${a.getFullYear()}`;
  return `${fmtDate(a, a.getFullYear() !== b.getFullYear())} – ${fmtDate(b)}`;
}
let evRegs = new Map();
function renderEvents() {
  const today = ymd(new Date());
  const sorted = [...events].sort((x, y) => x.start.localeCompare(y.start));
  const upcoming = sorted.filter((e) => evEnd(e) >= today), past = sorted.filter((e) => evEnd(e) < today).reverse();
  const rows = showPastEvents ? [...upcoming, ...past] : upcoming;
  $("#event-body").innerHTML = rows.length ? rows.map((e) => {
    const old = evEnd(e) < today;
    return `<tr class="${old ? "ev-past" : ""}">
      <td style="white-space:nowrap">${esc(evDateText(e))}${old ? ` <span class="muted-s">· past</span>` : ""}</td>
      <td><strong>${esc(e.name)}</strong>${(evRegs.get(e.id) || []).length ? `<div class="ev-regs">✓ Registered: ${esc([...new Set(evRegs.get(e.id))].join(", "))}</div>` : ""}${e.notes ? `<div class="muted-s">${esc(e.notes)}</div>` : ""}${e.link ? `<div class="muted-s"><a href="${esc(e.link)}" target="_blank" rel="noopener">${esc(e.linkLabel || "Registration link")} ↗</a></div>` : ""}${e.link2 ? `<div class="muted-s"><a href="${esc(e.link2)}" target="_blank" rel="noopener">${esc(e.link2Label || "Second registration")} ↗</a></div>` : ""}</td>
      <td>${esc(e.place || "")}</td>
      <td>${e.org ? `<span class="tag">${esc(e.org)}</span>` : ""}</td>
      <td><span class="switch-wrap"><button type="button" class="switch" role="switch" aria-checked="${e.show !== false}" data-ev-show="${esc(e.id)}" aria-label="Show ${esc(e.name)} on the website"><span></span></button>${e.show !== false ? (old ? "Ended" : "Shown") : "Hidden"}</span></td>
      <td class="row-actions"><button class="link-btn" data-ev-edit="${esc(e.id)}">Edit</button><button class="link-btn" data-ev-copy="${esc(e.id)}">Copy</button><button class="link-btn danger" data-ev-del="${esc(e.id)}">Delete</button></td>
    </tr>`;
  }).join("") : `<tr><td colspan="6" class="empty">${events.length ? "No upcoming tournaments. Add one, or show past tournaments below." : "No tournaments yet. Click + Add tournament."}</td></tr>`;
  $("#event-past").hidden = !past.length;
  $("#event-past").textContent = showPastEvents ? "Hide past tournaments" : `Show past tournaments (${past.length})`;
}
async function saveEvents(msg) {
  await setDoc(doc(db, "site", "events"), { json: JSON.stringify(events), updatedAt: serverTimestamp(), updatedBy: auth.currentUser.email });
  renderEvents();
  if (msg) flash(msg);
}
const ORGS = ["USA Archery", "TSAA", "TFAA", "NFAA", "ASA", "4-H", "HLSR", "Team SPIDERx"];
function openEvent(e, copy = false) {
  editingEvent = e && !copy ? e : null;
  $("#event-title").textContent = editingEvent ? "Edit tournament" : copy ? "Copy tournament" : "Add tournament";
  $("#ev-name").value = e ? e.name : "";
  $("#ev-start").value = e && !copy ? e.start : "";
  $("#ev-end").value = e && !copy ? (e.end || "") : "";
  $("#ev-place").value = e ? (e.place || "") : "";
  const known = e && ORGS.includes(e.org);
  $("#ev-org").value = !e ? "USA Archery" : known ? e.org : "";
  $("#ev-org-other").value = e && !known ? (e.org || "") : "";
  $("#ev-link").value = e ? (e.link || "") : "";
  $("#ev-link-label").value = e ? (e.linkLabel || "") : "";
  $("#ev-link2").value = e ? (e.link2 || "") : "";
  $("#ev-link2-label").value = e ? (e.link2Label || "") : "";
  $("#ev-reg2").hidden = !(e && e.link2);
  $("#ev-add2").hidden = !!(e && e.link2);
  $("#ev-notes").value = e ? (e.notes || "") : "";
  $("#ev-show").checked = e ? e.show !== false : true;
  $("#ev-error").textContent = "";
  $("#ev-eos-q").value = "";
  $("#ev-eos-list").hidden = true;
  $("#ev-eos-list").innerHTML = "";
  $("#event-dialog").showModal();
  (copy ? $("#ev-start") : $("#ev-name")).focus();
}
$("#event-add").addEventListener("click", () => openEvent(null));
$("#ev-add2").addEventListener("click", () => { $("#ev-reg2").hidden = false; $("#ev-add2").hidden = true; $("#ev-link2").focus(); });
$("#ev-cancel").addEventListener("click", () => { approvingReq = null; $("#event-dialog").close(); });
$("#event-past").addEventListener("click", () => { showPastEvents = !showPastEvents; renderEvents(); });
$("#event-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const start = $("#ev-start").value, end = $("#ev-end").value;
  if (end && end < start) { $("#ev-error").textContent = "The end date is before the start date."; $("#ev-end").focus(); return; }
  const link = $("#ev-link").value.trim();
  if (link && !/^https?:\/\//i.test(link)) { $("#ev-error").textContent = "The registration link should start with https://"; $("#ev-link").focus(); return; }
  const link2 = $("#ev-reg2").hidden ? "" : $("#ev-link2").value.trim();
  if (link2 && !/^https?:\/\//i.test(link2)) { $("#ev-error").textContent = "The second registration link should start with https://"; $("#ev-link2").focus(); return; }
  const linkLabel = $("#ev-link-label").value.trim(), link2Label = link2 ? $("#ev-link2-label").value.trim() : "";
  const data = {
    name: $("#ev-name").value.trim(), start, end: end && end !== start ? end : "",
    place: $("#ev-place").value.trim(), org: $("#ev-org").value || $("#ev-org-other").value.trim(),
    link, notes: $("#ev-notes").value.trim(), show: $("#ev-show").checked,
    linkLabel: link ? linkLabel : "", link2, link2Label
  };
  const before = events;
  if (editingEvent) events = events.map((x) => x.id === editingEvent.id ? { ...x, ...data } : x);
  else events = [...events, { id: approvingReq && !events.some((x) => x.id === approvingReq.id) ? approvingReq.id : "ev-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ...data }];
  try {
    await saveEvents(`Saved: ${data.name}${data.show ? " (on the homepage)" : " (hidden from the website)"}.`);
    if (approvingReq) {
      await setDoc(doc(db, "eventreqs", approvingReq.id), { status: "approved", doneAt: serverTimestamp(), doneBy: auth.currentUser.email }, { merge: true }).catch(() => {});
      approvingReq = null;
      loadEventReqs().catch(() => {});
    }
    $("#event-dialog").close();
  } catch (err) { events = before; $("#ev-error").textContent = "Couldn't save: " + err.message; }
});
$("#event-body").addEventListener("click", async (ev) => {
  const ed = ev.target.closest("[data-ev-edit]"), cp = ev.target.closest("[data-ev-copy]"), del = ev.target.closest("[data-ev-del]"), sw = ev.target.closest("[data-ev-show]");
  const id = (ed || cp || del || sw || {}).dataset;
  if (!id) return;
  const e = events.find((x) => x.id === (id.evEdit || id.evCopy || id.evDel || id.evShow));
  if (!e) return;
  if (ed) return openEvent(e);
  if (cp) return openEvent(e, true);
  const before = events;
  try {
    if (del) {
      if (!confirm(`Delete "${e.name}"? It will come off the website.`)) return;
      events = events.filter((x) => x.id !== e.id);
      await saveEvents(`Deleted: ${e.name}.`);
    }
    if (sw) {
      events = events.map((x) => x.id === e.id ? { ...x, show: x.show === false } : x);
      await saveEvents(`${e.name} is now ${e.show === false ? "shown on" : "hidden from"} the website.`);
    }
  } catch (err) { events = before; renderEvents(); flash("Couldn't save: " + err.message, "err"); }
});


/* Eyes on Score: search upcoming tournaments and fill the event form.
   Their public list has the name, start date, days, venue, group and registration close date. Their
   registration links aren't public, so the coach pastes that link in. */
const EOS_ORGS = { USA_ARCHERY: "USA Archery", NFAA: "NFAA", ASA: "ASA", TFAA: "TFAA", FOUR_H: "4-H", "4H": "4-H" };
const eosOrg = (o) => EOS_ORGS[o] || (o ? String(o).toLowerCase().replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "");
let eosHits = [];
async function eosEventSearch() {
  const term = $("#ev-eos-q").value.trim();
  const list = $("#ev-eos-list");
  list.hidden = false;
  list.innerHTML = `<li class="muted-s">Searching Eyes on Score…</li>`;
  const q = encodeURIComponent(term);
  const seen = new Set();
  eosHits = [];
  for (const status of ["upcoming", "live"]) {
    for (let page = 1; page <= 3; page++) {
      const d = await eosGet(`/tournaments/public?status=${status}${term ? `&search=${q}` : ""}&page=${page}&limit=20`).catch(() => null);
      if (!d) break;
      for (const t of d.items || []) if (!seen.has(t.id)) { seen.add(t.id); eosHits.push(t); }
      if (!d.items || d.items.length < 20 || page * 20 >= (d.total || 0)) break;
    }
  }
  eosHits.sort((a, b) => String(a.startDate || "9").localeCompare(String(b.startDate || "9")));
  if (!eosHits.length) {
    list.innerHTML = `<li class="muted-s">No upcoming Eyes on Score tournaments match${term ? ` “${esc(term)}”` : ""}. Some events only appear on <a href="https://eyesonscore.com/tournament-registration" target="_blank" rel="noopener">their registration list ↗</a>; fill those in by hand.</li>`;
    return;
  }
  list.innerHTML = eosHits.map((t, i) => {
    const d = t.startDate ? fmtDate(new Date(t.startDate)) : "Date not set";
    return `<li><button type="button" class="link-btn" data-eos-pick="${i}">${esc(t.tournamentName)}</button> <span class="muted-s">${esc(d)}${t.venue || t.clubName ? " · " + esc(t.venue || t.clubName) : ""}${t.orgType ? " · " + esc(eosOrg(t.orgType)) : ""}</span></li>`;
  }).join("");
}
$("#ev-eos-go").addEventListener("click", () => eosEventSearch().catch((e) => { $("#ev-eos-list").innerHTML = `<li class="muted-s">${esc(e.message)}</li>`; }));
$("#ev-eos-q").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("#ev-eos-go").click(); } });
$("#ev-eos-list").addEventListener("click", (e) => {
  const b = e.target.closest("[data-eos-pick]");
  if (!b) return;
  const t = eosHits[+b.dataset.eosPick];
  if (!t) return;
  $("#ev-name").value = t.tournamentName || "";
  const start = t.startDate ? new Date(t.startDate) : null;
  if (start && !isNaN(start)) {
    $("#ev-start").value = ymd(start);
    const days = Math.max(1, +t.numberOfDaysToShoot || 1);
    $("#ev-end").value = days > 1 ? ymd(new Date(start.getFullYear(), start.getMonth(), start.getDate() + days - 1)) : "";
  }
  $("#ev-place").value = [t.venue, t.clubName].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(", ");
  const org = eosOrg(t.orgType);
  if (ORGS.includes(org)) { $("#ev-org").value = org; $("#ev-org-other").value = ""; }
  else { $("#ev-org").value = ""; $("#ev-org-other").value = org; }
  const close = t.closeDate ? new Date(t.closeDate) : null;
  const bits = [];
  if (t.gameType) bits.push(t.gameType);
  if (close && !isNaN(close)) bits.push(`Registration closes ${fmtDate(close, false)}`);
  if (!$("#ev-notes").value.trim()) $("#ev-notes").value = bits.join(" · ");
  $("#ev-eos-list").innerHTML = `<li class="eos-picked">✓ Filled in from Eyes on Score. Check the details, then paste the registration link below.</li>`;
  $("#ev-link").focus();
});


/* ---------- Pins ----------
   Parents report scores on the Awards page (pinclaims, coach-only). Coaches approve here. Each roster entry keeps
   pinIndoor and pinOutdoor (index into PINS, -1 = none) plus pinLog (one entry per pin: earned with a score,
   fast-tracked, or set by a coach). site/pinlevels holds just those two levels, keyed by the same scrambled
   parent+archer keys as site/memberKeys, so the Awards page can show an archer's current pins. */
const lvl = (v) => (Number.isInteger(v) ? v : -1);
function pinLevelsFor(keyMap) {
  const out = {};
  for (const [k, id] of keyMap) {
    const a = roster.find((r) => r.id === id);
    if (a && (lvl(a.pinIndoor) >= 0 || lvl(a.pinOutdoor) >= 0)) out[k] = [lvl(a.pinIndoor), lvl(a.pinOutdoor)];
  }
  return out;
}
const BADGE_RANK = { "": 0, Elite: 1, Gold: 2, Platinum: 3 };
let pinClaims = [], pinView = "waiting", pinChart = mergeChart(null), chartTab = "indoorCompound", chartDraft = null;
const pinDot = (i, size = 26) => i >= 0 ? `<span class="pin" style="--pin:${PINS[i].color}; --s:${size}px" aria-hidden="true"></span>` : "";
const pinName = (i) => (i >= 0 ? PINS[i].name : "None");
async function loadPinChart() {
  try {
    const snap = await getDoc(doc(db, "site", "pinchart"));
    pinChart = mergeChart(snap.exists() && snap.data().json ? JSON.parse(snap.data().json) : null);
  } catch { pinChart = mergeChart(null); }
}
function setPinBadge() {
  const n = pinClaims.filter((c) => c.status === "pending").length;
  $("#pin-badge").textContent = n;
  $("#pin-badge").hidden = !n;
}
async function loadPinCount() {
  const snap = await getDocs(collection(db, "pinclaims"));
  pinClaims = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  setPinBadge();
}
async function loadPins() {
  if (!roster.length) await loadRoster();
  await buildKeyMap();
  await loadPinChart();
  loadPickups().catch(() => {});
  try { await loadPinCount(); } catch (e) { pinClaims = []; flash("Couldn't load pin reports: " + e.message, "err"); }
  renderPins();
}
$("#pin-filter").addEventListener("click", (e) => {
  const c = e.target.closest("[data-pv]");
  if (c) { pinView = c.dataset.pv; renderPins(); }
});
const claimTime = (c) => (c.createdAt && c.createdAt.toDate ? c.createdAt.toDate() : new Date(0));
const roundText = (c) => [c.program === "indoor" ? "Indoor" : "Outdoor", c.bow, c.program === "indoor" ? c.round : c.distance, c.program === "indoor" ? (indoorDistLabel(c.distance) || "distance not given") : ""].filter(Boolean).join(" · ");
const idistOpts = (cur) => INDOOR_DISTANCES.map(([v, l]) => `<option value="${v}"${v === (cur || "20 yd") ? " selected" : ""}>${l}</option>`).join("");
function claimSel(c) {
  const [key, col] = String(c.col || "").split(":");
  return pinChart[key] ? { key, col: +col } : null;
}
function renderPins() {
  $$("#pin-filter [data-pv]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.pv === pinView));
  const waiting = pinClaims.filter((c) => c.status === "pending").length;
  $("#pin-filter [data-pv=waiting]").textContent = `Waiting for approval${waiting ? " " + waiting : ""}`;
  setPinBadge();
  const body = $("#pin-body");
  if (pinView === "waiting" || pinView === "history") {
    const list = pinClaims.filter((c) => (pinView === "waiting" ? c.status === "pending" : c.status !== "pending" && c.status !== "parent")).sort((a, b) => claimTime(b) - claimTime(a)).slice(0, pinView === "history" ? 60 : 500);
    const onParent = pinView === "waiting" ? pinClaims.filter((c) => c.status === "parent").sort((a, b) => claimTime(b) - claimTime(a)) : [];
    // Reports waiting for a coach come first; the automatic tournament pins (nothing to do) go below them.
    body.innerHTML = (list.length ? list.map(claimCard).join("") : `<p class="empty-note">${pinView === "waiting" ? "No pin reports waiting. Parents report practice pins from the Awards page. Tournament pins are added automatically." : "Nothing approved or declined yet."}</p>`)
      + (onParent.length ? `<h3 class="tp-h">Waiting on a parent's OK (${onParent.length})</h3>${onParent.map(claimCard).join("")}` : "")
      + (pinView === "waiting" ? autoPinsBox() : "");
    return;
  }
  if (pinView === "archers") return renderArcherPins();
  if (pinView === "pickups") return renderPickups();
  renderChartEditor();
}
// A pin report is matched to a roster archer by the family's key, or by a coach picking the archer ("Assign").
function claimArcher(c) {
  const id = c.rosterId || keyToRoster.get(c.key);
  return roster.find((r) => r.id === id);
}
function assignPicker(c) {
  const first = norm(c.first || ""), last = norm(c.last || "");
  const score = (r) => (norm(r.firstName) === first ? 2 : 0) + (norm(r.lastName) === last ? 1 : 0);
  const list = [...roster].sort((x, y) => score(y) - score(x) || `${x.lastName} ${x.firstName}`.localeCompare(`${y.lastName} ${y.firstName}`));
  const guess = list.length && score(list[0]) >= 2 ? list[0].id : "";
  return `<span class="pin-assign"><span class="pin-warn">Archer not found on the roster.</span>
    <label class="sr-only" for="assign-${esc(c.id)}">Assign to archer</label>
    <select id="assign-${esc(c.id)}" data-assign-sel="${esc(c.id)}"><option value="">Choose the archer…</option>${list.map((r) => `<option value="${esc(r.id)}"${r.id === guess ? " selected" : ""}>${esc(r.firstName)} ${esc(r.lastName)}</option>`).join("")}</select>
    <button type="button" class="btn btn-red btn-sm" data-assign="${esc(c.id)}">Assign</button></span>`;
}
function claimCard(c) {
  const a = claimArcher(c);
  const field = c.program === "indoor" ? "pinIndoor" : "pinOutdoor";
  const cur = a ? lvl(a[field]) : -1;
  const sel = claimSel(c);
  const best = highestPin(pinChart, sel, c.score, c.x || 0, c.distance || "");
  const from = Math.max(cur, lvl(c.fromPin));
  const fast = [];
  for (let i = from + 1; i < c.toPin; i++) fast.push(i);
  const check = best >= c.toPin
    ? `<span class="pin-ok">✓ Meets ${PINS[c.toPin].name} (${esc(needText(pinChart, sel, c.toPin, c.distance || ""))})</span>`
    : `<span class="pin-warn">⚠ Short: ${PINS[c.toPin].name} needs ${esc(needText(pinChart, sel, c.toPin, c.distance || ""))}</span>`;
  const when = claimTime(c);
  const yearAgo = new Date(); yearAgo.setFullYear(yearAgo.getFullYear() - 1);
  const old = c.date && new Date(c.date + "T12:00") < yearAgo ? `<div class="pin-warn">Shot more than a year ago (${esc(c.date)}). OK while everyone catches up.</div>` : "";
  const noDist = c.program === "indoor" && !c.distance && c.status === "pending" ? `<div class="pin-warn">⚠ Distance not given. Purple–Red can be shot at 10 yards; White and up need 20 yards. Tap <strong>Edit</strong> to set it.</div>` : "";
  const already = a && cur >= c.toPin && c.status === "pending" ? `<div class="muted-s">Already recorded: ${esc(a.firstName)} has the ${pinName(cur)} ${c.program} pin.</div>` : "";
  const elite = c.status === "pending" && c.toPin >= 7 && cur < 7 && a && Math.max(cur, lvl(a[c.program === "indoor" ? "pinOutdoor" : "pinIndoor"])) < 7
    ? `<div class="pin-elite">★ Black pin: approving makes ${esc(a.firstName)} SPIDERx Elite. The Elite badge switches on and the Black jersey unlocks. Remember the website photo.</div>` : "";
  let actions;
  if (c.status === "parent") {
    actions = `<span class="spill spill-pending">Waiting on parent</span><span class="muted-s">${esc(c.pemail || "")}</span><button type="button" class="link-btn danger" data-pin-del="${esc(c.id)}">Remove</button>`;
  } else if (c.status === "pending") {
    actions = a ? `<button type="button" class="btn btn-red btn-sm" data-pin-ok="${esc(c.id)}">Approve</button><button type="button" class="btn btn-outline btn-sm" data-pin-edit="${esc(c.id)}">Edit</button><button type="button" class="btn btn-outline btn-sm" data-pin-no="${esc(c.id)}">Decline</button>`
      : `${assignPicker(c)}<button type="button" class="btn btn-outline btn-sm" data-pin-no="${esc(c.id)}">Decline</button>`;
  } else {
    const by = c.decidedBy ? " by " + esc(c.decidedBy.split("@")[0]) : "";
    const mail = c.status === "declined" && /@/.test(c.contact || "")
      ? ` · <a href="https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(c.contact)}&su=${encodeURIComponent("Team SPIDERx pin report")}&body=${encodeURIComponent(`Hi,\n\nThanks for reporting ${c.first}'s score of ${c.score} (${roundText(c)}, ${c.place}). We weren't able to approve the ${PINS[c.toPin].name} pin${c.reason ? " because " + c.reason : ""}.\n\nPlease check the score and send it again from the Awards page, or reply with any questions.\n\nTeam SPIDERx Coaches`)}" target="_blank" rel="noopener">Email parent ↗</a>` : "";
    actions = `<span class="spill ${c.status === "approved" ? "spill-paid" : "spill-pending"}">${c.status === "approved" ? "Approved" : "Declined"}</span><span class="muted-s">${by}${c.reason ? " · " + esc(c.reason) : ""}${mail}</span><button type="button" class="link-btn danger" data-pin-del="${esc(c.id)}">Remove</button>`;
  }
  return `<div class="pin-claim">
    <div><div class="pin-claim-name">${esc(c.first)} ${esc(c.last)}</div><div class="muted-s">${when.getTime() ? ago(when) : ""}${c.contact ? " · " + esc(c.contact) : ""}</div></div>
    <div class="pin-claim-pins">${pinDot(c.toPin, 40)}<div><div class="pin-claim-pin">${PINS[c.toPin].name} · ${c.program}</div>${fast.length ? `<div class="pin-fast">+ Fast-tracked: ${fast.map((i) => PINS[i].name).join(", ")}</div>` : ""}</div></div>
    ${pinEditing === c.id ? claimEditForm(c) : `<div><div class="pin-claim-score">${esc(c.score)}${c.x ? ` · ${esc(c.x)}X` : ""} <span class="muted-s">${esc(roundText(c))}</span></div><div class="muted-s">${esc(c.place || "")}${c.date ? " · " + esc(c.date) : ""}</div>${c.editedBy ? `<div class="muted-s">✎ Fixed by ${esc(c.editedBy.split("@")[0])}${c.original ? ` (parent sent: ${esc(c.original)})` : ""}</div>` : ""}<div>${check}</div>${kindLine(c)}${noDist}${cardLine(c)}${old}${already}${elite}</div>`}
    <div class="pin-claim-actions">${pinEditing === c.id ? "" : actions}</div></div>`;
}

/* Fix a parent's report before approving: indoor/outdoor, bow, target face (FITA or NFAA), distance, score, Xs. */
let pinEditing = null;
const PIN_BOWS = ["Compound", "Bowhunter", "Recurve", "Barebow"];
function editSel(f) {
  const program = f.program.value, bow = f.bow.value, round = f.round.value;
  return columnFor(pinChart, program, bow, round);
}
function claimEditForm(c) {
  const program = c.program, sel = claimSel(c);
  const outCol = program === "outdoor" && sel ? sel.col : null;
  const dists = outCol !== null ? distancesFor(pinChart, outCol) : ["15m", "20m", "25m", "30m", "40m", "50m", "60m", "70m"];
  const opt = (v, cur, label = v) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(label)}</option>`;
  return `<form class="pin-edit" data-pin-form="${esc(c.id)}">
    <div class="pin-edit-row">
      <label class="field"><span>Program</span><select name="program">${opt("indoor", program, "Indoor")}${opt("outdoor", program, "Outdoor")}</select></label>
      <label class="field"><span>Bow</span><select name="bow">${PIN_BOWS.map((b) => opt(b, c.bow)).join("")}</select></label>
      <label class="field" data-indoor ${program === "indoor" ? "" : "hidden"}><span>Target face</span><select name="round">${opt("FITA 40cm", c.round || "FITA 40cm", "FITA 40cm")}${opt(SIXTY_ROUND, c.round, "FITA 60cm (recurve to Red, barebow to Blue)")}${opt("NFAA", c.round, "NFAA (5-spot)")}</select></label>
      <label class="field" data-indoor2 ${program === "indoor" ? "" : "hidden"}><span>Distance</span><select name="idist">${idistOpts(c.program === "indoor" ? c.distance : "")}</select></label>
      <label class="field" data-outdoor ${program === "outdoor" ? "" : "hidden"}><span>Distance</span><select name="distance">${dists.map((d) => opt(d, c.distance)).join("")}</select></label>
    </div>
    <div class="pin-edit-row">
      <label class="field"><span>Score</span><input name="score" type="number" min="0" max="720" value="${esc(c.score)}" required></label>
      <label class="field"><span>X count</span><input name="x" type="number" min="0" max="72" value="${esc(c.x || 0)}"></label>
      <label class="field"><span>Date shot</span><input name="date" type="date" value="${esc(c.date || "")}"></label>
      <label class="field"><span>Where</span><input name="place" maxlength="120" value="${esc(c.place || "")}"></label>
    </div>
    <p class="pin-edit-result" aria-live="polite"></p>
    <div class="pin-claim-actions"><button type="submit" class="btn btn-red btn-sm">Save changes</button><button type="button" class="btn btn-outline btn-sm" data-pin-cancel>Cancel</button></div>
  </form>`;
}
// Live result while editing: which pin the corrected score earns.
function editPreview(form) {
  const c = pinClaims.find((x) => x.id === form.dataset.pinForm);
  const f = form.elements, program = f.program.value;
  form.querySelector("[data-indoor]").hidden = program !== "indoor";
  form.querySelector("[data-indoor2]").hidden = program !== "indoor";
  form.querySelector("[data-outdoor]").hidden = program !== "outdoor";
  const sel = editSel(f);
  if (program === "outdoor" && sel) {
    const keep = f.distance.value, ds = distancesFor(pinChart, sel.col);
    f.distance.innerHTML = ds.map((d) => `<option${d === keep ? " selected" : ""}>${esc(d)}</option>`).join("");
  }
  const a = claimArcher(c);
  const cur = a ? lvl(a[program === "indoor" ? "pinIndoor" : "pinOutdoor"]) : -1;
  const best = highestPin(pinChart, sel, +f.score.value, +f.x.value || 0, program === "outdoor" ? f.distance.value : f.idist.value);
  const out = form.querySelector(".pin-edit-result");
  if (!sel) { out.innerHTML = `<span class="pin-warn">No pin chart for that bow and target.</span>`; return { sel, best: -1, cur }; }
  if (best < 0) { out.innerHTML = `<span class="pin-warn">That score doesn't reach the Purple pin on this chart.</span>`; return { sel, best, cur }; }
  const fast = []; for (let i = cur + 1; i < best; i++) fast.push(PINS[i].name);
  const capped = sel.face60 && best === sel.max60 ? ` <span class="muted-s">(${PINS[sel.max60].name} is the highest ${esc(f.bow.value.toLowerCase())} pin on a 60cm face)</span>`
    : isTenYards(sel, program === "outdoor" ? "" : f.idist.value) && best === TEN_YARD_MAX ? ` <span class="muted-s">(Red is the highest pin at 10 yards)</span>` : "";
  out.innerHTML = (best > cur
    ? `<span class="pin-ok">✓ Earns the <strong>${PINS[best].name}</strong> ${program} pin</span>${fast.length ? ` <span class="pin-fast">+ fast-tracked: ${fast.join(", ")}</span>` : ""}`
    : `<span class="pin-warn">Earns ${PINS[best].name}, but ${a ? esc(a.firstName) : "the archer"} already has the ${PINS[cur].name} ${program} pin.</span>`) + capped;
  return { sel, best, cur };
}
$("#pin-body").addEventListener("input", (e) => { const form = e.target.closest("[data-pin-form]"); if (form) editPreview(form); });
$("#pin-body").addEventListener("change", (e) => { const form = e.target.closest("[data-pin-form]"); if (form) editPreview(form); });
$("#pin-body").addEventListener("submit", async (e) => {
  const form = e.target.closest("[data-pin-form]");
  if (!form) return;
  e.preventDefault();
  const c = pinClaims.find((x) => x.id === form.dataset.pinForm);
  const f = form.elements, program = f.program.value;
  const { sel, best, cur } = editPreview(form);
  if (!sel || best < 0) return flash("Fix the score or target first: it doesn't earn a pin on that chart.", "err");
  const fix = {
    program, bow: f.bow.value, col: `${sel.key}:${sel.col}`, score: +f.score.value, x: +f.x.value || 0,
    round: program === "indoor" ? f.round.value : "", distance: program === "outdoor" ? f.distance.value : f.idist.value,
    date: f.date.value || c.date, place: f.place.value.trim() || c.place,
    fromPin: cur, toPin: best, editedBy: auth.currentUser.email, editedAt: serverTimestamp()
  };
  if (!c.original) fix.original = `${c.score}${c.x ? " · " + c.x + "X" : ""}, ${roundText(c)}`;
  try {
    await setDoc(doc(db, "pinclaims", c.id), fix, { merge: true });
    Object.assign(c, fix, { editedAt: new Date() });
    pinEditing = null;
    renderPins();
    flash(`Saved. ${c.first}'s report now shows the ${PINS[best].name} ${program} pin. Check it, then Approve.`);
  } catch (err) { flash("Couldn't save: " + err.message, "err"); }
});
function pinEntries(program, from, to, extra) {
  const out = [];
  for (let i = from + 1; i <= to; i++) out.push({ program, pin: i, how: i === to ? extra.how : "fast", at: ymd(new Date()), by: auth.currentUser.email, ...(i === to ? extra.detail : { fromScore: extra.detail.score ?? null }) });
  return out;
}
// Write new pin levels for one archer (and switch the team badge up if the pins call for it).
async function savePins(a, program, to, entries, batch) {
  const field = program === "indoor" ? "pinIndoor" : "pinOutdoor";
  const other = lvl(a[program === "indoor" ? "pinOutdoor" : "pinIndoor"]);
  const fields = { [field]: to, updatedAt: serverTimestamp() };
  if (entries.length) batch.set(doc(db, "rosterhist", a.id), { pinLog: arrayUnion(...entries) }, { merge: true });
  // New pins (not ones a coach set by hand for the past) go on the "to pick up" list.
  const owe = entries.filter((e) => e.how !== "manual").map((e) => `${program}:${e.pin}`);
  if (owe.length) fields.pinOwed = arrayUnion(...owe);
  const want = badgeFor(Math.max(to, other));
  let badgeNote = "";
  if (BADGE_RANK[want] > BADGE_RANK[a.badge || ""]) { fields.badge = want; badgeNote = ` Badge is now ${want}.`; }
  batch.set(doc(db, "roster", a.id), fields, { merge: true });
  return () => { a[field] = to; a.pinLog = [...(a.pinLog || []), ...entries]; if (owe.length) a.pinOwed = [...new Set([...(a.pinOwed || []), ...owe])]; if (fields.badge) a.badge = fields.badge; return badgeNote; };
}
function kindLine(c) {
  if (c.parentOk) return `<div class="pin-ok">✓ ${c.kind === "league" ? "League score" : c.kind === "pinshoot" ? "Club pin shoot" : "Practice score"} · OK'd by parent / guardian ${esc(c.parentOk)}. Your final OK puts the pin on.</div>`;
  if (c.kind === "practice" || c.kind === "league" || c.kind === "pinshoot") return `<div class="muted-s">${c.kind === "league" ? "League score" : c.kind === "pinshoot" ? "Club pin shoot" : "Practice score"} · ${c.approver === "parent" ? "parent approval" : "coach approves"} · score card photo</div>`;
  if (c.kind === "tournament") return `<div class="muted-s">Tournament (not online)</div>`;
  return "";
}
function cardLine(c) {
  if (c.resultId) return `<div class="pin-online">✓ Online tournament result · <a href="results.html?t=${encodeURIComponent(c.resultId)}" target="_blank" rel="noopener">check it</a> (no score card needed)</div>`;
  if (c.cardId) return `<button type="button" class="btn btn-outline btn-sm pin-card-btn" data-pin-card="${esc(c.cardId)}">📷 View score card</button>`;
  return c.toPin >= 7 ? `<div class="pin-warn">No score card attached (sent before cards were required).</div>` : `<div class="muted-s">No score card (optional for this pin).</div>`;
}
async function showCard(id) {
  let box = document.getElementById("pin-card-view");
  if (!box) {
    box = document.createElement("dialog");
    box.id = "pin-card-view";
    box.className = "cdialog pin-card-dlg";
    box.innerHTML = `<div class="pin-card-top"><strong>Score card</strong><button type="button" class="link-btn" data-close>Close ✕</button></div><div class="pin-card-body"></div>`;
    box.addEventListener("click", (e) => { if (e.target === box || e.target.closest("[data-close]")) box.close(); });
    document.body.appendChild(box);
  }
  const body = box.querySelector(".pin-card-body");
  body.innerHTML = `<p class="muted-s">Loading…</p>`;
  box.showModal();
  try {
    const snap = await getDoc(doc(db, "pincards", id));
    const img = snap.exists() ? snap.data().img : "";
    if (!/^data:image\/jpeg;base64,/.test(img || "")) { body.innerHTML = `<p class="muted-s">The score card couldn't be found.</p>`; return; }
    body.innerHTML = "";
    const el = document.createElement("img");
    el.src = img; el.alt = "Score card";
    const a = document.createElement("a");
    a.href = img; a.download = "score-card.jpg"; a.className = "link-btn"; a.textContent = "Download";
    body.append(el, a);
  } catch (err) { body.innerHTML = `<p class="muted-s">Couldn't load the score card: ${esc(err.message)}</p>`; }
}
$("#pin-body").addEventListener("click", async (e) => {
  const card = e.target.closest("[data-pin-card]");
  if (card) return showCard(card.dataset.pinCard);
  const asg = e.target.closest("[data-assign]");
  if (asg) {
    const c = pinClaims.find((x) => x.id === asg.dataset.assign);
    const sel = document.querySelector(`[data-assign-sel="${CSS.escape(asg.dataset.assign)}"]`);
    const r = sel && roster.find((x) => x.id === sel.value);
    if (!c || !r) return flash("Pick the archer this pin report belongs to first.", "err");
    asg.disabled = true;
    try {
      await setDoc(doc(db, "pinclaims", c.id), { rosterId: r.id }, { merge: true });
      c.rosterId = r.id;
      flash(`Assigned to ${r.firstName} ${r.lastName}. You can approve it now.`);
      renderPins();
    } catch (err) { asg.disabled = false; flash("Couldn't assign: " + err.message, "err"); }
    return;
  }
  const edit = e.target.closest("[data-pin-edit]");
  if (edit) {
    pinEditing = edit.dataset.pinEdit;
    renderPins();
    const form = document.querySelector(`[data-pin-form="${CSS.escape(pinEditing)}"]`);
    if (form) { editPreview(form); form.elements.program.focus(); }
    return;
  }
  if (e.target.closest("[data-pin-cancel]")) { pinEditing = null; renderPins(); return; }
  const ok = e.target.closest("[data-pin-ok]"), no = e.target.closest("[data-pin-no]"), del = e.target.closest("[data-pin-del]");
  const id = (ok || no || del || {}).dataset;
  if (!id) return;
  const c = pinClaims.find((x) => x.id === (id.pinOk || id.pinNo || id.pinDel));
  if (!c) return;
  try {
    if (ok) {
      const a = claimArcher(c);
      if (!a) return flash("That archer isn't on the roster any more.", "err");
      const field = c.program === "indoor" ? "pinIndoor" : "pinOutdoor";
      const cur = lvl(a[field]);
      const batch = writeBatch(db);
      let apply = () => "";
      const newPins = Math.max(0, c.toPin - cur);
      if (c.toPin > cur) {
        const detail = { score: c.score, x: c.x || 0, bow: c.bow, round: c.round || "", distance: c.distance || "", date: c.date, place: c.place, claim: c.id };
        apply = await savePins(a, c.program, c.toPin, pinEntries(c.program, cur, c.toPin, { how: "score", detail }), batch);
      }
      batch.set(doc(db, "pinclaims", c.id), { status: "approved", decidedBy: auth.currentUser.email, decidedAt: serverTimestamp() }, { merge: true });
      await batch.commit();
      const note = apply();
      c.status = "approved"; c.decidedBy = auth.currentUser.email;
      flash(newPins ? `Approved: ${a.firstName} now has the ${PINS[c.toPin].name} ${c.program} pin${newPins > 1 ? ` (${newPins} new pins)` : ""}. Jersey: ${jerseyFor(Math.max(lvl(a.pinIndoor), lvl(a.pinOutdoor)))}.${note}` : `Approved. ${a.firstName} already had that pin, so nothing changed.`);
      renderPins();
      publishTeam().catch(() => {});
      publishPublicKeys().catch(() => {});
    }
    if (no) {
      const reason = prompt(`Decline ${c.first}'s ${PINS[c.toPin].name} pin report? Add a short reason (optional). It shows in the email to the parent.`, "");
      if (reason === null) return;
      await setDoc(doc(db, "pinclaims", c.id), { status: "declined", reason: reason.trim().slice(0, 200), decidedBy: auth.currentUser.email, decidedAt: serverTimestamp() }, { merge: true });
      Object.assign(c, { status: "declined", reason: reason.trim(), decidedBy: auth.currentUser.email });
      flash(`Declined. To let the parent know, use "Email parent" under Approved & declined.`);
      renderPins();
    }
    if (del) {
      if (!confirm(`Remove this ${c.status} report for ${c.first} ${c.last}? Pins already recorded stay on the roster.`)) return;
      await deleteDoc(doc(db, "pinclaims", c.id));
      if (c.cardId) await deleteDoc(doc(db, "pincards", c.cardId)).catch(() => {});
      pinClaims = pinClaims.filter((x) => x.id !== c.id);
      renderPins();
    }
  } catch (err) { flash("Couldn't save: " + err.message, "err"); }
});

/* Archer pins: every archer's indoor and outdoor pin. Coaches can only lower one here; raising needs a score. */
function renderArcherPins() {
  // Pins only go up from a score: an imported tournament result or a score report a coach approved (or "+ Score").
  // Here a coach can only lower a pin to fix a mistake.
  const opts = (v) => `<option value="-1" ${v < 0 ? "selected" : ""}>None</option>` + PINS.map((p, i) => `<option value="${i}" ${v === i ? "selected" : ""}${i > v ? " disabled" : ""}>${p.name}</option>`).join("");
  const rows = [...roster].sort((x, y) => Math.max(lvl(y.pinIndoor), lvl(y.pinOutdoor)) - Math.max(lvl(x.pinIndoor), lvl(x.pinOutdoor)) || norm(x.lastName + x.firstName).localeCompare(norm(y.lastName + y.firstName)));
  const ts = teamSettings, onTeam = roster.filter((a) => a.publicShow === true).length;
  const showPanel = `<section class="pin-show">
    <button type="button" class="switch" role="switch" aria-checked="${!!ts.pinsShow}" id="pins-show" aria-label="Show archers' pins on the website"><span></span></button>
    <div><div class="pin-show-title">Show archers' pins on the website</div>
      <div class="muted-s">${ts.pinsShow ? "On" : "Off"}. When on, pins show for the ${onTeam} archer${onTeam === 1 ? "" : "s"} switched on for the Our Team page (Roster tab), with the same name setting. No emails or phone numbers. Pins show on each archer's card on the Our Team page.</div></div>
    <div class="pin-show-opts">
      <label><input type="checkbox" id="pins-team" ${ts.pinsTeam !== false ? "checked" : ""} ${ts.pinsShow ? "" : "disabled"}> Our Team cards</label>
      <a href="team.html" target="_blank" rel="noopener">See it on the website ↗</a>
    </div></section>`;
  $("#pin-body").innerHTML = showPanel + `<p class="muted-s">Every pin needs a score: an imported tournament result, or a score report a coach approved. To add a pin, use <strong>+ Score</strong> on the Roster tab. Here you can only <strong>lower</strong> a pin to fix a mistake. Badges move up automatically with Black, Silver and Gold pins.</p>
  <div class="table-wrap"><table class="ctable"><thead><tr><th>Archer</th><th>Division</th><th>Indoor pin</th><th>Outdoor pin</th><th>Can order jersey</th><th>Last pin</th><th>Website</th></tr></thead><tbody>
  ${rows.map((a) => {
    const i = lvl(a.pinIndoor), o = lvl(a.pinOutdoor), last = (a.pinLog || []).slice(-1)[0];
    return `<tr><td><strong>${esc(a.firstName)} ${esc(a.lastName)}</strong></td><td>${esc(a.division || "")}</td>
      <td><span class="pin-pick">${pinDot(i, 22)}<select data-pin-set="${esc(a.id)}" data-prog="indoor" aria-label="Indoor pin for ${esc(a.firstName)} ${esc(a.lastName)}">${opts(i)}</select></span></td>
      <td><span class="pin-pick">${pinDot(o, 22)}<select data-pin-set="${esc(a.id)}" data-prog="outdoor" aria-label="Outdoor pin for ${esc(a.firstName)} ${esc(a.lastName)}">${opts(o)}</select></span></td>
      <td>${Math.max(i, o) >= 0 ? esc(jerseyFor(Math.max(i, o))) : `<span class="muted-s">Maroon · Navy · Pink</span>`}</td>
      <td class="muted-s">${last ? `${esc(PINS[last.pin] ? PINS[last.pin].name : "")} ${esc(last.program || "")} · ${esc(last.at || "")}${last.how === "fast" ? " · fast-tracked" : last.how === "manual" ? " · set by coach" : ""}` : ""}</td>
      <td>${!ts.pinsShow ? `<span class="muted-s">Off</span>` : a.publicShow !== true ? `<span class="muted-s">Hidden (not on Our Team page)</span>` : Math.max(i, o) < 0 ? `<span class="muted-s">No pins yet</span>` : `<span class="pin-ok">✓ On the website</span>`}</td></tr>`;
  }).join("")}</tbody></table></div>`;
}
$("#pin-body").addEventListener("change", async (e) => {
  const sel = e.target.closest("[data-pin-set]");
  if (!sel) return;
  const a = roster.find((r) => r.id === sel.dataset.pinSet), program = sel.dataset.prog, v = +sel.value;
  if (!a) return;
  if (v > lvl(a[program === "indoor" ? "pinIndoor" : "pinOutdoor"])) { flash("Pins need a score. Use + Score on the Roster tab.", "err"); renderArcherPins(); return; }
  try {
    const batch = writeBatch(db);
    const entries = [];
    const apply = await savePins(a, program, v, entries, batch);
    await batch.commit();
    const note = apply();
    flash(`${a.firstName}'s ${program} pin: ${pinName(v)}.${note}`);
    renderArcherPins();
    publishTeam().catch(() => {});
    publishPublicKeys().catch(() => {});
  } catch (err) { flash("Couldn't save: " + err.message, "err"); }
});

/* Roster → "+ Score": a coach records a pin score for an archer, no score card needed. */
let scoreArcher = null;
function scorePreview() {
  const form = $("#score-form"), f = form.elements, a = scoreArcher, program = f.program.value;
  form.querySelector("[data-indoor]").hidden = program !== "indoor";
  form.querySelector("[data-indoor2]").hidden = program !== "indoor";
  form.querySelector("[data-outdoor]").hidden = program !== "outdoor";
  const sel = columnFor(pinChart, program, f.bow.value, f.round.value);
  if (program === "outdoor" && sel) {
    const keep = f.distance.value, ds = distancesFor(pinChart, sel.col);
    f.distance.innerHTML = ds.map((d) => `<option${d === keep ? " selected" : ""}>${esc(d)}</option>`).join("");
  }
  const cur = lvl(a[program === "indoor" ? "pinIndoor" : "pinOutdoor"]);
  const out = $("#score-result");
  if (f.score.value === "") { out.innerHTML = `<span class="muted-s">${esc(a.firstName)}'s ${program} pin now: ${cur >= 0 ? PINS[cur].name : "none yet"}.</span>`; return { sel, best: -1, cur }; }
  const best = sel ? highestPin(pinChart, sel, +f.score.value, +f.x.value || 0, program === "outdoor" ? f.distance.value : f.idist.value) : -1;
  if (!sel) out.innerHTML = `<span class="pin-warn">No pin chart for that bow and target.</span>`;
  else if (best < 0) out.innerHTML = `<span class="pin-warn">That score doesn't reach the Purple pin on this chart.</span>`;
  else {
    const fast = []; for (let i = cur + 1; i < best; i++) fast.push(PINS[i].name);
    out.innerHTML = best > cur
      ? `<span class="pin-ok">✓ Earns the <strong>${PINS[best].name}</strong> ${program} pin</span>${fast.length ? ` <span class="pin-fast">+ fast-tracked: ${fast.join(", ")}</span>` : ""}`
      : `<span class="pin-warn">Earns ${PINS[best].name}, but ${esc(a.firstName)} already has the ${PINS[cur].name} ${program} pin. Nothing would change.</span>`;
  }
  return { sel, best, cur };
}
async function openScore(a) {
  scoreArcher = a;
  await loadPinChart().catch(() => {});
  const f = $("#score-form").elements;
  $("#score-form").reset();
  $("#score-title").textContent = `Add a pin score: ${a.firstName} ${a.lastName}`;
  const bow = PIN_BOWS.find((b) => norm(a.division || "").includes(norm(b))) || "Compound";
  f.bow.value = bow;
  f.date.value = ymd(new Date()); f.date.max = ymd(new Date());
  scorePreview();
  $("#score-dialog").showModal();
  f.score.focus();
}
$("#score-form").addEventListener("input", scorePreview);
$("#score-form").addEventListener("change", scorePreview);
$("#score-cancel").addEventListener("click", () => $("#score-dialog").close());
$("#score-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const a = scoreArcher, f = e.target.elements, program = f.program.value;
  const { sel, best, cur } = scorePreview();
  if (!sel || best < 0) return flash("That score doesn't earn a pin on that chart. Check the bow, target and score.", "err");
  if (best <= cur) return flash(`${a.firstName} already has the ${PINS[cur].name} ${program} pin, so nothing changed.`, "err");
  const btn = $("#score-ok"); btn.disabled = true;
  try {
    const detail = { score: +f.score.value, x: +f.x.value || 0, bow: f.bow.value, round: program === "indoor" ? f.round.value : "", distance: program === "outdoor" ? f.distance.value : f.idist.value,
      date: f.date.value || ymd(new Date()), place: f.place.value.trim(), coachEntered: true };
    const batch = writeBatch(db);
    const apply = await savePins(a, program, best, pinEntries(program, cur, best, { how: "score", detail }), batch);
    await batch.commit();
    const note = apply();
    $("#score-dialog").close();
    flash(`Saved: ${a.firstName} now has the ${PINS[best].name} ${program} pin${best - cur > 1 ? ` (${best - cur} new pins)` : ""}.${note}`);
    renderRoster();
    publishTeam().catch(() => {});
    publishPublicKeys().catch(() => {});
  } catch (err) { flash("Couldn't save: " + err.message, "err"); }
  finally { btn.disabled = false; }
});

/* Score chart editor: saved to site/pinchart; the Awards page and the parent score check read it. */
const outdoorText = (cell) => (cell || []).map(([d, s]) => `${d} ${s}`).join(", ");
function parseOutdoor(t) {
  const parts = String(t).split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);
  const out = [];
  for (const p of parts) { const m = /^(\d+)\s*m\s+(\d+)$/i.exec(p); if (!m) return null; out.push([m[1] + "m", +m[2]]); }
  return out.length ? out : null;
}
function renderChartEditor() {
  if (!chartDraft) chartDraft = JSON.parse(JSON.stringify(pinChart));
  const c = chartDraft[chartTab];
  $("#pin-body").innerHTML = `<div class="toolbar"><div class="chips" role="group" aria-label="Chart">${CHART_KEYS.map((k) => `<button type="button" class="chip" data-ctab="${k}" aria-pressed="${k === chartTab}">${esc(chartDraft[k].title)}</button>`).join("")}</div>
    <span class="toolbar-spacer"></span><button type="button" class="btn btn-outline btn-sm" id="chart-undo">Undo changes</button><button type="button" class="btn btn-red btn-sm" id="chart-save">Save chart</button></div>
    <div class="table-wrap"><table class="ctable chart-edit"><thead><tr><th>Pin</th>${c.cols.map((col) => `<th>${esc(col.label)}</th>`).join("")}</tr></thead><tbody>
    ${c.rows.map((r, i) => `<tr><td><span class="pin-pick">${pinDot(i, 22)}<strong>${PINS[i].name}</strong></span></td>${r.map((v, j) => `<td><input data-cr="${i}" data-cc="${j}" value="${esc(chartTab === "outdoor" ? outdoorText(v) : fmtReq(v))}" aria-label="${PINS[i].name}, ${esc(c.cols[j].label)}" class="${chartTab === "outdoor" ? "chart-wide" : ""}"></td>`).join("")}</tr>`).join("")}
    </tbody></table></div>
    <p class="muted-s">${chartTab === "outdoor" ? "Type each distance and score, separated by commas: 30m 245, 50m 225." : "Type a score, or a score and X count: 300 58X."} Saving updates the public Awards page and the parents' score check.</p>`;
}
$("#pin-body").addEventListener("click", async (e) => {
  const t = e.target.closest("[data-ctab]");
  if (t) { chartTab = t.dataset.ctab; return renderChartEditor(); }
  if (e.target.id === "chart-undo") { chartDraft = null; return renderChartEditor(); }
  if (e.target.id !== "chart-save") return;
  for (const inp of $$("#pin-body [data-cr]")) {
    const v = inp.value.trim(), r = +inp.dataset.cr, cc = +inp.dataset.cc;
    if (chartTab === "outdoor") {
      const p = parseOutdoor(v);
      if (!p) { inp.focus(); return flash(`Check ${PINS[r].name}: use "30m 245, 50m 225".`, "err"); }
      chartDraft.outdoor.rows[r][cc] = p;
    } else {
      const p = parseReq(v);
      if (!p) { inp.focus(); return flash(`Check ${PINS[r].name}: use a number like 285 or 300 58X.`, "err"); }
      chartDraft[chartTab].rows[r][cc] = p.x ? `${p.s} ${p.x}X` : p.s;
    }
  }
  try {
    const stored = {};
    for (const k of CHART_KEYS) stored[k] = { rows: chartDraft[k].rows };
    await setDoc(doc(db, "site", "pinchart"), { json: JSON.stringify(stored), updatedAt: serverTimestamp(), updatedBy: auth.currentUser.email });
    pinChart = mergeChart(stored);
    chartDraft = null;
    renderChartEditor();
    flash("Pin chart saved. The Awards page shows the new scores now.");
  } catch (err) { flash("Couldn't save the chart: " + err.message, "err"); }
});
// Keep typed values when switching chart tabs.
$("#pin-body").addEventListener("input", (e) => {
  const inp = e.target.closest("[data-cr]");
  if (!inp || !chartDraft) return;
  const r = +inp.dataset.cr, cc = +inp.dataset.cc;
  if (chartTab === "outdoor") { const p = parseOutdoor(inp.value); if (p) chartDraft.outdoor.rows[r][cc] = p; }
  else { const p = parseReq(inp.value); if (p) chartDraft[chartTab].rows[r][cc] = p.x ? `${p.s} ${p.x}X` : p.s; }
});

// "Show archers' pins on the website" settings (stored with the team page settings in site/team).
$("#pin-body").addEventListener("click", async (e) => {
  if (e.target.closest("#pins-show")) {
    teamSettings.pinsShow = !teamSettings.pinsShow;
    renderArcherPins();
    try { await publishTeam(); flash(teamSettings.pinsShow ? "Pins are now on the website." : "Pins are now hidden on the website."); }
    catch (err) { flash("Couldn't update the website: " + err.message, "err"); }
  }
});
$("#pin-body").addEventListener("change", async (e) => {
  const id = e.target.id;
  if (id !== "pins-board" && id !== "pins-team") return;
  teamSettings[id === "pins-board" ? "pinsBoard" : "pinsTeam"] = e.target.checked;
  try { await publishTeam(); flash("Saved. The website is updated."); }
  catch (err) { flash("Couldn't update the website: " + err.message, "err"); }
});

$("#money-body").addEventListener("click", (e) => {
  if (!e.target.closest("[data-money-missing]")) return;
  rosterFilter = "noamount";
  renderRoster();
  $("#roster-body").closest("table").scrollIntoView({ behavior: "smooth", block: "start" });
});

// Remember when a payment email was opened, so coaches can see who's been reminded.
document.addEventListener("click", (e) => {
  const m = e.target.closest("[data-paymail]");
  if (!m) return;
  const a = roster.find((x) => x.id === m.dataset.paymail);
  if (!a) return;
  const when = new Date().toISOString();
  const kids = [a, ...familyOf(a)];
  const batch = writeBatch(db);
  kids.forEach((k) => { k.payRemindedAt = when; batch.set(doc(db, "roster", k.id), { payRemindedAt: when }, { merge: true }); });
  batch.commit().then(() => renderRoster()).catch(() => {});
});
// Toolbar: list every family that needs a payment email, with one link each.
$("#pay-remind").addEventListener("click", () => openTab("payments"));
$("#pay-remind-old") && $("#pay-remind-old").addEventListener("click", () => {
  const seen = new Set(), rows = [];
  for (const a of roster) {
    if (!payReason(a) || seen.has(a.id)) continue;
    [a, ...familyOf(a)].forEach((k) => seen.add(k.id));
    rows.push(a);
  }
  const order = { expired: 0, soon: 1, unpaid: 2 }, label = { expired: "Expired", soon: "Expires soon", unpaid: "Not confirmed" };
  rows.sort((x, y) => order[payReason(x)] - order[payReason(y)] || x.lastName.localeCompare(y.lastName));
  $("#remind-list").innerHTML = rows.length ? rows.map((a) => {
    const kids = [a, ...familyOf(a)].map((k) => `${k.firstName} ${k.lastName}`).join(", ");
    return `<li><div><strong>${esc(kids)}</strong><span class="remind-tag remind-${payReason(a)}">${label[payReason(a)]}</span>${a.payRemindedAt ? `<span class="muted-s"> · emailed ${fmtDate(new Date(a.payRemindedAt))}</span>` : ""}</div>
      ${a.email ? `<a class="btn btn-red btn-sm" href="${esc(payMailUrl(a))}" target="_blank" rel="noopener" data-paymail="${esc(a.id)}">Email ↗</a>` : `<span class="muted-s">No email on file</span>`}</li>`;
  }).join("") : `<li class="muted-s">Nobody needs a payment reminder right now.</li>`;
  $("#remind-dialog").showModal();
});
$("#remind-close").addEventListener("click", () => $("#remind-dialog").close());

// Pull every tournament again and update its public copy (picks up round-by-round scores).
$("#tourn-refresh").addEventListener("click", async (e) => {
  const btn = e.currentTarget, note = $("#tourn-refresh-note");
  btn.disabled = true; btn.textContent = "↻ Refreshing…";
  let ok = 0;
  const t0 = Date.now(), found = [], failed = [], same = [];
  // Archers who already had a result anywhere (to tag someone's first result on the Results page).
  const everywhere = new Set();
  try { (await getDocs(collection(db, "results"))).docs.forEach((x) => { try { (JSON.parse(x.data().data || "{}").sections || []).forEach((s) => (s.rows || []).forEach((r) => everywhere.add(r.name))); } catch { /* */ } }); } catch { /* */ }
  $("#rf-sum").hidden = true;
  for (const [i, t] of tournaments.entries()) {
    const nA = found.reduce((s2, f) => s2 + f.d.added.length, 0), nS = found.reduce((s2, f) => s2 + f.d.scores.length, 0);
    note.innerHTML = `Checking ${i + 1} of ${tournaments.length}: ${esc(t.name)}…<span class="rf-prog"><i style="width:${Math.round((i / tournaments.length) * 100)}%"></i></span>${nA || nS ? `<span class="rf-so">Found so far: <b>${nA} new archer${nA === 1 ? "" : "s"}</b> · <b>${nS} score update${nS === 1 ? "" : "s"}</b></span>` : ""}`;
    if (t.source === "eosweb" || t.source === "lfaa" || t.source === "4h" || t.source === "s3da") { ok++; continue; } // saved copy of an old eyesonscore.com page
    try {
      const { sections } = await pullResults(t);
      applyRoundFix(t, sections);
      const d = await publishResults(t, sections);
      ok++;
      if (d && d.n) found.push({ t: { id: t.id, name: t.name }, d }); else same.push(t.name);
    } catch { failed.push({ id: t.id, name: t.name }); }
  }
  $("#pub-tools").hidden = true;
  await Promise.all(tournaments.map((t) => t._fullP)); refreshFullPills(tournaments.map((t) => t.id));
  if (!roster.length) await loadRoster().catch(() => {});
  const adultKeys = new Set(roster.filter(isAdultRec).map((a) => nameKey(a.firstName, a.lastName)));
  const firsts = new Set();
  found.forEach((f) => f.d.added.forEach((r) => { if (!everywhere.has(r.name)) firsts.add(r.name); }));
  const log = { at: new Date().toISOString(), by: auth.currentUser.email, secs: Math.round((Date.now() - t0) / 1000), checked: tournaments.length, same: same.length,
    failed, firsts: [...firsts], adults: [...new Set(found.flatMap(({ d }) => [...d.added, ...d.scores.map((x) => x.r), ...d.places.map((x) => x.r)].map((r) => r.name)).filter((n) => adultKeys.has(nameKey(n, ""))))],
    found: found.map(({ t, d }) => ({ t, added: d.added.map((r) => ({ name: r.name, cat: r.cat || "", sec: r.sec, place: placeTxt(r), of: r.of || "", total: r.total })),
      scores: d.scores.map(({ r, o }) => ({ name: r.name, sec: r.sec, from: o.total, to: r.total, fromX: o.inner, toX: r.inner, more: (Number(r.arrows) || 0) > (Number(o.arrows) || 0) })),
      places: d.places.map(({ r, o }) => ({ name: r.name, sec: r.sec, from: placeTxt(o), to: placeTxt(r), of: r.of || "" })),
      gone: d.gone.map((r) => ({ name: r.name, sec: r.sec })) })) };
  note.textContent = "Pulls every tournament again, including each round's score for USA Archery shoots.";
  renderRefreshLog(log);
  setDoc(doc(db, "site", "refreshlog"), { json: JSON.stringify(log).slice(0, 900000), updatedAt: serverTimestamp() }).catch(() => {});
  btn.disabled = false; btn.textContent = "↻ Refresh all results";
});
/* Download the saved full fields (every archer, coaches with "all results" only) as one CSV file. */
const DL_BIG = /national|vegas|lancaster|u\.?s\.? open|usat/i, DL_NOT = /state|tsaa|tfaa|hlsr/i;
function dlRender() {
  const idx = fullIdx || {}, w = norm($("#dl-search").value).split(" ").filter(Boolean);
  const list = tournaments.filter((t) => idx[t.id]).sort((a, b) => (b.startDate || "").localeCompare(a.startDate || ""));
  $("#dl-list").innerHTML = list.length ? list.map((t) => { const hide = w.length && !w.every((x) => norm(`${t.name} ${t.startDate || ""}`).includes(x));
    return `<li${hide ? " hidden" : ""}><label><input type="checkbox" value="${esc(t.id)}"${dlPicked.has(t.id) ? " checked" : ""}> <span>${esc(t.name)}</span> <span class="muted-s">${esc((t.startDate || "").slice(0, 4))} · ${Number(idx[t.id].n).toLocaleString()} archers</span></label></li>`; }).join("")
    : `<li class="muted-s">No full fields saved yet. Tap ↻ Update on a tournament to save its whole field.</li>`;
  dlSum();
}
let dlPicked = new Set();
function dlSum() {
  const idx = fullIdx || {}, n = [...dlPicked].reduce((s, id) => s + (idx[id] ? Number(idx[id].n) || 0 : 0), 0);
  $("#dl-sum").textContent = dlPicked.size ? `${dlPicked.size} tournament${dlPicked.size === 1 ? "" : "s"} · about ${n.toLocaleString()} archers` : "Pick at least one tournament.";
  $("#dl-go").disabled = !dlPicked.size;
}
$("#tourn-dl").addEventListener("click", async () => {
  await loadFullIdx();
  if (!dlPicked.size) tournaments.forEach((t) => { if (fullIdx[t.id] && DL_BIG.test(t.name) && !DL_NOT.test(t.name)) dlPicked.add(t.id); });
  $("#dl-search").value = ""; dlRender(); $("#dl-dialog").showModal();
});
$("#dl-close").addEventListener("click", () => $("#dl-dialog").close());
$("#dl-search").addEventListener("input", dlRender);
$("#dl-list").addEventListener("change", (e) => { const c = e.target.closest("input[type=checkbox]"); if (!c) return; c.checked ? dlPicked.add(c.value) : dlPicked.delete(c.value); dlSum(); });
document.querySelector("#dl-dialog .dl-tools").addEventListener("click", (e) => {
  const b = e.target.closest("[data-dlpick]"); if (!b) return;
  const idx = fullIdx || {}, k = b.dataset.dlpick;
  dlPicked = new Set(k === "none" ? [] : tournaments.filter((t) => idx[t.id] && (k === "all" || (DL_BIG.test(t.name) && !DL_NOT.test(t.name)))).map((t) => t.id));
  dlRender();
});
$("#dl-go").addEventListener("click", async () => {
  const btn = $("#dl-go"); btn.disabled = true;
  const q = (v) => { const s = v == null ? "" : String(v); return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : "") + s.replace(/"/g, '""')}"` : s; };
  const lines = [["Tournament", "Year", "Start", "End", "Location", "Round", "Archer", "Category", "Place", "Of", "Score", "Xs / inner", "10s", "Arrows", "Round scores", "Team SPIDERx"].join(",")];
  if (!roster.length) await loadRoster().catch(() => {});
  const ours = new Set(roster.flatMap((a) => [nameKey(a.firstName, a.lastName), ...(a.resAlias || []).map((x) => nameKey(x, ""))]));
  const picked = tournaments.filter((t) => dlPicked.has(t.id)).sort((a, b) => (a.startDate || "").localeCompare(b.startDate || ""));
  let rows = 0, i = 0;
  try {
    for (const t of picked) {
      btn.textContent = `Loading ${++i} of ${picked.length}…`;
      const f = await loadFull(t.id); if (!f) continue;
      for (const s of f.sections || []) for (const o of s.rows || []) {
        const r = fatRow(o), br = !!s.bracket;
        lines.push([t.name, (t.startDate || "").slice(0, 4), t.startDate || "", t.endDate || "", t.location || "", s.name, r.name, r.cat,
          r.finish || (r.rank ? ordinal(r.rank) : ""), r.of || "", r.total || "", br ? "" : r.inner || "", br ? "" : r.tens || "", br || r.arrows <= 1 ? "" : r.arrows,
          Array.isArray(r.rs) ? r.rs.map((x) => x[0]).join(" + ") : "", ours.has(nameKey(r.name, "")) ? "Yes" : ""].map(q).join(","));
        rows++;
      }
    }
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = `SPIDERx full results ${new Date().toLocaleDateString("en-CA")}.csv`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    $("#dl-dialog").close(); flash(`✓ Downloaded ${rows.toLocaleString()} rows from ${picked.length} tournament${picked.length === 1 ? "" : "s"}.`);
  } catch (ex) { flash("Couldn't build the download: " + (ex && ex.message ? ex.message : "try again"), "err"); }
  btn.textContent = "⬇ Download"; btn.disabled = false;
});
// Redraw the "Full field / Our archers only" pill on these tournaments' rows after their full field was saved.
function refreshFullPills(ids) {
  for (const id of ids) {
    const t = tournaments.find((y) => y.id === id), x = document.querySelector(`#tourn-list [data-fullfor="${CSS.escape(id)}"]`);
    if (t && x) x.outerHTML = fullBadge(t);
  }
}
// One tournament only: pull it again and update its public copy (e.g. added before the scores were in).
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-tref]");
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const t = tournaments.find((x) => x.id === b.dataset.tref);
  if (!t) return;
  b.disabled = true; b.textContent = "↻ Updating…";
  try {
    const { sections } = await pullResults(t);
    applyRoundFix(t, sections);
    const d = await publishResults(t, sections);
    await t._fullP; refreshFullPills([t.id]);
    if (d && d.n) {
      const bits = [d.added.length && `${d.added.length} new result${d.added.length === 1 ? "" : "s"}`, d.scores.length && `${d.scores.length} score${d.scores.length === 1 ? "" : "s"} changed`,
        d.places.length && `${d.places.length} place${d.places.length === 1 ? "" : "s"} changed`, d.gone.length && `${d.gone.length} removed`].filter(Boolean).join(", ");
      flash(`✓ ${t.name}: ${bits}. Results page updated.`);
    } else flash(`✓ ${t.name}: already up to date. ${sections.some((x) => (x.rows || []).length) ? "" : "No scores posted yet."}`);
  } catch (ex) { flash(`Couldn't update ${t.name}: ${ex && ex.message ? ex.message : "try again"}`, "err"); }
  b.disabled = false; b.textContent = "↻ Update";
});
/* The summary of the last "Refresh all results" (stays until the next one, for every coach). */
function renderRefreshLog(log) {
  const box = $("#rf-sum"); if (!box || !log) return;
  const all = (k) => log.found.flatMap((f) => f[k].map((x) => ({ ...x, t: f.t })));
  const added = all("added"), scores = all("scores"), places = all("places"), gone = all("gone");
  const when = new Date(log.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const open = (t) => `<button type="button" class="link-btn" data-rf-open="${esc(t.id)}">Open →</button>`;
  const grp = (ic, title, list, row) => list.length ? `<div class="rf-grp"><div class="rf-gh"><span>${ic}</span><b>${title}</b><span class="rf-n">${list.length}</span></div>${list.map(row).join("")}</div>` : "";
  const nT = log.found.length;
  const tag = (n) => (log.adults || []).includes(n) ? `<span class="rf-par">parent archer</span>` : "";
  box.innerHTML = `<div class="rf-head"><h3>${nT ? `✓ Refresh done: ${nT} tournament${nT === 1 ? "" : "s"} had something new` : `✓ Checked ${log.checked} tournaments. Everything was already up to date.`}</h3>
      <span class="muted-s">Last refresh ${esc(when)} · ${esc(log.by || "")} · took ${log.secs}s</span></div>
    ${nT || log.failed.length ? `<div class="rf-tiles"><div class="g"><b>${added.length}</b><span>new archers found</span></div><div class="g"><b>${scores.length}</b><span>scores updated</span></div>
      <div class="y"><b>${places.length}</b><span>places changed</span></div><div><b>${log.same}</b><span>no changes</span></div>${log.failed.length ? `<div class="r"><b>${log.failed.length}</b><span>couldn't be reached</span></div>` : ""}</div>` : ""}
    ${grp("🆕", "New SPIDERx archers found", added, (x) => `<div class="rf-r"><span><b>${esc(x.name)}</b>${tag(x.name)}${(log.firsts || []).includes(x.name) ? `<span class="rf-first">first result</span>` : ""}</span><span>${esc(x.t.name)}</span><span>${esc([x.cat || x.sec, x.place !== "—" ? x.place + (x.of ? " of " + x.of : "") : "", x.total ? String(x.total) : ""].filter(Boolean).join(" · "))}</span>${open(x.t)}</div>`)}
    ${grp("🔁", "Scores updated", scores, (x) => `<div class="rf-r"><span><b>${esc(x.name)}</b>${tag(x.name)}</span><span>${esc(x.t.name)}</span><span>${x.from !== x.to ? `${esc(String(x.from ?? 0))} → <b class="rf-up">${esc(String(x.to))}</b>` : `X's ${esc(String(x.fromX ?? 0))} → <b class="rf-up">${esc(String(x.toX))}</b>`}${x.more ? " · new round posted" : ""}</span>${open(x.t)}</div>`)}
    ${grp("🏅", "Places changed", places, (x) => `<div class="rf-r"><span><b>${esc(x.name)}</b>${tag(x.name)}</span><span>${esc(x.t.name)}</span><span>${esc(x.from)} → <b class="rf-up">${esc(x.to)}</b>${x.of ? " of " + esc(String(x.of)) : ""}</span>${open(x.t)}</div>`)}
    ${grp("➖", "No longer listed", gone, (x) => `<div class="rf-r"><span><b>${esc(x.name)}</b></span><span>${esc(x.t.name)}</span><span class="muted-s">Not on these results anymore (name changed or removed by the host)</span>${open(x.t)}</div>`)}
    ${grp("⚠️", "Couldn't be reached", log.failed, (x) => `<div class="rf-r"><span>—</span><span>${esc(x.name)}</span><span class="muted-s">The results site didn't answer. Try again later.</span>${open(x)}</div>`)}`;
  box.hidden = false;
}
async function loadRefreshLog() {
  try { const snap = await getDoc(doc(db, "site", "refreshlog")); if (snap.exists() && snap.data().json) renderRefreshLog(JSON.parse(snap.data().json)); } catch { /* */ }
}
document.addEventListener("click", (e) => { const b = e.target.closest("[data-rf-open]"); if (b) showResults(b.dataset.rfOpen); });


/* ---------- Themes (Website → Themes): seasons + big-event countdowns, saved to site/themes (public read) ---------- */
const TH_PRESETS = [["newyear", "🎆 New Year"], ["vegas", "🎰 Vegas lights"], ["lancaster", "🏹 Big target + snow"], ["nationals", "🇺🇸 Stars & stripes"], ["state", "⭐ Texas lone star"], ["custom", "🎯 Simple target"]];
const TH_DEFAULT = { seasons: true, events: [
  { id: "newyear-2027", on: true, name: "New Year 2027", preset: "newyear", start: "2027-01-01T00:00", end: "2027-01-01", days: 6, after: 1, clockLabel: "2027 starts in", liveLabel: "Happy New Year 2027!", doneLabel: "Happy New Year from Team SPIDERx",
    ribbon: "Happy New Year from Team SPIDERx!", ticker: ["🎆 Happy New Year from all of us at Team SPIDERx", "🎯 New year, new goals: set yours in My Archers", "📅 First tournaments of 2027 are on the homepage"] },
  { id: "vegas-2027", on: true, name: "The Vegas Shoot", preset: "vegas", start: "2027-03-11T08:00", end: "2027-03-14", days: 14, ribbon: "Vegas week: good luck, SPIDERx!", ticker: [] },
  { id: "nationals-2027", on: true, name: "Target Nationals", preset: "nationals", start: "2027-08-12T08:00", end: "2027-08-15", days: 14, ribbon: "Westfield, Indiana", ticker: [] },
  { id: "lancaster-2027", on: false, name: "Lancaster Classic", preset: "lancaster", start: "2027-01-21T08:00", end: "2027-01-24", days: 14, ribbon: "Check the dates, then turn on", ticker: [] },
  { id: "state-2027", on: false, name: "TSAA State Indoor", preset: "state", start: "2027-03-06T08:00", end: "2027-03-07", days: 14, ribbon: "State week: good luck, archers!", ticker: [] }] };
let themeCfg = null;
async function loadThemes() {
  if (!tournaments.length) try { const snap = await getDocs(query(collection(db, "tournaments"), orderBy("startDate", "desc"))); tournaments = snap.docs.map((d) => ({ id: d.id, ...d.data() })); } catch { /* */ }
  try { const d = await getDoc(doc(db, "site", "themes")); themeCfg = d.exists() && d.data().json ? JSON.parse(d.data().json) : JSON.parse(JSON.stringify(TH_DEFAULT)); }
  catch { themeCfg = JSON.parse(JSON.stringify(TH_DEFAULT)); }
  renderThemes();
}
function thRow(e, i) {
  const opt = (v, t, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(t)}</option>`;
  const tsel = `<option value="">None</option>` + tournaments.slice(0, 80).map((t) => opt(t.id, `${t.name} · ${t.startDate || ""}`, e.tid || "")).join("");
  return `<section class="th-ed-ev${e.on === false ? " is-off" : ""}" data-th="${i}">
    <div class="th-ed-top"><b>${esc(e.name || "New theme")}</b>
      <label style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" data-k="on"${e.on === false ? "" : " checked"}> Turned on</label>
      <a class="link-btn" href="index.html?theme=${encodeURIComponent(e.id)}" target="_blank" rel="noopener">Preview ↗</a>
      <button type="button" class="link-btn danger" data-thdel="${i}">Remove</button></div>
    <label class="th-wide">Name<input data-k="name" value="${esc(e.name || "")}" maxlength="60"></label>
    <label>Look<select data-k="preset">${TH_PRESETS.map(([v, t]) => opt(v, t, e.preset || "custom")).join("")}</select></label>
    <label>Main color <span><input type="color" data-k="color" value="${esc(e.color || "#000000")}" style="width:46px;height:30px;padding:0"> <span class="muted-s">${e.color ? "" : "(look's own)"}</span></span></label>
    <label>Starts (first line)<input type="datetime-local" data-k="start" value="${esc(e.start || "")}"></label>
    <label>Last day<input type="date" data-k="end" value="${esc(e.end || "")}"></label>
    <label>Show it this many days before<input type="number" min="1" max="60" data-k="days" value="${esc(e.days ?? 14)}"></label>
    <label>Keep "final" up this many days after<input type="number" min="0" max="14" data-k="after" value="${esc(e.after ?? 3)}"></label>
    <label class="th-full">Ribbon text<input data-k="ribbon" value="${esc(e.ribbon || "")}" maxlength="120" placeholder="Good luck, SPIDERx!"></label>
    <label class="th-full">Ticker lines while it's on (one per line)<textarea data-k="ticker" rows="3" maxlength="1500" placeholder="⏰ Flight B check-in 1:15 PM&#10;📣 Team dinner 7 PM">${esc((e.ticker || []).join("\n"))}</textarea></label>
    <label class="th-wide">Linked tournament (adds its top-3 SPIDERx finishes to the ticker)<select data-k="tid">${tsel}</select></label>
    <label class="th-wide">"Details" link (optional)<input data-k="link" value="${esc(e.link || "")}" placeholder="https://… or events.html"></label>
    <label class="th-full">Official logo image link (only with the organizer's OK)<input data-k="logo" value="${esc(e.logo || "")}" placeholder="https://…/logo.png"></label>
  </section>`;
}
function renderThemes() {
  $("#th-seasons").checked = themeCfg.seasons !== false;
  $("#th-list").innerHTML = (themeCfg.events || []).map(thRow).join("") || `<p class="muted-s">No event themes yet.</p>`;
}
function readThemes() {
  const evs = [...document.querySelectorAll("#th-list [data-th]")].map((sec) => {
    const e = { ...(themeCfg.events[+sec.dataset.th] || {}) };
    sec.querySelectorAll("[data-k]").forEach((el) => {
      const k = el.dataset.k;
      if (k === "on") e.on = el.checked;
      else if (k === "ticker") e.ticker = el.value.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 12);
      else if (k === "days" || k === "after") e[k] = Math.max(0, Math.min(60, parseInt(el.value, 10) || 0));
      else if (k === "color") { if (el.value && el.value !== "#000000") e.color = el.value; else delete e.color; }
      else { const v = el.value.trim(); if (v) e[k] = v; else delete e[k]; }
    });
    if (!e.id) e.id = (String(e.name || "theme").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "theme") + "-" + Date.now().toString(36);
    return e;
  });
  return { seasons: $("#th-seasons").checked, events: evs };
}
if ($("#panel-themes")) {
  $("#th-add").addEventListener("click", () => {
    themeCfg = readThemes();
    themeCfg.events.push({ id: "", on: false, name: "New theme", preset: "custom", start: "", end: "", days: 14, ribbon: "", ticker: [] });
    renderThemes();
    $("#th-list").lastElementChild.scrollIntoView({ behavior: "smooth", block: "center" });
  });
  $("#th-list").addEventListener("click", (e) => {
    const b = e.target.closest("[data-thdel]"); if (!b) return;
    themeCfg = readThemes(); themeCfg.events.splice(+b.dataset.thdel, 1); renderThemes(); $("#th-msg").textContent = "Not saved yet";
  });
  $("#panel-themes").addEventListener("input", () => { $("#th-msg").textContent = "Not saved yet"; });
  $("#th-save").addEventListener("click", async () => {
    const cfg = readThemes();
    const bad = cfg.events.find((x) => x.on !== false && (!x.start || !x.name));
    if (bad) { flash("Each theme that's turned on needs a name and a start.", "err"); return; }
    $("#th-save").disabled = true;
    try {
      await setDoc(doc(db, "site", "themes"), { json: JSON.stringify(cfg), updatedAt: serverTimestamp(), updatedBy: auth.currentUser.email });
      themeCfg = cfg; renderThemes(); $("#th-msg").textContent = "Saved. Live on the site now.";
      try { localStorage.setItem("spx-themes", JSON.stringify(cfg)); } catch { /* */ }
      if (window.SPX_THEME_APPLY) window.SPX_THEME_APPLY(cfg);
    } catch (err) { flash("Couldn't save: " + err.message, "err"); }
    $("#th-save").disabled = false;
  });
}

/* ---------- Phone numbers & WhatsApp check (My Archers logins tab) ----------
   One row per number: the roster phone and the WhatsApp numbers a family entered in My Archers. Paste the WhatsApp
   group's member list to see who's in it and who isn't. Everything stays in this browser; nothing is saved. */
let phRows = [], phPaste = "", phFilter = "all";
const phNorm = (v) => { const t = String(v || "").trim(), d = t.replace(/\D/g, ""); if (t.startsWith("+")) return d.length >= 8 && d.length <= 15 ? "+" + d : ""; if (d.length === 10) return "+1" + d; if (d.length === 11 && d[0] === "1") return "+" + d; return ""; };
const phFmt = (p) => { const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(p || ""); return m ? `(${m[1]}) ${m[2]}-${m[3]}` : p; };
function phBuild() {
  const by = new Map();
  const add = (num, a, src, who) => {
    const p = phNorm(num); if (!p) return;
    const r = by.get(p) || { phone: p, archers: new Set(), fam: a.familyId || "solo:" + a.id, src: new Set(), who: new Set() };
    r.archers.add(`${a.firstName || ""} ${a.lastName || ""}`.trim()); r.src.add(src); if (who) r.who.add(who);
    by.set(p, r);
  };
  for (const a of roster) {
    if (a.phone) add(a.phone, a, "Roster", a.parent || "");
    for (const c of (Array.isArray(a.whatsapp) ? a.whatsapp : [])) if (c && c.phone) add(c.phone, a, "WhatsApp", [c.rel, c.name].filter(Boolean).join(" · "));
  }
  phRows = [...by.values()].map((r) => ({ ...r, archers: [...r.archers], src: [...r.src], who: [...r.who] }))
    .sort((x, y) => (x.archers[0] || "").split(" ").pop().localeCompare((y.archers[0] || "").split(" ").pop()) || x.archers[0].localeCompare(y.archers[0]));
  const noPhone = new Map();
  for (const a of roster) { const k = a.familyId || "solo:" + a.id; if (!phRows.some((r) => r.fam === k)) { if (!noPhone.has(k)) noPhone.set(k, []); noPhone.get(k).push(`${a.firstName || ""} ${a.lastName || ""}`.trim()); } }
  phRows.noPhone = [...noPhone.values()];
  phRender();
}
function phGroup() {
  // Numbers in what was pasted; WhatsApp shows saved contacts by name, so names are matched too.
  const nums = new Set((phPaste.match(/\+?\d[\d\s().-]{8,}\d/g) || []).map(phNorm).filter(Boolean));
  const words = phPaste.toLowerCase().split(/\n|,|;/).map((x) => x.replace(/[^a-z\s'-]/g, " ").replace(/\s+/g, " ").trim()).filter((x) => x.length > 2);
  return { nums, words };
}
function phIn(r, g) {
  if (g.nums.has(r.phone)) return "number";
  const names = r.who.map((w) => w.split(" · ").pop()).concat(r.who).map((x) => String(x).toLowerCase().trim()).filter((x) => x.length > 2);
  return names.some((n) => g.words.some((w) => w === n || (n.includes(" ") && w.includes(n)) || (w.includes(" ") && n.includes(" ") && n.split(" ").every((p) => w.includes(p))))) ? "name" : "";
}
function phRender() {
  const pasted = phPaste.trim().length > 0, g = phGroup();
  const rows = phRows.map((r) => ({ ...r, inG: pasted ? phIn(r, g) : "" }));
  const known = new Set(phRows.map((r) => r.phone)), extra = pasted ? [...g.nums].filter((p) => !known.has(p)) : [];
  const out = rows.filter((r) => pasted && !r.inG), inn = rows.filter((r) => r.inG);
  const F = { all: rows, out, in: inn };
  const list = F[phFilter] || rows;
  const chip = (k, n, t) => `<button type="button" class="gs-chip${phFilter === k ? " on" : ""}" data-phf="${k}">${t} · ${n}</button>`;
  $("#ph-body").innerHTML = `<p class="muted-s">${phRows.length} numbers for ${new Set(phRows.map((r) => r.fam)).size} families${phRows.noPhone.length ? ` · <b>${phRows.noPhone.length}</b> famil${phRows.noPhone.length === 1 ? "y has" : "ies have"} no number at all` : ""}.</p>
    <details class="ph-paste"${pasted ? "" : " open"}><summary><b>Compare with the WhatsApp group</b></summary>
      <p class="muted-s">In WhatsApp on a computer (web.whatsapp.com or the desktop app): open the group → tap its name → <b>View all</b> members, select the list, copy, and paste it here. People saved in your contacts show by name, so names are matched too. Nothing you paste is saved.</p>
      <textarea id="ph-paste" rows="5" placeholder="Paste the group's member list here">${esc(phPaste)}</textarea>
      <div class="btn-row"><button type="button" class="btn btn-red btn-sm" id="ph-cmp">Compare</button>${pasted ? `<button type="button" class="link-btn" id="ph-clear">Clear</button>` : ""}</div></details>
    ${pasted ? `<p class="ph-sum"><b class="member-ok">${inn.length} in the group</b> · <b class="exp-expired">${out.length} not found in the group</b>${extra.length ? ` · ${extra.length} number${extra.length === 1 ? "" : "s"} in the group that aren't on the roster` : ""}</p>` : ""}
    <div class="lr-chips">${chip("all", rows.length, "All numbers")}${pasted ? chip("out", out.length, "Not in group") + chip("in", inn.length, "In group") : ""}<button type="button" class="link-btn" data-phcsv>⬇ Download CSV</button></div>
    <div class="om-scroll"><table class="ctable lr-table"><thead><tr><th>Number</th><th>Archers</th><th>Who</th><th>From</th>${pasted ? "<th>WhatsApp group</th>" : ""}</tr></thead><tbody>
    ${list.map((r) => `<tr><td><strong>${esc(phFmt(r.phone))}</strong></td><td>${esc(r.archers.join(", "))}</td><td class="muted-s">${esc(r.who.join("; ") || "—")}</td><td class="muted-s">${esc(r.src.join(" + "))}</td>${pasted ? `<td>${r.inG === "number" ? `<span class="member-ok">✓ In group</span>` : r.inG === "name" ? `<span class="member-ok">✓ By name</span>` : `<span class="exp-expired">Not found</span>`}</td>` : ""}</tr>`).join("")}
    </tbody></table></div>
    ${extra.length && phFilter !== "in" ? `<p class="muted-s" style="margin-top:10px"><b>In the group, not on the roster:</b> ${extra.map((p) => esc(phFmt(p))).join(", ")}</p>` : ""}
    ${phRows.noPhone.length && phFilter === "all" ? `<p class="muted-s" style="margin-top:10px"><b>No phone number on file:</b> ${phRows.noPhone.map((l) => esc(l.join(" & "))).join(" · ")}</p>` : ""}`;
}
if ($("#ph-box")) {
  $("#ph-run").addEventListener("click", async () => { const b = $("#ph-run"); b.disabled = true; b.textContent = "Building…"; if (!roster.length) await loadRoster().catch(() => {}); phBuild(); b.disabled = false; b.textContent = "Refresh list"; });
  $("#ph-body").addEventListener("click", (e) => {
    if (e.target.closest("#ph-cmp")) { phPaste = $("#ph-paste").value; phFilter = "out"; phRender(); return; }
    if (e.target.closest("#ph-clear")) { phPaste = ""; phFilter = "all"; phRender(); return; }
    const f = e.target.closest("[data-phf]"); if (f) { phFilter = f.dataset.phf; phRender(); return; }
    if (e.target.closest("[data-phcsv]")) {
      const g = phGroup(), pasted = phPaste.trim().length > 0, q = (v) => `"${String(v).replace(/"/g, '""')}"`;
      const lines = [["Number", "Archers", "Who", "From"].concat(pasted ? ["WhatsApp group"] : []).map(q).join(",")]
        .concat(phRows.map((r) => [phFmt(r.phone), r.archers.join(", "), r.who.join("; "), r.src.join(" + ")].concat(pasted ? [phIn(r, g) ? "In group" : "Not found"] : []).map(q).join(",")));
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" })); a.download = "SPIDERx phone numbers.csv"; a.click();
    }
  });
}
/* ---------- Saves that didn't go through ----------
   When a family's save in My Archers is refused, My Archers writes savefails/{id} (who, what, which archers, the error).
   Coaches see the last 14 days here and in the Inbox, so a problem shows up the same day. Clear removes one. */
let saveFails = [];
const SF_WHERE = { "pa-wa": "WhatsApp numbers", "pa-bday": "Birthday", "pa-practice": "Practice log", "pa-league": "League score", "pa-manual": "Tournament scores",
  "pa-find": "Add a tournament", "pa-upcoming": "Upcoming tournament", "pa-goalform": "Goal", "pa-chalnew": "Challenge", "pa-confirm": "Confirm details",
  "pa-me": "Add myself", "pa-inv": "Give someone access", "pa-reqform": "Request access", "pa-pick": "Pin pick-up" };
async function loadSaveFails() {
  const since = new Date(Date.now() - 14 * 864e5);
  const s = await getDocs(query(collection(db, "savefails"), where("at", ">=", since)));
  saveFails = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => ((b.at && b.at.seconds) || 0) - ((a.at && a.at.seconds) || 0));
  renderSaveFails();
  if (!$("#panel-inbox").hidden) renderInbox();
}
function renderSaveFails() {
  const box = $("#sf-box"); if (!box) return;
  box.hidden = !saveFails.length;
  $("#sf-list").innerHTML = saveFails.map((f) => {
    const names = (f.archers || []).map((id) => roster.find((a) => a.id === id)).filter(Boolean).map(rosterName);
    const when = f.at && f.at.toDate ? f.at.toDate() : null;
    return `<li><div class="acc-who"><strong>${esc(names.join(", ") || f.email)}</strong> <span class="muted-s">${esc(f.email)}</span>
      <div>${esc(SF_WHERE[f.where] || f.where || "A save")} didn't go through <span class="muted-s">· ${when ? esc(fmtDate(when)) + " " + esc(when.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })) : ""}</span></div>
      <div class="muted-s">${esc(f.code || "")}${f.msg ? ` · ${esc(String(f.msg).slice(0, 160))}` : ""}</div></div>
      <div class="row-actions"><button class="link-btn" data-sf-clear="${esc(f.id)}">Clear</button></div></li>`;
  }).join("");
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-sf-clear]"); if (!b) return;
  b.disabled = true;
  try { await deleteDoc(doc(db, "savefails", b.dataset.sfClear)); saveFails = saveFails.filter((x) => x.id !== b.dataset.sfClear); renderSaveFails(); }
  catch { b.disabled = false; flash("Couldn't clear that one."); }
});
/* ---------- Family login report ----------
   One row per family: their archers, the emails that can open My Archers for them (roster email, login email,
   approved logins, people a parent added), when any of those last used My Archers, and whether the membership is
   verified. Sign-in dates come from the alerts service (coaches only); nothing is saved. */
let lrRows = [], lrFilter = "all";
const lrMemb = (a) => a.parentArcher ? "parent" : a.feeWaived || a.memberStatus === "waived" ? "waived" : a.memberStatus === "verified" ? "verified" : a.memberStatus === "paid" ? "paid" : "not";
async function lrBuild() {
  const btn = $("#lr-run"); btn.disabled = true; btn.textContent = "Building…";
  try {
    if (!accOk.length && !accInv.length) await loadAccess().catch(() => {});
    const tok = await auth.currentUser.getIdToken();
    const r = await fetch(ALERTS_URL + "/logins", { method: "POST", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" }, body: "{}" });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) throw new Error(r.status === 403 ? "Only coaches can see this report." : "Couldn't get sign-in dates right now.");
    const users = new Map(j.users.map((u) => [u.email, u]));
    const fams = new Map();
    for (const a of roster) { const k = a.familyId || "solo:" + a.id; if (!fams.has(k)) fams.set(k, []); fams.get(k).push(a); }
    const lc = (v) => String(v || "").trim().toLowerCase();
    lrRows = [...fams.values()].map((list) => {
      const ids = new Set(list.map((a) => a.id)), emails = new Set();
      for (const a of list) [a.email, a.loginEmail].map(lc).filter(Boolean).forEach((e) => emails.add(e));
      for (const g of accOk) if ((g.rosterIds || []).some((id) => ids.has(id)) && g.email) emails.add(lc(g.email));
      for (const g of accInv) if (ids.has(g.rid) && g.email) emails.add(lc(g.email));
      let last = 0, lastEmail = "";
      for (const e of emails) { const u = users.get(e); if (!u) continue; const t = Math.max(Date.parse(u.active) || 0, Date.parse(u.signedIn) || 0); if (t > last) { last = t; lastEmail = e; } }
      const kids = list.filter((a) => !a.parentArcher), notVer = kids.filter((a) => ["not", "paid"].includes(lrMemb(a)));
      const sorted = [...kids, ...list.filter((a) => a.parentArcher)];
      return { names: sorted.map((a) => `${a.firstName || ""} ${a.lastName || ""}`.trim()), last: sorted[0] ? sorted[0].lastName || "" : "",
        emails: [...emails], signedIn: last, by: lastEmail, notVer: notVer.map((a) => `${a.firstName || ""} ${a.lastName || ""}`.trim()),
        memb: kids.length ? (notVer.length ? (notVer.every((a) => lrMemb(a) === "paid") ? "paid" : "not") : kids.every((a) => lrMemb(a) === "waived") ? "waived" : "verified") : "parent" };
    }).sort((x, y) => x.last.localeCompare(y.last) || x.names[0].localeCompare(y.names[0]));
    lrRender();
  } catch (e) { $("#lr-body").innerHTML = `<p class="err-s">${esc(e.message)}</p>`; }
  btn.disabled = false; btn.textContent = "Refresh report";
}
function lrRender() {
  const day = 864e5, now = Date.now(), R = lrRows;
  const never = R.filter((x) => !x.signedIn && x.emails.length), noEmail = R.filter((x) => !x.emails.length), recent = R.filter((x) => x.signedIn && now - x.signedIn < 30 * day);
  const notVer = R.filter((x) => x.memb === "not" || x.memb === "paid");
  const F = { all: R, never: [...never, ...noEmail], stale: R.filter((x) => x.signedIn && now - x.signedIn >= 30 * day), notver: notVer };
  const rows = F[lrFilter] || R;
  const when = (x) => !x.emails.length ? `<span class="exp-expired">No email on file</span>` : !x.signedIn ? `<span class="exp-expired">Never signed in</span>`
    : `${fmtDate(new Date(x.signedIn))} <span class="muted-s">· ${Math.round((now - x.signedIn) / day)}d ago${x.emails.length > 1 ? ` · ${esc(x.by)}` : ""}</span>`;
  const mb = { verified: `<span class="member-ok">✓ Verified</span>`, waived: `<span class="member-ok">✓ Fee waived</span>`, paid: `<span class="muted-s">Paid · not verified</span>`, not: `<span class="exp-expired">Not verified</span>`, parent: `<span class="muted-s">Parent archer</span>` };
  const chip = (k, n, t) => `<button type="button" class="gs-chip${lrFilter === k ? " on" : ""}" data-lrf="${k}">${t} · ${n}</button>`;
  $("#lr-body").innerHTML = `<p class="muted-s">${R.length} families · <b>${recent.length}</b> used My Archers in the last 30 days · <b>${never.length}</b> never signed in · <b>${noEmail.length}</b> with no email on file · <b>${notVer.length}</b> with a membership not verified</p>
    <div class="lr-chips">${chip("all", R.length, "All")}${chip("never", F.never.length, "Never signed in")}${chip("stale", F.stale.length, "Not in 30+ days")}${chip("notver", notVer.length, "Not verified")}
      <button type="button" class="link-btn" data-lrcsv>⬇ Download CSV</button></div>
    <div class="om-scroll"><table class="ctable lr-table"><thead><tr><th>Family</th><th>Login emails</th><th>Last used My Archers</th><th>Membership</th></tr></thead><tbody>
    ${rows.map((x) => `<tr><td><strong>${esc(x.names.join(", "))}</strong></td><td class="muted-s">${x.emails.map(esc).join("<br>") || "—"}</td><td>${when(x)}</td><td>${mb[x.memb]}${x.notVer.length && x.notVer.length < x.names.length ? `<div class="muted-s">${esc(x.notVer.join(", "))}</div>` : ""}</td></tr>`).join("") || `<tr><td colspan="4" class="muted-s">Nobody here.</td></tr>`}
    </tbody></table></div>`;
}
document.addEventListener("click", (e) => {
  if (e.target.closest("#lr-run")) return lrBuild();
  const f = e.target.closest("[data-lrf]"); if (f) { lrFilter = f.dataset.lrf; return lrRender(); }
  if (e.target.closest("[data-lrcsv]")) {
    const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["Family", "Login emails", "Last used My Archers", "Membership", "Not verified"].map(q).join(",")].concat(lrRows.map((x) =>
      [x.names.join(", "), x.emails.join("; "), !x.emails.length ? "No email on file" : x.signedIn ? new Date(x.signedIn).toISOString().slice(0, 10) : "Never signed in", x.memb, x.notVer.join(", ")].map(q).join(",")));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv" }));
    a.download = `My Archers logins ${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
});
/* ---------- My Archers logins: requests from any email, approved by a coach ---------- */
// accessreqs/{uid}: what the person typed (name, email, Parent or Self, archer names). access/{uid}: the archers a coach approved.
let accReqs = [], accOk = [], accEdit = "";
const rosterName = (a) => `${a.firstName || ""} ${a.lastName || ""}`.trim();
const lettersOnly = (v) => String(v || "").toLowerCase().normalize("NFD").replace(/[^a-z]/g, "");
// Roster archers whose last name appears in what they typed (first name too ranks higher).
function accSuggest(text) {
  const t = lettersOnly(text);
  return roster.filter((a) => a.lastName && t.includes(lettersOnly(a.lastName)))
    .sort((x, y) => (t.includes(lettersOnly(y.firstName)) ? 1 : 0) - (t.includes(lettersOnly(x.firstName)) ? 1 : 0) || rosterName(x).localeCompare(rosterName(y)));
}
function accPicker(key, ticked, extra) {
  const ids = [...new Set([...ticked, ...extra.map((a) => a.id)])];
  const list = ids.map((id) => roster.find((a) => a.id === id)).filter(Boolean);
  return `<div class="acc-pick" data-acc-pick="${esc(key)}">
    ${list.length ? list.map((a) => `<label class="acc-chk"><input type="checkbox" value="${esc(a.id)}"${ticked.includes(a.id) ? " checked" : ""}> ${esc(rosterName(a))} <span class="muted-s">${esc(a.division || a.bow || "")}</span></label>`).join("") : `<span class="muted-s">No roster match. Pick the archer below.</span>`}
    <label class="acc-add"><span class="sr-only">Add another archer</span><select data-acc-add="${esc(key)}"><option value="">+ Add another archer…</option>${roster.slice().sort((x, y) => rosterName(x).localeCompare(rosterName(y))).filter((a) => !ids.includes(a.id)).map((a) => `<option value="${esc(a.id)}">${esc(rosterName(a))}</option>`).join("")}</select></label>
  </div>`;
}
const relText = (r) => r === "self" ? "the archer (self)" : "parent / guardian";
let accInv = []; // logins a parent gave (accinv/{email}__{rosterId}); no coach approval needed
async function loadAccess() {
  const [rq, ok] = await Promise.all([
    getDocs(query(collection(db, "accessreqs"), where("status", "==", "pending"))),
    getDocs(collection(db, "access"))
  ]);
  accReqs = rq.docs.map((d) => ({ uid: d.id, ...d.data() }));
  accOk = ok.docs.map((d) => ({ uid: d.id, ...d.data() })).sort((a, b) => String(a.name || a.email).localeCompare(String(b.name || b.email)));
  try { accInv = (await getDocs(collection(db, "accinv"))).docs.map((d) => ({ id: d.id, ...d.data() })); } catch { accInv = []; }
  loadSaveFails().catch(() => {});
  renderAccess();
}
function renderAccess() {
  $("#acc-box").hidden = !accReqs.length;
  $("#acc-badge").textContent = accReqs.length;
  $("#acc-badge").hidden = !accReqs.length;
  $("#acc-list").innerHTML = accReqs.map((r) => {
    const sug = accSuggest(r.archers);
    const tick = sug.filter((a) => lettersOnly(r.archers).includes(lettersOnly(a.firstName))).map((a) => a.id);
    return `<li data-acc-uid="${esc(r.uid)}"><div class="acc-who"><strong>${esc(r.name)}</strong> <span class="muted-s">${esc(r.email)} · ${relText(r.relation)}</span>
      <div>Asking for: <strong>${esc(r.archers)}</strong></div>${r.note ? `<div class="muted-s">“${esc(r.note)}”</div>` : ""}
      ${accPicker(r.uid, tick, sug)}</div>
      <div class="row-actions"><button class="btn btn-red btn-sm" data-acc-ok="${esc(r.uid)}">Approve</button><button class="link-btn danger" data-acc-no="${esc(r.uid)}">Decline</button></div></li>`;
  }).join("");
  $("#acc-approved").hidden = !accOk.length && !accInv.length;
  setTimeout(filterLogins, 0);
  $("#acc-count").textContent = `${accOk.length + accInv.length} login${accOk.length + accInv.length === 1 ? "" : "s"} · people whose email isn't the roster email, or extra family members`;
  $("#acc-ok-list").innerHTML = accOk.map((g) => {
    const names = (g.rosterIds || []).map((id) => roster.find((a) => a.id === id)).filter(Boolean).map(rosterName);
    return `<li data-acc-uid="${esc(g.uid)}"><div class="acc-who"><strong>${esc(g.name || g.email)}</strong> <span class="muted-s">${esc(g.email)} · ${relText(g.relation)}</span>
      <div>Sees: ${names.length ? esc(names.join(", ")) : `<span class="muted-s">no archers</span>`}</div>
      ${accEdit === g.uid ? accPicker(g.uid, g.rosterIds || [], []) : ""}</div>
      <div class="row-actions">${accEdit === g.uid ? `<button class="btn btn-red btn-sm" data-acc-save="${esc(g.uid)}">Save archers</button><button class="link-btn" data-acc-cancel>Cancel</button>`
        : `<button class="link-btn" data-acc-edit="${esc(g.uid)}">Change archers</button><button class="link-btn danger" data-acc-remove="${esc(g.uid)}">Remove access</button>`}</div></li>`;
  }).join("") + accInv.map((g) => {
    const a = roster.find((x) => x.id === g.rid);
    return `<li><div class="acc-who"><strong>${esc(g.email)}</strong> <span class="muted-s">${g.relation === "self" ? "the archer" : g.relation === "parent" ? "parent / guardian" : "family"}</span> <span class="parent-tag">Added by parent</span>
      <div>Sees: ${a ? esc(rosterName(a)) : esc(g.name || g.rid)} <span class="muted-s">· added by ${esc(g.by)}</span></div></div>
      <div class="row-actions"><button class="link-btn danger" data-accinv-rm="${esc(g.id)}">Remove access</button></div></li>`;
  }).join("");
}
// Search the approved logins by name, email or the archers they see.
function filterLogins() {
  const q = String(($("#acc-search") || {}).value || "").toLowerCase().trim();
  document.querySelectorAll("#acc-ok-list > li").forEach((li) => { li.hidden = !!q && !li.textContent.toLowerCase().includes(q); });
}
document.addEventListener("input", (e) => { if (e.target.id === "acc-search") filterLogins(); });
const pickedIds = (key) => [...document.querySelectorAll(`[data-acc-pick="${CSS.escape(key)}"] input[type=checkbox]:checked`)].map((i) => i.value);
document.addEventListener("change", (ev) => {
  const s = ev.target.closest("[data-acc-add]");
  if (!s || !s.value) return;
  const box = s.closest("[data-acc-pick]"), a = roster.find((x) => x.id === s.value);
  if (!a) return;
  const lab = document.createElement("label");
  lab.className = "acc-chk";
  lab.innerHTML = `<input type="checkbox" value="${esc(a.id)}" checked> ${esc(rosterName(a))}`;
  box.insertBefore(lab, s.closest(".acc-add"));
  s.querySelector(`option[value="${CSS.escape(a.id)}"]`)?.remove();
  s.value = "";
});
document.addEventListener("click", async (ev) => {
  const ok = ev.target.closest("[data-acc-ok]"), no = ev.target.closest("[data-acc-no]"), ed = ev.target.closest("[data-acc-edit]"),
    sv = ev.target.closest("[data-acc-save]"), rm = ev.target.closest("[data-acc-remove]"), cn = ev.target.closest("[data-acc-cancel]");
  if (!ok && !no && !ed && !sv && !rm && !cn) return;
  const me = auth.currentUser.email;
  try {
    if (ok) {
      const r = accReqs.find((x) => x.uid === ok.dataset.accOk), ids = pickedIds(r.uid);
      if (!ids.length) return flash("Tick the archer(s) this login should see first.", "err");
      await setDoc(doc(db, "access", r.uid), { email: r.email, name: r.name, relation: r.relation === "self" ? "self" : "parent", rosterIds: ids, approvedAt: serverTimestamp(), approvedBy: me });
      await setDoc(doc(db, "accessreqs", r.uid), { status: "approved", doneAt: serverTimestamp(), doneBy: me }, { merge: true });
      flash(`Approved ${r.name}. They can sign in on My Archers with ${r.email} and their password.`);
    } else if (no) {
      const r = accReqs.find((x) => x.uid === no.dataset.accNo);
      if (!confirm(`Decline the My Archers login for ${r.name} (${r.email})?`)) return;
      await setDoc(doc(db, "accessreqs", r.uid), { status: "declined", doneAt: serverTimestamp(), doneBy: me }, { merge: true });
      flash(`Declined ${r.name}.`);
    } else if (ed) { accEdit = ed.dataset.accEdit; renderAccess(); return; }
    else if (cn) { accEdit = ""; renderAccess(); return; }
    else if (sv) {
      const ids = pickedIds(sv.dataset.accSave);
      if (!ids.length) return flash("Tick at least one archer, or use Remove access.", "err");
      await setDoc(doc(db, "access", sv.dataset.accSave), { rosterIds: ids, approvedAt: serverTimestamp(), approvedBy: me }, { merge: true });
      accEdit = "";
      flash("Saved.");
    } else if (rm) {
      const g = accOk.find((x) => x.uid === rm.dataset.accRemove);
      if (!confirm(`Remove My Archers access for ${g.name || g.email}? They can send a new request later.`)) return;
      await deleteDoc(doc(db, "access", g.uid));
      await deleteDoc(doc(db, "accessreqs", g.uid)).catch(() => {});
      flash(`Removed access for ${g.name || g.email}.`);
    }
  } catch (err) { flash("Couldn't save: " + err.message, "err"); }
  loadAccess().catch(() => {});
});

/* ---------- "Waiting for you" bar at the top of the dashboard (every tab) ---------- */
// Reads the counts already on the tab badges, so it stays in step with each list.
const ALERTS = [
  ["acc-badge", "My Archers login request", "My Archers login requests", "logins", "#acc-box"],
  ["accm-badge", "card accomplishment to check", "card accomplishments to check", "roster", "#accm-box"],
  ["signup-badge", "sign-up", "sign-ups", "signups", ""],
  ["pin-badge", "pin report", "pin reports", "pins", ""],
  ["photo-badge", "photo", "photos", "photos", ""],
  ["famt-badge", "tournament from families", "tournaments from families", "tournaments", "#famt-box"],
  ["evreq-badge", "event from parents", "events from parents", "events", "#evreq-box"],
  ["creq-badge", "coach request", "coach requests", "coaches", "#creq-box"],
  ["gear-badge", "Gear Swap item needing you", "Gear Swap items needing you", "gear", ""]
];
function updateCoachAlert() {
  const items = ALERTS.map(([id, one, many, tab, box]) => {
    const b = document.getElementById(id), n = b && !b.hidden ? parseInt(b.textContent, 10) || 0 : 0;
    return n ? `<button type="button" class="coach-alert-item" data-alert-tab="${tab}" data-alert-box="${box}"><strong>${n}</strong> ${n === 1 ? one : many}</button>` : "";
  }).filter(Boolean);
  const bar = $("#coach-alert");
  bar.hidden = true; // the Inbox section replaces this strip
  if (!$("#panel-inbox").hidden) renderInbox();
  groupState();
  bar.innerHTML = items.length ? `<span class="coach-alert-lab">Waiting for you</span>${items.join("")}` : "";
}
const alertObs = new MutationObserver(() => updateCoachAlert());
ALERTS.forEach(([id]) => { const b = document.getElementById(id); if (b) alertObs.observe(b, { attributes: true, attributeFilter: ["hidden"], childList: true, characterData: true, subtree: true }); });
$("#coach-alert").addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-alert-tab]");
  if (!b) return;
  openTab(b.dataset.alertTab);
  const box = b.dataset.alertBox;
  setTimeout(() => { (box && document.querySelector(box) && !document.querySelector(box).hidden ? document.querySelector(box) : document.getElementById("panel-" + b.dataset.alertTab))?.scrollIntoView({ behavior: "smooth", block: "start" }); }, 700);
});

/* ---------- My Archers team leaderboard (lb/board) ---------- */
// Coaches turn it on; the board lists each archer's first name + last initial, bow, USA Archery age class and men/women.
// Tournament scores come from the public results; practice averages (if switched on) are worked out here from family entries.
let lbSettings = { on: false, practice: false }, lbPublished = false;
// Fixed Pins and Bowhunter are one bow class ("Bowhunter").
const lbBow = (d) => { const s = String(d || "").toLowerCase(); return /bare|\bbbr\b/.test(s) ? "Barebow" : /fixed|pins|hunter|bhfs|\bmbh\b|\bbh\b/.test(s) ? "Bowhunter" : /recurve|olympic/.test(s) ? "Recurve" : /compound|freestyle|\bfs\b|\bopen\b/.test(s) ? "Compound" : ""; };
const lbGender = (g) => { const s = String(g || "").trim().toLowerCase(); return /^(f|w|girl|wom)/.test(s) ? "W" : /^(m|b|boy|man)/.test(s) ? "M" : ""; };
const lbBirth = (a) => { const y = +String(a.birthDate || "").slice(0, 4) || +a.birthYear || +((String(a.notes || "").match(/\bborn\s+(\d{4})\b/i) || [])[1]); return y > 1900 && y < 2100 ? y : null; };
const lbClass = (a) => {
  const by = lbBirth(a);
  if (by) { const age = new Date().getFullYear() - by; return age <= 12 ? "U13" : age <= 14 ? "U15" : age <= 17 ? "U18" : age <= 20 ? "U21" : age >= 70 ? "70+" : age >= 60 ? "60+" : age >= 50 ? "50+" : "Senior"; }
  const c = String(a.ageClass || "").trim().toUpperCase();
  return /^(U13|U15|U18|U21)$/.test(c) ? c : c === "SENIOR" ? "Senior" : "";
};
const lbSeason = (d) => { const x = d ? new Date(d + "T12:00:00") : null; if (!x || isNaN(x)) return ""; const y = x.getMonth() >= 7 ? x.getFullYear() : x.getFullYear() - 1; return `${y}–${String(y + 1).slice(2)}`; };
async function publishLeaderboard() {
  const archers = roster.filter((a) => a.firstName && lbBow(a.division)).map((a) => ({
    id: a.id, n: `${String(a.firstName).trim()} ${a.lastName ? String(a.lastName).trim()[0].toUpperCase() + "." : ""}`.trim(),
    key: nameKey(a.firstName, a.lastName), bow: lbBow(a.division), cls: lbClass(a), g: lbGender(a.gender),
    ad: isAdultRec(a) || ["Senior", "50+", "60+", "70+"].includes(lbClass(a))
  }));
  // Adults' tournament scores are private (presults); copy them onto the board so signed-in families can rank adults.
  const adultResults = []; // adults' scores are on the public results now
  for (const a of []) {
    try { const sn = await getDoc(doc(db, "presults", a.id)); if (sn.exists()) adultResults.push(...(JSON.parse(sn.data().data || "{}").entries || [])); } catch { /* none */ }
  }
  if (lbSettings.practice) {
    const season = lbSeason(new Date().toISOString().slice(0, 10));
    const snap = await getDocs(query(collection(db, "archerlog"), where("type", "==", "practice")));
    const agg = {};
    snap.forEach((d) => {
      const l = d.data();
      if (!l.face || lbSeason(l.date) !== season || !(l.outOf > 0)) return;
      ((agg[l.rosterId] = agg[l.rosterId] || {})[l.face] = agg[l.rosterId][l.face] || []).push(l.score);
    });
    for (const x of archers) {
      const faces = agg[x.id];
      if (!faces) continue;
      x.pr = {};
      for (const [face, list] of Object.entries(faces)) x.pr[face] = { best: Math.max(...list), avg: Math.round((list.reduce((t, n) => t + n, 0) / list.length) * 10) / 10, n: list.length };
    }
  }
  await setDoc(doc(db, "lb", "board"), { on: lbSettings.on, practice: lbSettings.practice, data: JSON.stringify({ archers, adultResults: lbSettings.on ? adultResults : [], updated: new Date().toISOString() }), updatedAt: serverTimestamp() });
}
async function loadLeaderboard() {
  try { const s = await getDoc(doc(db, "lb", "board")); if (s.exists()) lbSettings = { on: !!s.data().on, practice: !!s.data().practice }; } catch { /* */ }
  let hidden = 0;
  try { (await getDocs(collection(db, "lbopt"))).forEach((d) => { if (d.data().hide) hidden++; }); } catch { /* */ }
  $("#lb-on").checked = lbSettings.on;
  $("#lb-practice").checked = lbSettings.practice;
  $("#lb-practice").disabled = !lbSettings.on;
  $("#lb-state").textContent = lbSettings.on ? "· On" : "· Off";
  const noAge = roster.filter((a) => !lbClass(a)).length;
  $("#lb-note").textContent = `${hidden} famil${hidden === 1 ? "y has" : "ies have"} turned off challenges for their archer.`;
  // Keep the board fresh: republish once per visit while it's on.
  if (lbSettings.on && !lbPublished && roster.length) { lbPublished = true; publishLeaderboard().catch(() => {}); }
}
document.addEventListener("change", async (ev) => {
  if (ev.target.id !== "lb-on" && ev.target.id !== "lb-practice") return;
  lbSettings[ev.target.id === "lb-on" ? "on" : "practice"] = ev.target.checked;
  if (!lbSettings.on) lbSettings.practice = false;
  try { await publishLeaderboard(); flash(lbSettings.on ? "Archer challenges are on." : "Archer challenges are off."); }
  catch (err) { flash("Couldn't save: " + err.message, "err"); }
  lbPublished = true;
  loadLeaderboard().catch(() => {});
});

/* ---------- WhatsApp numbers on the roster ---------- */
const WA_RELS = ["Mom", "Dad", "Archer", "Guardian", "Grandparent", "Other"];
/* Coaches & staff who aren't on the roster (no archer of their own) but are in the team WhatsApp.
   Kept in the coach-only private/teamcontacts document. Their numbers go into the contacts download and count as
   "in our system" for the WhatsApp check. */
let teamContacts = [], coachPhones = [];
const fmtPhone = (p) => String(p || "").replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");
async function loadTeamContacts() {
  try { const d = await getDoc(doc(db, "private", "teamcontacts")); teamContacts = (d.exists() && Array.isArray(d.data().list)) ? d.data().list : []; }
  catch { teamContacts = []; }
  try { coachPhones = (await getDocs(collection(db, "coaches"))).docs.map((d) => d.data()).filter((c) => c.phone).map((c) => ({ name: c.name || "", phone: c.phone, role: "Coach" })); }
  catch { coachPhones = []; }
  renderTeamContacts(); cdlCount();
}
function renderTeamContacts() {
  const ul = $("#tc-list"); if (!ul) return;
  ul.innerHTML = teamContacts.length ? teamContacts.map((c, i) => `<li><span><b>${esc(c.name)}</b> <span class="muted-s">${esc(c.role || "Coach")} · ${esc(fmtPhone(c.phone))}</span></span><button type="button" class="link-btn danger" data-tcdel="${i}">Remove</button></li>`).join("")
    : `<li class="muted-s">Nobody added yet.</li>`;
}
async function saveTeamContacts(list, msg) {
  try {
    await setDoc(doc(db, "private", "teamcontacts"), { list, updatedBy: auth.currentUser.email, updatedAt: serverTimestamp() });
    teamContacts = list; renderTeamContacts(); cdlCount(); flash(msg);
  } catch (err) { flash("Couldn't save: " + err.message, "err"); }
}
document.addEventListener("submit", (ev) => {
  if (ev.target.id !== "tc-form") return;
  ev.preventDefault();
  const f = ev.target, name = f.elements.tcName.value.trim(), role = f.elements.tcRole.value, phone = waNorm(f.elements.tcPhone.value);
  if (!name) return flash("Add their name.", "err");
  if (!phone) return flash("That phone number doesn't look right. Use 10 digits, like (281) 555-0123.", "err");
  if (teamContacts.some((c) => c.phone === phone)) return flash("That number is already on the list.", "err");
  saveTeamContacts([...teamContacts, { name, role, phone }].sort((a, b) => a.name.localeCompare(b.name)), `${name} added.`);
  f.reset();
});
function waNorm(v) {
  const t = String(v || "").trim(), d = t.replace(/\D/g, "");
  if (t.startsWith("+")) return d.length >= 8 && d.length <= 15 ? "+" + d : "";
  if (d.length === 10) return "+1" + d;
  if (d.length === 11 && d[0] === "1") return "+" + d;
  return "";
}
const waFmt = (p) => { const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(p || ""); return m ? `(${m[1]}) ${m[2]}-${m[3]}` : p; };
const waToText = (list) => (Array.isArray(list) ? list : []).filter((c) => c && c.phone).map((c) => [c.rel || "Other", c.name || "", waFmt(c.phone)].join(", ")).join("\n");
// One per line: "Who, Name, Number" (name optional). "Who" is Mom / Dad / Archer / Guardian / Grandparent / Other.
function waFromText(text) {
  const list = [];
  for (const line of String(text || "").split(/\n/).map((l) => l.trim()).filter(Boolean)) {
    const parts = line.split(",").map((x) => x.trim());
    const phone = waNorm(parts[parts.length - 1]);
    if (!phone) return { bad: line, list };
    const relRaw = parts.length > 1 ? parts[0] : "Other";
    const rel = WA_RELS.find((r) => r.toLowerCase() === relRaw.toLowerCase()) || "Other";
    const name = (parts.length > 2 ? parts.slice(1, -1).join(", ") : rel === "Other" && parts.length > 1 ? relRaw : "").slice(0, 40);
    if (!list.some((c) => c.phone === phone) && list.length < 8) list.push({ rel, name, phone });
  }
  return { list };
}
/* ---------- Download contacts ----------
   Every coach: WhatsApp phone numbers as a phone contacts file (.vcf), a .csv, or copied.
   Every coach: every family email as a .csv, or copied in one line for BCC. */
const cdlLapsed = (a) => isMember(a) && expiryState(expiryOf(a)) === "expired";
const cdlRoster = () => roster.filter((a) => a.firstName && ($("#cdl-lapsed").checked || !cdlLapsed(a)));
const cdlShort = (a) => `${a.firstName}${a.lastName ? " " + a.lastName[0] + "." : ""}`;
const cdlJoin = (names) => names.length <= 1 ? names.join("") : names.slice(0, -1).join(", ") + " & " + names[names.length - 1];
function cdlPhones() {
  const byPhone = new Map();
  const add = (phone, name, rel, a) => {
    if (!phone) return;
    const e = byPhone.get(phone) || { phone, name: "", rels: new Set(), archers: [] };
    if (!e.name && name) e.name = name;
    if (rel) e.rels.add(rel);
    if (!e.archers.includes(cdlShort(a))) e.archers.push(cdlShort(a));
    byPhone.set(phone, e);
  };
  for (const a of cdlRoster()) {
    const wa = (Array.isArray(a.whatsapp) ? a.whatsapp : []).filter((c) => c && c.phone);
    if (wa.length) wa.forEach((c) => add(c.phone, c.rel === "Archer" ? `${a.firstName} ${a.lastName || ""}`.trim() : c.name || "", c.rel || "", a));
    else String(a.phone || "").split(/[,;/]|\bor\b/i).map(waNorm).filter(Boolean).slice(0, 2).forEach((ph) => add(ph, isAdultRec(a) ? `${a.firstName} ${a.lastName || ""}`.trim() : a.parent || "", isAdultRec(a) ? "Archer" : "Parent", a));
  }
  for (const c of [...coachPhones, ...teamContacts]) if (!byPhone.has(c.phone)) byPhone.set(c.phone, { phone: c.phone, name: c.name, rels: new Set([c.role || "Coach"]), archers: [], staff: true });
  return [...byPhone.values()].map((e) => {
    if (e.staff) return { ...e, display: `${e.name} – ${[...e.rels][0]} (SPIDERx)`, rel: [...e.rels][0] };
    const rels = [...e.rels].filter((r) => r !== "Other");
    const label = e.name || (rels[0] === "Archer" ? "" : `${cdlJoin(e.archers)}'s ${(rels[0] || "family").toLowerCase()}`) || cdlJoin(e.archers);
    const display = rels.length === 1 && rels[0] === "Archer" ? `${label} (SPIDERx)` : `${label} – ${cdlJoin(e.archers)} (SPIDERx)`;
    return { ...e, display, rel: rels.join(" / ") };
  }).sort((x, y) => x.display.localeCompare(y.display));
}
function cdlEmails() {
  const byEmail = new Map();
  for (const a of cdlRoster()) for (const em of String(a.email || "").toLowerCase().split(/[\s,;/]+/)) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) continue;
    const e = byEmail.get(em) || { email: em, parent: isAdultRec(a) ? "" : a.parent || "", archers: [] };
    if (!e.parent && !isAdultRec(a) && a.parent) e.parent = a.parent;
    e.archers.push(`${a.firstName} ${a.lastName || ""}`.trim());
    byEmail.set(em, e);
  }
  return [...byEmail.values()].sort((x, y) => x.email.localeCompare(y.email));
}
const csvCell = (v) => { const t = String(v ?? ""); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const vcEsc = (v) => String(v || "").replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1");
function cdlSave(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a"); link.href = url; link.download = name;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function cdlCount() {
  const list = cdlRoster(), ph = cdlPhones(), noPh = list.filter((a) => !(Array.isArray(a.whatsapp) && a.whatsapp.some((c) => c && c.phone)) && !waNorm(String(a.phone || "").split(/[,;/]|\bor\b/i)[0])).length;
  $("#cdl-count").textContent = `${list.length} archers · ${ph.length} phone numbers · ${cdlEmails().length} emails` + (noPh ? `. ${noPh} archer${noPh === 1 ? " has" : "s have"} no phone number on file.` : ".");
}
const stamp = () => ymd(new Date());
document.addEventListener("click", async (ev) => {
  if (ev.target.closest("#contacts-dl")) { cdlCount(); $("#contacts-dialog").showModal(); loadTeamContacts(); return; }
  const tcx = ev.target.closest("[data-tcdel]");
  if (tcx) {
    const c = teamContacts[+tcx.dataset.tcdel]; if (!c || !confirm(`Take ${c.name} off the coaches & staff list?`)) return;
    saveTeamContacts(teamContacts.filter((_, i) => i !== +tcx.dataset.tcdel), `${c.name} taken off.`); return;
  }
  if (ev.target.closest("#cdl-close")) { $("#contacts-dialog").close(); return; }
  const btn = ev.target.closest("[data-cdl]"); if (!btn) return;
  const kind = btn.dataset.cdl;
  if (kind === "vcf" || kind === "phonecsv" || kind === "copy") {
    const ph = cdlPhones();
    if (!ph.length) return flash("No phone numbers on file.", "err");
    if (kind === "vcf") {
      const cards = ph.map((e) => ["BEGIN:VCARD", "VERSION:3.0", `FN:${vcEsc(e.display)}`, `N:${vcEsc(e.display)};;;;`, `TEL;TYPE=CELL:${e.phone}`,
        "ORG:Team SPIDERx", "CATEGORIES:Team SPIDERx", `NOTE:${vcEsc((e.rel ? e.rel + " · " : "") + e.archers.join(", "))}`, "END:VCARD"].join("\r\n"));
      cdlSave(`Team SPIDERx WhatsApp contacts ${stamp()}.vcf`, cards.join("\r\n") + "\r\n", "text/vcard");
    } else if (kind === "phonecsv") {
      const rows = [["Name", "Phone", "WhatsApp link", "Who", "Archers"], ...ph.map((e) => [e.display, e.phone, "https://wa.me/" + e.phone.replace(/\D/g, ""), e.rel, e.archers.join(", ")])];
      cdlSave(`Team SPIDERx WhatsApp numbers ${stamp()}.csv`, "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n"), "text/csv");
    } else {
      try { await navigator.clipboard.writeText(ph.map((e) => `${e.phone}\t${e.display}`).join("\n")); }
      catch { return flash("Couldn't copy. Use the spreadsheet instead.", "err"); }
    }
    return flash(`${kind === "copy" ? "Copied" : "Downloaded"} ${ph.length} phone number${ph.length === 1 ? "" : "s"}.`);
  }
  const em = cdlEmails();
  if (!em.length) return flash("No emails on file.", "err");
  if (kind === "emailcsv") {
    const rows = [["Email", "Parent", "Archers"], ...em.map((e) => [e.email, e.parent, e.archers.join(", ")])];
    cdlSave(`Team SPIDERx emails ${stamp()}.csv`, "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n"), "text/csv");
  } else {
    try { await navigator.clipboard.writeText(em.map((e) => e.email).join(", ")); }
    catch { return flash("Couldn't copy. Use the spreadsheet instead.", "err"); }
  }
  flash(`${kind === "emailcsv" ? "Downloaded" : "Copied"} ${em.length} email${em.length === 1 ? "" : "s"}.`);
});
document.addEventListener("change", (ev) => { if (ev.target.id === "cdl-lapsed") cdlCount(); });

/* ---------- Card accomplishments ----------
   Up to 3 short lines under the name on an archer's player card. Coaches type them in the archer dialog (live right away).
   Parents send them from My Archers (accreqs/{rosterId}); a coach approves, edits first, or declines. Records hide them. */
let accmReqs = [];
async function loadAccReqs() {
  const snap = await getDocs(collection(db, "accreqs"));
  accmReqs = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((r) => r.status === "new");
  const badge = $("#accm-badge");
  if (badge) { badge.textContent = accmReqs.length; badge.hidden = !accmReqs.length; }
  const box = $("#accm-box");
  if (!box) return;
  box.hidden = !accmReqs.length;
  $("#accm-list").innerHTML = accmReqs.map((r) => {
    const a = roster.find((x) => x.id === r.id);
    const lines = Array.isArray(r.lines) ? r.lines : [];
    const has = a && Array.isArray(a.records) && a.records.length;
    return `<li class="evreq-item"><div><strong>${a ? esc(`${a.firstName} ${a.lastName}`) : esc(r.id)}</strong>
      <div class="muted-s">Sent by ${esc(r.email || "a parent")}${has ? " · this archer has records, so the card shows those instead" : ""}</div>
      ${lines.length ? `<ul class="acc-req-lines">${lines.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : `<div class="muted-s">${tiChangeText(r) ? "No typed lines." : "Asked to remove all accomplishments."}</div>`}
      ${tiChangeText(r)}</div>
      <div class="row-actions"><button class="btn btn-red btn-sm" type="button" data-accm-ok="${esc(r.id)}">Approve</button>
      <button class="btn btn-outline btn-sm" type="button" data-accm-edit="${esc(r.id)}">Edit first</button>
      <button class="link-btn danger" type="button" data-accm-no="${esc(r.id)}">Decline</button></div></li>`;
  }).join("");
}
// Changes the family asked for to the automatic titles (hide / reword).
function tiChangeText(r) {
  const hide = Array.isArray(r.hide) ? r.hide : [], edit = r.edit && typeof r.edit === "object" ? r.edit : {};
  const nice = (id) => String(id).startsWith("best|") ? esc(`best ${String(id).slice(5).toUpperCase()} score line`) : esc(String(id).split("|").slice(1).join(" ") + " (" + String(id).split("|")[0] + ")");
  const parts = [...hide.map((id) => `<li>Remove automatic title: ${nice(id)}</li>`), ...Object.entries(edit).map(([id, t]) => `<li>Reword ${nice(id)} to “${esc(t)}”</li>`)];
  return parts.length ? `<ul class="acc-req-lines acc-req-ti">${parts.join("")}</ul>` : "";
}
function accReqBox(a) {
  const el = $("#a-accreq"); if (!el) return;
  const r = a && accmReqs.find((x) => x.id === a.id);
  el.hidden = !r;
  el.innerHTML = r ? `<strong>Parent sent new lines</strong><ul>${(r.lines || []).map((t) => `<li>${esc(t)}</li>`).join("") || "<li>Remove all</li>"}</ul>${tiChangeText(r)}
    <button type="button" class="btn btn-outline btn-sm" data-accm-fill="${esc(r.id)}">Put these in the boxes</button>
    <span class="muted-s">Saving the archer approves what's in the boxes.</span>` : "";
}
// The family's title changes, ready to save on the roster (only when the request has them).
function tiFields(r) {
  if (!r || (!Array.isArray(r.hide) && !r.edit)) return {};
  const edit = {};
  for (const [k, v] of Object.entries(r.edit || {})) if (typeof v === "string" && v.trim()) edit[k] = v.trim().slice(0, 44);
  return { tiHide: (r.hide || []).filter((x) => typeof x === "string").slice(0, 12), tiEdit: edit };
}
async function accApprove(id, lines, r) {
  const accomp = (lines || []).map((t) => String(t).trim().slice(0, 40)).filter(Boolean).slice(0, 3);
  const batch = writeBatch(db);
  const ti = tiFields(r);
  batch.set(doc(db, "roster", id), { accomp, ...ti, updatedAt: serverTimestamp() }, { merge: true });
  batch.set(doc(db, "accreqs", id), { status: "ok", doneBy: auth.currentUser.email, doneAt: serverTimestamp() }, { merge: true });
  await batch.commit();
  const a = roster.find((x) => x.id === id); if (a) Object.assign(a, { accomp }, ti);
  await publishTeam();
}
document.addEventListener("click", async (ev) => {
  const ok = ev.target.closest("[data-accm-ok]"), no = ev.target.closest("[data-accm-no]"), ed = ev.target.closest("[data-accm-edit]"), fill = ev.target.closest("[data-accm-fill]");
  if (!ok && !no && !ed && !fill) return;
  const id = (ok || no || ed || fill).dataset.accmOk || (ok || no || ed || fill).dataset.accmNo || (ok || no || ed || fill).dataset.accmEdit || (ok || no || ed || fill).dataset.accmFill;
  const r = accmReqs.find((x) => x.id === id);
  if (!r) return;
  if (fill) { const f = $("#archer-form"); [0, 1, 2].forEach((i) => { f.elements["acc" + i].value = (r.lines || [])[i] || ""; }); return; }
  if (ed) {
    const a = roster.find((x) => x.id === id);
    if (!a) return flash("That archer isn't on the roster.", "err");
    openArcher(a);
    const f = $("#archer-form"); [0, 1, 2].forEach((i) => { f.elements["acc" + i].value = (r.lines || [])[i] || ""; });
    f.elements.acc0.scrollIntoView({ block: "center" });
    return;
  }
  try {
    if (ok) { await accApprove(id, r.lines, r); flash("Approved. It's on the player card."); }
    else { await setDoc(doc(db, "accreqs", id), { status: "declined", doneBy: auth.currentUser.email, doneAt: serverTimestamp() }, { merge: true }); flash("Declined. The family will see it wasn't approved."); }
  } catch (err) { return flash("Couldn't save: " + err.message, "err"); }
  loadAccReqs().catch(() => {});
  renderRoster();
});

/* ---------- Coaches Corner (public page corner.html, data in site/corner) ----------
   Any coach can edit locations and coach profiles. Profiles show only when switched to Showing. */
const CC_BOWS = ["Compound", "Recurve", "Barebow", "Bowhunter"];
let cc = null, ccEdit = null, ccPhoto = null;
// Photo framing on the public card: zoom (1–3) and focus point (0–100 % across and down).
const ccFitStyle = (fit) => { const f = fit || {}, z = +f.z || 1, x = f.x != null ? +f.x : 50, y = f.y != null ? +f.y : 50; return `object-position:${x}% ${y}%;transform:scale(${z});transform-origin:${x}% ${y}%`; };
const ccFitOf = (f) => ({ z: Math.min(3, Math.max(1, +f.elements.fz.value || 1)), x: Math.min(100, Math.max(0, +f.elements.fx.value)), y: Math.min(100, Math.max(0, +f.elements.fy.value)) });
document.addEventListener("input", (e) => {
  if (!e.target.matches || !e.target.matches("#cc-edit [data-ccfit]")) return;
  const f = e.target.form, img = f.querySelector("[data-ccprev] img");
  if (img) img.style.cssText = ccFitStyle(ccFitOf(f));
});
document.addEventListener("click", (e) => {
  const b = e.target.closest("#cc-edit [data-ccfitreset]"); if (!b) return;
  const f = b.form; f.elements.fz.value = 1; f.elements.fx.value = 50; f.elements.fy.value = 50;
  const img = f.querySelector("[data-ccprev] img"); if (img) img.style.cssText = ccFitStyle(null);
});
const ccId = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "x";
async function loadCorner() {
  const box = $("#cc-edit");
  try {
    const s = await getDoc(doc(db, "site", "corner"));
    cc = s.exists() ? JSON.parse(s.data().data || "{}") : null;
  } catch { cc = null; }
  if (!cc || !Array.isArray(cc.locations)) cc = { locations: ["Texas Archery", "Griffin Archery", "Bayou Bowmen Archery"].map((n) => ({ id: ccId(n), name: n, city: "", map: "", times: "" })), coaches: [], fresh: true };
  if (!Array.isArray(cc.coaches)) cc.coaches = [];
  ccEdit = null; renderCorner();
  if (!box) return;
}
async function saveCorner(msg) {
  const out = { v: 1, locations: cc.locations, coaches: cc.coaches, updatedBy: auth.currentUser.email, updatedByName: "", updated: new Date().toISOString() };
  try { const me = await getDoc(doc(db, "coaches", auth.currentUser.email)); if (me.exists() && me.data().name) out.updatedByName = String(me.data().name).slice(0, 60); } catch { /* admin may not have a coaches doc */ }
  await setDoc(doc(db, "site", "corner"), { data: JSON.stringify(out), updatedAt: serverTimestamp() });
  cc = { ...out }; ccEdit = null; ccPhoto = null;
  renderCorner(); flash(msg || "Saved. It's on the Coaches Corner page.");
}
function renderCorner() {
  const box = $("#cc-edit"); if (!box || !cc) return;
  $("#cc-last").textContent = cc.updated ? `Last change: ${cc.updatedByName || cc.updatedBy || "a coach"} · ${new Date(cc.updated).toLocaleDateString("en-US", { month: "short", day: "numeric" })}.` : (cc.fresh ? "Nothing is on the page yet. Fill in the locations and save." : "");
  const locName = (id) => (cc.locations.find((l) => l.id === id) || {}).name || "No location";
  const field = (name, label, val, attrs = "") => `<label class="field"><span>${label}</span><input name="${name}" value="${esc(val || "")}" ${attrs}></label>`;
  const locForm = (l) => `<form class="cc-form" data-ccform="loc" novalidate>
    <strong>${l.id ? `Editing: ${esc(l.name)}` : "New location"}</strong>
    ${field("name", "Name", l.name, 'maxlength="60" required')}
    <div class="cc-2">${field("city", "City", l.city, 'maxlength="60" placeholder="e.g. Houston, TX"')}${field("map", "Map link", l.map, 'maxlength="300" placeholder="https://maps.google.com/…"')}</div>
    ${field("times", "Practice days and times", l.times, 'maxlength="120" placeholder="e.g. Tue & Thu 6–8 pm · Sat 9–11 am"')}
    <div class="cc-acts"><button class="btn btn-red btn-sm" type="submit">Save</button><button class="btn btn-outline btn-sm" type="button" data-cc="cancel">Cancel</button>
      ${l.id ? `<button class="link-btn danger" type="button" data-cc="rmloc">Remove location</button>` : ""}</div></form>`;
  const coachForm = (c) => `<form class="cc-form" data-ccform="coach" novalidate>
    <strong>${c.id ? `Editing: ${esc(c.name)}` : "New coach profile"}</strong>
    <div class="cc-photo-edit">
      <div class="cc-prev" data-ccprev>${ccPhoto || c.photo ? `<img src="${esc(ccPhoto ? ccPhoto.url : c.photo)}" alt="" style="${ccFitStyle(c.fit)}">` : `<span>No photo yet</span>`}</div>
      <div class="cc-fit">
        <label class="btn btn-outline btn-sm cc-file">${c.photo ? "Change photo" : "Choose photo"}<input type="file" accept="image/*" data-cc="photo" hidden></label>
        <label class="cc-slider"><span>Zoom</span><input type="range" name="fz" min="1" max="3" step="0.05" value="${(c.fit && c.fit.z) || 1}" data-ccfit></label>
        <label class="cc-slider"><span>Left / right</span><input type="range" name="fx" min="0" max="100" step="1" value="${c.fit && c.fit.x != null ? c.fit.x : 50}" data-ccfit></label>
        <label class="cc-slider"><span>Up / down</span><input type="range" name="fy" min="0" max="100" step="1" value="${c.fit && c.fit.y != null ? c.fit.y : 50}" data-ccfit></label>
        <button type="button" class="link-btn" data-ccfitreset>Reset</button>
        <p class="muted-s" data-ccnote>The background is removed when you choose a photo. The box shows exactly how it fits on the Coaches Corner card.</p>
      </div></div>
    <div class="cc-2">${field("name", "Name", c.name, 'maxlength="60" required')}${field("role", "Role", c.role, 'maxlength="60" placeholder="e.g. Coach · Barebow"')}</div>
    <div class="cc-3"><label class="field"><span>Location</span><select name="loc">${cc.locations.map((l) => `<option value="${esc(l.id)}" ${c.loc === l.id ? "selected" : ""}>${esc(l.name)}</option>`).join("")}</select></label>
      ${field("since", "Coaching since", c.since, 'maxlength="4" inputmode="numeric" placeholder="2019"')}${field("order", "Order", c.order, 'maxlength="2" inputmode="numeric" placeholder="1"')}</div>
    ${field("cert", "Certifications", c.cert, 'maxlength="80" placeholder="e.g. USA Archery Level 2 Coach"')}
    <fieldset class="cc-bowset"><legend>Bows they coach</legend>${CC_BOWS.map((b) => `<label class="check"><input type="checkbox" name="bow" value="${b}" ${(c.bows || []).includes(b) ? "checked" : ""}> ${b}</label>`).join("")}
      <label class="check"><input type="checkbox" name="head" ${c.head ? "checked" : ""}> Head coach</label></fieldset>
    <label class="field"><span>Short bio (up to 400 characters)</span><textarea name="bio" maxlength="400" rows="4">${esc(c.bio || "")}</textarea></label>
    <label class="check"><input type="checkbox" name="show" ${c.show ? "checked" : ""}> Show on the Coaches Corner page</label>
    <div class="cc-acts"><button class="btn btn-red btn-sm" type="submit">Save</button><button class="btn btn-outline btn-sm" type="button" data-cc="cancel">Cancel</button>
      ${c.id ? `<button class="link-btn danger" type="button" data-cc="rmcoach">Remove profile</button>` : ""}</div></form>`;
  const sorted = [...cc.coaches].sort((a, b) => String(locName(a.loc)).localeCompare(locName(b.loc)) || (b.head ? 1 : 0) - (a.head ? 1 : 0) || (a.order || 99) - (b.order || 99));
  box.innerHTML = `<div class="cc-cols">
    <div class="cc-col"><h3 class="h4">Locations</h3>
      ${cc.locations.map((l) => ccEdit && ccEdit.kind === "loc" && ccEdit.id === l.id ? locForm(l) : `<div class="cc-row"><span><strong>${esc(l.name)}</strong><br><span class="muted-s">${esc([l.city, l.times].filter(Boolean).join(" · ") || "Add the city and practice times")}</span></span>
        <button class="btn btn-outline btn-sm" type="button" data-cc="editloc" data-id="${esc(l.id)}">Edit</button></div>`).join("")}
      ${ccEdit && ccEdit.kind === "loc" && !ccEdit.id ? locForm({}) : `<button class="link-btn" type="button" data-cc="addloc">+ Add a location</button>`}
      ${cc.fresh ? `<button class="btn btn-red btn-sm" type="button" data-cc="savefresh">Save these locations</button>` : ""}
    </div>
    <div class="cc-col"><h3 class="h4">Coach profiles</h3>
      ${sorted.map((c) => ccEdit && ccEdit.kind === "coach" && ccEdit.id === c.id ? coachForm(c) : `<div class="cc-row cc-crow">
        <span class="cc-thumb sm">${c.photo ? `<img src="${esc(c.photo)}" alt="" style="${ccFitStyle(c.fit)}">` : ""}</span>
        <span><strong>${esc(c.name)}</strong><br><span class="muted-s">${esc(locName(c.loc))}${c.role ? " · " + esc(c.role) : ""}${c.photo ? "" : " · no photo yet"}</span></span>
        <label class="cc-show"><input type="checkbox" data-cc="show" data-id="${esc(c.id)}" ${c.show ? "checked" : ""}> ${c.show ? "Showing" : "Hidden"}</label>
        <button class="btn btn-outline btn-sm" type="button" data-cc="editcoach" data-id="${esc(c.id)}">Edit</button></div>`).join("") || `<p class="muted-s">No coach profiles yet.</p>`}
      ${ccEdit && ccEdit.kind === "coach" && !ccEdit.id ? coachForm({ loc: (cc.locations[0] || {}).id }) : `<button class="link-btn" type="button" data-cc="addcoach">+ Add a coach profile <span class="muted-s">(they don't need a website login)</span></button>`}
    </div></div>`;
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("#cc-edit [data-cc]"); if (!b || b.dataset.cc === "show" || b.dataset.cc === "photo") return;
  const k = b.dataset.cc, id = b.dataset.id;
  if (k === "cancel") { ccEdit = null; ccPhoto = null; return renderCorner(); }
  if (k === "editloc") { ccEdit = { kind: "loc", id }; return renderCorner(); }
  if (k === "addloc") { ccEdit = { kind: "loc", id: "" }; return renderCorner(); }
  if (k === "editcoach") { ccEdit = { kind: "coach", id }; ccPhoto = null; return renderCorner(); }
  if (k === "addcoach") {
    if (!cc.locations.length) return flash("Add a location first.", "err");
    ccEdit = { kind: "coach", id: "" }; ccPhoto = null; return renderCorner();
  }
  try {
    if (k === "savefresh") { delete cc.fresh; return await saveCorner("Locations saved."); }
    if (k === "rmloc") {
      const l = cc.locations.find((x) => x.id === ccEdit.id);
      const n = cc.coaches.filter((c) => c.loc === ccEdit.id).length;
      if (n) return flash(`Move or remove the ${n} coach profile${n === 1 ? "" : "s"} at ${l.name} first.`, "err");
      cc.locations = cc.locations.filter((x) => x.id !== ccEdit.id); delete cc.fresh;
      return await saveCorner(`${l.name} removed.`);
    }
    if (k === "rmcoach") {
      const c = cc.coaches.find((x) => x.id === ccEdit.id);
      cc.coaches = cc.coaches.filter((x) => x.id !== ccEdit.id);
      return await saveCorner(`${c.name}'s profile removed.`);
    }
  } catch (err) { flash("Couldn't save: " + err.message, "err"); }
});
document.addEventListener("change", async (e) => {
  const t = e.target;
  if (t.matches && t.matches('#cc-edit [data-cc="show"]')) {
    const c = cc.coaches.find((x) => x.id === t.dataset.id); if (!c) return;
    c.show = t.checked;
    try { await saveCorner(c.show ? `${c.name} is on the Coaches Corner page.` : `${c.name} is hidden.`); }
    catch (err) { c.show = !t.checked; renderCorner(); flash("Couldn't save: " + err.message, "err"); }
    return;
  }
  if (t.matches && t.matches('#cc-edit [data-cc="photo"]') && t.files && t.files[0]) {
    // Remove the background, the same way the archer player cards do. If no person is found, keep the photo as it is.
    const file = t.files[0], f = t.form, prev = t.closest(".cc-photo-edit").querySelector("[data-ccprev]"), note = f.querySelector("[data-ccnote]");
    t.value = "";
    f.elements.fz.value = 1; f.elements.fx.value = 50; f.elements.fy.value = 50;
    prev.innerHTML = `<span>Removing the background…</span>`;
    const save = f.querySelector('button[type="submit"]'); save.disabled = true;
    try {
      const cm = await cardMaker();
      const img = await cm.loadImage(file);
      const r = await cm.cutout(img);
      if (r) { ccPhoto = { file, canvas: r.canvas, url: r.canvas.toDataURL("image/png") }; note.textContent = "Background removed. Use Zoom and the sliders to frame the coach, then Save."; }
      else { ccPhoto = { file, url: URL.createObjectURL(file) }; note.textContent = "Couldn't find the coach in this photo, so the background stays. A waist-up photo against a plain background works best."; }
    } catch (err) {
      ccPhoto = { file, url: URL.createObjectURL(file) }; note.textContent = "Couldn't remove the background (" + err.message + "). The photo will be used as it is.";
    }
    prev.innerHTML = `<img src="${ccPhoto.url}" alt="" style="${ccFitStyle(null)}">`;
    save.disabled = false;
  }
});
document.addEventListener("submit", async (e) => {
  const f = e.target.closest("#cc-edit [data-ccform]"); if (!f) return;
  e.preventDefault();
  const v = (n) => (f.elements[n] ? f.elements[n].value : "").trim();
  if (!v("name")) return flash("Please add a name.", "err");
  const btn = f.querySelector('button[type="submit"]'); btn.disabled = true;
  try {
    if (f.dataset.ccform === "loc") {
      const map = v("map");
      if (map && !/^https:\/\//i.test(map)) { btn.disabled = false; return flash("The map link should start with https://", "err"); }
      const row = { name: v("name").slice(0, 60), city: v("city").slice(0, 60), map: map.slice(0, 300), times: v("times").slice(0, 120) };
      if (ccEdit.id) Object.assign(cc.locations.find((l) => l.id === ccEdit.id), row);
      else { let id = ccId(row.name); while (cc.locations.some((l) => l.id === id)) id += "-2"; cc.locations.push({ id, ...row }); }
      delete cc.fresh;
      return await saveCorner(`${row.name} saved.`);
    }
    const row = { name: v("name").slice(0, 60), role: v("role").slice(0, 60), loc: v("loc"), since: v("since").replace(/\D/g, "").slice(0, 4),
      order: parseInt(v("order"), 10) || "", cert: v("cert").slice(0, 80), bio: v("bio").slice(0, 400),
      bows: [...f.querySelectorAll('input[name="bow"]:checked')].map((x) => x.value), head: f.elements.head.checked, show: f.elements.show.checked,
      fit: ccFitOf(f) };
    let c = ccEdit.id ? cc.coaches.find((x) => x.id === ccEdit.id) : null;
    if (!c) { let id = ccId(row.name); while (cc.coaches.some((x) => x.id === id)) id += "-2"; c = { id }; cc.coaches.push(c); }
    if (ccPhoto) {
      btn.textContent = "Uploading photo…";
      let path, blob, type;
      if (ccPhoto.canvas) { const cm = await cardMaker(); blob = await cm.cutoutBlob(ccPhoto.canvas); type = blob.type; path = `site/cut/corner-${c.id}-${Date.now()}.${type === "image/webp" ? "webp" : "png"}`; }
      else { blob = await resizeImage(ccPhoto.file, 800); type = "image/jpeg"; path = `site/corner-${c.id}-${Date.now()}.jpg`; }
      await uploadBytes(sref(storage, path), blob, { contentType: type });
      row.photo = await getDownloadURL(sref(storage, path));
    }
    Object.assign(c, row);
    delete cc.fresh;
    await saveCorner(row.show ? `${row.name} saved and showing on the page.` : `${row.name} saved. Switch on Show when it's ready.`);
  } catch (err) { btn.disabled = false; btn.textContent = "Save"; flash("Couldn't save: " + err.message, "err"); }
});

/* ---------- Coach challenges (cchal) ----------
   Coaches set a challenge for the team or a group. Archers see only their own numbers (cchalent/{cid}_{rid});
   standings stay here until a coach posts them (to the archers in it, or to every signed-in family via cchalpost). */
const CC_FACES = [["vegas", "Vegas 3-spot", 300], ["fita18", "FITA indoor 40 cm", 300], ["nfaa5", "NFAA 5-spot", 300], ["ringer", "Texas Ringer", 420], ["lancaster", "Lancaster", 330], ["fita", "FITA outdoor", 720], ["nfaa", "NFAA outdoor", 560], ["otarget", "Outdoor Target", 720], ["ofield", "Outdoor Field", 560]];
const CC_METRICS = { avg: "Best average score", best: "Best single score", arrows: "Most arrows shot", days: "Most days shot", goal: "Hit a goal" };
let ccList = [], ccEntries = {}, ccLoaded = false;
const ccYmd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const ccAdd = (ymd, n) => { const d = new Date(ymd + "T12:00:00"); d.setDate(d.getDate() + n); return ccYmd(d); };
const ccFmt = (ymd) => new Date(ymd + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
const ccAdult = (a) => isAdultRec(a) || ["Senior", "50+", "60+", "70+"].includes(lbClass(a));
function ccMembers(who, picked) {
  const [k, v] = String(who || "all").split(":");
  return roster.filter((a) => a.firstName && (k === "all" ? true : k === "youth" ? !ccAdult(a) : k === "adults" ? ccAdult(a)
    : k === "bow" ? lbBow(a.division) === v : k === "cls" ? lbClass(a) === v : k === "badge" ? a.badge === v : k === "pick" ? (picked || []).includes(a.id) : false));
}
function ccScore(c, rid, e) {
  const bow = (c.bows || {})[rid] || "", bows = Object.values(c.bows || {});
  let v = +e.s || 0;
  if (bow === "Compound" && bows.some((b) => b !== "Compound")) v -= +e.t || 0;
  if (bow === "Barebow" && bows.some((b) => b !== "Barebow")) v += (+c.bonus || 0) * ((+e.o || 300) / 300);
  return Math.min(Math.round(v * 10) / 10, +e.o || 300);
}
function ccStandings(c) {
  const ents = ccEntries[c.id] || {};
  return (c.members || []).map((rid) => {
    const en = ents[rid] || {}, log = (en.log || []).filter((e) => e.d >= c.start && e.d <= c.end);
    const se = log.filter((e) => e.s != null), sc = se.map((e) => ccScore(c, rid, e)), xs = se.map((e) => +e.x || 0);
    const arrows = log.reduce((t, e) => t + (+e.a || 0), 0), days = new Set(log.map((e) => e.d)).size;
    let val = null;
    if (c.metric === "avg" && sc.length) val = Math.round(sc.reduce((t, n) => t + n, 0) / sc.length * 10) / 10;
    let xv = null;
    if (c.metric === "avg" && sc.length) xv = Math.round(xs.reduce((t, n) => t + n, 0) / xs.length * 10) / 10;
    if (c.metric === "best" && sc.length) { let bi = 0; sc.forEach((v, i) => { if (v > sc[bi] || (v === sc[bi] && xs[i] > xs[bi])) bi = i; }); val = sc[bi]; xv = xs[bi]; }
    if (c.metric === "arrows" || (c.metric === "goal" && c.goalKind === "arrows")) val = arrows;
    if (c.metric === "days" || (c.metric === "goal" && c.goalKind === "days")) val = days;
    return { rid, name: (c.names || {})[rid] || rid, bow: (c.bows || {})[rid] || "", out: !!en.out, logged: log.length > 0, val, xv, arrows, days, hit: c.metric === "goal" ? (val || 0) >= (+c.goalN || 0) : false };
  }).sort((x, y) => (y.val ?? -1) - (x.val ?? -1) || (y.xv ?? -1) - (x.xv ?? -1));
}
const ccUnit = (c) => c.metric === "arrows" || (c.metric === "goal" && c.goalKind === "arrows") ? "arrows" : c.metric === "days" || (c.metric === "goal" && c.goalKind === "days") ? "days" : "";
async function loadCoachChallenges() {
  const since = ccAdd(ccYmd(new Date()), -60);
  ccList = [];
  (await getDocs(collection(db, "cchal"))).forEach((d) => { const c = { id: d.id, ...d.data() }; if (c.end >= since) ccList.push(c); });
  ccList.sort((a, b) => b.start.localeCompare(a.start));
  ccEntries = {};
  for (const c of ccList) {
    const m = {};
    (await getDocs(query(collection(db, "cchalent"), where("cid", "==", c.id)))).forEach((d) => { const e = d.data(); m[e.rid] = e; });
    ccEntries[c.id] = m;
  }
  // Weekly repeats: start next week's copy once a repeating challenge ends.
  const today = ccYmd(new Date());
  for (const c of ccList.filter((x) => x.repeat && x.end < today && !x.nextId)) {
    try { const next = await ccCreate({ ...c, start: ccAdd(c.end, 1) }); await setDoc(doc(db, "cchal", c.id), { nextId: next }, { merge: true }); c.nextId = next; }
    catch { /* try again next visit */ }
  }
  ccLoaded = true;
}
async function ccCreate(o) {
  const mem = ccMembers(o.who, o.picked);
  const days = +o.lengthDays || 7;
  const data = {
    name: String(o.name || "").slice(0, 80), metric: o.metric, goalKind: o.goalKind || "", goalN: +o.goalN || 0, face: o.face || "", faceOut: +o.faceOut || 300,
    start: o.start, end: ccAdd(o.start, days - 1), lengthDays: days, bonus: +o.bonus || 0, prize: String(o.prize || "").slice(0, 120),
    who: o.who, whoLabel: o.whoLabel || "", picked: o.picked || [], repeat: !!o.repeat,
    members: mem.map((a) => a.id),
    names: Object.fromEntries(mem.map((a) => [a.id, `${a.firstName} ${String(a.lastName || "").slice(0, 1)}.`.trim()])),
    bows: Object.fromEntries(mem.map((a) => [a.id, lbBow(a.division)])),
    by: auth.currentUser.email, createdAt: serverTimestamp()
  };
  if (!data.members.length) throw new Error("No archers match that group.");
  const ref = await addDoc(collection(db, "cchal"), data);
  return ref.id;
}
function ccWhoOptions() {
  const o = [["all", "Whole team (youth + adults)"], ["youth", "Youth only"], ["adults", "Adults only"]];
  for (const b of ["Compound", "Recurve", "Barebow", "Bowhunter"]) o.push([`bow:${b}`, b === "Bowhunter" ? "Bowhunter / Fixed Pins archers" : `${b} archers`]);
  for (const c of ["U13", "U15", "U18", "U21"]) o.push([`cls:${c}`, `${c} (needs birthdays)`]);
  for (const b of BADGES) o.push([`badge:${b}`, `${b} team`]);
  o.push(["pick", "Pick archers…"]);
  return o;
}
function renderCoachChallenges() {
  const box = $("#cc-body");
  if (!box) return;
  const today = ccYmd(new Date());
  const live = ccList.filter((c) => c.start <= today && c.end >= today).length;
  $("#cc-state").textContent = ccList.length ? `· ${live} running` : "";
  const nextMon = (() => { const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); return ccYmd(d); })();
  const form = `<form id="cc-form" class="cc-form" novalidate>
    <h3 class="cc-h">New coach challenge</h3>
    <div class="cc-grid">
      <label class="field cc-wide"><span>Name</span><input name="name" maxlength="80" placeholder="e.g. Holiday arrow count" required></label>
      <label class="field"><span>Compete on</span><select name="metric">${Object.entries(CC_METRICS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
      <label class="field" data-ccshow="goal" hidden><span>Goal</span><span class="cc-goal"><input name="goalN" type="number" min="1" max="10000" value="4" inputmode="numeric"><select name="goalKind"><option value="days">days shot</option><option value="arrows">arrows</option></select></span></label>
      <label class="field" data-ccshow="score"><span>Target face (score challenges)</span><select name="face">${CC_FACES.map(([id, n, o]) => `<option value="${id}" data-out="${o}">${n}</option>`).join("")}</select></label>
      <label class="field"><span>Who's in</span><select name="who">${ccWhoOptions().map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select></label>
      <label class="field"><span>Starts</span><input name="start" type="date" value="${nextMon}" min="${today}"></label>
      <label class="field"><span>Length</span><select name="len"><option value="7">1 week</option><option value="14">2 weeks</option></select></label>
      <label class="field"><span>Barebow bonus per 300</span><input name="bonus" type="number" min="0" max="60" value="20" inputmode="numeric"></label>
      <label class="field cc-wide"><span>Prize (optional)</span><input name="prize" maxlength="120" placeholder="e.g. Winner gets a SPIDERx patch"></label>
    </div>
    <div id="cc-pick" class="cc-pick" hidden>${roster.slice().sort((a, b) => a.firstName.localeCompare(b.firstName)).map((a) => `<label><input type="checkbox" name="pick" value="${esc(a.id)}"> ${esc(a.firstName)} ${esc(a.lastName)}${isAdultRec(a) ? " · adult" : ""}</label>`).join("")}</div>
    <label class="lb-row"><input type="checkbox" name="repeat"> <span><strong>Repeat every week</strong> <span class="muted-s">A new copy starts when this one ends.</span></span></label>
    <p class="muted-s">Everyone in the group is entered automatically and can sit out on My Archers. Archers see only their own numbers; standings stay here until you post them. Coach challenges don't count toward anyone's won/played record.</p>
    <button class="btn btn-red" type="submit">Start challenge →</button></form>`;
  const cards = ccList.map((c) => {
    const st = ccStandings(c), done = c.end < today, running = c.start <= today && !done;
    const inN = st.filter((r) => !r.out).length, outN = st.length - inN, quiet = st.filter((r) => !r.out && !r.logged).length;
    const unit = ccUnit(c);
    const rows = st.filter((r) => !r.out && r.logged);
    const posted = c.posted ? `<p class="cc-posted">Results posted to ${c.posted.to === "all" ? "all signed-in families" : "the archers in it"} on ${esc(ccFmt(c.posted.at))}.</p>` : "";
    return `<div class="cc-card${done ? " is-done" : ""}">
      <div class="cc-top"><strong>${esc(c.name || CC_METRICS[c.metric])}</strong>
        <span class="muted-s">${esc(CC_METRICS[c.metric])}${c.metric === "goal" ? ` · ${c.goalN} ${esc(c.goalKind)}` : ""}${(c.metric === "avg" || c.metric === "best") ? ` · ${esc((CC_FACES.find((f) => f[0] === c.face) || [, ""])[1])}` : ""} · ${esc(ccFmt(c.start))}–${esc(ccFmt(c.end))} · ${esc(c.whoLabel || c.who)}${c.repeat ? " · repeats weekly" : ""} · ${done ? "ended" : running ? "running" : "starts soon"}</span></div>
      <p class="muted-s">${inN} in · ${outN} sat out · ${quiet} haven't logged yet${c.prize ? ` · Prize: ${esc(c.prize)}` : ""}</p>
      ${rows.length ? `<div class="table-wrap"><table class="ctable"><thead><tr><th>#</th><th>Archer</th><th>Bow</th><th>${unit ? esc(unit[0].toUpperCase() + unit.slice(1)) : "Score"}</th>${c.metric === "goal" ? "<th>Goal</th>" : ""}</tr></thead><tbody>
        ${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.name)}</td><td>${esc(r.bow)}</td><td><strong>${r.val ?? "—"}</strong>${r.xv != null ? ` <span class="muted-s">${r.xv}X</span>` : ""}</td>${c.metric === "goal" ? `<td>${r.hit ? "✓ hit" : ""}</td>` : ""}</tr>`).join("")}
      </tbody></table></div>` : `<p class="muted-s">Nothing logged yet.</p>`}
      ${posted}
      <div class="cc-acts">
        <select data-ccto="${esc(c.id)}" aria-label="Post results to"><option value="in">Post to archers in it</option><option value="all">Post to all signed-in families</option></select>
        <select data-cctop="${esc(c.id)}" aria-label="Show"><option value="3">Top 3</option><option value="5">Top 5</option>${c.metric === "goal" ? `<option value="goal">Everyone who hit the goal</option>` : ""}</select>
        <button type="button" class="btn btn-red btn-sm" data-ccpost="${esc(c.id)}"${rows.length ? "" : " disabled"}>${c.posted ? "Post again" : "Post results"}</button>
        ${c.repeat && !c.nextId ? `<button type="button" class="btn btn-outline btn-sm" data-ccstop="${esc(c.id)}">Stop repeating</button>` : ""}
        <button type="button" class="link-btn danger" data-ccdel="${esc(c.id)}">Delete</button>
      </div></div>`;
  }).join("");
  box.innerHTML = form + (cards || `<p class="muted-s">No coach challenges yet.</p>`);
  const f = $("#cc-form");
  const sync = () => {
    const m = f.elements.metric.value;
    f.querySelector('[data-ccshow="goal"]').hidden = m !== "goal";
    f.querySelector('[data-ccshow="score"]').hidden = !(m === "avg" || m === "best");
    $("#cc-pick").hidden = f.elements.who.value !== "pick";
  };
  f.elements.metric.addEventListener("change", sync); f.elements.who.addEventListener("change", sync); sync();
}
document.addEventListener("submit", async (ev) => {
  if (ev.target.id !== "cc-form") return;
  ev.preventDefault();
  const f = ev.target.elements;
  if (!f.name.value.trim()) return flash("Give the challenge a name.", "err");
  const picked = [...ev.target.querySelectorAll('input[name="pick"]:checked')].map((i) => i.value);
  if (f.who.value === "pick" && !picked.length) return flash("Pick at least one archer.", "err");
  const opt = f.face.selectedOptions[0];
  try {
    await ccCreate({ name: f.name.value.trim(), metric: f.metric.value, goalKind: f.goalKind.value, goalN: f.goalN.value, face: f.face.value, faceOut: opt ? opt.dataset.out : 300,
      who: f.who.value, whoLabel: f.who.selectedOptions[0].textContent, picked, start: f.start.value, lengthDays: f.len.value, bonus: f.bonus.value, prize: f.prize.value, repeat: f.repeat.checked });
    flash("Challenge started. Archers see it on My Archers.");
    await loadCoachChallenges(); renderCoachChallenges();
  } catch (err) { flash("Couldn't start it: " + err.message, "err"); }
});
document.addEventListener("click", async (ev) => {
  const p = ev.target.closest("[data-ccpost]"), d = ev.target.closest("[data-ccdel]"), s = ev.target.closest("[data-ccstop]");
  if (!p && !d && !s) return;
  if (s) { await setDoc(doc(db, "cchal", s.dataset.ccstop), { repeat: false }, { merge: true }); await loadCoachChallenges(); renderCoachChallenges(); return; }
  if (d) {
    if (!confirm("Delete this coach challenge and everything logged in it?")) return;
    const id = d.dataset.ccdel;
    for (const rid of Object.keys(ccEntries[id] || {})) await deleteDoc(doc(db, "cchalent", `${id}_${rid}`)).catch(() => {});
    await deleteDoc(doc(db, "cchalpost", id)).catch(() => {});
    await deleteDoc(doc(db, "cchal", id));
    flash("Challenge deleted."); await loadCoachChallenges(); renderCoachChallenges(); return;
  }
  const c = ccList.find((x) => x.id === p.dataset.ccpost);
  const to = $(`[data-ccto="${c.id}"]`).value, top = $(`[data-cctop="${c.id}"]`).value;
  const st = ccStandings(c).filter((r) => !r.out && r.logged);
  const winners = (top === "goal" ? st.filter((r) => r.hit) : st.slice(0, +top)).map((r) => ({ n: r.name, v: r.val }));
  const summary = { name: c.name, metric: c.metric, goalKind: c.goalKind || "", goalN: c.goalN || 0, unit: ccUnit(c), start: c.start, end: c.end, prize: c.prize || "", top, winners, at: ccYmd(new Date()), by: auth.currentUser.email.split("@")[0] };
  p.disabled = true;
  try {
    if (to === "all") await setDoc(doc(db, "cchalpost", c.id), summary);
    else {
      await deleteDoc(doc(db, "cchalpost", c.id)).catch(() => {});
      for (const rid of c.members || []) { const en = (ccEntries[c.id] || {})[rid]; if (en && en.out) continue; await setDoc(doc(db, "cchalent", `${c.id}_${rid}`), { cid: c.id, rid, posted: summary }, { merge: true }); }
    }
    await setDoc(doc(db, "cchal", c.id), { posted: { to, top, at: summary.at } }, { merge: true });
    flash(`Results posted to ${to === "all" ? "all signed-in families" : "the archers in it"}.`);
  } catch (err) { flash("Couldn't post: " + err.message, "err"); }
  await loadCoachChallenges(); renderCoachChallenges();
});
$("#cc-box") && $("#cc-box").addEventListener("toggle", (e) => { if (e.target.open && !ccLoaded) loadCoachChallenges().then(renderCoachChallenges).catch((err) => { $("#cc-body").innerHTML = `<p class="muted-s">Couldn't load: ${esc(err.message)}</p>`; }); });

document.addEventListener("click", async (ev) => {
  const b = ev.target.closest("[data-accinv-rm]");
  if (!b) return;
  if (!confirm("Remove this login's access?")) return;
  try { await deleteDoc(doc(db, "accinv", b.dataset.accinvRm)); flash("Access removed."); } catch (err) { flash("Couldn't remove: " + err.message, "err"); }
  loadAccess().catch(() => {});
});

/* ---------- Tournament scores add pins on their own ----------
   Every published result (and adults' private results) is checked against the pin chart. Indoor: the round
   for each organization (FITA 40cm or NFAA, or FITA 60cm for younger recurve/barebow, which stops at Red for recurve and Blue for barebow), at 20 yards. Outdoor: USA Archery 72-arrow rounds, scored per
   36-arrow half, Recurve (122cm) and Compound U18 and up (80cm at 50m). Each result is checked once per archer
   (roster.pinAuto), so a coach can still correct a pin by hand without it coming back. */
const TP_ROUND = { usa: "FITA 40cm", hlsr: "FITA 40cm", "4h": "FITA 40cm", vegas: "FITA 40cm", nfaa: "NFAA", tfaa: "NFAA", sywab: "NFAA" };
const TP_COMPOUND_ORGS = new Set(["usa", "nfaa", "tfaa", "sywab"]);
const TP_ORGS = new Set(["usa", "nfaa", "vegas", "lancaster", "ringer", "tfaa", "sywab", "asa", "4h", "hlsr", "hlsr3d", "other"]);
const TP_OUT_DIST = { Recurve: { U13: "30m", U15: "40m", U18: "60m", U21: "70m", Senior: "70m", "50+": "60m", "60+": "60m", "70+": "60m" }, Compound: { U18: "50m", U21: "50m", Senior: "50m", "50+": "50m", "60+": "50m", "70+": "50m" } };
function tpOrg(p) {
  const n = String(p.name || "");
  if (/\bhlsr\b|houston livestock|rodeo/i.test(n)) return /3-?d/i.test(n) ? "hlsr3d" : "hlsr";
  if (/\b4-?h\b/i.test(n)) return "4h";
  if (p.source === "asa" || /\basa\b/i.test(n)) return "asa";
  if (/vegas/i.test(n)) return "vegas";
  if (/lancaster/i.test(n)) return "lancaster";
  if (/ringer/i.test(n)) return "ringer";
  if (p.org === "sywab" || /\bsywab\b|across the bayou/i.test(n)) return "sywab";
  if (p.org && TP_ORGS.has(p.org)) return p.org;
  if (p.source === "tfaa" || /\btfaa\b|texas field/i.test(n)) return "tfaa";
  if (/\bnfaa\b|sectional|shooter'?s? school/i.test(n)) return "nfaa";
  if (p.source === "be" || /usa archery|joad|usat|nationals|aggie|jod/i.test(n)) return "usa";
  return "other";
}
function tpProgram(p, row) {
  const n = `${p.name || ""} ${p.source === "tfaa" ? "tfaa" : ""}`;
  if (p.venue === "indoor" || p.venue === "outdoor") return p.venue;
  if (tpOrg(p) === "hlsr") return "indoor";
  if (p.source === "s3da" && /vegas|indoor/i.test(p.name || "")) return "indoor";
  if (tpOrg(p) === "hlsr3d") return "indoor"; // HLSR 3D is shot indoors (NRG Center)
  if (p.source === "asa" || /\basa\b|3-?d/i.test(n)) return "outdoor";
  if (/indoor|vegas|tfaa|lancaster|ringer|sywab/i.test(n) || p.org === "sywab") return "indoor";
  if (/outdoor|target|field|3-?d|usat|720|gator cup|showdown|buckeye/i.test(n)) return "outdoor";
  if (row && row.arrows > 1) return row.arrows % 72 === 0 ? "outdoor" : "indoor";
  const d = p.startDate ? new Date(p.startDate + "T12:00") : null;
  return d && d.getMonth() >= 3 && d.getMonth() <= 9 ? "outdoor" : "indoor";
}
function tpRoundMax(org, program) {
  if (org === "asa" || org === "hlsr3d") return 240;
  if (org === "4h" || org === "hlsr") return 300;
  if (program === "outdoor") return 360;
  return { lancaster: 330, ringer: 420 }[org] || 300;
}
function tpRounds(row, org, program) {
  if (Array.isArray(row.rs) && row.rs.length) return row.rs.length;
  if (row.nr > 1) return row.nr;
  if (org === "asa" || org === "hlsr3d") return 1;
  if (row.arrows > 1) return Math.max(1, Math.round(row.arrows / (program === "outdoor" ? 36 : org === "ringer" || org === "nfaa" || org === "sywab" ? 60 : 30)));
  return Math.max(1, Math.ceil(row.total / tpRoundMax(org, program)));
}
// Indoor face for a result. USA Archery JOAD Indoor Nationals: Recurve and Barebow U15 and younger shoot a 60cm face
// (other USA Archery shoots, like Indoor Nationals, are 40cm). Vegas: Youth and
// Young Adult recurve shoot 60cm (Young Adult Championship is 40cm). A 60cm score earns up to Red (Recurve) or Blue (Barebow).
function tpIndoorRound(org, bow, cat, a, name) {
  const base = TP_ROUND[org];
  if (base !== "FITA 40cm" || !sixtyBow(bow)) return base || "";
  const c = String(cat || "");
  if (org === "usa" && /\bjoad\b/i.test(name || "") && /indoor/i.test(name || "")) {
    const m = /\bU(\d{1,2})\b/i.exec(c);
    const cls = m ? +m[1] : /senior|adult|master|50\+|60\+|70\+/i.test(c) ? 99 : { U13: 13, U15: 15 }[lbClass(a)] || 99;
    if (cls <= 15) return SIXTY_ROUND;
  }
  if (org === "vegas" && bow === "Recurve" && /youth|young adult/i.test(c) && !/championship/i.test(c)) return SIXTY_ROUND;
  if (org === "4h") return SIXTY_ROUND; // Texas 4-H Indoor Match: Recurve, Barebow and NASP shoot a 60cm face
  return base;
}
const tpBow = (d) => { const b = lbBow(d); return b === "Fixed Pins" || b === "Bowhunter" ? "Bowhunter" : b; };
let tpRunning = false;
async function autoTournamentPins() {
  if (tpRunning || !roster.length) return;
  tpRunning = true;
  try {
    await loadPinChart();
    const pubs = tfaaBestOnly((await getDocs(collection(db, "results"))).docs.map((d) => { try { return JSON.parse(d.data().data); } catch { return null; } }).filter((p) => p && p.id && Array.isArray(p.sections)));
    for (const a of roster.filter(isAdultRec)) {
      try { const sn = await getDoc(doc(db, "presults", a.id)); if (sn.exists()) for (const e of JSON.parse(sn.data().data || "{}").entries || []) if (e && e.id && Array.isArray(e.sections)) pubs.push(e); } catch { /* none */ }
    }
    const done = [];
    let batch = writeBatch(db), ops = 0;
    for (const a of roster) {
      if (!a.firstName) continue;
      const key = nameKey(a.firstName, a.lastName), seen = new Set(a.pinAuto || []), fresh = [];
      const best = {};
      for (const p of pubs) {
        if (String(p.id).startsWith("fam-") || p.status === "live" || seen.has(p.id)) continue;
        if (p.source === "s3da") continue; // S3DA results: not counted toward Team SPIDERx pins (yet)
        // Every row for this archer (an archer can shoot two bows at one event): each is checked against its own bow.
        const qs = p.sections.filter((x) => !x.bracket).flatMap((x) => x.rows.filter((r) => nameKey(r.name, "") === key && r.total));
        if (!qs.length) continue;
        fresh.push(p.id);
        for (const q of qs) {
          if (/\b9 ?m\b/i.test(q.cat || "")) continue; // 4-H Junior first-year 9m round: not a pin distance
          const prog = tpProgram(p, q), org = tpOrg(p), rounds = tpRounds(q, org, prog);
          const rs = Array.isArray(q.rs) && q.rs.length ? q.rs : null;
          if (!rs && rounds !== 1) continue; // only a total for several rounds: can't tell the best round
          let score = q.total, x = +q.inner || 0;
          if (rs) { const top = rs.reduce((m, r) => (+r[0] || 0) > (+m[0] || 0) ? r : m, rs[0]); score = +top[0] || 0; x = rs.length === 1 ? (+q.inner || 0) : +top[1] || 0; }
          const bow = tpBow(q.cat) || tpBow(a.division);
          if (!bow) continue;
          let round = "", distance = "";
          if (prog === "indoor") {
            // Compound pins need inner-10 scoring: USA Archery, or NFAA/TFAA scoring. Vegas and other big-10 shoots don't count.
            if (bow === "Compound" && !TP_COMPOUND_ORGS.has(org)) continue;
            round = tpIndoorRound(org, bow, q.cat, a, p.name); if (!round) continue;
            // NFAA / TFAA / SYWAB Cub (8-11) shoot at 10 yards: those scores only count up to Red (the first 5 pins).
            distance = ["nfaa", "tfaa", "sywab"].includes(org) && /\bcubs?\b/i.test(q.cat || "") ? "10 yd" : "20 yd";
          }
          else {
            if (org !== "usa" || tpRoundMax(org, prog) !== 360) continue;
            const cls = (/\b(U13|U15|U18|U21)\b/.exec(q.cat || "") || [])[1] || lbClass(a) || (isAdultRec(a) ? "Senior" : "");
            distance = (TP_OUT_DIST[bow] || {})[cls] || "";
            if (!distance) continue;
          }
          const sel = columnFor(pinChart, prog, bow, round);
          const pin = sel ? highestPin(pinChart, sel, score, x, distance) : -1;
          if (pin < 0) continue;
          if (!best[prog] || pin > best[prog].pin) best[prog] = { pin, score, x, bow, round, distance, date: p.startDate || "", place: String(p.name || "").slice(0, 120), resultId: p.id };
        }
      }
      for (const prog of ["indoor", "outdoor"]) {
        const b = best[prog], cur = lvl(a[prog === "indoor" ? "pinIndoor" : "pinOutdoor"]);
        if (!b || b.pin <= cur) continue;
        const { pin, ...detail } = b;
        const apply = await savePins(a, prog, pin, pinEntries(prog, cur, pin, { how: "tournament", detail }), batch);
        apply(); ops++;
        done.push(`${a.firstName} ${PINS[pin].name} ${prog}`);
      }
      if (fresh.length) { batch.set(doc(db, "rosterhist", a.id), { pinAuto: arrayUnion(...fresh) }, { merge: true }); a.pinAuto = [...seen, ...fresh]; ops++; }
      if (ops >= 400) { await batch.commit(); batch = writeBatch(db); ops = 0; }
    }
    if (ops) await batch.commit();
    if (done.length) {
      flash(`Tournament pins added: ${done.slice(0, 6).join(", ")}${done.length > 6 ? ` and ${done.length - 6} more` : ""}. See the Pins tab.`);
      publishTeam().catch(() => {});
      publishPublicKeys().catch(() => {});
      if (document.querySelector("#pin-filter")) try { renderPins(); } catch { /* pins tab not loaded */ }
    }
  } finally { tpRunning = false; }
}
// Pins added from tournament results in the last 60 days.
function autoPinsBox() {
  const since = new Date(); since.setDate(since.getDate() - 60);
  const cut = since.toISOString().slice(0, 10);
  const rows = [];
  for (const a of roster) for (const e of a.pinLog || []) if (e && e.how === "tournament" && String(e.at || "") >= cut) rows.push({ a, e });
  if (!rows.length) return "";
  rows.sort((x, y) => String(y.e.at).localeCompare(String(x.e.at)));
  return `<div class="tp-box"><h3 class="tp-h">Added automatically from tournaments (last 60 days)</h3><ul class="tp-list">
    ${rows.slice(0, 30).map(({ a, e }) => `<li>${pinDot(e.pin, 22)} <strong>${esc(a.firstName)} ${esc(a.lastName || "")}</strong> · ${PINS[e.pin].name} ${esc(e.program)} <span class="muted-s">· ${esc(e.score)}${e.x ? ` · ${esc(e.x)}X` : ""} · ${esc(e.place || "")}${e.date ? ` · ${esc(e.date)}` : ""}</span>${e.resultId ? ` <a href="results.html?t=${encodeURIComponent(e.resultId)}" target="_blank" rel="noopener" class="muted-s">check ↗</a>` : ""}</li>`).join("")}
  </ul><p class="muted-s">Wrong? Fix it in Archer pins. A tournament is only checked once, so a fix sticks.</p></div>`;
}

/* ---------- Pin pickups ----------
   roster.pinOwed lists pins an archer still needs to pick up ("indoor:9"). New pins are added when they're earned;
   everything before Dec 14 2026 counts as picked up. Families can say "never got it" (pinnever) and ask to pick up
   at an event (pinpick). Coaches approve, see a pack list per event, and tick pins off as they hand them out. */
let picks = [], nevers = [], pickApprove = null, pickSub = "new";
const isRep = (k) => String(k).endsWith(":r");
const pkText = (k) => { const [p, i] = String(k).split(":"); return PINS[+i] ? `${PINS[+i].name} ${p}${isRep(k) ? " (replacement)" : ""}` : k; };
const pkDue = (keys) => { const n = (keys || []).filter(isRep).length; return n ? `$${(n * 2.5).toFixed(2)} due` : ""; };
const pkDot = (k, size = 20) => pinDot(+String(k).split(":")[1], size);
const owedOf = (a) => (Array.isArray(a.pinOwed) ? a.pinOwed : []).filter((k) => /^(indoor|outdoor):\d+(:r)?$/.test(k));
const evKey = (r) => `${(r.event && r.event.name) || "Event"}|${(r.event && r.event.date) || ""}`;
async function loadPickups() {
  const [a, b] = await Promise.all([getDocs(collection(db, "pinpick")), getDocs(collection(db, "pinnever"))]);
  picks = a.docs.map((d) => ({ id: d.id, ...d.data() }));
  nevers = b.docs.map((d) => ({ id: d.id, ...d.data() }));
  setPickBadge();
  if (pinView === "pickups") renderPickups();
}
function setPickBadge() {
  const n = picks.filter((r) => r.status === "new").length + nevers.length;
  const chip = document.querySelector('#pin-filter [data-pv="pickups"]');
  if (chip) chip.textContent = `Pin pickups${n ? " " + n : ""}`;
}
function renderPickups() {
  setPickBadge();
  const body = $("#pin-body");
  const fresh = picks.filter((r) => r.status === "new").sort((x, y) => claimTime(x) - claimTime(y));
  const ok = picks.filter((r) => r.status === "ok");
  const sub = (k, t) => `<button type="button" class="chip" data-pksub="${k}" aria-pressed="${pickSub === k}">${t}</button>`;
  let html = `<div class="chips pk-subs">${sub("new", `New requests${fresh.length ? " " + fresh.length : ""}`)}${sub("events", `By event${ok.length ? " " + ok.length : ""}`)}${sub("owed", "To pick up (shops)")}${sub("never", `Never got it / lost${nevers.length ? " " + nevers.length : ""}`)}</div>`;
  const aName = (r) => { const a = roster.find((x) => x.id === r.rosterId); return a ? rosterName(a) : r.name || "Archer"; };
  if (pickSub === "new") {
    html += fresh.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Archer</th><th>Pins</th><th>Event</th><th>When</th><th></th></tr></thead><tbody>${fresh.map((r) => `
      <tr><td><strong>${esc(aName(r))}</strong><div class="muted-s">${esc(r.who || "")}${r.note ? ` · “${esc(r.note)}”` : ""}</div><div class="muted-s">${esc(r.by || "")}</div></td>
      <td>${(r.pins || []).map((k) => `<span class="pk-pin">${pkDot(k)} ${esc(pkText(k))}</span>`).join(" ")}${pkDue(r.pins) ? `<div class="pk-due">${esc(pkDue(r.pins))} at pickup</div>` : ""}</td>
      <td>${esc((r.event && r.event.name) || "")}<div class="muted-s">${esc((r.event && r.event.date) || "")}</div></td><td>${esc(r.when || "")}</td>
      <td>${pickApprove === r.id ? `<form class="pk-ok" data-pkok="${esc(r.id)}"><label class="field"><span>Who's bringing them?</span><input name="coach" maxlength="60" value="${esc(coachFirst())}" required></label>
          <label class="field"><span>Where / when to find you</span><input name="where" maxlength="120" placeholder="Team tent, after the first end"></label>
          <span class="row-actions"><button class="btn btn-red btn-sm">Approve · tell the family</button><button type="button" class="link-btn" data-pkcancel>Cancel</button></span></form>`
        : `<span class="row-actions"><button type="button" class="btn btn-red btn-sm" data-pkapprove="${esc(r.id)}">Approve</button><button type="button" class="btn btn-outline btn-sm" data-pkno="${esc(r.id)}">Can't</button></span>`}</td></tr>`).join("")}</tbody></table></div>`
      : `<p class="empty-note">No new pickup requests. Families ask from My Archers when they can't get to Texas Archery or Griffin Archery.</p>`;
  } else if (pickSub === "events") {
    const groups = new Map();
    for (const r of ok) { const k = evKey(r); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    const list = [...groups.entries()].sort((x, y) => String(x[0].split("|")[1]).localeCompare(String(y[0].split("|")[1])));
    html += list.length ? list.map(([k, rs]) => {
      const [name, date] = k.split("|"), tally = {};
      for (const r of rs) for (const pk of r.pins || []) { const i = +pk.split(":")[1]; tally[i] = (tally[i] || 0) + 1; }
      const allPins = rs.flatMap((r) => r.pins || []), totDue = pkDue(allPins);
      const n = rs.reduce((t, r) => t + (r.pins || []).length, 0), bringers = [...new Set(rs.map((r) => r.coach).filter(Boolean))].join(", ");
      return `<div class="pk-evt"><div class="pk-evt-h"><div><h3 class="pk-evt-name">${esc(name)}${date ? ` · ${esc(date)}` : ""}</h3><span class="muted-s">${rs.length} archer${rs.length > 1 ? "s" : ""} · ${n} pin${n > 1 ? "s" : ""}${bringers ? ` · brought by ${esc(bringers)}` : ""}${totDue ? ` · <strong class="pk-due">${esc(totDue.replace(" due", ""))} to collect</strong>` : ""}</span></div>
        <span class="row-actions"><button type="button" class="btn btn-outline btn-sm" data-pkprint="${esc(k)}">🖨 Print list</button><button type="button" class="btn btn-outline btn-sm" data-pkcopy="${esc(k)}">Copy for WhatsApp</button></span></div>
        <div class="pk-tally"><span class="muted-s">Pack these:</span> ${Object.keys(tally).sort((x, y) => y - x).map((i) => `<span class="pk-pin">${pinDot(+i, 20)} ${PINS[i].name} ×${tally[i]}</span>`).join(" ")}</div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Archer</th><th>Pins</th><th>When</th><th>Handed out</th></tr></thead><tbody>${rs.map((r) => `
          <tr><td><strong>${esc(aName(r))}</strong><div class="muted-s">${esc(r.who || "")}${r.note ? ` · “${esc(r.note)}”` : ""}${r.where ? ` · you said: ${esc(r.where)}` : ""}</div></td>
          <td>${(r.pins || []).map((k2) => `<span class="pk-pin">${pkDot(k2)} ${esc(pkText(k2))}</span>`).join(" ")}</td><td>${esc(r.when || "")}${pkDue(r.pins) ? `<div class="pk-due">${esc(pkDue(r.pins))}</div>` : ""}</td>
          <td><button type="button" class="btn btn-red btn-sm" data-pkdone="${esc(r.id)}">✓ Handed out</button></td></tr>`).join("")}</tbody></table></div></div>`;
    }).join("") : `<p class="empty-note">No approved event pickups yet.</p>`;
  } else if (pickSub === "owed") {
    const rows = roster.filter((a) => owedOf(a).length).sort((x, y) => rosterName(x).localeCompare(rosterName(y)));
    const total = rows.reduce((t, a) => t + owedOf(a).length, 0);
    html += rows.length ? `<p class="muted-s">${total} pin${total === 1 ? "" : "s"} waiting to be picked up (usually at Texas Archery or Griffin Archery). Tick each one as it's handed out.</p>
      <div class="table-wrap"><table class="table"><thead><tr><th>Archer</th><th>To pick up</th><th>Event request</th></tr></thead><tbody>${rows.map((a) => `
      <tr><td><strong>${esc(rosterName(a))}</strong></td><td>${owedOf(a).map((k) => `<span class="pk-pin">${pkDot(k)} ${esc(pkText(k))} <button type="button" class="link-btn" data-pkgot="${esc(a.id)}" data-pk="${esc(k)}">✓ Picked up${isRep(k) ? " (paid $2.50)" : ""}</button></span>`).join(" ")}${pkDue(owedOf(a)) ? `<div class="pk-due">${esc(pkDue(owedOf(a)))}</div>` : ""}</td>
      <td>${picks.filter((r) => r.rosterId === a.id && (r.status === "new" || r.status === "ok")).map((r) => `<span class="muted-s">${esc((r.event && r.event.name) || "")} · ${r.status === "ok" ? "approved" : "new"}</span>`).join("<br>")}</td></tr>`).join("")}</tbody></table></div>`
      : `<p class="empty-note">No pins waiting to be picked up.</p>`;
  } else {
    html += nevers.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Archer</th><th>Pin</th><th>Note</th><th></th></tr></thead><tbody>${nevers.sort((x, y) => claimTime(y) - claimTime(x)).map((n) => `
      <tr><td><strong>${esc(aName(n))}</strong><div class="muted-s">${esc(n.by || "")}</div></td><td><span class="pk-pin">${pkDot(n.pin)} ${esc(pkText(n.pin))}</span><div class="muted-s">${n.kind === "replace" || isRep(n.pin) ? "Lost it · $2.50 at pickup" : "Never got it"}</div></td><td>${n.note ? `“${esc(n.note)}”` : ""}</td>
      <td><span class="row-actions"><button type="button" class="btn btn-outline btn-sm" data-nvok="${esc(n.id)}">OK</button><button type="button" class="btn btn-outline btn-sm" data-nvgot="${esc(n.id)}">${isRep(n.pin) ? "Cancel replacement" : "They did get it"}</button></span></td></tr>`).join("")}</tbody></table></div>
      <p class="muted-s">Families put these pins on the "to pick up" list (never got it, or lost it and need a $2.50 replacement). OK just clears the note. "They did get it" / "Cancel replacement" takes it off the list.</p>`
      : `<p class="empty-note">Nobody has said "never got it".</p>`;
  }
  body.innerHTML = html;
}
const coachFirst = () => { const c = (typeof coachesList !== "undefined" && Array.isArray(coachesList)) ? coachesList.find((x) => x.email === auth.currentUser.email) : null; return (c && c.name) || String(auth.currentUser.displayName || auth.currentUser.email.split("@")[0]).split(" ")[0]; };
function pickText(k) {
  const rs = picks.filter((r) => r.status === "ok" && evKey(r) === k), [name, date] = k.split("|");
  const aName = (r) => { const a = roster.find((x) => x.id === r.rosterId); return a ? rosterName(a) : r.name || "Archer"; };
  return `Pins for ${name}${date ? ` (${date})` : ""}\n` + rs.map((r) => `• ${aName(r)}: ${(r.pins || []).map(pkText).join(", ")}${r.when ? ` (${r.when})` : ""}${pkDue(r.pins) ? ` · ${pkDue(r.pins)}` : ""}`).join("\n");
}
document.addEventListener("click", async (e) => {
  const t = e.target;
  const sub = t.closest("[data-pksub]");
  if (sub) { pickSub = sub.dataset.pksub; renderPickups(); return; }
  const ap = t.closest("[data-pkapprove]");
  if (ap) { pickApprove = ap.dataset.pkapprove; renderPickups(); return; }
  if (t.closest("[data-pkcancel]")) { pickApprove = null; renderPickups(); return; }
  const cp = t.closest("[data-pkcopy]");
  if (cp) { try { await navigator.clipboard.writeText(pickText(cp.dataset.pkcopy)); flash("Copied. Paste it into WhatsApp."); } catch { flash("Couldn't copy.", "err"); } return; }
  const pr = t.closest("[data-pkprint]");
  if (pr) {
    const w = window.open("", "_blank");
    if (!w) return flash("Allow pop-ups to print.", "err");
    w.document.write(`<title>Pin pickup list</title><pre style="font:16px/1.6 system-ui">${esc(pickText(pr.dataset.pkprint))}</pre>`);
    w.document.close(); w.print(); return;
  }
  const no = t.closest("[data-pkno]"), done = t.closest("[data-pkdone]"), got = t.closest("[data-pkgot]"), nvok = t.closest("[data-nvok]"), nvgot = t.closest("[data-nvgot]");
  if (!no && !done && !got && !nvok && !nvgot) return;
  try {
    if (no) {
      const why = prompt("Short reason for the family (e.g. \"Not going to that event, pick up at Griffin\")");
      if (why === null) return;
      await setDoc(doc(db, "pinpick", no.dataset.pkno), { status: "no", reason: why.trim().slice(0, 200), decidedBy: auth.currentUser.email, decidedAt: serverTimestamp() }, { merge: true });
      flash("Told the family.");
    } else if (done) {
      const r = picks.find((x) => x.id === done.dataset.pkdone);
      const batch = writeBatch(db);
      batch.set(doc(db, "pinpick", r.id), { status: "done", doneAt: serverTimestamp(), doneBy: auth.currentUser.email }, { merge: true });
      if ((r.pins || []).length) batch.set(doc(db, "roster", r.rosterId), { pinOwed: arrayRemove(...r.pins) }, { merge: true });
      await batch.commit();
      const a = roster.find((x) => x.id === r.rosterId); if (a) a.pinOwed = owedOf(a).filter((k) => !(r.pins || []).includes(k));
      flash("Marked handed out.");
    } else if (got) {
      const a = roster.find((x) => x.id === got.dataset.pkgot), k = got.dataset.pk;
      await setDoc(doc(db, "roster", a.id), { pinOwed: arrayRemove(k) }, { merge: true });
      a.pinOwed = owedOf(a).filter((x) => x !== k);
      flash(`${a.firstName}: ${pkText(k)} picked up.`);
    } else if (nvok) {
      await deleteDoc(doc(db, "pinnever", nvok.dataset.nvok));
    } else if (nvgot) {
      const n = nevers.find((x) => x.id === nvgot.dataset.nvgot);
      const batch = writeBatch(db);
      batch.set(doc(db, "roster", n.rosterId), { pinOwed: arrayRemove(n.pin) }, { merge: true });
      batch.delete(doc(db, "pinnever", n.id));
      await batch.commit();
      const a = roster.find((x) => x.id === n.rosterId); if (a) a.pinOwed = owedOf(a).filter((x) => x !== n.pin);
      flash("Switched back to picked up.");
    }
  } catch (err) { flash("Couldn't save: " + err.message, "err"); }
  await loadPickups().catch(() => {});
  renderPickups();
});
document.addEventListener("submit", async (e) => {
  const f = e.target.closest("[data-pkok]");
  if (!f) return;
  e.preventDefault();
  try {
    await setDoc(doc(db, "pinpick", f.dataset.pkok), { status: "ok", coach: f.elements.coach.value.trim().slice(0, 60), where: f.elements.where.value.trim().slice(0, 120), decidedBy: auth.currentUser.email, decidedAt: serverTimestamp() }, { merge: true });
    pickApprove = null;
    flash("Approved. The family sees it on My Archers. It's on the By event list.");
  } catch (err) { flash("Couldn't save: " + err.message, "err"); }
  await loadPickups().catch(() => {});
  renderPickups();
});

/* ---------- Archémon orders (coaches with money access) ----------
   shop/archemon: { on, priceFirst, priceExtra, shipFee, maxSets, packText, turnaround, days, links: {"1p","1s",...}, styles: [{name, img, on}] }.
   Families order on archemon.html: the order (cardorders/{id}), photo (cardphotos/{id}) and, for shipping, the address
   (cardaddr/{id}) are saved, then they pay on the Stripe link for their exact amount with the order id attached.
   Here a coach marks it paid, uploads 1–2 versions (cardproofs/{id}) and emails the family the link. The family picks a
   version and approves it (locked: the database rules stop any change to the card or versions) or asks for a tweak.
   Then: Sent to print → Shipped (carrier + tracking) or Ready to pick up at Texas Archery → Delivered / Picked up. */
let shopCfg = {}, cardOrders = [], cardAddrs = {}, shopFilter = "todo", proofFor = null, styleFor = -1, shopStyles = [];
const SHOP_ST = { new: "Not paid yet", paid: "To design", change: "Tweak asked", proof: "Waiting on family", approved: "🔒 Approved · to print",
  printing: "🔒 Printing", shipped: "🔒 Shipped", ready: "🔒 Ready at Texas Archery", done: "Delivered / picked up" };
const SHOP_F = [["todo", "To design", (o) => ["paid", "change"].includes(o.status)], ["new", "Not paid", (o) => o.status === "new"], ["proof", "Waiting on family", (o) => o.status === "proof"],
  ["print", "To print", (o) => ["approved", "printing"].includes(o.status)], ["out", "Shipped / ready", (o) => ["shipped", "ready"].includes(o.status)], ["done", "Done", (o) => o.status === "done"], ["all", "All", () => true]];
const tsDate = (t) => (t && t.toDate ? t.toDate() : null);
const shopPrice = (n, ship) => Math.round(((+shopCfg.priceFirst || 0) + (+shopCfg.priceExtra || 0) * Math.max(0, n - 1) + (ship ? (shopCfg.shipFee == null ? 6.99 : +shopCfg.shipFee) : 0)) * 100) / 100;
async function loadShopOrders() {
  try { cardOrders = (await getDocs(collection(db, "cardorders"))).docs.map((d) => ({ id: d.id, ...d.data() })); } catch { cardOrders = []; }
  cardOrders.sort((a, b) => ((b.createdAt && b.createdAt.seconds) || 0) - ((a.createdAt && a.createdAt.seconds) || 0));
  const n = cardOrders.filter(SHOP_F[0][2]).length, badge = $("#shop-badge");
  if (badge) { badge.textContent = n; badge.hidden = !n; }
}
function drawShopLinks() {
  const max = Math.min(Math.max(+$("#shop-max").value || 3, 1), 5), links = shopCfg.links || {};
  const keep = {};
  $$("#shop-links input[data-lk]").forEach((i) => (keep[i.dataset.lk] = i.value));
  const row = (n, ship) => { const k = n + (ship ? "s" : "p"), v = keep[k] ?? links[k] ?? "";
    return `<div class="shop-lrow"><span>${n} set${n > 1 ? "s" : ""} · ${ship ? "shipped" : "pick up"}</span><strong>${money(shopPrice(n, ship))}</strong><input type="url" data-lk="${k}" value="${esc(v)}" placeholder="https://buy.stripe.com/…"><span class="spill ${v ? "spill-paid" : "spill-pending"}">${v ? "✓" : "Needed"}</span></div>`; };
  $("#shop-links").innerHTML = Array.from({ length: max }, (_, i) => row(i + 1, false) + row(i + 1, true)).join("");
}
function drawShopStyles() {
  $("#shop-styles").innerHTML = shopStyles.length ? shopStyles.map((s, i) => `<div class="shop-srow">
      ${s.img ? `<img src="${esc(s.img)}" alt="">` : `<span class="shop-noimg">No picture</span>`}
      <input data-sn="${i}" value="${esc(s.name)}" maxlength="40" placeholder="Style name" aria-label="Style name">
      <button type="button" class="link-btn" data-spic="${i}">${s.img ? "Change picture" : "Add picture"}</button>
      <label class="shop-son"><input type="checkbox" data-son="${i}"${s.on !== false ? " checked" : ""}> Shown</label>
      <button type="button" class="link-btn danger" data-sdel="${i}">Remove</button></div>`).join("") : `<p class="muted-s">No styles yet. Families won't be asked to pick one.</p>`;
}
async function loadShop() {
  if (!canMoney) return;
  try { const s = await getDoc(doc(db, "shop", "archemon")); shopCfg = s.exists() ? s.data() : {}; } catch { shopCfg = {}; }
  $("#shop-on").checked = !!shopCfg.on; $("#shop-p1").value = shopCfg.priceFirst ?? ""; $("#shop-p2").value = shopCfg.priceExtra ?? "";
  $("#shop-ship").value = shopCfg.shipFee ?? ""; $("#shop-max").value = shopCfg.maxSets ?? ""; $("#shop-pack").value = shopCfg.packText || "";
  $("#shop-turn").value = shopCfg.turnaround || ""; $("#shop-days").value = shopCfg.days ?? "";
  shopStyles = (shopCfg.styles || []).map((x) => ({ ...x }));
  $("#shop-links").innerHTML = ""; drawShopLinks(); drawShopStyles();
  const links = Object.values(shopCfg.links || {}).filter(Boolean);
  $("#shop-state").textContent = `${shopCfg.on ? "On: families can order" : "Off: families can't order"}${links.some((l) => /\/test_/.test(l)) ? " · Stripe test mode" : ""}${!shopCfg.priceFirst ? " · no price yet" : ""}`;
  if (!shopCfg.priceFirst || !links.length) $("#shop-settings").open = true;
  await loadShopOrders();
  if (cardOrders.some((o) => o.delivery === "ship")) {
    try { cardAddrs = Object.fromEntries((await getDocs(collection(db, "cardaddr"))).docs.map((d) => [d.id, d.data()])); } catch { cardAddrs = {}; }
  }
  renderShop();
}
const addrText = (a) => a ? [a.name, a.line1, a.line2, `${a.city}, ${a.state} ${a.zip}`].filter(Boolean).join(", ") : "";
function renderShop() {
  const f = SHOP_F.find((x) => x[0] === shopFilter) || SHOP_F[0];
  $("#shop-filters").innerHTML = SHOP_F.map(([k, label, fn]) => `<button type="button" class="chip" data-shopf="${k}" aria-pressed="${k === shopFilter}">${label} <span class="muted-s">${cardOrders.filter(fn).length}</span></button>`).join("");
  const paid = cardOrders.filter((o) => o.status !== "new");
  $("#shop-total").textContent = `${paid.length} paid order${paid.length === 1 ? "" : "s"} · ${paid.reduce((n, o) => n + (o.sets || 1), 0)} sets · ${money(paid.reduce((n, o) => n + (+o.paidAmount || 0), 0)) || "$0"} taken`;
  const rows = cardOrders.filter(f[2]);
  const days = +shopCfg.days || 21;
  const btn = (attr, label, cls = "btn-outline") => `<button type="button" class="btn ${cls} btn-sm" ${attr}>${label}</button>`;
  $("#shop-body").innerHTML = rows.length ? rows.map((o) => {
    const made = tsDate(o.createdAt), appr = tsDate(o.approvedAt), ship = o.delivery === "ship";
    const ready = appr ? new Date(appr.getTime() + days * 864e5) : null;
    const act = { new: btn(`data-sp-paid="${o.id}"`, "Mark paid", "btn-red") + ` <button type="button" class="link-btn danger" data-sp-del="${o.id}">Delete</button>`,
      paid: btn(`data-sp-proof="${o.id}"`, "Upload versions &amp; email", "btn-red"), change: btn(`data-sp-proof="${o.id}"`, "Upload new versions &amp; email", "btn-red"),
      proof: btn(`data-sp-proof="${o.id}"`, "Upload new versions") + ` <button type="button" class="link-btn" data-sp-mail="${o.id}">Email again</button>`,
      approved: btn(`data-sp-next="${o.id}" data-to="printing"`, "Sent to print"),
      printing: ship ? `<span class="shop-ship"><select data-sp-car="${o.id}" aria-label="Carrier"><option>USPS</option><option>UPS</option><option>FedEx</option></select><input data-sp-trk="${o.id}" placeholder="Tracking number" aria-label="Tracking number">${btn(`data-sp-ship="${o.id}"`, "Mark shipped", "btn-red")}</span>`
        : btn(`data-sp-next="${o.id}" data-to="ready"`, "Ready at Texas Archery", "btn-red"),
      shipped: btn(`data-sp-next="${o.id}" data-to="done"`, "Delivered"), ready: btn(`data-sp-next="${o.id}" data-to="done"`, "Picked up"), done: "" }[o.status] || "";
    const extra = o.status === "change" ? `<div class="muted-s">Closest: ${o.closest && o.closest !== "none" ? "Version " + esc(o.closest) : "neither"} · “${esc(o.changeNote || "")}”</div>`
      : appr ? `<div class="muted-s">Version ${esc(o.approvedVersion || "A")} approved ${fmtDate(appr)} by ${esc(o.approvedName || "")}${["approved", "printing"].includes(o.status) && ready ? ` · ready about ${fmtDate(ready)}` : ""}</div>` : "";
    const trk = o.tracking ? `<div class="muted-s">${esc(o.carrier || "")} ${esc(o.tracking)}</div>` : "";
    return `<tr>
      <td><strong>${esc(o.cardName)}</strong><div class="muted-s">${esc(o.archer)} · <a href="mailto:${esc(o.email)}">${esc(o.email)}</a></div>${o.notes ? `<div class="muted-s">“${esc(o.notes)}”</div>` : ""}</td>
      <td>${o.sets || 1} set${(o.sets || 1) > 1 ? "s" : ""}${(o.styles || []).length ? ` · ${esc(o.styles.join(" + "))}` : ""}<div class="muted-s">${money(o.total)}${made ? " · " + fmtDate(made) : ""} · Order ${esc(o.id)}</div></td>
      <td>${o.status === "new" ? `<span class="spill spill-pending">Not marked paid</span><div class="muted-s">Look for ${esc(o.id)} in Stripe</div>` : `<span class="spill spill-paid">✓ ${money(o.paidAmount) || "Paid"}</span>`}</td>
      <td><button type="button" class="link-btn" data-sp-photo="${o.id}">Photo ↓</button> · <a href="archemon.html?order=${encodeURIComponent(o.id)}" target="_blank" rel="noopener">Family page ↗</a>
        <div class="muted-s">${ship ? "📦 Ship: " + esc(addrText(cardAddrs[o.id]) || "address saved") : "Pick up at Texas Archery"}</div></td>
      <td>${SHOP_ST[o.status] || esc(o.status)}${extra}${trk}</td>
      <td>${act}</td></tr>`;
  }).join("") : `<tr><td colspan="6" class="empty">No orders here.</td></tr>`;
}
const proofMail = (o, n) => {
  const link = `https://teamspiderx.com/archemon.html?order=${o.id}`;
  const body = `Hi! ${n > 1 ? `Here are ${n} versions` : "Here's a version"} of ${o.cardName}'s Archémon card:\n${link}\n\n${n > 1 ? "Pick your favorite and approve it" : "Approve it"}, or ask for a tweak on that page. Please check the name, spelling and photo.\nOnce you approve, the card can't be changed and goes to print. It's ${o.delivery === "ship" ? "shipped" : "ready to pick up at Texas Archery"} about ${shopCfg.turnaround || "2–3 weeks"} after you approve.\n\nThank you!\nTeam SPIDERx`;
  return `mailto:${encodeURIComponent(o.email)}?subject=${encodeURIComponent(`${o.cardName}'s Archémon card is ready to review`)}&body=${encodeURIComponent(body)}`;
};
$("#shop-max").addEventListener("input", drawShopLinks);
["#shop-p1", "#shop-p2", "#shop-ship"].forEach((s) => $(s).addEventListener("input", () => { shopCfg = { ...shopCfg, priceFirst: +$("#shop-p1").value || 0, priceExtra: +$("#shop-p2").value || 0, shipFee: $("#shop-ship").value === "" ? 6.99 : +$("#shop-ship").value }; drawShopLinks(); }));
$("#shop-style-add").addEventListener("click", () => { shopStyles.push({ name: "", img: "", on: true }); drawShopStyles(); });
$("#shop-styles").addEventListener("input", (e) => { const i = e.target.dataset.sn; if (i != null) shopStyles[+i].name = e.target.value; });
$("#shop-styles").addEventListener("change", (e) => { const i = e.target.dataset.son; if (i != null) shopStyles[+i].on = e.target.checked; });
$("#shop-styles").addEventListener("click", (e) => {
  const pic = e.target.dataset.spic, del = e.target.dataset.sdel;
  if (pic != null) { styleFor = +pic; $("#shop-style-file").value = ""; $("#shop-style-file").click(); }
  if (del != null) { shopStyles.splice(+del, 1); drawShopStyles(); }
});
$("#shop-style-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file || styleFor < 0) return;
  try {
    const { loadImage, toCanvas, canvasToJpeg } = await cardMaker();
    shopStyles[styleFor].img = canvasToJpeg(toCanvas(await loadImage(file), 360), 80000);
    drawShopStyles();
  } catch (err) { flash("Couldn't open that picture: " + err.message, "err"); }
});
$("#shop-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const links = {};
  for (const i of $$("#shop-links input[data-lk]")) {
    const v = i.value.trim();
    if (v && !/^https:\/\/buy\.stripe\.com\//.test(v)) { i.focus(); return flash("Stripe links should start with https://buy.stripe.com/", "err"); }
    if (v) links[i.dataset.lk] = v;
  }
  const num = (s, d) => ($(s).value === "" ? d : +$(s).value);
  const on = $("#shop-on").checked;
  if (on && (!num("#shop-p1", 0) || !links["1p"])) return flash("Add the first-set price and at least the 1-set pick-up link before turning orders on.", "err");
  const st = shopStyles.filter((x) => x.name.trim()).map((x) => ({ name: x.name.trim().slice(0, 40), img: x.img || "", on: x.on !== false }));
  try {
    await setDoc(doc(db, "shop", "archemon"), { on, priceFirst: num("#shop-p1", 0), priceExtra: num("#shop-p2", 0), shipFee: num("#shop-ship", 6.99),
      maxSets: Math.min(Math.max(num("#shop-max", 3), 1), 5), packText: $("#shop-pack").value.trim(), turnaround: $("#shop-turn").value.trim() || "2–3 weeks",
      days: num("#shop-days", 21), links, styles: st, updatedAt: serverTimestamp(), updatedBy: auth.currentUser.email });
    flash(on ? "Saved. Archémon orders are ON: families can order now." : "Saved. Archémon orders are off for families.");
    loadShop();
  } catch (err) { flash("Couldn't save: " + err.message, "err"); }
});
$("#panel-shop").addEventListener("click", async (e) => {
  const chip = e.target.closest("[data-shopf]");
  if (chip) { shopFilter = chip.dataset.shopf; return renderShop(); }
  const t = e.target.closest("[data-sp-paid],[data-sp-del],[data-sp-proof],[data-sp-mail],[data-sp-next],[data-sp-photo],[data-sp-ship]");
  if (!t) return;
  const id = t.dataset.spPaid || t.dataset.spDel || t.dataset.spProof || t.dataset.spMail || t.dataset.spNext || t.dataset.spPhoto || t.dataset.spShip;
  const o = cardOrders.find((x) => x.id === id);
  if (!o) return;
  try {
    if (t.dataset.spPaid) {
      if (!confirm(`Mark ${o.cardName}'s order paid (${money(o.total)})? Check Stripe first: the payment shows order ${o.id}.`)) return;
      await setDoc(doc(db, "cardorders", id), { status: "paid", paidAt: serverTimestamp(), paidBy: auth.currentUser.email, paidAmount: +o.total || 0 }, { merge: true });
      flash(`${o.cardName}: marked paid. Next: design the card and upload 1–2 versions.`);
    } else if (t.dataset.spDel) {
      if (!confirm(`Delete ${o.cardName}'s unpaid order, photo and address?`)) return;
      const b = writeBatch(db);
      b.delete(doc(db, "cardorders", id)); b.delete(doc(db, "cardphotos", id)); b.delete(doc(db, "cardaddr", id));
      await b.commit();
      flash("Order deleted.");
    } else if (t.dataset.spPhoto) {
      const s = await getDoc(doc(db, "cardphotos", id));
      if (!s.exists()) return flash("No photo saved with this order.", "err");
      const a = document.createElement("a");
      a.href = s.data().img; a.download = `${o.cardName.replace(/[^\w-]+/g, "-")}-photo.jpg`;
      document.body.appendChild(a); a.click(); a.remove();
      return;
    } else if (t.dataset.spMail) {
      location.href = proofMail(o, o.versions || 1);
      return;
    } else if (t.dataset.spProof) {
      proofFor = o;
      $("#shop-proof-file").value = "";
      flash("Pick 1 or 2 card pictures. The first is Version A, the second Version B.");
      $("#shop-proof-file").click();
      return;
    } else if (t.dataset.spShip) {
      const trk = (($$(`[data-sp-trk="${id}"]`)[0] || {}).value || "").trim(), car = ($$(`[data-sp-car="${id}"]`)[0] || {}).value || "USPS";
      if (!trk) return flash("Enter the tracking number first.", "err");
      await setDoc(doc(db, "cardorders", id), { status: "shipped", carrier: car, tracking: trk.slice(0, 60), shipAt: serverTimestamp() }, { merge: true });
      flash(`${o.cardName}: shipped. The tracking number shows on their order page.`);
    } else if (t.dataset.spNext) {
      const to = t.dataset.to, at = { printing: "printAt", ready: "readyAt", done: "doneAt" }[to];
      await setDoc(doc(db, "cardorders", id), { status: to, [at]: serverTimestamp() }, { merge: true });
      flash(`${o.cardName}: ${SHOP_ST[to].replace("🔒 ", "")}.`);
    }
    await loadShopOrders(); renderShop();
  } catch (err) { flash("Couldn't save: " + err.message, "err"); }
});
$("#shop-proof-file").addEventListener("change", async (e) => {
  const files = [...e.target.files].slice(0, 2), o = proofFor;
  if (!files.length || !o) return;
  try {
    flash(`Uploading ${files.length} version${files.length > 1 ? "s" : ""}…`);
    const { loadImage, toCanvas, canvasToJpeg } = await cardMaker();
    const imgs = [];
    for (const f of files) imgs.push(canvasToJpeg(toCanvas(await loadImage(f), 1200), 440000));
    await setDoc(doc(db, "cardproofs", o.id), { vA: imgs[0], vB: imgs[1] || "", round: (o.rounds || 0) + 1, at: serverTimestamp(), by: auth.currentUser.email });
    await setDoc(doc(db, "cardorders", o.id), { status: "proof", proofAt: serverTimestamp(), rounds: (o.rounds || 0) + 1, versions: imgs.length }, { merge: true });
    flash(`${imgs.length} version${imgs.length > 1 ? "s" : ""} saved for ${o.cardName}. Your email is opening: send it to the family.`);
    location.href = proofMail(o, imgs.length);
    await loadShopOrders(); renderShop();
  } catch (err) { flash("Couldn't upload: " + err.message, "err"); }
});

// Unlink an Eyes on Score code from an archer (saved on the wrong archer).
$("#a-eos").addEventListener("click", async (e) => {
  const k = e.target.dataset.eosUnlink, id = $("#a-eos").dataset.id;
  if (!k || !id) return;
  try {
    await setDoc(doc(db, "roster", id), { eosKeys: arrayRemove(k), eosNot: arrayUnion(k) }, { merge: true });
    const a = roster.find((r) => r.id === id);
    if (a) { a.eosKeys = (a.eosKeys || []).filter((x) => x !== k); a.eosNot = [...(a.eosNot || []), k]; }
    e.target.closest(".eos-code").remove();
    flash("Code unlinked. It won't be linked to this archer again.");
  } catch (err) { flash("Couldn't unlink: " + err.message, "err"); }
});

/* Texas 4-H: read the results PDF (link or upload), check our archers, then save to Results.
   Also works by hand: add each archer's class, score and place. */
const fourh = { rows: [], pick: [], date: "", loc: "", src: "" };
const FH_BOWS = ["Compound Aided", "Compound Unaided", "Barebow", "Recurve", "NASP"];
const FH_DIVS = ["Junior", "Intermediate", "Senior"];
function fourhRender() {
  const box = $("#fourh-review");
  box.hidden = false;
  const opts = (list, v) => list.map((x) => `<option${x === v ? " selected" : ""}>${esc(x)}</option>`).join("");
  const rosterOpts = roster.filter((a) => a.firstName).slice().sort((a, b) => rosterName(a).localeCompare(rosterName(b)))
    .map((a) => `<option value="${esc(a.id)}">${esc(rosterName(a))}</option>`).join("");
  box.innerHTML = `
    <div class="fh-meta"><label><span class="tfaa-label">Date of the match</span><input id="fourh-date" type="date" value="${esc(fourh.date)}"></label>
      <label><span class="tfaa-label">Location (optional)</span><input id="fourh-loc" type="text" value="${esc(fourh.loc)}"></label>
      ${fourh.date && fourh.rows.length ? `<span class="muted-s">Date is a guess from when the PDF was made: check it.</span>` : ""}</div>
    <p class="muted-s" style="margin:12px 0 6px">${fourh.rows.length ? `Read ${fourh.rows.length} archers from ${esc(fourh.src)}. ` : ""}${fourh.pick.filter((x) => x.on).length} SPIDERx archer${fourh.pick.filter((x) => x.on).length === 1 ? "" : "s"} will be saved. Check the boxes, fix anything that's off, then save.</p>
    <div class="table-wrap"><table class="ctable fh-table">
      <thead><tr><th></th><th>Archer</th><th>Bow class</th><th>Division</th><th>1st year</th><th>Score</th><th>Place</th><th>Of</th></tr></thead>
      <tbody>${fourh.pick.map((x, i) => `<tr data-fh="${i}">
        <td><input type="checkbox" data-k="on"${x.on ? " checked" : ""} aria-label="Save this archer"></td>
        <td><strong>${esc(x.rosterName)}</strong>${x.listedAs ? `<div class="muted-s">listed as “${esc(x.listedAs)}”${x.maybe ? " · possible match" : ""}</div>` : ""}${x.county ? `<div class="muted-s">${esc(x.county)} County</div>` : ""}</td>
        <td><select data-k="bow">${opts(FH_BOWS, x.bow)}</select></td>
        <td><select data-k="division">${opts(FH_DIVS, x.division)}</select></td>
        <td><input type="checkbox" data-k="firstYear"${x.firstYear ? " checked" : ""} aria-label="First year"></td>
        <td><input type="number" data-k="score" min="0" max="600" value="${x.score}" style="width:76px"></td>
        <td><input type="number" data-k="place" min="1" value="${x.place || ""}" style="width:64px"></td>
        <td><input type="number" data-k="of" min="1" value="${x.of || ""}" style="width:64px"></td></tr>`).join("") || `<tr><td colspan="8" class="muted-s">No SPIDERx archers yet. ${fourh.rows.length ? "None of our roster names are in this PDF." : "Add them below."}</td></tr>`}</tbody>
    </table></div>
    <div class="fh-add"><select id="fh-add-who"><option value="">+ Add an archer by hand…</option>${rosterOpts}</select></div>
    <div class="tfaa-foot"><span class="muted-s">Places are worked out within each class from the whole PDF. A Junior first-year score of 300 or less counts as the 9m round (no pins).</span>
      <button id="fourh-save" class="btn btn-red" type="button">Save to Results</button></div>`;
}
async function fourhRead(file, link) {
  $("#fourh-note").textContent = "Reading the PDF…";
  try {
    if (!roster.length) await loadRoster();
    const bytes = file ? new Uint8Array(await file.arrayBuffer()) : await fourhPdfFromLink(link);
    const parsed = await parseFourhPdf(bytes);
    const rows = fourhRank(parsed);
    if (!rows.length) throw new Error("no score rows found in it. You can type the scores by hand instead.");
    fourh.rows = rows;
    fourh.pick = [];
    fourh.src = file ? file.name : "the PDF";
    fourh.date = fourh.date || parsed.made || "";
    const used = new Set();
    for (const r of rows) {
      let a = matchRoster(r.first, r.last), maybe = false;
      if (!a) { const c = roster.filter((x) => eosNameClose(x, r.first, r.last)); if (c.length === 1) { a = c[0]; maybe = true; } }
      if (!a || used.has(a.id + fourhCat(r))) continue;
      used.add(a.id + fourhCat(r));
      const listed = `${r.first} ${r.last}`;
      fourh.pick.push({ id: a.id, rosterName: `${a.firstName} ${a.lastName}`, listedAs: maybe || nameKey(listed, "") !== nameKey(a.firstName, a.lastName) ? listed : "", maybe,
        on: !maybe, county: r.county, bow: r.bow, division: r.division, firstYear: r.firstYear, score: r.score, place: r.place, of: r.of });
    }
    if (!$("#fourh-name").value.trim()) {
      const y = (/(20\d\d)/.exec(file ? file.name : link) || [])[1] || (fourh.date || "").slice(0, 4);
      $("#fourh-name").value = `${y ? y + " " : ""}Texas 4-H Indoor Archery Match`;
    }
    $("#fourh-note").textContent = `Read ${fourh.src}.`;
    fourhRender();
  } catch (err) {
    $("#fourh-note").textContent = "The PDF is read as soon as you add it.";
    flash("Couldn't read the 4-H PDF: " + err.message, "err");
  }
}
$("#fourh-file").addEventListener("change", () => { const f = $("#fourh-file").files[0]; if (f) { $("#fourh-link").value = ""; fourhRead(f, ""); } });
const fourhLinkGo = () => { const v = $("#fourh-link").value.trim(); if (/^https?:\/\/\S+\.pdf(\?.*)?$/i.test(v)) { $("#fourh-file").value = ""; fourhRead(null, v); } };
$("#fourh-link").addEventListener("change", fourhLinkGo);
$("#fourh-link").addEventListener("paste", () => setTimeout(fourhLinkGo, 0));
const fhDrop = $("#fourh-drop");
["dragenter", "dragover"].forEach((ev) => fhDrop.addEventListener(ev, (e) => { e.preventDefault(); fhDrop.classList.add("over"); }));
["dragleave", "drop"].forEach((ev) => fhDrop.addEventListener(ev, () => fhDrop.classList.remove("over")));
fhDrop.addEventListener("drop", (e) => {
  e.preventDefault();
  const f = [...(e.dataTransfer.files || [])].find((x) => /pdf$/i.test(x.type) || /\.pdf$/i.test(x.name));
  if (!f) return flash("Drop a PDF file.", "err");
  $("#fourh-link").value = "";
  fourhRead(f, "");
});
$("#fourh-manual").addEventListener("click", async () => {
  if (!roster.length) await loadRoster().catch(() => {});
  if (!$("#fourh-name").value.trim()) $("#fourh-name").value = `${new Date().getFullYear()} Texas 4-H Indoor Archery Match`;
  fourhRender();
});
$("#fourh-review").addEventListener("input", (e) => {
  if (e.target.id === "fourh-date") fourh.date = e.target.value;
  if (e.target.id === "fourh-loc") fourh.loc = e.target.value;
});
$("#fourh-review").addEventListener("change", (e) => {
  if (e.target.id === "fh-add-who") {
    const a = roster.find((x) => x.id === e.target.value);
    if (!a) return;
    fourh.pick.push({ id: a.id, rosterName: `${a.firstName} ${a.lastName}`, listedAs: "", on: true, county: "", bow: lbBow(a.division) === "Compound" ? "Compound Aided" : lbBow(a.division) || "Recurve",
      division: "Junior", firstYear: false, score: 0, place: "", of: "" });
    return fourhRender();
  }
  const tr = e.target.closest("tr[data-fh]");
  if (!tr) return;
  const x = fourh.pick[+tr.dataset.fh], k = e.target.dataset.k;
  if (!x || !k) return;
  x[k] = e.target.type === "checkbox" ? e.target.checked : e.target.type === "number" ? (e.target.value === "" ? "" : +e.target.value) : e.target.value;
  // Class or score changed and the PDF was read: work the place out again from the whole PDF.
  if (fourh.rows.length && ["bow", "division", "firstYear", "score"].includes(k)) {
    const peers = fourh.rows.filter((r) => r.bow === x.bow && r.division === x.division && r.firstYear === x.firstYear && !(nameKey(`${r.first} ${r.last}`, "") === nameKey(x.listedAs || x.rosterName, "")));
    x.of = peers.length + 1;
    x.place = peers.filter((r) => r.score > (+x.score || 0)).length + 1;
    fourhRender();
  }
});
document.addEventListener("click", async (e) => {
  if (e.target.id !== "fourh-save") return;
  const name = $("#fourh-name").value.trim(), date = $("#fourh-date").value, link = $("#fourh-link").value.trim();
  if (!name) { $("#fourh-name").focus(); return flash("Give the tournament a name.", "err"); }
  if (!date) { $("#fourh-date").focus(); return flash("Pick the date of the match (the 4-H PDF doesn't list it).", "err"); }
  const keep = fourh.pick.filter((x) => x.on && +x.score > 0);
  if (!keep.length) return flash("Check at least one archer with a score.", "err");
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50);
  const id = `4h-${date}-${slug}`;
  const t = { id, source: "4h", extId: link, name: /\b4-?h\b/i.test(name) ? name : `${name} (4-H)`, location: $("#fourh-loc").value.trim(), startDate: date, endDate: "" };
  const rows = keep.map((x) => {
    const short = x.division === "Junior" && x.firstYear && +x.score <= 300;
    return { name: x.rosterName, cat: fourhCat({ ...x, short }), target: "", total: +x.score, inner: 0, tens: 0, arrows: short ? 30 : 60,
      rank: +x.place || null, of: +x.of || null, key: nameKey(x.rosterName, ""), ...(x.listedAs ? { listedAs: x.listedAs } : {}) };
  });
  const btn = e.target;
  btn.disabled = true;
  try {
    await setDoc(doc(db, "tournaments", id), { source: "4h", extId: link, link, name: t.name, location: t.location, startDate: date, endDate: "", org: "4h",
      addedBy: auth.currentUser.email, addedAt: serverTimestamp() });
    await publishResults(t, [{ name: "Results", innerLabel: "Xs", rows }]);
    flash(`Saved ${t.name}: ${rows.length} archer${rows.length === 1 ? "" : "s"}.`);
    fourh.rows = []; fourh.pick = []; fourh.date = ""; fourh.loc = ""; fourh.src = "";
    $("#fourh-note").textContent = "The PDF is read as soon as you add it.";
    $("#fourh-review").hidden = true; $("#fourh-review").innerHTML = "";
    ["#fourh-link", "#fourh-name"].forEach((s) => { $(s).value = ""; });
    $("#fourh-file").value = "";
    await loadTournaments();
    showResults(id);
  } catch (err) { flash("Couldn't save: " + err.message, "err"); }
  finally { btn.disabled = false; }
});

/* ---------------- Stats (coaches only): every archer's season side by side ----------------
   Counted from the same results as the public Results page (plus adults' private results). Results are matched
   to the roster by name with spaces, dashes and case ignored, so "El Abid" and "El-Abid" count as one archer.
   Names that match nobody on the roster are listed so a coach can fix the spelling. */
let stPubs = null, stSort = { k: "t", dir: -1 };
async function loadStats() {
  const box = $("#st-body");
  if (!roster.length) { try { await loadRoster(); } catch { /* */ } }
  if (!stPubs) {
    box.innerHTML = `<tr><td colspan="6" class="empty">Loading results…</td></tr>`;
    const pubs = tfaaBestOnly((await getDocs(collection(db, "results"))).docs.map((d) => { try { return JSON.parse(d.data().data); } catch { return null; } })
      .filter((p) => p && p.id && p.startDate && Array.isArray(p.sections) && p.status !== "live"));
    const ids = new Set(pubs.map((p) => p.id));
    for (const a of roster.filter(isAdultRec)) {
      try { const sn = await getDoc(doc(db, "presults", a.id)); if (sn.exists()) for (const e of JSON.parse(sn.data().data || "{}").entries || []) if (e && e.id && e.startDate && Array.isArray(e.sections) && !ids.has(e.id)) { ids.add(e.id); pubs.push(e); } } catch { /* none */ }
    }
    stPubs = pubs;
    const years = [...new Set(pubs.map((p) => p.startDate.slice(0, 4)))].sort().reverse();
    const now = String(new Date().getFullYear());
    if (!years.includes(now)) years.unshift(now);
    $("#st-year").innerHTML = years.map((y) => `<option>${y}</option>`).join("");
  }
  renderStats();
}
function stCompute(year) {
  const today = new Date(), cut = `${+year - 1}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const isNow = +year === today.getFullYear();
  const byKey = new Map(roster.filter((a) => a.firstName).map((a) => [nameKey(a.firstName, a.lastName), a]));
  const per = new Map(), unmatched = new Map();
  let tours = 0;
  const get = (k) => per.get(k) || (per.set(k, { t: 0, prev: 0, g: 0, s: 0, b: 0, top10: 0, pct: 0, pn: 0, pts: 0, last: "", cat: "" }), per.get(k));
  for (const p of stPubs) {
    const y = p.startDate.slice(0, 4);
    const inYear = y === year, inPrev = y === String(+year - 1) && (!isNow || p.startDate <= cut);
    if (!inYear && !inPrev) continue;
    if (inYear) tours++;
    const br = p.sections.find((s) => s.bracket && s.rows.length), main = p.sections[p.sections.length - 1];
    const all = p.sections.flatMap((s) => s.rows);
    const names = new Map();
    for (const r of all) { const k = nameKey(r.name, ""); if (k && !names.has(k)) names.set(k, r.name); }
    for (const [k, nm] of names) {
      if (!byKey.has(k)) { if (inYear) unmatched.set(nm, (unmatched.get(nm) || 0) + 1); continue; }
      const o = get(k);
      if (inPrev) { o.prev++; continue; }
      o.t++;
      const same = (r) => nameKey(r.name, "") === k;
      const bro = br && br.rows.find(same), mr = main.rows.find(same) || all.find(same);
      const rk = (bro && bro.rank) || (mr && mr.rank) || null, of = mr && mr.of;
      if (rk === 1) o.g++; else if (rk === 2) o.s++; else if (rk === 3) o.b++;
      if (rk && rk <= 10) o.top10++;
      if (rk && of > 1) { o.pct += 1 - (rk - 1) / (of - 1); o.pn++; }
      const sc = p.sections.filter((s) => !s.bracket).flatMap((s) => s.rows).filter((r) => same(r) && r.arrows && r.total);
      if (sc.length) o.pts += Math.max(...sc.map((r) => r.total));
      if (p.startDate > o.last) { o.last = p.startDate; o.cat = (mr && mr.cat) || ""; }
    }
  }
  const rows = [...byKey].map(([k, a]) => { const o = per.get(k) || { t: 0, prev: 0, g: 0, s: 0, b: 0, top10: 0, pn: 0, pct: 0, pts: 0, last: "", cat: "" };
    return { a, ...o, beat: o.pn ? Math.round(o.pct / o.pn * 100) : null, bow: lbBow(a.division) || lbBow(o.cat) || "Other" }; });
  return { rows, unmatched, tours, isNow };
}
const stDate = (s) => s ? fmtDate(new Date(s + "T12:00:00"), false) : "—";
function renderStats() {
  if (!stPubs) return;
  const year = $("#st-year").value, { rows, unmatched, tours, isNow } = stCompute(year);
  const shot = rows.filter((r) => r.t);
  const today = new Date(), daysAgo = (s) => s ? Math.floor((today - new Date(s + "T12:00:00")) / 864e5) : 1e9;
  const month = `${year}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  const quiet = isNow ? shot.filter((r) => daysAgo(r.last) > 75).sort((x, y) => x.last.localeCompare(y.last)) : [];
  const tile = (n, l, s) => `<div class="st-tile"><b>${n}</b><span>${l}</span><small>${s}</small></div>`;
  $("#st-tiles").innerHTML = tile(tours, "Tournaments", isNow ? `${year} so far` : year) + tile(shot.length, "Archers shot", "in at least one")
    + (isNow ? tile(shot.filter((r) => r.last.startsWith(month)).length, "Shot this month", today.toLocaleDateString("en-US", { month: "long" })) + tile(quiet.length, "Quiet lately", "no tournament in 75+ days")
      : tile(shot.reduce((t, r) => t + r.g, 0), "1st places", "all archers") + tile(shot.reduce((t, r) => t + r.g + r.s + r.b, 0), "Podiums", "1st, 2nd or 3rd"));
  // Filters
  const q = norm($("#st-search").value), bow = $("#st-bow").value, age = $("#st-age").value, showAll = $("#st-all").checked;
  let list = rows.filter((r) => (showAll || r.t) && (!bow || r.bow === bow) && (!age || (age === "adult") === isAdultRec(r.a))
    && (!q || norm(`${r.a.firstName} ${r.a.lastName} ${r.a.division}`).includes(q)));
  const val = { name: (r) => norm(r.a.lastName + r.a.firstName), t: (r) => r.t, med: (r) => r.g * 1e4 + r.s * 100 + r.b, top10: (r) => r.top10, beat: (r) => r.beat ?? -1, last: (r) => r.last || "" }[stSort.k];
  list.sort((x, y) => { const a = val(x), b = val(y); const c = a < b ? -1 : a > b ? 1 : 0; return (c * stSort.dir) || norm(x.a.lastName).localeCompare(norm(y.a.lastName)); });
  $$(".st-table th[data-sort]").forEach((th) => th.setAttribute("aria-sort", th.dataset.sort === stSort.k ? (stSort.dir > 0 ? "ascending" : "descending") : "none"));
  const bar = (p) => p == null ? `<span class="muted-s">—</span>` : `<span class="st-bar"><i style="width:${p}%" class="${p >= 80 ? "hi" : p >= 55 ? "mid" : ""}"></i></span><b>${p}%</b>`;
  const delta = (r) => { const d = r.t - r.prev; return `<small class="st-d ${d > 0 ? "up" : d < 0 ? "down" : ""}">${d > 0 ? "+" : ""}${d} vs ${+year - 1}</small>`; };
  window._stList = list; window._stYear = year;
  $("#st-body").innerHTML = list.length ? list.map((r) => `<tr data-st="${esc(r.a.id)}">
      <td><a href="myarchers.html?view=${encodeURIComponent(r.a.id)}" target="_blank" rel="noopener"><strong>${esc(r.a.firstName)} ${esc(r.a.lastName)}</strong></a><span class="rdiv">${esc(r.a.division || r.bow)}</span></td>
      <td><strong>${r.t}</strong>${delta(r)}</td>
      <td class="st-med"><span class="g">●${r.g}</span> <span class="s">●${r.s}</span> <span class="b">●${r.b}</span></td>
      <td>${r.top10}</td><td class="st-beat">${bar(r.beat)}</td><td>${stDate(r.last)}</td></tr>`).join("")
    : `<tr><td colspan="6" class="empty">No archers match.</td></tr>`;
  $("#st-foot").textContent = `Showing ${list.length} of ${shot.length} who shot in ${year}${showAll ? " (plus roster archers with none)" : ""}. "vs ${+year - 1}" counts last year's tournaments${isNow ? " up to today's date" : ""}. Avg. field beaten: 100% = won, 0% = last place.`;
  // Side cards
  const card = (title, items, note = "", cls = "") => `<section class="st-card ${cls}"><h4>${title}</h4>${items.length ? items.map(([a, b]) => `<div class="st-li"><span>${a}</span><b>${b}</b></div>`).join("") : `<p class="muted-s">None yet.</p>`}${note ? `<p class="muted-s">${note}</p>` : ""}</section>`;
  const nm = (r) => `<a href="myarchers.html?view=${encodeURIComponent(r.a.id)}" target="_blank" rel="noopener">${esc(r.a.firstName)} ${esc(r.a.lastName)}</a>`;
  const golds = shot.filter((r) => r.g).sort((x, y) => y.g - x.g || y.s - x.s).slice(0, 5);
  const jump = shot.filter((r) => r.t > r.prev).sort((x, y) => (y.t - y.prev) - (x.t - x.prev) || y.t - x.t).slice(0, 5);
  let side = card("Most 1st places", golds.map((r) => [nm(r), r.g]))
    + card(`Biggest jump vs ${+year - 1}`, jump.map((r) => [nm(r), `${r.prev} → ${r.t}`]), `Tournaments shot${isNow ? ", up to the same date each year" : ""}.`);
  if (isNow) side += card("Quiet lately", quiet.slice(0, 8).map((r) => [nm(r), stDate(r.last)]), quiet.length > 8 ? `And ${quiet.length - 8} more. Shot this year, but no tournament in 75+ days.` : "Shot this year, but no tournament in 75+ days.");
  if (unmatched.size) side += card("Not matched to the roster", [...unmatched].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([n, c]) => [esc(n), c]),
    "These names in the results don't match anyone on the roster (spaces, dashes and capitals are already ignored). Usually a nickname or a typo: fix the name on the Roster, or tell me to add a nickname match.", "warn");
  $("#st-side").innerHTML = side;
}
$("#st-year").addEventListener("change", renderStats);
["#st-search", "#st-bow", "#st-age", "#st-all"].forEach((s) => $(s).addEventListener(s === "#st-search" ? "input" : "change", renderStats));
$$(".st-table th[data-sort]").forEach((th) => th.addEventListener("click", () => {
  const k = th.dataset.sort; stSort = stSort.k === k ? { k, dir: -stSort.dir } : { k, dir: k === "name" ? 1 : -1 }; renderStats();
}));
$("#st-export").addEventListener("click", () => {
  const list = window._stList || [], y = window._stYear || "";
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = [["Archer", "Division", `Tournaments ${y}`, `Tournaments ${+y - 1} (same date)`, "1st", "2nd", "3rd", "Top 10", "Avg field beaten %", "Last shot"].map(q).join(",")]
    .concat(list.map((r) => [`${r.a.firstName} ${r.a.lastName}`, r.a.division || "", r.t, r.prev, r.g, r.s, r.b, r.top10, r.beat ?? "", r.last].map(q).join(","))).join("\r\n");
  const u = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const l = document.createElement("a"); l.href = u; l.download = `SPIDERx-stats-${y}.csv`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000);
});

/* ---------------- Import from OrgMyRange ----------------
   OrgMyRange "Current Range Passes or Memberships" reports (CSV). One report per membership type; the type comes
   from the file name (Team ... Yearly / Team ... / Range) and a coach can change it. Each row is matched to roster
   archers by email or phone (a family row can match several archers). Fee-waived and free parent archers are never
   touched; range memberships are ignored. A coach reviews every change before saving. The values each archer had
   before are kept in omPrev so "Undo last OrgMyRange import" can put them back. */
// Range monthly prices (OrgMyRange): one archer $40, a family $65. A family amount goes on one archer only so income adds it once.
const OM_RANGE_FEE = { single: 40, family: 65 };
// Team prices by number of archers on the plan (from the report's file name, e.g. "membership_2_archer").
// 3-archer families who joined at the old price ($60 a month / $600 a year) keep it.
const OM_TEAM_FEE = { monthly: [30, 50, 65], yearly: [300, 500, 650] }, OM_TEAM_OLD3 = { monthly: 60, yearly: 600 };
const OM_TYPES = { yearly: "Team yearly", monthly: "Team monthly", range: "Range monthly", skip: "Skip" };
let omFiles = [], omPlan = [];
function omParseCsv(text) {
  const out = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cur); out.push(row); row = []; cur = ""; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); out.push(row); }
  return out;
}
function omDate(v) {
  v = String(v || "").trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
  if (m) return +m[1] ? `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}` : "";
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(v);
  if (m) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  return "";
}
function omGuess(name, rows) {
  const n = name.toLowerCase();
  if (/range/.test(n)) return "range";
  if (/year/.test(n)) return "yearly";
  if (/team|spider/.test(n)) return "monthly";
  const spans = rows.map((r) => r.exp && r.bought ? (parseYmd(r.exp) - parseYmd(r.bought)) / 864e5 : null).filter((x) => x != null);
  if (!spans.length) return "skip";
  return spans.reduce((a, b) => a + b, 0) / spans.length > 200 ? "yearly" : "monthly";
}
// What a membership is, from its OrgMyRange name, e.g. "NEW TEAM SPIDERX (2 ARCHER) ($50.00)" or
// "NEW SPIDERX RANGE FAMILY MEMBERSHIP DISCOUNT- TEAM SPIDERX ($65.00)". OrgMyRange puts it on each row and in the
// report's "Membership:" line, so the file name no longer matters.
function omKind(title) {
  const t = String(title || "").toUpperCase();
  if (!t.trim()) return null;
  const price = +((/\(\$\s*([\d,]+(?:\.\d+)?)\)/.exec(t) || [])[1] || "").replace(/,/g, "") || null;
  const archers = +((/\(?\s*(\d)\s*ARCHER/.exec(t) || [])[1] || 0);
  const type = /RANGE/.test(t) ? "range" : /YEAR/.test(t) ? "yearly" : /TEAM|SPIDER/.test(t) ? "monthly" : null;
  return type ? { type, archers, family: /FAMILY/.test(t), price, title: String(title).trim() } : null;
}
async function omRead(file) {
  const t = await file.text();
  const grid = omParseCsv(t.replace(/^\uFEFF/, ""));
  const titleRow = grid.find((r) => /^\s*membership\s*:/i.test(r[0] || ""));
  const fileKind = titleRow ? omKind(String(titleRow[0]).replace(/^\s*membership\s*:\s*/i, "")) : null;
  const hi = grid.findIndex((r) => r.some((c) => /^archer$/i.test(c.trim())) && r.some((c) => /expiration/i.test(c)));
  if (hi < 0) {
    // Newer reports have no header row: name, membership, last payment, start, paid through / expires, days, phone, email, …
    const isDate = (v) => !!omDate(v) || /^0000/.test(String(v || "").trim());
    const data = grid.filter((r) => r.length >= 8 && (r[0] || "").trim() && !/^\s*(membership\s*:|current range)/i.test(r[0]) && isDate(r[2]));
    if (!data.length && !fileKind) return { name: file.name, rows: [], bad: true };
    const rows = data.map((r) => {
      const kind = omKind(r[1]) || fileKind;
      const exp = omDate(r[4]), noExp = /^0000/.test(String(r[4] || "").trim());
      return { name: r[0].trim(), bought: omDate(r[2]), start: omDate(r[3]), exp, noExp, badDate: !exp && !noExp,
        phone: String(r[6] || "").replace(/\D/g, "").slice(-10), email: String(r[7] || "").trim().toLowerCase(), kind };
    });
    const k = fileKind || (rows[0] && rows[0].kind) || null;
    return { name: file.name, rows: rows.filter((r) => !r.badDate), badRows: rows.filter((r) => r.badDate), title: k && k.title,
      type: k ? k.type : omGuess(file.name, rows), auto: true, family: k ? k.family : /family/i.test(file.name), archers: k ? k.archers : 0, price: k ? k.price : null };
  }
  const H = grid[hi].map((c) => c.trim().toLowerCase()), col = (k) => H.findIndex((h) => h.startsWith(k));
  const ci = { n: col("archer"), b: col("purchase"), s: col("start"), x: col("expiration"), p: col("phone"), e: col("email") };
  const rows = grid.slice(hi + 1).filter((r) => (r[ci.n] || "").trim()).map((r) => ({
    name: r[ci.n].trim(), bought: omDate(r[ci.b]), start: omDate(r[ci.s]), exp: omDate(r[ci.x]), noExp: /^0000/.test(String(r[ci.x] || "").trim()),
    phone: String(r[ci.p] || "").replace(/\D/g, "").slice(-10), email: String(r[ci.e] || "").trim().toLowerCase() }));
  return { name: file.name, rows, type: omGuess(file.name, rows), family: /family/i.test(file.name), archers: +((/(\d)\s*[_ -]?archer/i.exec(file.name) || [])[1] || 0) };
}
const omWaived = (a) => !!a.feeWaived || a.memberStatus === "waived";
function omBuild() {
  const team = new Map(), range = new Map(), unmatched = [];
  for (const f of omFiles) {
    if (!["yearly", "monthly", "range"].includes(f.type)) continue;
    for (const r0 of f.rows) {
      // Each row's own membership name wins, unless a coach changed this file's type by hand.
      const k = !f.manual && r0.kind ? r0.kind : null;
      const r = r0, type = k ? k.type : f.type, fFam = k ? k.family : f.family, fArch = k ? k.archers : f.archers, price = k ? k.price : (f.manual ? null : f.price);
      const hits = roster.filter((a) => !a.parentArcher && (
        (r.email && [a.email, a.loginEmail].some((x) => String(x || "").trim().toLowerCase() === r.email)) ||
        (r.phone.length === 10 && String(a.phone || "").replace(/\D/g, "").slice(-10) === r.phone)));
      if (!hits.length) { unmatched.push({ ...r, file: f.name }); continue; }
      const into = type === "range" ? range : team;
      const fam = fFam || hits.length > 1;
      // The family amount stays on the sibling who already holds it; otherwise the first by name.
      const feeKey = type === "range" ? "rangeFee" : "teamFee";
      const payer = hits.find((a) => a[feeKey] != null && a[feeKey] !== "") || [...hits].sort((x, y) => norm(x.firstName).localeCompare(norm(y.firstName)))[0];
      for (const a of hits) {
        const cur = into.get(a.id);
        let fee;
        // The price in OrgMyRange's membership name is the amount; the old price tables are only a fallback.
        if (type === "range") fee = a === payer ? (price || (fam ? OM_RANGE_FEE.family : OM_RANGE_FEE.single)) : null;
        else {
          const n = Math.min(Math.max(fArch || hits.length, 1), 3);
          fee = a === payer ? (price || OM_TEAM_FEE[type][n - 1]) : null;
          if (!price && fee != null && n === 3 && +a.teamFee === OM_TEAM_OLD3[type]) fee = OM_TEAM_OLD3[type];
        }
        if (!cur || (r.exp || "9999") > (cur.r.exp || "9999")) into.set(a.id, { a, r, plan: type, file: f.name, fee, fam });
      }
    }
  }
  const items = [];
  let waived = 0;
  for (const id of new Set([...team.keys(), ...range.keys()])) {
    const t = team.get(id), rg = range.get(id), a = (t || rg).a;
    const next = {}, keys = [];
    if (t && omWaived(a)) waived++;
    if (t && !omWaived(a)) {
      const { r, plan } = t, start = r.start || r.bought;
      Object.assign(next, { plan, memberStatus: "verified", paidDate: start || a.paidDate || "", paidThrough: r.exp || "" });
      // Yearly: the membership ends on OrgMyRange's expiration. Monthly: OrgMyRange shows the month paid through;
      // the 12-month membership end stays as it was (or a year from the start if none is set).
      next.expiresDate = plan === "yearly" ? (r.exp || "") : (a.expiresDate && a.expiresDate > start ? a.expiresDate : defaultExpiry(start));
      keys.push("plan", "memberStatus", "paidDate", "expiresDate", "paidThrough");
      // Team amount (money coaches only). A family's amount sits on one archer; the others hold none.
      if (canMoney) { next.teamFee = t.fee; keys.push("teamFee"); }
    }
    // Range monthly: an extra payment on top of the team membership. It never changes team plan, dates or status.
    if (rg) { Object.assign(next, { rangePlan: "monthly", rangeStart: rg.r.start || rg.r.bought || "", rangePaidThrough: rg.r.exp || "" }); keys.push("rangePlan", "rangeStart", "rangePaidThrough");
      // Amounts only for coaches who can see money. A family's $65 sits on one archer; the others hold none.
      if (canMoney) { next.rangeFee = rg.fee; keys.push("rangeFee"); } }
    if (!keys.length) continue;
    const diff = keys.filter((k) => String(a[k] ?? "") !== String(next[k] ?? ""));
    items.push({ a, t, rg, r: (t || rg).r, next, diff, on: diff.length > 0 });
  }
  items.sort((x, y) => (y.diff.length > 0) - (x.diff.length > 0) || norm(x.a.lastName + x.a.firstName).localeCompare(norm(y.a.lastName + y.a.firstName)));
  const missing = roster.filter((a) => !a.parentArcher && !omWaived(a) && !team.has(a.id));
  return { items, unmatched, waived, missing, anyTeam: team.size > 0 };
}
function omRender() {
  const fileRows = omFiles.map((f, i) => `<div class="om-file"><span>${f.title ? `<b>${esc(f.title)}</b> <span class="muted-s">(${esc(f.name)})</span>` : esc(f.name)}${f.bad ? ` <span class="err-s">not an OrgMyRange report</span>` : ` <span class="muted-s">· ${f.rows.length} row${f.rows.length === 1 ? "" : "s"}</span>`}${(f.badRows || []).length ? ` <span class="err-s">· skipped ${f.badRows.map((r) => esc(r.name)).join(", ")}: no paid-through date in the file</span>` : ""}</span>
      <select data-omf="${i}" ${f.bad ? "disabled" : ""}>${Object.entries(OM_TYPES).map(([k, v]) => `<option value="${k}" ${f.type === k ? "selected" : ""}>${v}</option>`).join("")}</select></div>`).join("");
  const b = omBuild(); omPlan = b.items;
  const d = (v) => v ? fmtDate(parseYmd(v)) : "—";
  const PL = { yearly: "Yearly", monthly: "Monthly" };
  const chg = b.items.filter((x) => x.diff.length), same = b.items.filter((x) => !x.diff.length);
  const cell = (x, k, fmt = d) => { if (!(k in x.next)) return `<span class="muted-s">—</span>`; const was = fmt(x.a[k]), now = fmt(x.next[k]); return x.diff.includes(k) ? `<span class="om-was">${esc(was)}</span> → <b>${esc(now)}</b>` : esc(now); };
  const via = (x) => [x.t && x.t.r.name, x.rg && x.rg.r.name].filter(Boolean).filter((v, i, l) => l.indexOf(v) === i).join(", ");
  const row = (x, i) => `<tr><td><input type="checkbox" data-omi="${i}" ${x.on ? "checked" : ""} ${x.diff.length ? "" : "disabled"}></td>
      <td><strong>${esc(x.a.firstName)} ${esc(x.a.lastName)}</strong><span class="rdiv">via ${esc(via(x))}</span></td>
      <td>${cell(x, "plan", (v) => PL[v] || v || "—")}${"teamFee" in x.next ? `<span class="rdiv">${x.diff.includes("teamFee") ? `<span class="om-was">${esc(x.a.teamFee != null ? money(x.a.teamFee) : "no amount")}</span> → ` : ""}${x.next.teamFee != null ? `<b>${money(x.next.teamFee)}${perPlan(x.next.plan)}</b>` : "in family amount"}</span>` : ""}</td><td>${cell(x, "paidDate")}</td><td>${cell(x, "paidThrough")}</td><td>${cell(x, "expiresDate")}</td>
      <td>${!("memberStatus" in x.next) ? `<span class="muted-s">—</span>` : x.diff.includes("memberStatus") ? `<span class="om-was">${esc(x.a.memberStatus || "not confirmed")}</span> → <b>verified</b>` : "verified"}</td>
      <td>${cell(x, "rangePaidThrough")}${"rangeFee" in x.next ? `<span class="rdiv">${x.diff.includes("rangeFee") ? `<span class="om-was">${esc(x.a.rangeFee != null ? money(x.a.rangeFee) + "/mo" : "no amount")}</span> → ` : ""}${x.next.rangeFee != null ? `<b>${money(x.next.rangeFee)}/mo</b>${x.rg.fam ? " family" : ""}` : "in family amount"}</span>` : ""}</td></tr>`;
  const n = omPlan.filter((x) => x.on).length;
  $("#om-save").textContent = n ? `Update ${n} archer${n === 1 ? "" : "s"}` : "Nothing to update";
  $("#om-save").disabled = !n;
  $("#om-body").innerHTML = `<div class="om-files">${fileRows}</div>
    <p class="muted-s">Matched by email or phone. Fee-waived archers keep their team membership as is (${b.waived} matched) and free parent archers are never changed. Range monthly is an extra payment: it only sets the range plan, "Range paid through"${canMoney ? " and the range amount ($40 a month for one archer, $65 for a family)" : ""}, never the team membership.${canMoney ? " Team amounts come from the file name (1, 2 or 3 archers): $30/$50/$65 a month, $300/$500/$650 a year; 3-archer families already at $60/$600 keep that. A family's amount is kept on one archer so income counts it once." : ""}</p>
    <h4>${chg.length} to update</h4>
    ${chg.length ? `<div class="om-scroll"><table class="ctable om-table"><thead><tr><th></th><th>Archer</th><th>Plan</th><th>Start</th><th>Paid through</th><th>Membership ends</th><th>Status</th><th>Range paid through</th></tr></thead>
      <tbody>${b.items.map((x, i) => x.diff.length ? row(x, i) : "").join("")}</tbody></table></div>` : `<p class="muted-s">Everyone matched is already up to date.</p>`}
    ${same.length ? `<details class="om-more"><summary>${same.length} already up to date</summary><p class="muted-s">${same.map((x) => esc(x.a.firstName + " " + x.a.lastName)).join(", ")}</p></details>` : ""}
    ${b.unmatched.length ? `<div class="om-warn"><strong>${b.unmatched.length} OrgMyRange row${b.unmatched.length === 1 ? "" : "s"} matched nobody</strong><p class="muted-s">Fix the phone or email in OrgMyRange or on the Roster, then import again: ${b.unmatched.map((r) => esc(r.name)).join(", ")}</p></div>` : ""}
    ${b.missing.length ? `<details class="om-more"><summary>${b.missing.length} roster archer${b.missing.length === 1 ? " is" : "s are"} in none of these reports (not changed)</summary><p class="muted-s">${b.missing.map((a) => esc(a.firstName + " " + a.lastName)).join(", ")}</p></details>` : ""}`;
}
$("#om-file").addEventListener("change", async (e) => {
  const files = [...e.target.files]; e.target.value = "";
  if (!files.length) return;
  $("#more-dd").open = false;
  if (!roster.length) await loadRoster();
  omFiles = await Promise.all(files.map(omRead));
  omRender();
  $("#om-dialog").showModal();
});
$("#om-body").addEventListener("change", (e) => {
  const s = e.target.closest("[data-omf]");
  if (s) { omFiles[+s.dataset.omf].type = s.value; omFiles[+s.dataset.omf].manual = true; omRender(); return; }
  const c = e.target.closest("[data-omi]");
  if (c) { omPlan[+c.dataset.omi].on = c.checked; const n = omPlan.filter((x) => x.on).length; $("#om-save").textContent = n ? `Update ${n} archer${n === 1 ? "" : "s"}` : "Nothing to update"; $("#om-save").disabled = !n; }
});
$("#om-cancel").addEventListener("click", () => $("#om-dialog").close());
$("#om-save").addEventListener("click", async () => {
  const todo = omPlan.filter((x) => x.on && x.diff.length);
  if (!todo.length) return;
  const btn = $("#om-save"); btn.disabled = true; btn.textContent = "Saving…";
  const importId = "om-" + Date.now().toString(36);
  try {
    let batch = writeBatch(db), n = 0;
    for (const x of todo) {
      const prev = {};
      for (const k of ["plan", "memberStatus", "paidDate", "expiresDate", "paidThrough", "memberCheckedBy", "rangePlan", "rangeStart", "rangePaidThrough"]) prev[k] = x.a[k] ?? null;
      const stamp = "memberStatus" in x.next ? { memberCheckedBy: "OrgMyRange import · " + auth.currentUser.email, memberCheckedAt: serverTimestamp() } : {};
      const nx = { ...x.next };
      const mon = {};
      for (const k of ["teamFee", "rangeFee"]) {
        if (!(k in nx)) continue;
        const fee = nx[k]; delete nx[k];
        if (canMoney && x.diff.includes(k)) { mon[k] = fee == null ? deleteField() : fee; mon[k === "teamFee" ? "omPrevTeamFee" : "omPrevRangeFee"] = x.a[k] ?? null; }
      }
      if (Object.keys(mon).length) batch.set(doc(db, "money", x.a.id), { ...mon, omImportId: importId, updatedAt: serverTimestamp(), updatedBy: auth.currentUser.email }, { merge: true });
      batch.set(doc(db, "roster", x.a.id), { ...nx, ...stamp,
        omPrev: deleteField(), omImportId: importId, omSyncedAt: serverTimestamp() }, { merge: true });
      batch.set(doc(db, "rosterhist", x.a.id), { omPrev: prev, omImportId: importId }, { merge: true });
      if (++n % 400 === 0) { await batch.commit(); batch = writeBatch(db); }
    }
    await batch.commit();
    $("#om-dialog").close();
    await loadRoster(true);
    flash(`Updated ${todo.length} archer${todo.length === 1 ? "" : "s"} from OrgMyRange. Undo is in Roster → More.`);
  } catch (err) { flash("Couldn't save: " + err.message, "err"); btn.disabled = false; btn.textContent = "Try again"; }
});
$("#om-undo").addEventListener("click", async () => {
  $("#more-dd").open = false;
  if (!roster.length) await loadRoster();
  const ids = [...new Set(roster.map((a) => a.omImportId).filter(Boolean))].sort();
  const last = ids[ids.length - 1];
  const hit = roster.filter((a) => last && a.omImportId === last && a.omPrev);
  if (!hit.length) { flash("There's no OrgMyRange import to undo."); return; }
  if (!confirm(`Put back the membership details ${hit.length} archer${hit.length === 1 ? "" : "s"} had before the last OrgMyRange import?`)) return;
  try {
    const batch = writeBatch(db);
    for (const a of hit) {
      const f = { omPrev: deleteField(), omImportId: deleteField(), omSyncedAt: deleteField() };
      for (const [k, v] of Object.entries(a.omPrev)) f[k] = v == null ? deleteField() : v;
      batch.set(doc(db, "roster", a.id), f, { merge: true });
      batch.set(doc(db, "rosterhist", a.id), { omPrev: deleteField(), omImportId: deleteField() }, { merge: true });
      if (canMoney) {
        try { const ms = await getDoc(doc(db, "money", a.id)); const m = ms.exists() ? ms.data() : null;
          if (m && m.omImportId === last) {
            const f2 = { omImportId: deleteField() };
            if ("omPrevRangeFee" in m) { f2.rangeFee = m.omPrevRangeFee == null ? deleteField() : m.omPrevRangeFee; f2.omPrevRangeFee = deleteField(); }
            if ("omPrevTeamFee" in m) { f2.teamFee = m.omPrevTeamFee == null ? deleteField() : m.omPrevTeamFee; f2.omPrevTeamFee = deleteField(); }
            batch.set(doc(db, "money", a.id), f2, { merge: true });
          } } catch { /* */ }
      }
    }
    await batch.commit();
    await loadRoster(true);
    flash(`Undone: ${hit.length} archer${hit.length === 1 ? "" : "s"} are back to their earlier membership details.`);
  } catch (err) { flash("Couldn't undo: " + err.message, "err"); }
});

/* ---------------- Inbox: everything waiting for a coach, in one list ---------------- */
const INBOX_INFO = {
  "gear-badge": ["Gear Swap", "Listings to approve, sold items to hand over or ship, and shop credit to give. Opens the Gear Swap manager."],
  "signup-badge": ["Sign-ups", "Check the payment in OrgMyRange, then mark Paid or Verified."],
  "acc-badge": ["My Archers logins", "Check with the family, tick their archer(s), then approve."],
  "pin-badge": ["Pins", "Parents reported a pin. Check the score and approve."],
  "famt-badge": ["Results", "Tournaments or scores families sent from My Archers."],
  "evreq-badge": ["Upcoming", "Tournaments parents want on the homepage list."],
  "photo-badge": ["Photos", "Player card photos from parents."],
  "accm-badge": ["Roster", "Card accomplishments families added."],
  "creq-badge": ["Coaches", "Someone asked for a coach account."],
  "shop-badge": ["Archémon orders", "Card orders that need a coach."]
};
// Memberships ending within 30 days, past due, or not paying yet, grouped by family.
function memberState() {
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const fams = new Map();
  for (const a of roster) {
    if (a.parentArcher || !a.firstName) continue;
    const k = a.familyId || a.id;
    if (!fams.has(k)) fams.set(k, []);
    fams.get(k).push(a);
  }
  const ending = [], pastDue = [], notPaying = [];
  for (const list of fams.values()) {
    const paying = list.filter((a) => isMember(a) && !omWaived(a));
    const ends = paying.map((a) => parseYmd(expiryOf(a))).filter(Boolean).sort((x, y) => x - y)[0];
    if (ends) { const d = Math.round((ends - t0) / 864e5); if (d <= 30) ending.push({ list: paying, d, date: ends }); }
    const due = paying.map((a) => { const p = a.plan === "monthly" ? rollPaid(parseYmd(a.paidThrough), parseYmd(expiryOf(a))) : null, r = rollPaid(parseYmd(a.rangePaidThrough));
      return [p && p < t0 ? ["Team", p] : null, r && r < t0 ? ["Range", r] : null]; }).flat().filter(Boolean);
    if (due.length) pastDue.push({ list: paying, due: due.sort((x, y) => x[1] - y[1])[0] });
    const np = list.filter((a) => !isMember(a) && !omWaived(a));
    if (np.length) notPaying.push({ list: np });
  }
  ending.sort((x, y) => x.d - y.d);
  return { ending, pastDue, notPaying };
}
function inboxItems() {
  const out = [];
  for (const [id, , , tab, box] of [...ALERTS, ["shop-badge", "", "", "shop", ""]]) {
    const b = document.getElementById(id);
    if (!b || b.hidden || (b.closest(".ctab") || {}).hidden) continue;
    const n = parseInt(b.textContent, 10) || 0;
    if (n) out.push({ n, tab, box, href: id === "gear-badge" ? `gear-manage.html?view=${(typeof gx !== "undefined" && gx.goView) || "todo"}` : "", what: INBOX_INFO[id][0], note: INBOX_INFO[id][1], one: (ALERTS.find((x) => x[0] === id) || [])[1], many: (ALERTS.find((x) => x[0] === id) || [])[2] });
  }
  if (famMsgs.length) out.push({ n: famMsgs.length, tab: "inbox", box: "#msg-box", what: "Messages",
    title: `${famMsgs.length} message${famMsgs.length === 1 ? "" : "s"} from families`, note: famMsgs.slice(0, 2).map((m) => `${msgWho(m)}: “${String(m.text).slice(0, 60)}${String(m.text).length > 60 ? "…" : ""}”`).join(" · ") });
  if (saveFails.length) {
    const fams = new Set(saveFails.map((f) => f.email)).size;
    out.push({ n: saveFails.length, tab: "logins", box: "#sf-box", what: "My Archers", warn: true,
      title: `${saveFails.length} save${saveFails.length === 1 ? "" : "s"} didn't go through for ${fams} famil${fams === 1 ? "y" : "ies"}`,
      note: saveFails.slice(0, 3).map((f) => `${SF_WHERE[f.where] || f.where || "A save"} · ${f.email}`).join(" · ") });
  }
  if (roster.length) {
    const due = payFamilies().filter((f) => f.due);
    if (due.length) out.push({ n: due.length, tab: "payments", box: "#pay-board", what: "Payments", warn: true,
      title: `⏸ ${due.length} famil${due.length === 1 ? "y is" : "ies are"} ready to pause (final notice was a week ago, still not paid)`,
      note: due.slice(0, 3).map((f) => `${famNames(f)} · final notice ${fmtDate(new Date(f.final), false)}`).join(" · ") });
    const m = memberState();
    if (m.ending.length) out.push({ n: m.ending.length, tab: "members", box: "#mem-ending", what: "Memberships", warn: true,
      title: `${m.ending.length} famil${m.ending.length === 1 ? "y" : "ies"}: membership ends within 30 days`,
      note: m.ending.slice(0, 3).map((f) => `${f.list.map((a) => a.firstName).join(", ")} ${f.list[0].lastName} · ${f.d < 0 ? "ended" : "ends"} ${fmtDate(f.date, false)}`).join(" · ") });
    if (m.pastDue.length) out.push({ n: m.pastDue.length, tab: "members", box: "#mem-due", what: "Memberships", warn: true,
      title: `${m.pastDue.length} famil${m.pastDue.length === 1 ? "y is" : "ies are"} past due`, note: "Monthly payment missed (from the OrgMyRange import)." });
  }
  return out;
}
function renderInbox() {
  const items = inboxItems();
  const n = items.reduce((s2, x) => s2 + x.n, 0);
  $("#inbox-n").textContent = n ? `· ${n}` : "";
  $("#inbox-list").innerHTML = items.length ? items.map((x) => `<div class="inbox-item${x.warn ? " is-warn" : ""}">
      <span class="inbox-kind">${esc(x.what)}</span>
      <div class="inbox-txt"><strong>${esc(x.title || `${x.n} ${x.n === 1 ? (x.one || "item") : (x.many || "items")}`)}</strong><span class="muted-s">${esc(x.note)}</span></div>
      ${x.href ? `<a class="btn btn-red btn-sm" href="${esc(x.href)}">Open</a>` : `<button type="button" class="btn ${x.warn ? "btn-outline" : "btn-red"} btn-sm" data-alert-tab="${x.tab}" data-alert-box="${esc(x.box || "")}">Open</button>`}</div>`).join("")
    : `<div class="inbox-empty"><strong>You're all caught up ✓</strong><span class="muted-s">Nothing is waiting for a coach right now.</span></div>`;
}
/* ---------- Messages from families (My Archers → Family → Message the coaches; msgs/{id}) ---------- */
let famMsgs = [];
function msgWho(m) {
  const e = String(m.email || "").toLowerCase();
  const kids = roster.filter((a) => [a.email, a.loginEmail, a.parentEmail].some((x) => String(x || "").toLowerCase() === e));
  return kids.length ? `${kids[0].lastName || ""} family (${kids.map((a) => a.firstName).join(", ")})` : e;
}
async function loadMsgs() {
  const snap = await getDocs(query(collection(db, "msgs"), where("status", "==", "new")));
  famMsgs = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((x, y) => ((y.createdAt && y.createdAt.seconds) || 0) - ((x.createdAt && x.createdAt.seconds) || 0));
  renderMsgs();
}
function renderMsgs() {
  const box = $("#msg-box"); if (!box) return;
  box.hidden = !famMsgs.length;
  $("#msg-n").textContent = famMsgs.length ? `· ${famMsgs.length}` : "";
  $("#msg-list").innerHTML = famMsgs.map((m) => {
    const when = m.createdAt && m.createdAt.seconds ? new Date(m.createdAt.seconds * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
    const subj = encodeURIComponent(`Team SPIDERx: ${m.about || "your message"}`);
    return `<div class="msg-item"><div class="msg-head"><strong>${esc(msgWho(m))}</strong><span class="muted-s">${esc(m.email)} · about ${esc(m.about || "—")} · ${esc(when)}</span></div>
      <p class="msg-text">${esc(m.text)}</p>
      <div class="row-actions"><a class="btn btn-red btn-sm" href="mailto:${esc(m.email)}?subject=${subj}">Reply by email</a><button type="button" class="link-btn" data-msg-done="${esc(m.id)}">Mark done</button></div></div>`;
  }).join("");
  if (typeof renderInbox === "function" && $("#inbox-list")) { try { renderInbox(); groupState(); } catch { /* */ } }
}
document.addEventListener("click", async (ev) => {
  const b = ev.target.closest("[data-msg-done]");
  if (!b) return;
  b.disabled = true;
  try {
    await setDoc(doc(db, "msgs", b.dataset.msgDone), { status: "done", doneBy: auth.currentUser.email, doneAt: serverTimestamp() }, { merge: true });
    famMsgs = famMsgs.filter((m) => m.id !== b.dataset.msgDone);
    renderMsgs();
    flash("Marked done.");
  } catch (err) { b.disabled = false; flash("Couldn't save: " + err.message, "err"); }
});
async function loadInbox() {
  renderInbox();
  if (!roster.length) { try { await loadRoster(); } catch { /* */ } }
  renderInbox(); groupState();
}
$("#inbox-list").addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-alert-tab]");
  if (!b) return;
  openTab(b.dataset.alertTab);
  const box = b.dataset.alertBox;
  setTimeout(() => { const el = box && document.querySelector(box); if (el && !el.hidden) el.scrollIntoView({ behavior: "smooth", block: "start" }); }, 400);
});

/* ---------------- Memberships: ending soon, past due, not paying yet ---------------- */
async function loadMembers() {
  if (!roster.length) { $("#members-body").innerHTML = `<p class="muted-s">Loading…</p>`; await loadRoster(); }
  renderMembers();
}
function renderMembers() {
  const m = memberState();
  const PL = { yearly: "Yearly", monthly: "Monthly" };
  const names = (l) => `${l.map((a) => esc(a.firstName)).join(", ")} <span class="muted-s">${esc(l[0].lastName || "")}</span>`;
  const plan = (l) => { const a = l[0]; return [PL[a.plan] || "", l.length > 1 ? `${Math.min(l.length, 3)} archers` : ""].filter(Boolean).join(" · ") || "—"; };
  const acts = (l) => `<button type="button" class="link-btn" data-paydate="${esc(l[0].id)}">Edit membership</button>${payMailLink(l[0])}`;
  const table = (id, title, rows, empty) => `<section class="mem-sec" id="${id}"><h3 class="evreq-h">${title} <span class="muted-s">· ${rows.length}</span></h3>
    ${rows.length ? `<table class="ctable mem-table"><tbody>${rows.join("")}</tbody></table>` : `<p class="muted-s">${empty}</p>`}</section>`;
  const tile = (n, lab, href) => `<a class="st-tile mem-tile" href="${href}"><b>${n}</b><span>${lab}</span></a>`;
  $("#mem-badge").textContent = m.ending.length + m.pastDue.length; $("#mem-badge").hidden = !(m.ending.length + m.pastDue.length);
  $("#members-body").innerHTML = `<div class="st-tiles mem-tiles">${tile(m.ending.length, "Ending in 30 days", "#mem-ending")}${tile(m.pastDue.length, "Past due", "#mem-due")}${tile(m.notPaying.reduce((s2, f) => s2 + f.list.length, 0), "Archers not paying yet", "#mem-none")}</div>
    ${table("mem-ending", "Ending in 30 days", m.ending.map((f) => `<tr><td>${names(f.list)}</td><td>${esc(plan(f.list))}</td><td class="${f.d < 0 ? "exp-expired" : "mem-soon"}">${f.d < 0 ? "Ended" : "Ends"} ${esc(fmtDate(f.date))} · ${f.d < 0 ? `${-f.d} days ago` : f.d === 0 ? "today" : `${f.d} days`}</td><td class="row-actions">${acts(f.list)}</td></tr>`), "No memberships end in the next 30 days.")}
    ${table("mem-due", "Past due", m.pastDue.map((f) => `<tr><td>${names(f.list)}</td><td>${esc(plan(f.list))}</td><td class="exp-expired">${esc(f.due[0])} paid through ${esc(fmtDate(f.due[1]))}</td><td class="row-actions">${acts(f.list)}</td></tr>`), "No missed payments. Past due comes from the OrgMyRange import.")}
    ${table("mem-none", "Not paying yet", m.notPaying.map((f) => `<tr><td>${names(f.list)}</td><td>—</td><td class="muted-s">Not confirmed</td><td class="row-actions">${acts(f.list)}</td></tr>`), "Everyone is paid or fee-waived.")}`;
}
$("#members-body").addEventListener("click", (e) => {
  const t = e.target.closest("a.mem-tile"); if (t) { e.preventDefault(); document.querySelector(t.getAttribute("href"))?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
  rosterClick(e);
});

// Families can change their archer's state on My Archers; the public Our Team page catches up the next time a coach opens this page.
async function syncPublicStates() {
  const sn = await getDoc(doc(db, "site", "team"));
  const pub = sn.exists() ? (JSON.parse(sn.data().data || "{}").archers || []) : [];
  // States and card titles: republish when what the public page shows is out of date.
  const archers = await teamArchers();
  const sig = (list) => list.map((p) => `${p.name}|${p.st || ""}|${JSON.stringify(p.ti || [])}|${JSON.stringify(p.acc || [])}`).sort().join(",");
  if (sig(archers) !== sig(pub)) await publishTeam(archers);
}

/* ---------- Social media links (footer "Follow" on every page; site/socials, read by js/socials.js) ---------- */
let socLinks = null;
function socRows() {
  $("#soc-list").innerHTML = socLinks.map((l, i) => `<div class="soc-row" data-i="${i}">
    <input class="soc-name" maxlength="30" placeholder="Name (Facebook, Instagram…)" value="${esc(l.name || "")}" aria-label="Link name">
    <input class="soc-url" type="url" maxlength="300" placeholder="https://…" value="${esc(l.url || "")}" aria-label="Link address">
    <span class="soc-move"><button type="button" class="link-btn" data-soc-up="${i}" aria-label="Move up"${i ? "" : " disabled"}>↑</button><button type="button" class="link-btn" data-soc-down="${i}" aria-label="Move down"${i < socLinks.length - 1 ? "" : " disabled"}>↓</button>
    <button type="button" class="link-btn danger" data-soc-del="${i}" aria-label="Delete">✕</button></span></div>`).join("") || `<p class="muted-s">No links. "Follow" is hidden at the bottom of the pages.</p>`;
}
function socRead() {
  socLinks = [...document.querySelectorAll("#soc-list .soc-row")].map((r) => ({ name: r.querySelector(".soc-name").value.trim(), url: r.querySelector(".soc-url").value.trim() }));
}
async function loadSocials() {
  if (!$("#soc-list")) return;
  try {
    const snap = await getDoc(doc(db, "site", "socials"));
    socLinks = snap.exists() ? JSON.parse(snap.data().json || "[]") : [{ name: "Facebook", url: "" }, { name: "Instagram", url: "" }, { name: "YouTube", url: "" }];
  } catch { socLinks = []; }
  socRows();
}
if ($("#soc-list")) {
  $("#soc-list").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-soc-up],[data-soc-down],[data-soc-del]"); if (!b) return;
    socRead();
    const i = +(b.dataset.socUp ?? b.dataset.socDown ?? b.dataset.socDel);
    if (b.dataset.socDel != null) socLinks.splice(i, 1);
    else { const j = b.dataset.socUp != null ? i - 1 : i + 1; [socLinks[i], socLinks[j]] = [socLinks[j], socLinks[i]]; }
    socRows(); $("#soc-msg").textContent = "Not saved yet";
  });
  $("#soc-list").addEventListener("input", () => { $("#soc-msg").textContent = "Not saved yet"; });
  $("#soc-add").addEventListener("click", () => { socRead(); socLinks.push({ name: "", url: "" }); socRows(); const r = document.querySelectorAll("#soc-list .soc-name"); r[r.length - 1]?.focus(); });
  $("#soc-save").addEventListener("click", async () => {
    socRead();
    const list = socLinks.filter((l) => l.name || l.url);
    const bad = list.find((l) => !l.name || !/^https:\/\/[^\s]+\.[^\s]+$/i.test(l.url));
    if (bad) { $("#soc-msg").textContent = `${bad.name || "A link"}: needs a name and an address starting with https://`; return; }
    try {
      await setDoc(doc(db, "site", "socials"), { json: JSON.stringify(list.slice(0, 12)), updatedAt: serverTimestamp(), updatedBy: auth.currentUser.email });
      socLinks = list; socRows(); $("#soc-msg").textContent = "Saved ✓ · live on every page";
    } catch (err) { $("#soc-msg").textContent = "Couldn't save: " + err.message; }
  });
  onAuthStateChanged(auth, (u) => { if (u) loadSocials().catch(() => {}); });
}

/* ---------- Membership & prices (public pricing.html, About, Join, My Archers; site/pricing, read by js/prices.js) ---------- */
const PRICING_FALLBACK = () => (window.PRICING_DEFAULT_C || {
  team: ["# 🤝 Be part of the team", "🏹 Coaches at major tournaments: equipment checks, scoring questions and a steady word on the line", "🍽️ Team dinners: at most major events, with archers, parents and coaches", "👋 Instant friends: archers and families who share your passion, in Texas and across the country", "# 📌 Earn & celebrate", "📍 Pin Program: 11 pins to earn, from Purple to Gold", "🎯 Pin shoots: about once a month, plus virtual pin shoots", "🪪 Player card: on our website, updated as they earn pins and post scores", "# 📱 Always in the know", "💬 Private WhatsApp group & Facebook page: schedules, changes, carpools and tips", "📲 My Archers app: tournament results saved for you, personal bests, pins earned, practice log, goals, challenges and team alerts", "🏷️ Gear Swap: buy and sell used gear with team families, and make offers"],
  local: ["That cost is separate and set by the shop or club.", "The shop or club also sets the practice schedule."],
  tiers: ["1 archer", "2 archers", "3 archers"], monthly: [30, 50, 65], yearly: [300, 500, 650],
  note: "Not included: organization memberships (USA Archery, NFAA, S3DA…), tournament entry fees and equipment. Team jerseys and Archémon cards are extras you can order."
});
function prSaves() {
  const f = $("#pr-form").elements;
  $("#pr-saves").textContent = [0, 1, 2].map((i) => { const m = +f["m" + i].value, y = +f["y" + i].value, sv = m * 12 - y; return m && y ? `${f["t" + i].value || i + 1}: yearly saves $${sv}` : ""; }).filter(Boolean).join(" · ");
}
async function loadPrices() {
  let d = PRICING_FALLBACK();
  try { const snap = await getDoc(doc(db, "site", "pricing")); if (snap.exists() && snap.data().json) d = { ...d, ...JSON.parse(snap.data().json) }; } catch { /* */ }
  const f = $("#pr-form").elements;
  [0, 1, 2].forEach((i) => { f["t" + i].value = d.tiers[i] || ""; f["m" + i].value = d.monthly[i] ?? ""; f["y" + i].value = d.yearly[i] ?? ""; });
  f.team.value = (d.team || []).join("\n"); f.local.value = (d.local || []).join("\n"); f.note.value = d.note || "";
  $("#pr-msg").textContent = ""; prSaves();
}
if ($("#pr-form")) {
  $("#pr-form").addEventListener("input", () => { prSaves(); $("#pr-msg").textContent = "Not saved yet"; });
  $("#pr-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const f = ev.target.elements, lines = (v) => v.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 15);
    const nums = (k) => [0, 1, 2].map((i) => f[k + i].value === "" ? "" : Math.round(Number(f[k + i].value) * 100) / 100);
    const d = { tiers: [0, 1, 2].map((i) => f["t" + i].value.trim()), monthly: nums("m"), yearly: nums("y"), team: lines(f.team.value), local: lines(f.local.value), note: f.note.value.trim() };
    if (d.tiers.some((t) => !t)) { $("#pr-msg").textContent = "Each row needs a name (like 1 archer)."; return; }
    if ([...d.monthly, ...d.yearly].some((n) => n !== "" && !(n >= 0))) { $("#pr-msg").textContent = "Prices should be numbers."; return; }
    try {
      await setDoc(doc(db, "site", "pricing"), { json: JSON.stringify(d), updatedAt: serverTimestamp(), updatedBy: auth.currentUser.email });
      $("#pr-msg").textContent = "Saved ✓ · live on the website";
    } catch (err) { $("#pr-msg").textContent = "Couldn't save: " + err.message; }
  });
}

/* ---------- Photos → Adjust: zoom and move a photo inside its spot (saved as site/photos "{key}__pos" = "x,y,zoom"; js/photos.js applies it) ---------- */
// Size of each photo spot on the live site, on a computer and on a phone, and where the photo sits by default.
const PHOTO_FRAMES = {
  "hero": { f: [[1280, 560], [386, 560]], d: [75, 35] },
  "program-elite": { f: [[574, 438], [344, 438]], d: [50, 50] },
  "program-youth": { f: [[574, 438], [344, 438]], d: [50, 20] },
  "about-hero": { f: [[1276, 620], [386, 677]], d: [70, 30] },
  "about-friends": { f: [[230, 345], [344, 300]], d: [50, 15] },
  "usa": { f: [[160, 160]], d: [50, 20], round: true }
};
function frameFor(key) { return PHOTO_FRAMES[key] || (key.startsWith("usa-") ? PHOTO_FRAMES.usa : null); }
let adj = null;
function adjDraw() {
  if (!adj || !adj.img.naturalWidth) return;
  const { img, x, y, z } = adj;
  document.querySelectorAll("#adj-frames .adj-frame").forEach((fr) => {
    const W = +fr.dataset.w, H = +fr.dataset.h;
    const sc = Math.max(W / img.naturalWidth, H / img.naturalHeight) * z, dw = img.naturalWidth * sc, dh = img.naturalHeight * sc;
    const box = fr.querySelector(".adj-box"), k = box.clientWidth / W;
    box.style.backgroundImage = `url('${adj.src}')`;
    box.style.backgroundSize = `${dw * k}px ${dh * k}px`;
    box.style.backgroundPosition = `${(W - dw) * x / 100 * k}px ${(H - dh) * y / 100 * k}px`;
  });
  $("#adj-z").value = Math.round(z * 100); $("#adj-x").value = x; $("#adj-y").value = y;
  $("#adj-zv").textContent = Math.round(z * 100) + "%";
}
function adjOpen(key, label) {
  const fr = frameFor(key), src = photoMap[key] || window.DEFAULT_PHOTOS[key];
  const p = String(photoMap[key + "__pos"] || "").split(",").map(Number);
  adj = { key, src, x: p.length === 3 ? p[0] : fr.d[0], y: p.length === 3 ? p[1] : fr.d[1], z: p.length === 3 ? p[2] : 1, img: new Image(), fr };
  $("#adj-title").textContent = "Adjust: " + label;
  $("#adj-frames").innerHTML = fr.f.map(([W, H], i) => {
    const max = fr.f.length === 1 ? 260 : i === 0 ? 520 : 170, k = Math.min(max / W, 300 / H);
    return `<figure class="adj-frame" data-w="${W}" data-h="${H}"><div class="adj-box${fr.round ? " is-round" : ""}" style="width:${Math.round(W * k)}px;height:${Math.round(H * k)}px"></div>
      <figcaption>${fr.f.length === 1 ? "On the website" : i === 0 ? "On a computer" : "On a phone"}</figcaption></figure>`;
  }).join("");
  $("#adj-msg").textContent = "";
  adj.img.onload = adjDraw; adj.img.src = src;
  $("#adj-dialog").showModal();
}
function adjSet(o) { Object.assign(adj, o); adj.x = Math.max(0, Math.min(100, adj.x)); adj.y = Math.max(0, Math.min(100, adj.y)); adj.z = Math.max(1, Math.min(3, adj.z)); adjDraw(); }
if ($("#adj-dialog")) {
  $("#photo-groups").addEventListener("click", (e) => { const b = e.target.closest("[data-adj]"); if (b) adjOpen(b.dataset.adj, b.dataset.adjLabel); });
  $("#adj-z").addEventListener("input", (e) => adjSet({ z: e.target.value / 100 }));
  $("#adj-x").addEventListener("input", (e) => adjSet({ x: +e.target.value }));
  $("#adj-y").addEventListener("input", (e) => adjSet({ y: +e.target.value }));
  document.querySelectorAll("[data-adj-nudge]").forEach((b) => b.addEventListener("click", () => {
    const [k, d] = b.dataset.adjNudge.split(":"); adjSet({ [k]: k === "z" ? adj.z + d / 100 : adj[k] + +d });
  }));
  $("#adj-reset").addEventListener("click", () => adjSet({ x: adj.fr.d[0], y: adj.fr.d[1], z: 1 }));
  // Drag a preview to move the photo; scroll or pinch on it to zoom.
  let drag = null;
  $("#adj-frames").addEventListener("pointerdown", (e) => {
    const fr = e.target.closest(".adj-frame"); if (!fr) return;
    const box = fr.querySelector(".adj-box"), W = +fr.dataset.w, H = +fr.dataset.h, k = box.clientWidth / W;
    const sc = Math.max(W / adj.img.naturalWidth, H / adj.img.naturalHeight) * adj.z;
    drag = { sx: e.clientX, sy: e.clientY, x: adj.x, y: adj.y, rx: (W - adj.img.naturalWidth * sc) * k, ry: (H - adj.img.naturalHeight * sc) * k };
    box.setPointerCapture(e.pointerId); e.preventDefault();
  });
  $("#adj-frames").addEventListener("pointermove", (e) => {
    if (!drag) return;
    adjSet({ x: drag.rx ? drag.x + (e.clientX - drag.sx) / drag.rx * 100 : drag.x, y: drag.ry ? drag.y + (e.clientY - drag.sy) / drag.ry * 100 : drag.y });
  });
  ["pointerup", "pointercancel"].forEach((t) => $("#adj-frames").addEventListener(t, () => { drag = null; }));
  $("#adj-frames").addEventListener("wheel", (e) => { if (!e.target.closest(".adj-frame")) return; e.preventDefault(); adjSet({ z: adj.z - e.deltaY / 800 }); }, { passive: false });
  $("#adj-cancel").addEventListener("click", () => $("#adj-dialog").close());
  $("#adj-save").addEventListener("click", async () => {
    const v = [Math.round(adj.x * 10) / 10, Math.round(adj.y * 10) / 10, Math.round(adj.z * 100) / 100].join(",");
    try {
      await setDoc(doc(db, "site", "photos"), { [adj.key + "__pos"]: v }, { merge: true });
      $("#adj-dialog").close(); flash("Photo position saved. It's live on the site now."); loadPhotos();
    } catch (err) { $("#adj-msg").textContent = "Couldn't save: " + err.message; }
  });
}

// Archer Edit → Find past results (searches the saved full copies again)
if ($("#a-findpast")) $("#a-findpast").addEventListener("click", () => {
  const id = $("#archer-form").dataset.id;
  if (!id) { flash("Save the archer first, then find past results."); return; }
  $("#past-dialog").dataset.manual = "1";
  $("#archer-dialog").close();
  flash("Searching saved tournaments…");
  suggestPast([id]);
});

// My Archers logins: the two reports sit as small cards; a built report opens full width with a Hide link.
(() => {
  const sync = () => document.querySelectorAll("[data-lrhide]").forEach((b) => { const body = document.getElementById(b.dataset.lrhide); const has = !!(body && body.innerHTML.trim()); b.hidden = !has; b.closest(".lr-box")?.classList.toggle("lr-open", has); });
  ["lr-body", "ph-body"].forEach((id) => { const el = document.getElementById(id); if (el) new MutationObserver(sync).observe(el, { childList: true }); });
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-lrhide]"); if (!b) return; const body = document.getElementById(b.dataset.lrhide); if (body) body.innerHTML = ""; });
})();
