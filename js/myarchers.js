// Team SPIDERx: My Archers, the parents' page.
// A parent signs in with a link emailed to them (Firebase email-link sign-in, no password). The database only lets
// them read roster entries whose loginEmail is their own email (Coaches page keeps loginEmail in step with the
// parent email). Tournament stats come from the public results coaches already publish. New pins and photos go
// through the Awards and Photo pages, so a coach approves them first.
// Coaches can open any family with ?view=<roster id> (the "Parent view" link on the Roster).
// Anyone else (a second parent, an email the link never reaches, or the archer themselves) can make a password
// login and "Request access"; a coach approves it on the Coaches page (access/{uid} lists their archers).
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, sendSignInLinkToEmail, isSignInWithEmailLink, signInWithEmailLink, signOut,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail,
  GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, query, where, getDocs, getDoc, doc, addDoc, setDoc, deleteDoc, updateDoc, arrayUnion, serverTimestamp, orderBy, limit } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, HEAD_ADMIN_UID } from "./firebase-config.js";
import { pcardHTML } from "./pcard.js?v=16";
import { titleIndex, titleKey, applyTitleTweaks, bestIndex, bestLines } from "./titles.js?v=6";
import { stateCode, stateName, flagImg, stateOptions } from "./states.js?v=1";
import { PINS, mergeChart, needText, columnFor, SIXTY_ROUND, sixtyBow } from "./pins-core.js?v=6";
import { BE_API, eosGet, tfaaBestOnly } from "./results-core.js?v=11";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
// Installed on the home screen: keep a copy of the family's data on the phone so it opens with no signal
// (writes wait and send when signal is back). In a normal browser tab nothing is kept.
const IS_APP = !!(window.navigator.standalone || matchMedia("(display-mode: standalone)").matches);
let db;
try { db = IS_APP ? initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }) : getFirestore(app); }
catch { db = getFirestore(app); }
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
/* ---------- Install My Archers (home screen app) ---------- */
let installEvt = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; const b = document.getElementById("pa-install"); if (b && b.hidden) installOffer(); });
window.addEventListener("appinstalled", () => { installEvt = null; const b = document.getElementById("pa-install"); if (b) b.hidden = true; try { localStorage.setItem("spx-installed", "1"); } catch { /* */ } });
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const PHONE = IOS || /Android/i.test(navigator.userAgent);
function installOffer() {
  const box = document.getElementById("pa-install");
  if (!box) return;
  let snooze = 0, done = false;
  try { snooze = +localStorage.getItem("spx-install-snooze") || 0; done = localStorage.getItem("spx-installed") === "1"; } catch { /* */ }
  box.hidden = IS_APP || !PHONE || done || Date.now() - snooze < 30 * 864e5;
  if (box.hidden) return;
  box.innerHTML = `<div class="pa-inst-t"><img src="icon-192.png" alt="" class="pa-inst-ico" width="48" height="48"><div><h3>Put My Archers on your phone</h3>
      <p>One tap from your home screen, full screen like an app. Your archers, scores and trip details still open with no signal at tournaments.</p></div></div>
    <div class="pa-inst-b"><button type="button" class="btn btn-red btn-sm" data-inst="go">Install</button><button type="button" class="btn btn-outline btn-sm" data-inst="later">Not now</button></div>`;
}
function installSteps() {
  const chrome = /CriOS/.test(navigator.userAgent), edge = /EdgiOS/.test(navigator.userAgent), fx = /FxiOS/.test(navigator.userAgent);
  const share = `<span class="pa-sh" aria-hidden="true">⬆</span>`;
  const steps = IOS ? [
      chrome || edge ? `Tap ${share} <b>Share</b> at the top right, next to the address bar` : fx ? `Tap the <b>☰ menu</b>, then <b>Share</b> ${share}` : `Tap ${share} <b>Share</b> at the bottom of Safari`,
      `Scroll down and tap <b>Add to Home Screen</b>`, `Tap <b>Add</b>. Open <b>My Archers</b> from the new spider icon and sign in once more with your email and password`]
    : [`Tap the <b>⋮ menu</b> at the top right of the browser`, `Tap <b>Install app</b> or <b>Add to Home screen</b>`, `Open <b>My Archers</b> from your home screen`];
  let d = document.getElementById("pa-inst-dlg");
  if (!d) { d = document.createElement("dialog"); d.id = "pa-inst-dlg"; d.className = "pa-inst-dlg"; document.body.appendChild(d); }
  d.innerHTML = `<h3>${IOS ? "Add My Archers to your Home Screen" : "Install My Archers"}</h3>
    <ol>${steps.map((x, i) => `<li><span class="pa-inst-n">${i + 1}</span><span>${x}</span></li>`).join("")}</ol>
    <button type="button" class="btn btn-red" data-inst="close">Got it</button>${IOS && !chrome && !edge && !fx ? `<div class="pa-inst-arrow" aria-hidden="true">↓</div>` : ""}`;
  d.showModal();
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-inst]");
  if (!b) return;
  const k = b.dataset.inst;
  if (k === "close") return document.getElementById("pa-inst-dlg").close();
  if (k === "later") { try { localStorage.setItem("spx-install-snooze", String(Date.now())); } catch { /* */ } document.getElementById("pa-install").hidden = true; return; }
  if (installEvt) { installEvt.prompt(); const r = await installEvt.userChoice.catch(() => null); installEvt = null; if (r && r.outcome === "accepted") document.getElementById("pa-install").hidden = true; return; }
  installSteps();
});
/* ---------- Alerts on this phone (Firebase Cloud Messaging) ----------
   pushsubs/{sha of token}: this phone's alert token, the signed-in login, the archers on this page and which alerts.
   The alerts service checks every archer against the family's access before sending anything. */
const PUSH_VAPID = "BJJkK3f6ryPGd39sIy0zMJ5kGlyOyym4rLJLkRuUiY67K6D0jNhlDRJbtb7Uv9njB3uuNnMzjcpt9NzY33vvFVA"; // the project's public Web Push key (Firebase → Cloud Messaging → Web Push certificates). Public by design.
const ALERT_PREFS = [["renew", "⏰ Membership renewals", "30 days, 7 days and the day a membership runs out", true], ["results", "🏆 New results", "When your archer's scores are posted after a tournament", true],
  ["trips", "🧳 Trip reminders", "The day before check-in, flights and rental car pick-up", true], ["news", "📣 Coach announcements", "Practice changes, closures and deadlines from the coaches", true],
  ["chal", "⚔️ Challenges", "New challenges, 1 day left, and when it's over", true], ["events", "📅 New team tournaments", "When coaches add an event to Upcoming", false],
  ["gear", "🏷️ Gear Swap", "Offers on your gear, counters, sales, drop-offs and pickups", true],
  ["gearnew", "🆕 New on Gear Swap", "A phone alert when new gear goes up for sale", true],
  ["gearcoach", "📋 Gear Swap manager alerts", "New listings to approve and items that sold (managers only)", true, "coach"],
  ["pins", "📍 New pins", "When your archer earns a pin", true],
  ["coach", "🧑‍🏫 Coach alerts", "Family messages, login requests, sign-ups, and tournaments or events sent by families", true, "staff"]];
let amCoach = false; // this login is a Gear Swap manager (or the head admin): manager alerts and Gear Swap approvals
let amStaff = false; // this login is a coach: coach alerts and the 🧑‍🏫 Coach tab
let coachHome = null; // a coach or manager with no archers on their login: { staff, mgr } and the Coach view replaces the archer view
let coachData = null; // counts waiting for them, and the roster names for Parent view (coaches only)
// Locations for coach announcements: the team's locations (Coaches Corner). Ticked from the family's archers to start.
let teamLocs = [];
loadSite("corner").then((d) => { try { teamLocs = (JSON.parse(d.data || "{}").locations || []).map((l) => String(l.name || "").trim()).filter(Boolean); } catch { /* */ } }).catch(() => {});
const kidLocs = () => [...new Set(kids.map((k) => k.teamLoc).filter(Boolean))];
const locsFrom = (box) => [...box.querySelectorAll("[name='pl']:checked")].map((x) => x.value).slice(0, 8);
let pushState = (() => { try { return JSON.parse(localStorage.getItem("spx-push") || "null"); } catch { return null; } })();
const savePush = () => { try { pushState ? localStorage.setItem("spx-push", JSON.stringify(pushState)) : localStorage.removeItem("spx-push"); } catch { /* */ } };
const pushSupported = () => "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;
const canPush = () => !!(PUSH_VAPID && pushSupported() && (!IOS || IS_APP));
const shaHex = async (t) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
async function pushToken() {
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const { getMessaging, getToken } = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging.js");
  return getToken(getMessaging(app), { vapidKey: PUSH_VAPID, serviceWorkerRegistration: reg });
}
async function pushSave(prefs, locs) {
  locs = Array.isArray(locs) ? locs : (pushState && Array.isArray(pushState.locs) ? pushState.locs : kidLocs());
  const token = await pushToken();
  if (!token) throw new Error("no token");
  const id = await shaHex(token);
  if (pushState && pushState.id && pushState.id !== id) await deleteDoc(doc(db, "pushsubs", pushState.id)).catch(() => {});
  await setDoc(doc(db, "pushsubs", id), { uid: viewer.uid, email: String(viewer.email || "").toLowerCase(), token, prefs,
    archers: kids.map((k) => k.id).filter(Boolean).slice(0, 12), locs, ua: navigator.userAgent.slice(0, 200), at: serverTimestamp() });
  pushState = { id, prefs, locs, day: new Date().toDateString() }; savePush();
}
async function pushOn(prefs, locs) {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error(perm === "denied" ? "denied" : "dismissed");
  await pushSave(prefs, locs);
}
async function pushOff() {
  if (!pushState) return;
  const id = pushState.id;
  pushState = null; savePush();
  await deleteDoc(doc(db, "pushsubs", id)).catch(() => {});
  try { const { getMessaging, deleteToken } = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging.js"); await deleteToken(getMessaging(app)); } catch { /* */ }
}
// Once a day: keep the token and the list of archers current (a new archer added to the family gets alerts too).
function pushRefresh() {
  if (coachView || !pushState || !canPush() || Notification.permission !== "granted" || pushState.day === new Date().toDateString()) return;
  pushSave(pushState.prefs, pushState.locs).catch(() => {});
}
const prefsFrom = (box) => Object.fromEntries(ALERT_PREFS.map(([k]) => [k, !!(box.querySelector(`[name="pp-${k}"]`) || {}).checked]));
const prefToggles = (prefs) => ALERT_PREFS.filter((p) => (p[4] !== "coach" || amCoach) && (p[4] !== "staff" || amStaff)).map(([k, t, sub, def]) => `<label class="pa-al-row"><span><b>${t}</b><small>${sub}</small></span><input type="checkbox" class="pa-al-sw" name="pp-${k}"${(prefs && k in prefs ? prefs[k] : def) ? " checked" : ""}></label>`).join("");
function locChecks(locs) {
  const mine = kidLocs(), on = Array.isArray(locs) ? locs : mine, list = [...new Set([...teamLocs, ...mine, ...on])];
  if (!list.length) return "";
  return `<div class="pa-al-locs"><p class="pa-lab">📍 Locations for coach announcements</p>${list.map((n) => {
    const who = kids.filter((k) => k.teamLoc === n).map((k) => k.firstName);
    return `<label class="pa-al-loc"><input type="checkbox" name="pl" value="${esc(n)}"${on.includes(n) ? " checked" : ""}> ${esc(n)}${who.length ? ` <small class="muted-s">· ${esc(who.join(", "))}</small>` : ""}</label>`; }).join("")}
    <small class="muted-s">Team-wide announcements always come through.</small></div>`;
}
function pushAskBlock() {
  let asked = false; try { asked = !!localStorage.getItem("spx-push-asked"); } catch { /* */ }
  if (!IS_APP || !canPush() || pushState || asked || Notification.permission !== "default") return "";
  return `<section class="pa-box pa-alerts pa-al-ask" data-pushbox><h2 class="pa-h2">Turn on alerts?</h2>
    <p class="muted-s">Only about your own archers. Change them anytime in 👪 Family.</p>${prefToggles(null)}${locChecks(null)}
    <div class="pa-al-b"><button type="button" class="btn btn-red btn-sm" data-push="on">Turn on alerts</button><button type="button" class="btn btn-outline btn-sm" data-push="later">Not now</button></div><p class="pa-al-msg muted-s" hidden></p></section>`;
}
function alertsBox() {
  if (!PUSH_VAPID) return "";
  let body;
  if (!pushSupported() || (IOS && !IS_APP)) body = IOS && !IS_APP
    ? `<p class="muted-s">On iPhone, alerts work in the installed app. Add My Archers to your Home Screen, open it from the spider icon, and turn alerts on there.</p><button type="button" class="btn btn-red btn-sm" data-inst="go">Show me how</button>`
    : `<p class="muted-s">This browser can't show alerts. Try Chrome or Safari, or install My Archers on your phone.</p>`;
  else if (Notification.permission === "denied") body = `<p class="muted-s">Alerts are blocked for My Archers in this phone's settings. Allow notifications for teamspiderx.com (or the My Archers app), then come back here.</p>`;
  else body = `${prefToggles(pushState && pushState.prefs)}${locChecks(pushState && pushState.locs)}
    <div class="pa-al-b">${pushState && Notification.permission === "granted" ? `<button type="button" class="btn btn-red btn-sm" data-push="save">Save</button><button type="button" class="btn btn-outline btn-sm" data-push="off">Turn off on this phone</button>`
      : `<button type="button" class="btn btn-red btn-sm" data-push="on">Turn on alerts</button>`}</div><p class="pa-al-msg muted-s" hidden></p>`;
  return `<section class="pa-box pa-alerts" data-pushbox><h2 class="pa-h2">📲 Alerts on this phone ${pushState && pushSupported() && Notification.permission === "granted" ? `<span class="pa-al-on">On</span>` : ""}</h2>
    <p class="muted-s">Each phone chooses its own alerts. Lock-screen alerts never show confirmation numbers, addresses or money.</p>${body}</section>`;
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-push]");
  if (!b) return;
  const box = b.closest("[data-pushbox]"), msg = box && box.querySelector(".pa-al-msg"), say = (t) => { if (msg) { msg.textContent = t; msg.hidden = false; } };
  const k = b.dataset.push;
  if (k === "later") { try { localStorage.setItem("spx-push-asked", "1"); } catch { /* */ } box.remove(); return; }
  b.disabled = true;
  try {
    if (k === "off") { await pushOff(); render(); return; }
    const prefs = prefsFrom(box);
    if (!Object.values(prefs).some(Boolean)) { await pushOff(); render(); return; }
    const locs = locsFrom(box);
    if (k === "on") await pushOn(prefs, locs); else await pushSave(prefs, locs);
    try { localStorage.setItem("spx-push-asked", "1"); } catch { /* */ }
    render();
  } catch (err) {
    b.disabled = false;
    say(err && err.message === "denied" ? "Your phone blocked alerts. Allow notifications for My Archers in the phone's settings, then try again."
      : err && err.message === "dismissed" ? "No problem. Tap Turn on alerts when you're ready." : "That didn't work. Check your signal and try again.");
  }
});
/* ---------- App mode: opened from the home-screen icon ----------
   Only My Archers: a slim header (⋯ More for the website), a bottom bar (Home · Scores · ＋ Log · Trips · Family),
   a Log sheet, and a challenge card on Home. In a normal browser tab none of this shows. */
if (IS_APP) {
  document.documentElement.classList.add("is-app");
  try { sessionStorage.setItem("spx-app-in", "1"); } catch { /* */ }
  // Let the bottom bar sit above the iPhone home indicator (safe-area sizes need viewport-fit=cover).
  const vp = document.querySelector('meta[name="viewport"]');
  if (vp && !/viewport-fit/.test(vp.content)) vp.content += ", viewport-fit=cover";
}
const APP_LINKS = [["🏆", "Results", "results.html"], ["📅", "Upcoming tournaments", "index.html#events"], ["👥", "Our Team", "team.html"], ["🎯", "Coaches Corner", "corner.html"], ["📌", "Pins & jerseys", "awards.html"]];
function appChrome() {
  if (!IS_APP || coachView || !viewer || document.getElementById("pa-appbar")) return;
  const hd = document.createElement("div");
  hd.id = "pa-appbar"; hd.className = "pa-appbar";
  hd.innerHTML = `<img src="icon-192.png" alt="" width="28" height="28"><b>My Archers</b><button type="button" class="pa-app-more" data-appmore aria-label="More" aria-expanded="false">⋯</button>
    <div class="pa-app-menu" id="pa-app-menu" hidden><div class="pa-app-mh">Team website</div>${APP_LINKS.map(([i, n, h]) => `<a href="${h}">${i} ${n}</a>`).join("")}
      <div class="pa-app-mh">Yours</div><button type="button" data-appgo="tripsnav">🗓 My tournaments (Trips)</button><button type="button" data-appgo="gear">🏷️ My gear <span class="pa-app-n" id="pa-gear-n" hidden></span></button><a href="gear.html">🛒 Browse Gear Swap</a><button type="button" data-appgo="sell">＋ Sell gear</button>
      <div class="pa-app-mh">Settings</div><button type="button" data-appgo="alerts">📲 Alerts</button><button type="button" data-appgo="msg">💬 Message the coaches</button><button type="button" class="pa-app-out" data-signout>Sign out</button></div>`;
  document.body.prepend(hd);
  const bar = document.createElement("nav");
  bar.id = "pa-bottombar"; bar.className = "pa-bottombar"; bar.setAttribute("aria-label", "My Archers");
  bar.innerHTML = coachHome ? `<button type="button" data-appnav="coach"><i>🏠</i>Home</button>${coachHome.staff ? `<a href="coaches.html#inbox" class="pa-bb-gear"><i>📥</i>Inbox</a>` : ""}
    <button type="button" class="pa-bb-log" data-sellgear aria-label="Sell gear"><span aria-hidden="true">＋</span></button><button type="button" data-appnav="gear"><i>🏷️</i>Gear</button>${coachHome.staff ? `<a href="coaches.html" class="pa-bb-gear"><i>🧑‍🏫</i>Coaches</a>` : `<a href="gear-manage.html" class="pa-bb-gear"><i>📋</i>Manager</a>`}`
    : `<button type="button" data-appnav="overview"><i>🏠</i>Home</button><button type="button" data-appnav="scores"><i>📊</i>Scores</button>
    <button type="button" class="pa-bb-log" data-applog aria-label="Add: log a score or sell gear"><span aria-hidden="true">＋</span></button><a href="gear.html" class="pa-bb-gear"><i>🏷️</i>Gear<span class="pa-bb-dot" id="pa-bb-gdot" hidden></span></a><button type="button" data-appnav="family"><i>👪</i>Family</button>`;
  document.body.appendChild(bar);
}
function appSync() {
  if (!IS_APP) return;
  appChrome();
  const home = !coachHome && !["scores", "trips", "family", "gear", "coach"].includes(paTab);
  document.querySelectorAll("#pa-bottombar [data-appnav]").forEach((b) => b.classList.toggle("on", b.dataset.appnav === paTab || (home && b.dataset.appnav === "overview")));
}
function appGo(t) {
  const famLike = (x) => x === "family" || x === "trips" || x === "gear" || x === "coach";
  const was = paTab;
  if (t !== "scores" && addPanel) { addPanel = ""; editingId = null; }
  setTab(t);
  render();
  window.scrollTo({ top: 0 });
}
function logSheet() {
  let d = document.getElementById("pa-logsheet");
  if (!d) { d = document.createElement("dialog"); d.id = "pa-logsheet"; d.className = "pa-sheet"; document.body.appendChild(d); }
  const kidsIn = kids.filter((k) => !coachView);
  d.innerHTML = `<div class="pa-sheet-grab"></div><h3>Log a score</h3>
    ${kidsIn.length > 1 ? `<div class="pa-sheet-kids">${kidsIn.map((k, i) => `<button type="button" data-logkid="${i}" class="${kids.indexOf(k) === cur ? "on" : ""}">${esc(k.firstName)}</button>`).join("")}</div>` : ""}
    <button type="button" class="pa-sheet-opt hot" data-logkind="practice"><i>🏹</i><span><b>Practice <em>QUICK</em></b><small>Today and your last target face are already filled in</small></span>›</button>
    <button type="button" class="pa-sheet-opt" data-logkind="league"><i>🌙</i><span><b>League night</b><small>Score from tonight's league</small></span>›</button>
    <button type="button" class="pa-sheet-opt" data-logkind="tournament"><i>🏆</i><span><b>Tournament</b><small>Goes to your coach to approve</small></span>›</button>
    <button type="button" class="pa-sheet-opt" data-logkind="pin"><i>📌</i><span><b>Pin shoot</b><small>Score card photo for a pin</small></span>›</button>
    <button type="button" class="pa-sheet-opt" data-sellgear><i>🏷️</i><span><b>Sell gear</b><small>Snap photos and list it on Gear Swap</small></span>›</button>
    <button type="button" class="link-btn pa-sheet-x" data-logclose>Cancel</button>`;
  d.showModal();
}
function openLog(kind) {
  setTab("scores"); addPanel = kind; editingId = null; sentNote = ""; pickMsg = "";
  render();
  setTimeout(() => { const w = $("#pa-addwrap"); if (w) w.scrollIntoView({ block: "start" }); const s = kind === "practice" && document.querySelector("#pa-practice [name=score]"); if (s) s.focus({ preventScroll: true }); }, 60);
}
document.addEventListener("click", (e) => {
  const m = e.target.closest("[data-appmore]");
  const menu = document.getElementById("pa-app-menu");
  if (m && menu) { menu.hidden = !menu.hidden; m.setAttribute("aria-expanded", String(!menu.hidden)); return; }
  if (menu && !menu.hidden && !e.target.closest("#pa-app-menu")) menu.hidden = true;
  const g = e.target.closest("[data-appgo]");
  if (g) {
    if (menu) menu.hidden = true;
    if (g.dataset.appgo === "tripsnav") { appGo("trips"); return; }
    if (g.dataset.appgo === "msg") msgOpen = true;
    if (g.dataset.appgo === "sell") { gearSell = { id: null }; gearMsg = ""; }
    if (g.dataset.appgo === "gear" || g.dataset.appgo === "sell") { appGo("gear"); return; }
    appGo("family");
    setTimeout(() => (document.querySelector({ msg: "#pa-msg", gear: "#pa-gear", sell: "#pa-gear" }[g.dataset.appgo] || ".pa-alerts") || {}).scrollIntoView?.({ block: "start" }), 80);
    return;
  }
  const n = e.target.closest("[data-appnav]");
  if (n) return appGo(n.dataset.appnav);
  if (e.target.closest("[data-applog]")) return logSheet();
  const lk = e.target.closest("[data-logkid]");
  if (lk) { cur = +lk.dataset.logkid; program = ""; seasonSel = ""; orgOpen = ""; render(); logSheet(); return; }
  const lg = e.target.closest("[data-logkind]");
  if (lg) { document.getElementById("pa-logsheet").close(); return openLog(lg.dataset.logkind); }
  if (e.target.closest("[data-sellgear]")) { document.getElementById("pa-logsheet")?.close(); gearSell = { id: null }; gearMsg = ""; setTab("gear"); render(); setTimeout(() => document.getElementById("pa-gear")?.scrollIntoView({ block: "start" }), 80); return; }
  if (e.target.closest("[data-logclose]")) return document.getElementById("pa-logsheet").close();
  const cs = e.target.closest("[data-chalstart]");
  if (cs) { appGo("goals"); chalForm = true; render(); setTimeout(() => (document.getElementById("pa-ch-h") || {}).scrollIntoView?.({ block: "start" }), 60); }
});
// Home: challenge invites, live standings and a quick start (installed app, or whenever there's a challenge).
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
function homeChalCard(a) {
  if (coachView) return "";
  const today = todayYmd();
  const inv = invites.filter((iv) => iv.rid === a.id);
  const act = chals.filter((c) => (c.members || []).includes(a.id) && (c.status || {})[a.id] === "in" && c.start <= today && c.end >= today);
  if (!inv.length && !act.length && !IS_APP) return "";
  const invHtml = inv.map((iv) => `<div class="pa-hc pa-hc-inv"><p class="pa-lab">⚔️ ${esc(a.firstName)} has been challenged</p>
      <b>${esc(iv.from)} challenged ${esc(a.firstName)}</b><small>${esc(CH_METRICS[iv.metric] || "Challenge")} · ${esc(fmtDate(parseYmd(iv.start)))} – ${esc(fmtDate(parseYmd(iv.end)))}${(iv.names || []).length > 1 ? ` · with ${esc(iv.names.filter((n) => n !== iv.from).join(", "))}` : ""}</small>
      <span class="pa-hc-b"><button type="button" class="btn btn-red btn-sm" data-chalyes="${esc(iv.id)}">Accept</button><button type="button" class="btn btn-outline btn-sm" data-chalno="${esc(iv.id)}">Decline</button></span></div>`).join("");
  const actHtml = act.slice(0, 2).map((c) => {
    const st = standings(c, a.id).slice(0, 4), day = Math.min(7, Math.round((parseYmd(today) - parseYmd(c.start)) / 864e5) + 1);
    const loggedToday = ((c.log || {})[a.id] || []).some((x) => x.d === today);
    return `<div class="pa-hc"><div class="pa-hc-top"><p class="pa-lab">⚔️ ${esc(CH_METRICS[c.metric] || "Challenge")}</p><span class="pa-hc-day">${c.end === today ? "Last day" : `Day ${day} of 7`}</span></div>
      <ol class="pa-hc-st">${st.map((r, i) => `<li class="${r.rid === a.id ? "me" : ""}"><b>${i + 1}</b><span>${esc(r.name)}${r.rid === a.id ? " · you" : ""}</span><b>${r.val == null ? "–" : r.val}${CH_DAILY.has(c.metric) ? " pts" : ""}</b></li>`).join("")}</ol>
      ${loggedToday ? "" : `<button type="button" class="pa-hc-nudge" data-applog>Not logged today yet · tap to log a practice</button>`}
      <small class="muted-s">Today's scores from the others stay hidden until midnight.</small></div>`;
  }).join("");
  return `<section class="pa-homechal">${invHtml}${actHtml}
    <div class="pa-hc pa-hc-start"><span>${act.length ? "Ready for another one?" : "Challenge a teammate this week?"}</span><button type="button" class="btn btn-red btn-sm" data-chalstart>⚔️ Start a challenge</button></div></section>`;
}
// Android home-screen shortcuts: ?log=practice opens the practice form.
const appLogParam = new URLSearchParams(location.search).get("log");
// No signal: say so, and say that changes will send later.
function offlineBar() {
  let el = document.getElementById("pa-offline");
  if (!el) { el = document.createElement("div"); el.id = "pa-offline"; el.className = "pa-offline"; el.setAttribute("role", "status"); el.textContent = "No signal: showing what's saved on this phone. Changes send when you're back online."; document.body.appendChild(el); }
  el.hidden = navigator.onLine;
}
window.addEventListener("online", offlineBar); window.addEventListener("offline", offlineBar);
setTimeout(offlineBar, 0);

const RESULTS_URL = "https://firestore.googleapis.com/v1/projects/teamspiderx-e6648/databases/(default)/documents/results?pageSize=300";
const ORGMYRANGE = "https://orgmyrange.com/texas_archery/cgi-bin/reservation_login.cgi";
const EMAIL_KEY = "spx-signin-email";

const $ = (s, r = document) => r.querySelector(s);
const root = $("#pa-root");
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const lvl = (v) => (Number.isInteger(v) && v >= 0 && v <= 10 ? v : -1);
const nameKey = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[^a-z]/g, "");
const parseYmd = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v || ""); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
const fmtDate = (d, year = true) => d ? d.toLocaleDateString("en-US", year ? { month: "short", day: "numeric", year: "numeric" } : { month: "short", day: "numeric" }) : "";
const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
const money = (n) => (n == null || n === "" || isNaN(+n)) ? "" : "$" + (+n % 1 ? (+n).toFixed(2) : String(+n));
const addMonths = (d, n) => { const day = d.getDate(); const r = new Date(d.getFullYear(), d.getMonth() + n, 1); r.setDate(Math.min(day, new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate())); return r; };
const today0 = () => { const t = new Date(); t.setHours(0, 0, 0, 0); return t; };
const isMember = (a) => ["paid", "verified", "waived"].includes(a.memberStatus);
const expiryOf = (a) => parseYmd(a.expiresDate) || (parseYmd(a.paidDate) ? addMonths(parseYmd(a.paidDate), 12) : null);

/* ---------- sign in ---------- */
let signMode = "signin", requesting = false;
const GOOGLE_SVG = `<svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;
// One screen: Google, or email + password. "Create your login" adds a second password box.
// Google sign-ins on a roster email go straight in; anyone else tells us who they are and a coach approves it once.
function signInView(msg) {
  const saved = (() => { try { return localStorage.getItem(EMAIL_KEY) || ""; } catch { return ""; } })();
  const create = signMode === "create";
  // Installed app, first open: a welcome instead of the plain sign-in page. On iPhone the app can't see the
  // Safari sign-in (Apple keeps them apart), so this is the one time they sign in on this phone.
  const welcome = IS_APP && !create && !renewOpen, iosApp = welcome && IOS;
  const google = `<button class="pa-google" type="button" data-google>${GOOGLE_SVG}<span>Continue with Google</span></button>`;
  root.innerHTML = `
  <div class="pa-signin${welcome ? " pa-welcome" : ""}">
    ${welcome ? `<img src="icon-192.png" alt="" class="pa-wel-ico" width="72" height="72">
    <p class="eyebrow">Welcome to the app</p>
    <h1 class="h2">My Archers</h1>
    <p class="pa-tagline">Next-gen archer management for SPIDERx families</p>
    <div class="pa-wel-once"><b>Sign in once.</b> You'll stay signed in on this phone until you tap Sign out.${iosApp ? " iPhone keeps the app separate from Safari, so this is the only time we'll ask." : ""}</div>
    <p class="lead">Use the same sign-in as on the website.</p>`
    : `<p class="eyebrow">Parents &amp; archers</p>
    <h1 class="h2">${create ? "Create your login" : renewOpen ? "Sign in to renew" : "Sign in to My Archers"}</h1>
    ${create || renewOpen ? "" : `<p class="pa-tagline">Next-gen archer management for SPIDERx families</p>`}
    <p class="lead">${create ? "Use any email. If it's not the one on the roster, a coach approves it once." : renewOpen ? "Use the email you gave the team. Your archers and details are filled in for you to check." : "For SPIDERx parents, family and archers."}</p>`}
    ${iosApp ? "" : google}
    ${iosApp ? `<div class="pa-or">sign in with your email</div>` : `<div class="pa-or">or use your email</div>`}
    <form id="pa-pwform" novalidate>
      <label class="field"><span>Email</span><input type="email" name="email" autocomplete="email" required maxlength="120" value="${esc(saved)}"></label>
      <label class="field"><span>${create ? "Choose a password" : "Password"}</span><input type="password" name="password" autocomplete="${create ? "new-password" : "current-password"}" required${create ? ' minlength="8"' : ""}>${create ? `<small class="muted-s">At least 8 characters.</small>` : ""}</label>
      ${create ? `<label class="field"><span>Password again</span><input type="password" name="password2" autocomplete="new-password" required></label>` : ""}
      <p class="join-error" id="pa-err" role="alert" ${msg ? "" : "hidden"}>${esc(msg || "")}</p>
      <button class="btn btn-red btn-lg" type="submit" id="pa-send">${create ? "Create login" : "Sign in"}</button>
      ${iosApp ? `<p class="muted-s pa-app-note">Saved passwords: tap the email box and your iPhone can fill it in for you.</p>` : ""}
    </form>
    ${iosApp ? `<div class="pa-or">use Google?</div>${google}<p class="muted-s pa-app-note">If Google opens Safari and doesn't bring you back, close Safari, open My Archers again and use your email above.</p>` : ""}
    <div class="pa-signlinks">
      ${create ? `<button class="link-btn" type="button" data-signmode="signin">Already have a login? Sign in</button>`
        : `<button class="link-btn" type="button" data-signmode="create">New here? Create your login</button><button class="link-btn pa-quiet" type="button" data-forgot>Forgot password?</button>`}
    </div>
    <p class="muted-s pa-signfoot">Not on the team yet? <a href="join.html">Join the team</a>. Questions? Email iamteamspiderx@gmail.com.</p>
  </div>`;
  const err = (m) => { const e = $("#pa-err"); e.textContent = m; e.hidden = false; $("#pa-send").disabled = false; };
  $("#pa-pwform").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target.elements, email = f.email.value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err("Please enter your email address.");
    if (!f.password.value) return err("Please enter your password.");
    $("#pa-send").disabled = true;
    try { localStorage.setItem(EMAIL_KEY, email); } catch { /* */ }
    if (create) {
      if (f.password.value.length < 8) return err("Please choose a password with at least 8 characters.");
      if (f.password.value !== f.password2.value) return err("The two passwords don't match.");
      try { await createUserWithEmailAndPassword(auth, email, f.password.value); }
      catch (ex) {
        err(ex && ex.code === "auth/email-already-in-use" ? "That email already has a login. Choose Sign in instead (or Continue with Google if it's a Gmail address)."
          : ex && ex.code === "auth/weak-password" ? "Please choose a stronger password." : "That didn't go through. Please try again.");
      }
      return;
    }
    try { await signInWithEmailAndPassword(auth, email, f.password.value); }
    catch (ex) {
      err(ex && ex.code === "auth/too-many-requests" ? "Too many tries. Wait a few minutes and try again."
        : "That email and password don't match. New here? Choose Create your login. Use Gmail? Try Continue with Google.");
    }
  });
}
async function googleSignIn() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try { await signInWithPopup(auth, provider); }
  catch (ex) {
    // Phones and some browsers block pop-ups: go to Google and come back instead.
    if (ex && /popup-blocked|operation-not-supported|popup-closed-by-user|cancelled-popup/.test(ex.code || "")) {
      if (ex.code === "auth/popup-closed-by-user" || ex.code === "auth/cancelled-popup-request") return;
      return signInWithRedirect(auth, provider);
    }
    signInView("Google sign-in didn't go through. Please try again, or use your email and password.");
  }
}
getRedirectResult(auth).catch(() => signInView("Google sign-in didn't go through. Please try again, or use your email and password."));
// Request access: a password login plus who they are and which archer(s). A coach approves it.
function requestView(user, msg) {
  root.innerHTML = `
  <div class="pa-signin pa-request">
    <p class="eyebrow">My Archers</p>
    <h1 class="h2">${user ? "Tell us who you are" : "Request access"}</h1>
    <p class="lead">${user ? `Signed in as <strong>${esc(user.email)}</strong>. A coach links your login to your archer(s), usually within a day. You only do this once.`
      : "Make a login with any email, tell us who you are, and a coach will approve it. Usually within a day."}</p>
    <form id="pa-reqform" class="pa-reqform" novalidate>
      <label class="field"><span>Your name</span><input name="name" autocomplete="name" required maxlength="80"></label>
      ${user ? "" : `<label class="field"><span>Email</span><input type="email" name="email" autocomplete="email" required maxlength="120"></label>
      <label class="field"><span>Choose a password</span><input type="password" name="password" autocomplete="new-password" minlength="8" required><small class="muted-s">At least 8 characters.</small></label>
      <label class="field"><span>Password again</span><input type="password" name="password2" autocomplete="new-password" required></label>`}
      <fieldset class="field pa-rel"><legend>I am the archer's…</legend>
        <label><input type="radio" name="relation" value="parent" checked> Parent or guardian</label>
        <label><input type="radio" name="relation" value="self"> I'm the archer (myself)</label></fieldset>
      <label class="field"><span>Archer's first and last name</span><input name="archers" required maxlength="200" placeholder="e.g. Omar El-Abid"><small class="muted-s">More than one? Separate the names with commas.</small></label>
      <label class="field"><span>Anything the coach should know? (optional)</span><input name="note" maxlength="300" placeholder="e.g. I'm Omar's dad; Mom already has a login"></label>
      <p class="join-error" id="pa-err" role="alert" ${msg ? "" : "hidden"}>${esc(msg || "")}</p>
      <div class="pa-notroster" id="pa-notroster" role="alert" hidden></div>
      <button class="btn btn-red btn-lg" type="submit" id="pa-send">Send to the coaches</button>
    </form>
    ${user ? `<button class="link-btn" type="button" data-signout>Sign out</button>` : `<button class="link-btn" type="button" data-signmode="password">Back to sign in</button>`}
  </div>`;
  $("#pa-reqform").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target.elements, err = (m) => { const x = $("#pa-err"); x.textContent = m; x.hidden = false; $("#pa-send").disabled = false; };
    const name = f.name.value.trim(), archers = f.archers.value.trim(), note = f.note.value.trim(), relation = f.relation.value;
    if (name.length < 2) return err("Please enter your name.");
    if (archers.length < 2) return err("Please enter the archer's name.");
    $("#pa-send").disabled = true;
    // An archer who isn't on the team yet needs to join first (membership + payment), not a login request.
    if (!reqSkipCheck) {
      const missing = await notOnTeam(archers);
      if (missing.length) {
        const box = $("#pa-notroster"), list = missing.map((n) => `<strong>${esc(n)}</strong>`).join(missing.length > 2 ? ", " : " and ");
        box.innerHTML = `<b>We couldn't find ${list} on the Team SPIDERx roster.</b>
          <p>New to the team? Join first: pick a membership, add your archer and pay. Once you've joined, My Archers is set up for you.</p>
          <a class="btn btn-red" href="join.html">Join the team →</a>
          <p class="muted-s">Already on the team? Check the spelling (first and last name), or <button type="button" class="link-btn" data-reqanyway>send it to the coaches anyway</button>.</p>`;
        box.hidden = false; $("#pa-err").hidden = true; $("#pa-send").disabled = false;
        box.scrollIntoView({ block: "center", behavior: "smooth" });
        return;
      }
    }
    let u = user;
    if (!u) {
      const email = f.email.value.trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err("Please enter your email address.");
      if (f.password.value.length < 8) return err("Please choose a password with at least 8 characters.");
      if (f.password.value !== f.password2.value) return err("The two passwords don't match.");
      requesting = true;
      try {
        u = (await createUserWithEmailAndPassword(auth, email, f.password.value)).user;
        try { localStorage.setItem(EMAIL_KEY, email); } catch { /* */ }
      } catch (ex) {
        requesting = false;
        return err(ex && ex.code === "auth/email-already-in-use"
          ? "That email already has a login. Go back and sign in with your password (or the emailed link). If no archers show, you'll be asked for these details again."
          : ex && ex.code === "auth/weak-password" ? "Please choose a stronger password." : "That didn't go through. Please try again.");
      }
    }
    try {
      await setDoc(doc(db, "accessreqs", u.uid), {
        email: String(u.email).toLowerCase(), name, relation, archers, ...(note ? { note } : {}), status: "pending", createdAt: serverTimestamp()
      });
      requesting = false;
      waitingView(u, { name, archers, relation });
    } catch {
      requesting = false;
      err("Your login was made, but the request didn't send. Please try again.");
    }
  });
}
function pausedView(list) {
  const names = [...new Set(list.map((k) => k.firstName))];
  const who = names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1] : names[0] || "your archer";
  root.innerHTML = `<section class="pa-paused">
    <p class="eyebrow">My Archers</p>
    <h1 class="pa-paused-h">Access paused</h1>
    <p>Your My Archers access for <strong>${esc(who)}</strong> is paused because we haven't received the Team SPIDERx membership payment. Everything is saved: practices, scores, pins and the resume.</p>
    <a class="btn btn-red btn-lg" href="${ORGMYRANGE}" target="_blank" rel="noopener">Pay membership in OrgMyRange →</a>
    <p class="muted-s">In OrgMyRange go to "Gift Cards / Range Time / Memberships / Range Passes", then "Buy a Range Pass or Membership". Yearly plans are available too.</p>
    <p class="muted-s">Already paid? Email <a href="mailto:IamTeamSPIDERx@gmail.com">IamTeamSPIDERx@gmail.com</a> and a coach will turn it back on.</p>
    <p><button type="button" class="btn btn-outline" data-signout>Sign out</button></p>
  </section>`;
  // No alerts while paused (they can turn them back on once reactivated).
  try { pushOff(); } catch { /* none */ }
}
let reqSkipCheck = false;
root.addEventListener("click", (e) => { if (e.target.closest("[data-reqanyway]")) { reqSkipCheck = true; $("#pa-reqform").requestSubmit(); } });
// Names typed in the request that aren't on the team (site/nameKeys: scrambled names the coaches' page publishes).
// If the list can't be read, nobody is turned away.
async function notOnTeam(text) {
  let keys = null;
  try { const s = await getDoc(doc(db, "site", "nameKeys")); keys = s.exists() ? new Set(s.data().keys || []) : null; } catch { keys = null; }
  if (!keys || !keys.size) return [];
  const names = String(text).split(/,|;|\n|\s+(?:and|&)\s+/i).map((x) => x.trim()).filter((x) => x.length > 1);
  const out = [];
  for (const n of names) {
    const k = nameKey(n);
    const h = k ? await shaHex64(`spiderx-v1|name|${k}`) : "";
    if (!h || !keys.has(h)) out.push(n);
  }
  return out;
}
const shaHex64 = async (t) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("");
function waitingView(user, r, declined) {
  root.innerHTML = `<div class="pa-signin"><p class="eyebrow">My Archers</p>
    <h1 class="h2">${declined ? "Not approved" : "Waiting for a coach"}</h1>
    <p class="lead">${declined
      ? `A coach didn't approve access for <strong>${esc(user.email)}</strong>. If that's a mistake, email iamteamspiderx@gmail.com.`
      : `Thanks${r && r.name ? ", " + esc(String(r.name).split(" ")[0]) : ""}! Your request for <strong>${esc(r && r.archers || "your archer")}</strong> went to the coaches. Once one approves it, come back and sign in the same way (<strong>${esc(user.email)}</strong>).`}</p>
    <button class="btn btn-outline" type="button" data-signout>Sign out</button></div>`;
}
root.addEventListener("click", async (e) => {
  const m = e.target.closest("[data-signmode]");
  if (m) { signMode = m.dataset.signmode; signInView(); return; }
  if (e.target.closest("[data-google]")) { googleSignIn(); return; }
  if (e.target.closest("[data-request]")) { requestView(null); return; }
  if (e.target.closest("[data-forgot]")) {
    const email = String($("#pa-pwform")?.elements.email.value || "").trim().toLowerCase();
    const box = $("#pa-err");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { box.textContent = "Type your email above first, then tap Forgot your password."; box.hidden = false; return; }
    try { await sendPasswordResetEmail(auth, email); } catch { /* same message either way */ }
    box.textContent = "If that email has a login, a reset email is on its way. Check spam too. No email? Ask a coach to reset your login.";
    box.hidden = false;
  }
});
function sentView(email) {
  root.innerHTML = `
  <div class="pa-signin">
    <p class="eyebrow">Parents</p>
    <h1 class="h2">Check your email</h1>
    <p class="lead">We sent a sign-in link to <strong>${esc(email)}</strong>. Open it on this device and you're in. You'll stay signed in until you sign out.</p>
    <p class="muted-s">Don't see it? Check spam or promotions. The email comes from noreply@teamspiderx-e6648.firebaseapp.com.</p>
    <button class="btn btn-outline" type="button" id="pa-again">Use a different email</button>
  </div>`;
  $("#pa-again").addEventListener("click", () => signInView());
}
// Arriving from the emailed link.
async function finishLink() {
  if (!isSignInWithEmailLink(auth, location.href)) return false;
  let email = "";
  try { email = localStorage.getItem(EMAIL_KEY) || ""; } catch { /* */ }
  if (!email) {
    // Opened on another device: ask for the email again.
    root.innerHTML = `<div class="pa-signin"><p class="eyebrow">Parents</p><h1 class="h2">Confirm your email</h1>
      <p class="lead">Type the email the sign-in link was sent to.</p>
      <form id="pa-confirm" novalidate><label class="field"><span>Parent email</span><input type="email" name="email" autocomplete="email" required></label>
      <p class="join-error" id="pa-err" role="alert" hidden></p><button class="btn btn-red btn-lg" type="submit">Sign in</button></form></div>`;
    email = await new Promise((res) => $("#pa-confirm").addEventListener("submit", (e) => { e.preventDefault(); res(e.target.elements.email.value.trim().toLowerCase()); }));
  }
  try {
    await signInWithEmailLink(auth, email, location.href);
    try { localStorage.setItem(EMAIL_KEY, email); } catch { /* */ }
  } catch {
    history.replaceState(null, "", location.pathname);
    signInView("That sign-in link has expired or was already used. Send yourself a new one.");
    return true;
  }
  history.replaceState(null, "", location.pathname);
  return false;
}

/* ---------- load the family ---------- */
let logs = [], kids = [], results = [], chart = mergeChart(null), cutMap = {}, viewer = null, coachView = false, selfView = false;
let cur = 0, program = "", seasonSel = "", ownIds = new Set();
// Opened organization box, the "All events" list and the year-over-year picks.
let orgOpen = "", orgAll = true, allOpen = false, allShown = 15, yoyPick = null, yoyMode = "score";
const allF = { org: "", prog: "", season: "", sort: "new" };

async function isCoach(user) {
  if (user.uid === HEAD_ADMIN_UID) return true;
  try { return (await getDoc(doc(db, "coaches", user.email.toLowerCase()))).exists(); } catch { return false; }
}
async function loadResults() {
  try {
    const j = await (await fetch(RESULTS_URL)).json();
    return tfaaBestOnly((j.documents || []).map((d) => { try { return JSON.parse(d.fields.data.stringValue); } catch { return null; } })
      .filter((p) => p && Array.isArray(p.sections)));
  } catch { return []; }
}
// Older parent-archer scores kept in presults/{rosterId} (family + coaches only). New ones are on the public Results page.
async function loadPrivateResults() {
  const out = [];
  for (const k of kids.filter(isAdultRec)) {
    try {
      const sn = await getDoc(doc(db, "presults", k.id));
      if (sn.exists()) for (const e of JSON.parse(sn.data().data || "{}").entries || []) if (e && Array.isArray(e.sections)) out.push(e);
    } catch { /* none yet */ }
  }
  return out;
}
// Scores the family entered themselves (tournaments without live scoring, and practice).
async function loadBoard() {
  lbBoard = null; lbHidden = new Set(); lbCache = null;
  try {
    const s = await getDoc(doc(db, "lb", "board"));
    if (s.exists() && s.data().on) lbBoard = { on: true, practice: !!s.data().practice, ...(JSON.parse(s.data().data || "{}")) };
    if (lbBoard && Array.isArray(lbBoard.archers)) for (const x of lbBoard.archers) if (x.bow === "Fixed Pins") x.bow = "Bowhunter"; // one bow class
  } catch { lbBoard = null; }
  if (lbBoard) { try { (await getDocs(collection(db, "lbopt"))).forEach((d) => { if (d.data().hide) lbHidden.add(d.id); }); } catch { /* */ } }
}
async function loadLogs() {
  try {
    // Each archer's entries (shared by everyone with access), plus this login's own entries.
    const byKid = kids.map((k) => getDocs(query(collection(db, "archerlog"), where("rosterId", "==", k.id))).catch(() => null));
    const mine = coachView ? [] : [getDocs(query(collection(db, "archerlog"), where("email", "==", String(viewer.email || "").toLowerCase()))).catch(() => null)];
    const snaps = (await Promise.all([...byKid, ...mine])).filter(Boolean);
    const seen = new Map();
    snaps.forEach((sn) => sn.docs.forEach((d) => seen.set(d.id, { id: d.id, ...d.data() })));
    return [...seen.values()];
  } catch { return []; }
}
async function loadSite(id) {
  try { const s = await getDoc(doc(db, "site", id)); return s.exists() ? s.data() : {}; } catch { return {}; }
}

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    if (!(await finishLink())) signInView();
    return;
  }
  if (requesting) return;
  // Signed in to buy or sell on Gear Swap: go back there.
  try { const nx = JSON.parse(localStorage.getItem("spx-next") || "null"); if (nx) { localStorage.removeItem("spx-next"); if (Date.now() - nx.at < 36e5 && /^gear(-manage)?\.html(\?[\w=&-]*)?$/.test(nx.url)) { location.replace(nx.url); return; } } } catch {}
  viewer = user;
  // Gear Swap managers (shop staff) and the head admin get the approval banner and "manager alerts" switch.
  (user.uid === HEAD_ADMIN_UID ? Promise.resolve(true) : getDoc(doc(db, "gearmgrs", String(user.email || "").toLowerCase())).then((d) => d.exists()).catch(() => false))
    .then((c) => { if (c && !amCoach) { amCoach = true; gearData = null; try { render(); } catch { /* not ready yet */ } } });
  isCoach(user).then((c) => { if (c && !amStaff) { amStaff = true; coachData = null; try { render(); } catch { /* not ready yet */ } } });
  root.innerHTML = `<p class="muted pa-loading">Loading your archers…</p>`;
  const viewId = new URLSearchParams(location.search).get("view");
  coachView = !!viewId && await isCoach(user);
  try {
    if (coachView) {
      const one = await getDoc(doc(db, "roster", viewId));
      if (!one.exists()) throw new Error("gone");
      const a = { id: one.id, ...one.data() };
      kids = a.loginEmail
        ? (await getDocs(query(collection(db, "roster"), where("loginEmail", "==", a.loginEmail)))).docs.map((d) => ({ id: d.id, ...d.data() }))
        : [a];
    } else {
      const email = String(user.email || "").toLowerCase();
      // 1) The roster email (email-link sign-in). 2) Archers a coach approved for this login.
      let byEmail = [], byAccess = [], acc = null;
      try { byEmail = (await getDocs(query(collection(db, "roster"), where("loginEmail", "==", email)))).docs.map((d) => ({ id: d.id, ...d.data() })); } catch { /* not verified */ }
      try { const s = await getDoc(doc(db, "access", user.uid)); acc = s.exists() ? s.data() : null; } catch { /* */ }
      if (acc && Array.isArray(acc.rosterIds)) {
        byAccess = (await Promise.all(acc.rosterIds.map((id) => getDoc(doc(db, "roster", id)).catch(() => null))))
          .filter((s) => s && s.exists()).map((s) => ({ id: s.id, ...s.data() }));
      }
      // 2b) Parents who shoot, added to an archer this login can see (they share the family).
      const famIds = byAccess.filter((k) => !isAdultRec(k)).map((k) => k.id);
      for (const cid of famIds) {
        try {
          for (const d of (await getDocs(query(collection(db, "roster"), where("childId", "==", cid), where("parentArcher", "==", true)))).docs)
            if (!byAccess.some((k) => k.id === d.id)) byAccess.push({ id: d.id, ...d.data() });
        } catch { /* none */ }
      }
      // 3) Archers a parent gave this email access to (accinv/{email}__{rosterId}).
      let invs = [];
      try { invs = (await getDocs(query(collection(db, "accinv"), where("email", "==", email)))).docs.map((d) => d.data()); } catch { /* none */ }
      const have = new Set([...byEmail, ...byAccess].map((k) => k.id));
      const byInv = (await Promise.all(invs.filter((i) => !have.has(i.rid)).map((i) => getDoc(doc(db, "roster", i.rid)).catch(() => null))))
        .filter((s2) => s2 && s2.exists()).map((s2) => ({ id: s2.id, ...s2.data() }));
      kids = [...byEmail, ...byAccess.filter((k) => !byEmail.some((x) => x.id === k.id)), ...byInv];
      // This login's own archer profile (given as "this is me"): it opens first.
      ownIds = new Set([...invs.filter((i) => i.relation === "self").map((i) => i.rid), ...(acc && acc.relation === "self" && Array.isArray(acc.rosterIds) ? acc.rosterIds : [])]);
      // The archer's own login: no payment details.
      selfView = !byEmail.length && ((!!acc && acc.relation === "self") || (!acc && invs.length > 0 && invs.every((i) => i.relation === "self")));
      // Logins this parent has given out.
      myInvites = [];
      pinOks = [];
      if (!selfView) { try { pinOks = (await getDocs(query(collection(db, "pinclaims"), where("pemail", "==", email), where("status", "==", "parent")))).docs.map((d) => ({ id: d.id, ...d.data() })); } catch { /* none */ } }
      try { cardOrders = (await getDocs(query(collection(db, "cardorders"), where("email", "==", email)))).docs.map((d) => ({ id: d.id, ...d.data() })); } catch { cardOrders = []; }
      // A second parent login a coach approved (access/{uid}, relation "parent") can give access too.
      parentAccIds = acc && acc.relation === "parent" && Array.isArray(acc.rosterIds) ? acc.rosterIds : [];
      if (byEmail.length || parentAccIds.length) { try { myInvites = (await getDocs(query(collection(db, "accinv"), where("by", "==", email)))).docs.map((d) => ({ id: d.id, ...d.data() })); } catch { /* */ } }
    }
  } catch {
    kids = [];
  }
  await Promise.all(kids.map(async (k) => { try { const h = await getDoc(doc(db, "rosterhist", k.id)); if (h.exists()) histMerge(k, h.data()); } catch { /* none */ } }));
  // Kids first (and open first); parent / adult archers after them.
  const grown = (a) => (a.parentArcher || a.adult ? 1 : 0);
  kids.sort((a, b) => grown(a) - grown(b) || String(a.firstName).localeCompare(String(b.firstName)));
  // Paused for no payment (a coach did this on the Payments page): the family sees "Access paused" until a coach
  // reactivates them. Archers from another family that isn't paused still show.
  if (!coachView && kids.some((k) => k.paused === true)) {
    const active = kids.filter((k) => k.paused !== true && !(k.parentArcher && kids.some((x) => x.paused === true && !x.parentArcher)));
    if (!active.some((k) => !k.parentArcher)) { pausedView(kids.filter((k) => k.paused === true)); return; }
    kids = active;
  }
  // Dollar amounts are kept apart (money/{id}): the family and coaches with money access can read them.
  for (const k of kids) for (const f of ["teamFee", "rangeFee", "waiveReason"]) delete k[f];
  if (!selfView) await Promise.all(kids.map((k) => getDoc(doc(db, "money", k.id)).then((m) => {
    if (m.exists()) for (const f of ["teamFee", "rangeFee"]) if (m.data()[f] != null) k[f] = m.data()[f];
  }).catch(() => {})));
  // ?coachpreview=1 lets the head admin see the Coach view that coaches with no archers get.
  const preview = user.uid === HEAD_ADMIN_UID && new URLSearchParams(location.search).get("coachpreview") === "1";
  if ((!kids.length || preview) && !coachView) {
    const staff = await isCoach(user);
    const mgr = user.uid === HEAD_ADMIN_UID || await getDoc(doc(db, "gearmgrs", String(user.email || "").toLowerCase())).then((d) => d.exists()).catch(() => false);
    if ((staff || mgr) && !window.__wantRequest) {
      coachHome = { staff, mgr }; amStaff = staff; amCoach = mgr;
      if (paTab !== "gear") paTab = "coach";
      render(); loadCoachData();
      return;
    }
  }
  if (!kids.length && !coachView && !(await isCoach(user) && !window.__wantRequest)) {
    let req = null;
    try { const s = await getDoc(doc(db, "accessreqs", user.uid)); req = s.exists() ? s.data() : null; } catch { /* */ }
    if (req && req.status === "pending") return waitingView(user, req);
    if (req && req.status === "declined") return waitingView(user, req, true);
    return requestView(user);
  }
  if (!kids.length) {
    const coach = await isCoach(user);
    root.innerHTML = `<div class="pa-signin"><p class="eyebrow">Parents</p><h1 class="h2">No archers found</h1>
      <p class="lead">${coach ? "You're signed in as a coach. Open a family from Coaches → Roster → <strong>Parent view</strong>."
        : `We couldn't find an archer with <strong>${esc(user.email)}</strong> as the parent email. Ask a coach to check the email on the roster, then sign in again.`}</p>
      <button class="btn btn-outline" type="button" data-signout>Sign out</button></div>`;
    return;
  }
  const [res, pc, cm, lg, priv] = await Promise.all([loadResults(), loadSite("pinchart"), loadSite("cutouts"), loadLogs(), loadPrivateResults(), loadBoard(), loadChallenges(), loadCoachChallenges(), loadPicks(), loadAccReqs()]);
  logs = lg;
  // Adults' scores are public now; old private copies only fill in a tournament that isn't on the public page.
  { pubIds = new Set(res.map((p) => p.id)); results = [...res, ...priv.filter((p) => !pubIds.has(p.id))]; }
  try { titleMap = titleIndex(res); } catch { titleMap = new Map(); }
  try { bestMap = bestIndex(res); } catch { bestMap = new Map(); }
  await loadTrips();
  // Prices coaches set in Coaches → Website → Prices (site/pricing).
  try { const pr = await loadSite("pricing"); const d = pr.json ? JSON.parse(pr.json) : null; const ok = (a) => Array.isArray(a) && a.length >= 3 && a.slice(0, 3).every((n) => Number(n) > 0);
    if (d && ok(d.monthly)) RENEW_PRICES.monthly.splice(0, 3, ...d.monthly.slice(0, 3).map(Number)); if (d && ok(d.yearly)) RENEW_PRICES.yearly.splice(0, 3, ...d.yearly.slice(0, 3).map(Number)); } catch { /* keep built-in */ }
  if (!coachView) { try { localStorage.setItem("spx-fam", "1"); } catch { /* */ } }
  // From the homepage "+ My tournaments" button: add that tournament and open it.
  const addKey = new URLSearchParams(location.search).get("trip");
  if (addKey && !coachView) {
    const ev = teamEvents.find((x) => evKey(x) === addKey);
    if (ev) { try { const tr = await addTrip(ev); tripOpen = tr.id; } catch { /* rules not ready */ } }
    paTab = "trips"; try { localStorage.setItem("pa-tab", "trips"); } catch { /* */ }
    history.replaceState(null, "", location.pathname);
  }
  try { chart = mergeChart(pc.json ? JSON.parse(pc.json) : null); } catch { chart = mergeChart(null); }
  try { cutMap = cm.data ? JSON.parse(cm.data) : {}; } catch { cutMap = {}; }
  // Open on this login's own profile when it has one (a parent who shoots), else the first archer.
  cur = Math.max(0, kids.findIndex((k) => ownIds.has(k.id) && (k.parentArcher || k.adult))); program = ""; seasonSel = "";
  render();
  loadAlerts();
});
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-signout]")) pushOff().catch(() => {}).finally(() => signOut(auth).then(() => { location.href = location.pathname; }));
});

/* ---------- tournament history for one archer ---------- */
// Indoor or outdoor: from the tournament name, then the arrow count, then the time of year.
function programOf(p, row) {
  const n = `${p.name || ""} ${p.source === "tfaa" ? "tfaa" : ""}`;
  if (p.venue === "indoor" || p.venue === "outdoor") return p.venue;
  // HLSR Target is shot indoors (NRG Center), even though it's held in October.
  if (orgOf(p) === "hlsr") return "indoor";
  // S3DA Vegas / indoor events: "S3DA" would otherwise read as a 3D shoot.
  if (orgOf(p) === "s3da" && /vegas|indoor/i.test(p.name || "")) return "indoor";
  // HLSR 3D is shot indoors (NRG Center), like HLSR Target.
  if (orgOf(p) === "hlsr3d") return "indoor";
  if (p.source === "asa" || /\basa\b|3-?d/i.test(n)) return "outdoor";
  // Texas Ringer is always an indoor round (60 arrows, out of 420), even in August.
  if (/indoor|vegas|tfaa|lancaster|ringer|sywab/i.test(n) || p.org === "sywab") return "indoor";
  if (/outdoor|target|field|3-?d|usat|720|gator cup|showdown|buckeye/i.test(n)) return "outdoor";
  if (row && row.arrows > 1) return row.arrows % 72 === 0 ? "outdoor" : "indoor";
  const d = parseYmd(p.startDate);
  return d && d.getMonth() >= 3 && d.getMonth() <= 9 ? "outdoor" : "indoor";
}
// Which organization a tournament belongs to. Each has its own season best and average.
const ORGS = [
  { id: "usa", name: "USA Archery", color: "#60A5FA" },
  { id: "tsaa", name: "TSAA", color: "#E879F9" },
  { id: "nfaa", name: "NFAA", color: "#F5B942" },
  { id: "vegas", name: "Vegas", color: "#F472B6" },
  { id: "s3da", name: "S3DA", color: "#A3E635" },
  { id: "lancaster", name: "Lancaster", color: "#4ADE80" },
  { id: "ringer", name: "Texas Ringer", color: "#FF5A5A" },
  { id: "tfaa", name: "TFAA", color: "#A78BFA" },
  { id: "sywab", name: "SYWAB", color: "#2DD4BF" },
  { id: "asa", name: "ASA", color: "#FB923C" },
  { id: "4h", name: "4-H", color: "#34D399" },
  { id: "hlsr", name: "HLSR Target", color: "#38BDF8" },
  { id: "hlsr3d", name: "HLSR 3D", color: "#FBBF24" },
  { id: "other", name: "Other", color: "#D4D4D4" }
];
const ORG = Object.fromEntries(ORGS.map((o) => [o.id, o]));
function orgOf(p) {
  const n = String(p.name || "");
  if (/\bhlsr\b|houston livestock|rodeo/i.test(n)) return /3-?d/i.test(n) ? "hlsr3d" : "hlsr";
  if (/\b4-?h\b/i.test(n)) return "4h";
  if (p.source === "asa" || /\basa\b/i.test(n)) return "asa";
  // S3DA: Scholastic 3D Archery (their Vegas National Championship shoots a Vegas 3-spot, out of 300).
  if (p.org === "s3da" || p.source === "s3da" || /\bs3da\b|scholastic 3-?d/i.test(n)) return "s3da";
  if (/vegas/i.test(n)) return "vegas";
  if (/lancaster/i.test(n)) return "lancaster";
  if (/ringer/i.test(n)) return "ringer";
  // SYWAB: Shoot Your Way Across the Bayou (Louisiana Field Archery indoor league, NFAA 5-spot, out of 300).
  if (p.org === "sywab" || /\bsywab\b|across the bayou/i.test(n)) return "sywab";
  if (p.org && ORG[p.org]) return p.org;
  if (p.source === "tfaa" || /\btfaa\b|texas field/i.test(n)) return "tfaa";
  if (/\bnfaa\b|sectional|shooter'?s? school/i.test(n)) return "nfaa";
  // TSAA: Texas State Archery Association (USA Archery's Texas state association, state indoor/outdoor championships).
  if (p.org === "tsaa" || /\btsaa\b|texas state archery|texas state (indoor|outdoor) championship/i.test(n)) return "tsaa";
  if (p.source === "be" || /usa archery|joad|usat|nationals|aggie|jod/i.test(n)) return "usa";
  return "other";
}
// Points in ONE round for each organization. Indoor: USA Archery, NFAA, Vegas and TFAA are 300 (30 arrows,
// or 60 on a 5-point NFAA face); Lancaster is 330 (X = 11); Texas Ringer is 420 (60 arrows, X = 7).
// Outdoor: a 720 (72 arrows) is two 360 halves. Two rounds = 600, four = 1200, and so on.
function roundMax(org, program) {
  if (org === "asa" || org === "hlsr3d") return 240; // 3D (ASA-style): 20 targets, 12 points top
  if (org === "4h" || org === "hlsr") return 300;    // 30 arrows per round: 300, two rounds 600
  if (program === "outdoor") return 360;
  return { lancaster: 330, ringer: 420 }[org] || 300;
}
function roundsIn(row, org, program) {
  if (Array.isArray(row.rs) && row.rs.length) return row.rs.length;
  if (row.nr > 1) return row.nr;
  // 3D shoots (ASA / HLSR 3D) list one total per round; never guess extra rounds from a high total.
  if (org === "asa" || org === "hlsr3d") return 1;
  if (row.arrows > 1) return Math.max(1, Math.round(row.arrows / (program === "outdoor" ? 36 : org === "ringer" || org === "nfaa" || org === "sywab" ? 60 : 30)));
  return Math.max(1, Math.ceil(row.total / roundMax(org, program)));
}
// Season: August 1 to July 31 (the indoor season runs through the winter).
const seasonOf = (d) => { const x = parseYmd(d); if (!x) return ""; const y = x.getMonth() >= 7 ? x.getFullYear() : x.getFullYear() - 1; return `${y}–${String(y + 1).slice(2)}`; };
const one = (n) => Math.round(n * 10) / 10;
// The bow a result was shot with, read from its category ("Barebow U18 Men", "BBR", "Freestyle", "Open", "MBH"…).
function bowTag(cat, sec) {
  const s = `${cat || ""} ${sec || ""}`.toLowerCase();
  if (/bare|\bbbr\b|\bbb\b/.test(s)) return "Barebow";
  if (/fixed|pins|hunter|\bbhfs\b|\bmbh\b|\bbh\b|\bmbfs\b/.test(s)) return "Bowhunter";
  if (/recurve|olympic/.test(s)) return "Recurve";
  if (/compound|freestyle|\bfs\b|\bopen\b/.test(s)) return "Compound";
  return "";
}
const BOW_ICON = { Barebow: "🏹", Compound: "🎯", Recurve: "🏹", Bowhunter: "🦌" };
// An archer's photo: an uploaded / approved photo first, else their built-in Elite card photo (same as Our Team).
function kidPhoto(k) {
  if (k.photoUrl) return k.cutUrl || cutMap[k.photoUrl] || k.photoUrl;
  const def = (window.DEFAULT_PHOTOS || {})["elite-" + `${k.firstName || ""} ${k.lastName || ""}`.trim().toLowerCase().replace(/ /g, "-")];
  return def ? cutMap[def] || def : "";
}
const bowLabel = (b) => (b === "Bowhunter" ? "Bowhunter / Fixed Pins" : b);
function historyFor(a) {
  const key = nameKey(`${a.firstName}${a.lastName}`);
  const rb = bowOf(a.division);
  const out = [];
  for (const p of results) {
    // A family-entered score a coach approved: the family already sees their own entry, so skip the public copy.
    if (String(p.id).startsWith("fam-") && (p.famIds || [String(p.id).slice(4)]).some((id) => logs.some((l) => l.id === id && l.rosterId === a.id))) continue;
    const mineAll = (s) => s.rows.filter((r) => nameKey(r.name) === key);
    const bowR = (r, s) => bowTag(r.cat, s.name) || rb;
    // Shot more than one bow at this event: one entry per bow (the first bow keeps the plain entry).
    const bows = [];
    for (const s of p.sections) if (!s.bracket) for (const r of mineAll(s)) { const b = bowR(r, s); if (!bows.includes(b)) bows.push(b); }
    if (!bows.length) bows.push("");
    bows.forEach((bw, bi) => {
    const mine = (s) => mineAll(s).filter((r) => bows.length < 2 || bowR(r, s) === bw || (s.bracket && bi === 0 && !bowTag(r.cat, s.name)));
    const qualSec = p.sections.find((s) => !s.bracket && mine(s).length);
    const brSec = p.sections.find((s) => s.bracket && mine(s).length);
    if (!qualSec && !brSec) return;
    const q = qualSec ? mine(qualSec)[0] : null, b = brSec ? mine(brSec)[0] : null;
    const settled = b && !/^(In |Advancing)/.test(b.finish || "");
    const rank = b && b.rank ? b.rank : q && q.rank ? q.rank : null;
    const place = b && b.finish ? b.finish.split(" · ")[0] : q && q.rank ? `${ordinal(q.rank)}${q.of ? ` of ${q.of}` : ""}` : "";
    const row = q || b;
    const prog = programOf(p, row), org = orgOf(p);
    const rounds = q && q.total ? roundsIn(q, org, prog) : 0;
    // Real round scores when the results have them (USA Archery on Between Ends); otherwise the total split evenly.
    let rs = q && Array.isArray(q.rs) && q.rs.length ? q.rs.map((x) => +x[0] || 0) : null;
    // Round scores the family typed in (results that only list a total); used when they add up to the total.
    const fam = !rs && q && rounds > 1 ? logs.find((l) => l.type === "rounds" && l.rosterId === a.id && l.tid === p.id) : null;
    const famOk = fam && Array.isArray(fam.rounds) && fam.rounds.length === rounds && fam.rounds.reduce((t, n) => t + n, 0) === q.total;
    if (famOk) rs = fam.rounds.slice();
    out.push({
      famFix: famOk ? fam.id : null, tid: p.id,
      rounds, rs, exact: !!rs || rounds === 1, rmax: roundMax(org, prog), perRound: rounds ? one(q.total / rounds) : null,
      bestRound: rs ? Math.max(...rs) : rounds ? one(q.total / rounds) : null,
      id: p.id, name: p.name, location: p.location || "", date: p.startDate || "", program: prog,
      score: q && q.total ? q.total : null, xs: q ? q.inner : null, tens: q && q.tens != null && q.tens !== "" ? +q.tens || 0 : null, innerLabel: qualSec ? qualSec.innerLabel || "Xs" : "Xs",
      org: orgOf(p), season: seasonOf(p.startDate), cat: row.cat || "", place, rank,
      podium: !!rank && rank <= 3 && (b ? settled : true), live: p.status === "live",
      src: p.source || "", listedAs: (q && q.listedAs) || (row && row.listedAs) || "", of: (b && b.rank && b.of) || (q && q.of) || null,
      bow: bw || rb, bowSplit: bi > 0
    });
    });
  }
  for (const l of logs.filter((x) => x.type === "tournament" && x.rosterId === a.id)) {
    const rr = (l.rounds || []).map(Number).filter((n) => Number.isFinite(n) && n > 0);
    if (!rr.length) continue;
    const total = rr.reduce((t, n) => t + n, 0), org = ORG[l.org] ? l.org : "other", prog = l.program === "outdoor" ? "outdoor" : "indoor";
    const rmax = roundMax(org, prog);
    // One box with a multi-round total (566 for a 600): count the rounds from the total.
    const split = rr.length === 1 && total > rmax && org !== "asa" && org !== "hlsr3d";
    const rounds = split ? Math.ceil(total / rmax) : rr.length;
    out.push({
      id: l.id, manual: true, name: l.name, location: l.location || "", date: l.date, program: prog, org, season: seasonOf(l.date),
      score: total, xs: l.xs ?? null, rounds, rs: !split && rr.length > 1 ? rr : null, exact: !split, rmax, perRound: one(total / rounds),
      bestRound: split ? one(total / rounds) : Math.max(...rr), cat: [l.bow, l.division].filter(Boolean).join(" · "),
      place: l.place ? `${ordinal(l.place)}${l.of ? ` of ${l.of}` : ""}` : "", rank: l.place || null, podium: !!l.place && l.place <= 3, live: false,
      src: "manual", of: l.of || null, bow: bowTag(l.bow, l.division) || bowOf(a.division)
    });
  }
  // Middle-hit counts the family typed in (5s on a 5-spot, 10s at Vegas): no coach approval needed.
  for (const h of out) {
    h.midKey = h.manual ? `log-${h.id}` : h.tid;
    const m = logs.filter((l) => l.type === "middle" && l.rosterId === a.id && l.tid === h.midKey).sort((x, y) => String(y.id).localeCompare(String(x.id)))[0];
    if (m && Number.isInteger(+m.n)) h.midFam = { n: +m.n, id: m.id };
  }
  return out.sort((x, y) => (y.date || "").localeCompare(x.date || ""));
}

/* ---------- drawing ---------- */
// Every organization on one chart: each score as points per round, scaled to a 300 round indoors
// (720 outdoors) so Lancaster (330) and Texas Ringer (420) sit on the same scale.
function chartSVG(pts, scale) {
  if (!pts.length) return `<p class="muted-s">No scores this season yet.</p>`;
  const W = 760, H = 280, L = 50, R = 20, T = 20, B = 40;
  const val = (p) => p.perRound * scale / p.rmax;
  const vals = pts.map(val);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = Math.max(3, (hi - lo) * 0.15);
  lo = Math.max(0, Math.floor((lo - pad) / 5) * 5); hi = Math.min(Math.max(scale, ...vals), Math.ceil((hi + pad) / 5) * 5);
  if (hi <= lo) hi = lo + 10;
  const ts = pts.map((p) => parseYmd(p.date)?.getTime() ?? 0);
  const t0 = Math.min(...ts), t1 = Math.max(...ts);
  const x = (p) => t1 > t0 ? L + ((parseYmd(p.date).getTime() - t0) / (t1 - t0)) * (W - L - R) : (L + W - R) / 2;
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const ticks = [lo, Math.round((lo + hi) / 2), hi];
  const grid = ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="#262626"/><text x="${L - 10}" y="${(y(v) + 4).toFixed(1)}" fill="#A3A3A3" font-size="12" text-anchor="end">${v}</text>`).join("");
  const lines = ORGS.map((o) => {
    const mine = pts.filter((p) => p.org === o.id);
    if (!mine.length) return "";
    const line = mine.length > 1 ? `<polyline points="${mine.map((p) => `${x(p).toFixed(1)},${y(val(p)).toFixed(1)}`).join(" ")}" fill="none" stroke="${o.color}" stroke-width="3"/>` : "";
    const dots = mine.map((p) => `<circle cx="${x(p).toFixed(1)}" cy="${y(val(p)).toFixed(1)}" r="6" fill="${o.color}" stroke="#141414" stroke-width="2"><title>${esc(o.name)} · ${esc(p.name)}: ${p.score}${p.rs ? ` (rounds ${p.rs.join(" + ")})` : p.rounds > 1 ? ` (${p.rounds} rounds, about ${p.perRound} each)` : ""}</title></circle>`).join("");
    return line + dots;
  }).join("");
  const seen = new Set();
  const labels = pts.slice().sort((a, b) => x(a) - x(b)).filter((p, i, arr) => {
    const k = Math.round(x(p) / 70);
    if (seen.has(k) && i !== arr.length - 1) return false;
    seen.add(k); return true;
  }).map((p) => `<text x="${x(p).toFixed(1)}" y="${H - 14}" fill="#A3A3A3" font-size="12" text-anchor="middle">${esc(fmtDate(parseYmd(p.date), false))}</text>`).join("");
  return `<svg class="pa-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Scores per round for each organization this season">${grid}${lines}${labels}</svg>`;
}

/* ---------- tournaments by organization, all events, year over year ---------- */
const SRC_LABEL = { be: "Live scoring", eos: "Live scoring", eosa: "Eyes on Score", tfaa: "TFAA results", asa: "ASA results", ianseo: "Ianseo", family: "Coach approved", manual: "Manual entry" };
const outOf = (h) => h.org === "hlsr3d" || !h.rounds ? null : h.rounds * h.rmax;
const topPct = (h) => h.rank && h.of ? Math.max(1, Math.ceil((h.rank / h.of) * 100)) : null;
function nameCell(h) {
  const src = (SRC_LABEL[h.src] ? `<br><span class="pa-src">${SRC_LABEL[h.src]}${h.famFix ? " · rounds by family" : ""}</span>` : "")
    + (h.listedAs ? `<br><span class="pa-src">Eyes on Score ID · listed as “${esc(h.listedAs)}”</span>` : "");
  return `${h.manual ? `<strong>${esc(h.name)}</strong>` : `<a href="results.html?t=${encodeURIComponent(h.id)}">${esc(h.name)}</a>`}${h.live ? ` <span class="pa-live">Live</span>` : ""}${src}`;
}
function placeCell(h) {
  if (!h.place) return "";
  const t = topPct(h);
  return `${esc(h.place)}${t && !/ of /.test(h.place) && h.of ? ` <span class="muted-s">of ${h.of}</span>` : ""}`;
}
function orgPanel(o, list, seasonLabel) {
  const pts = list.filter((h) => h.perRound != null).slice().reverse().map((h) => ({ v: h.perRound, date: h.date, label: `${h.name}: ${h.perRound} a round` }));
  const max = o.id === "hlsr3d" ? Math.max(...pts.map((p) => p.v), 240) : (list[0] || {}).rmax || 300;
  return `<div class="pa-box pa-orgpanel" style="--oc:${o.color}" id="pa-orgpanel">
    <div class="pa-chart-head"><div><h3 class="pa-h3">${esc(o.name)} · every tournament</h3>
      <p class="muted-s">${o.id === "hlsr3d" ? "Qualifying plus finals" : `Out of ${max} per round`} · ${list.length} tournament${list.length === 1 ? "" : "s"} ${orgAll ? "in all seasons" : `in ${esc(seasonLabel)}`}</p></div>
      <div class="pa-chips" role="group" aria-label="Which seasons">
        <button type="button" aria-pressed="${!orgAll}" data-orgall="0">${seasonSel === "all" ? "Selected seasons" : "This season"}</button>
        <button type="button" aria-pressed="${orgAll}" data-orgall="1">All seasons</button>
        <button type="button" data-org="${o.id}" aria-label="Close ${esc(o.name)} list">Close</button></div></div>
    ${lineChart(pts, max, o.color)}
    <div class="pa-scroll"><table class="pa-table"><thead><tr><th>Date</th><th>Tournament</th><th>Division</th><th>Rounds</th><th class="num">Total</th><th class="num">${o.id === "asa" || o.id === "hlsr3d" ? "12s" : "X's"}</th><th class="num">Place</th></tr></thead><tbody>
    ${list.map((h) => `<tr><td class="muted-s">${esc(fmtDate(parseYmd(h.date)))}</td><td>${nameCell(h)}</td><td class="muted-s">${esc(h.cat)}</td>
      <td>${h.rs ? h.rs.join(" · ") : h.rounds > 1 ? `${h.rounds} rounds` : h.rounds ? "1 round" : "—"}</td>
      <td class="num"><span class="pa-score">${h.score ?? "—"}</span>${outOf(h) && h.score ? ` <span class="muted-s">/ ${outOf(h)}</span>` : ""}</td>
      <td class="num">${h.xs ?? ""}</td><td class="num${h.podium ? " pa-gold" : ""}">${placeCell(h)}</td></tr>`).join("")}
    </tbody></table></div></div>`;
}
let multiBowNow = false;
function allEventsBlock(hist) {
  const seasons = [...new Set(hist.map((h) => h.season).filter(Boolean))].sort().reverse();
  let list = hist.filter((h) => (!allF.org || h.org === allF.org) && (!allF.prog || h.program === allF.prog) && (!allF.season || h.season === allF.season));
  if (allF.sort === "score") list = list.slice().sort((a, b) => (b.perRound ?? -1) / (b.rmax || 300) - (a.perRound ?? -1) / (a.rmax || 300));
  if (allF.sort === "place") list = list.slice().sort((a, b) => (topPct(a) ?? 999) - (topPct(b) ?? 999) || (a.rank ?? 999) - (b.rank ?? 999));
  const shown = list.slice(0, allShown);
  const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(label)}</option>`;
  return `<section class="pa-box pa-all" id="pa-all">
    <div class="pa-chart-head"><h2 class="pa-h2">All events</h2><button type="button" class="btn btn-outline btn-sm" data-allopen>Hide all events</button></div>
    <div class="pa-filters">
      <label><span class="pa-lab">Organization</span><select data-allf="org">${opt("", "All organizations", allF.org)}${ORGS.filter((o) => hist.some((h) => h.org === o.id)).map((o) => opt(o.id, o.name, allF.org)).join("")}</select></label>
      <label><span class="pa-lab">Indoor / outdoor</span><select data-allf="prog">${opt("", "Both", allF.prog)}${opt("indoor", "Indoor", allF.prog)}${opt("outdoor", "Outdoor", allF.prog)}</select></label>
      <label><span class="pa-lab">Season</span><select data-allf="season">${opt("", "All seasons", allF.season)}${seasons.map((x) => opt(x, x, allF.season)).join("")}</select></label>
      <label><span class="pa-lab">Sort by</span><select data-allf="sort">${opt("new", "Newest first", allF.sort)}${opt("score", "Best score", allF.sort)}${opt("place", "Best place", allF.sort)}</select></label>
      <span class="muted-s pa-count">Showing ${shown.length} of ${list.length} event${list.length === 1 ? "" : "s"}</span>
    </div>
    ${list.length ? `<div class="pa-scroll"><table class="pa-table"><thead><tr><th>Date</th><th>Tournament</th><th>Organization</th>${multiBowNow ? "<th>Bow</th>" : ""}<th>Type</th><th class="num">Score</th><th class="num">Per round</th><th class="num">Place</th></tr></thead><tbody>
    ${shown.map((h) => `<tr><td class="muted-s">${esc(fmtDate(parseYmd(h.date)))}</td><td>${nameCell(h)}</td><td><span class="pa-orgtag" style="--oc:${ORG[h.org].color}">${esc(ORG[h.org].name)}</span></td>
      ${multiBowNow ? `<td>${bowChip(h)}</td>` : ""}<td>${h.program === "outdoor" ? "Outdoor" : "Indoor"}</td><td class="num"><span class="pa-score">${h.score ?? "—"}</span>${outOf(h) && h.score ? ` <span class="muted-s">/ ${outOf(h)}</span>` : ""}</td>
      <td class="num">${h.perRound ?? ""}</td><td class="num${h.podium ? " pa-gold" : ""}">${placeCell(h)}</td></tr>`).join("")}
    </tbody></table></div>` : `<p class="muted">No events match these filters.</p>`}
    ${list.length > shown.length ? `<button type="button" class="btn btn-outline btn-sm pa-more" data-allmore>Show ${Math.min(15, list.length - shown.length)} more</button>` : ""}
  </section>`;
}
// The same event in different years: "2025 Vegas Shoot" and "2026 Vegas Shoot" are one series.
const seriesKey = (n) => String(n || "").toLowerCase().replace(/\b(19|20)\d{2}\b/g, " ").replace(/\b\d+(st|nd|rd|th)\s+annual\b/g, " ").replace(/\bannual\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
const seriesName = (n) => String(n || "").replace(/\b(19|20)\d{2}\b/g, " ").replace(/\b\d+(st|nd|rd|th)\s+annual\b/gi, " ").replace(/\s+/g, " ").replace(/^[\s\-–:·]+|[\s\-–:·]+$/g, "").trim();
const YOY_COLORS = ["#F472B6", "#F5B942", "#60A5FA", "#4ADE80", "#A78BFA", "#FB923C"];
const yearOf = (h) => (parseYmd(h.date) || new Date(0)).getFullYear();
function seriesList(hist) {
  const map = new Map();
  for (const h of hist) {
    if (h.perRound == null) continue;
    const k = seriesKey(h.name);
    if (!k) continue;
    if (!map.has(k)) map.set(k, { key: k, name: seriesName(h.name), org: h.org, byYear: new Map() });
    const s = map.get(k), y = yearOf(h), prev = s.byYear.get(y);
    // Two entries in one year (two days listed separately): keep the better one.
    if (!prev || (h.perRound > prev.perRound)) s.byYear.set(y, h);
  }
  return [...map.values()].filter((s) => s.byYear.size >= 2)
    .map((s) => ({ ...s, years: [...s.byYear.keys()].sort((a, b) => a - b) }))
    .sort((a, b) => b.years.length - a.years.length || b.years[b.years.length - 1] - a.years[a.years.length - 1]);
}
function yoyChart(sel) {
  const years = [...new Set(sel.flatMap((s) => s.years))].sort((a, b) => a - b);
  const W = 800, H = 280, L = 56, R = 70, T = 24, B = 44;
  const val = (h) => yoyMode === "place" ? topPct(h) : h.perRound;
  const vals = sel.flatMap((s) => s.years.map((y) => val(s.byYear.get(y)))).filter((v) => v != null);
  if (!vals.length) return `<p class="muted-s">No places listed for these events yet, so there's nothing to compare by place.</p>`;
  let lo, hi;
  if (yoyMode === "place") { lo = 0; hi = Math.min(100, Math.ceil((Math.max(...vals) + 5) / 10) * 10); }
  else { const pad = Math.max(3, (Math.max(...vals) - Math.min(...vals)) * 0.15); lo = Math.floor((Math.min(...vals) - pad) / 5) * 5; hi = Math.ceil((Math.max(...vals) + pad) / 5) * 5; }
  const x = (y) => years.length > 1 ? L + (years.indexOf(y) / (years.length - 1)) * (W - L - R) : (L + W - R) / 2;
  // Place: top 1% is at the top of the chart.
  const yy = (v) => yoyMode === "place" ? T + (v - lo) / (hi - lo) * (H - T - B) : T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const ticks = [lo, Math.round((lo + hi) / 2), hi];
  const grid = ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${yy(v).toFixed(1)}" y2="${yy(v).toFixed(1)}" stroke="#262626"/><text x="${L - 10}" y="${(yy(v) + 4).toFixed(1)}" fill="#A3A3A3" font-size="12" text-anchor="end">${yoyMode === "place" ? (v === 0 ? "Top" : `${v}%`) : v}</text>`).join("");
  let marks = "";
  const first = sel[0], seen = new Set();
  first.years.forEach((y, i) => {
    if (!i) return;
    const div = (h) => String(h.cat || "").split(" · ").filter((p) => /u\d{2}|cub|youth|junior|cadet|bowman|senior|adult|master|young adult/i.test(p)).join(" ");
    const a = div(first.byYear.get(first.years[i - 1])), b = div(first.byYear.get(y));
    if (a && b && a !== b && !seen.has(y)) { seen.add(y); marks += `<line x1="${x(y).toFixed(1)}" x2="${x(y).toFixed(1)}" y1="${T}" y2="${H - B}" stroke="#737373" stroke-dasharray="4 5"/><text x="${(x(y) > W / 2 ? x(y) - 8 : x(y) + 8).toFixed(1)}" y="${T + 12}" fill="#D4D4D4" font-size="12" text-anchor="${x(y) > W / 2 ? "end" : "start"}">Moved to ${esc(b)}</text>`; }
  });
  const lines = sel.map((s, i) => {
    const c = YOY_COLORS[i % YOY_COLORS.length], pts = s.years.map((y) => [y, val(s.byYear.get(y))]).filter((p) => p[1] != null);
    if (!pts.length) return "";
    const dash = i % 2 ? ` stroke-dasharray="9 6"` : "";
    const mk = (px, py, h) => i % 2 ? `<rect x="${(px - 6).toFixed(1)}" y="${(py - 6).toFixed(1)}" width="12" height="12" fill="${c}"><title>${esc(s.name)} ${yearOf(h)}: ${h.score}${h.place ? ` · ${esc(h.place)}` : ""}</title></rect>` : `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="6" fill="${c}"><title>${esc(s.name)} ${yearOf(h)}: ${h.score}${h.place ? ` · ${esc(h.place)}` : ""}</title></circle>`;
    const last = pts[pts.length - 1];
    return (pts.length > 1 ? `<polyline points="${pts.map(([y, v]) => `${x(y).toFixed(1)},${yy(v).toFixed(1)}`).join(" ")}" fill="none" stroke="${c}" stroke-width="3"${dash}/>` : "")
      + pts.map(([y, v]) => mk(x(y), yy(v), s.byYear.get(y))).join("")
      + `<text x="${(x(last[0]) + 12).toFixed(1)}" y="${(yy(last[1]) + 4).toFixed(1)}" fill="${c}" font-size="13" font-weight="700">${yoyMode === "place" ? `top ${last[1]}%` : last[1]}</text>`;
  }).join("");
  const labels = years.map((y) => `<text x="${x(y).toFixed(1)}" y="${H - 16}" fill="#A3A3A3" font-size="13" text-anchor="middle">${y}</text>`).join("");
  return `<svg class="pa-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${yoyMode === "place" ? "Place as a percentage of the field" : "Average per round"} by year for ${esc(sel.map((s) => s.name).join(" and "))}">${grid}${marks}${lines}${labels}</svg>`;
}
function yoyBlock(hist) {
  const all = seriesList(hist);
  if (!all.length) return `<section class="pa-box pa-yoy"><h2 class="pa-h2">Year over year</h2>
    <p class="muted">Once your archer has shot the same event in two different years (like the Vegas Shoot or NFAA Indoor Nationals), it shows up here so you can see how they've grown.</p></section>`;
  if (!yoyPick || !yoyPick.some((k) => all.some((s) => s.key === k))) {
    const pref = all.filter((s) => s.org === "vegas" || /nfaa.*national|national.*nfaa|indoor national/.test(s.key)).map((s) => s.key);
    yoyPick = (pref.length ? pref : all.map((s) => s.key)).slice(0, 2);
  }
  const sel = all.filter((s) => yoyPick.includes(s.key));
  const cards = sel.map((s, i) => {
    const c = YOY_COLORS[i % YOY_COLORS.length];
    const best = s.years.reduce((m, y) => (s.byYear.get(y).perRound > s.byYear.get(m).perRound ? y : m), s.years[0]);
    const one0 = s.byYear.get(s.years[0]);
    return `<div class="pa-yoy-event"><div class="pa-yoy-name" style="color:${c}">${esc(s.name)} <span class="muted-s">· ${esc(ORG[s.org].name)}${outOf(one0) ? `, out of ${outOf(one0)}` : ""}</span></div>
      <div class="pa-yoy-cards">${s.years.map((y, j) => {
        const h = s.byYear.get(y), prev = j ? s.byYear.get(s.years[j - 1]) : null;
        let delta = "";
        if (prev) {
          const sameShape = prev.rounds === h.rounds && prev.score != null && h.score != null;
          const d = sameShape ? h.score - prev.score : one(h.perRound - prev.perRound);
          delta = d === 0 ? `<span class="muted-s">Same as ${s.years[j - 1]}</span>` : `<span class="${d > 0 ? "pa-up" : "pa-down"}">${d > 0 ? "▲ +" : "▼ "}${d}${sameShape ? "" : " a round"} from ${s.years[j - 1]}</span>`;
        } else delta = `<span class="muted-s">First year</span>`;
        const t = topPct(h);
        return `<div class="pa-yoy-card${y === best && s.years.length > 1 ? " pa-yoy-best" : ""}" style="--oc:${c}">
          <span class="pa-lab">${y}${h.cat ? ` · ${esc(h.cat)}` : ""}${y === best ? " · Best" : ""}</span>
          <span><span class="pa-big">${h.score ?? "—"}</span>${outOf(h) ? ` <span class="muted-s">/ ${outOf(h)}</span>` : ""}</span>
          <span class="muted-s">${one(h.perRound)} a round${h.xs != null && h.xs !== "" && +h.xs > 0 ? ` · ${h.xs} ${h.org === "asa" || h.org === "hlsr3d" ? "12s" : "X's"}` : ""}</span>
          ${h.place ? `<span>${esc(h.place)}${t ? ` · <span class="muted-s">top ${t}%</span>` : ""}</span>` : ""}
          ${delta}</div>`;
      }).join("")}</div></div>`;
  }).join("");
  return `<section class="pa-box pa-yoy" id="pa-yoy">
    <div class="pa-chart-head"><h2 class="pa-h2">Year over year</h2>
      <div class="pa-chips" role="group" aria-label="Chart shows"><button type="button" aria-pressed="${yoyMode === "score"}" data-yoymode="score">Score per round</button><button type="button" aria-pressed="${yoyMode === "place"}" data-yoymode="place">Place (top %)</button></div></div>
    <div class="pa-chips pa-yoy-pick" role="group" aria-label="Events to compare">${all.slice(0, 10).map((s) => {
      const i = sel.indexOf(s);
      return `<button type="button" aria-pressed="${i >= 0}" data-yoy="${esc(s.key)}">${i >= 0 ? `<i style="background:${YOY_COLORS[i % YOY_COLORS.length]}"></i>` : ""}${esc(s.name)} <small>${s.years.length} yrs</small></button>`;
    }).join("")}</div>
    ${sel.length ? yoyChart(sel) + cards : `<p class="muted-s">Pick an event above to compare.</p>`}
    <p class="muted-s">Different events use different targets and arrow counts (Vegas is 30 arrows a round on a 3-spot; NFAA indoor is 60 arrows on the 5-spot), so each event is compared with its own past years. To line up different events, switch the chart to Place (top %).</p>
  </section>`;
}

/* ---------- age-up alert, personal records, goals, practice vs tournament, team leaderboard ---------- */
const birthYearOf = (a) => { const y = +String(a.birthDate || "").slice(0, 4) || +a.birthYear || +((String(a.notes || "").match(/\bborn\s+(\d{4})\b/i) || [])[1]); return y > 1900 && y < 2100 ? y : null; };
// USA Archery: age class by the calendar year of a birthday (U13 through the year you turn 12, U15 → 14, U18 → 17, U21 → 20).
const classIn = (by, year) => { const age = year - by; return age <= 12 ? "U13" : age <= 14 ? "U15" : age <= 17 ? "U18" : age <= 20 ? "U21" : age >= 70 ? "70+" : age >= 60 ? "60+" : age >= 50 ? "50+" : "Senior"; };
const isAdultCls = (c) => ["Senior", "50+", "60+", "70+"].includes(c);
const isAdultRec = (k) => !!(k && (k.parentArcher || k.adult));
// Fixed Pins and Bowhunter are the same bow class: one group, "Bowhunter" (shown as "Bowhunter / Fixed Pins").
const bowOf = (d) => { const s = String(d || "").toLowerCase(); return /bare/.test(s) ? "Barebow" : /fixed|pins|hunter|bhfs/.test(s) ? "Bowhunter" : /recurve|olympic/.test(s) ? "Recurve" : /compound|freestyle/.test(s) ? "Compound" : ""; };
const genderOf = (g) => { const s = String(g || "").trim().toLowerCase(); return /^(f|w|girl|wom)/.test(s) ? "W" : /^(m|b|boy|man)/.test(s) ? "M" : ""; };
// Outdoor (USA Archery) distance in metres by bow and age class.
const OUT_DIST = {
  Recurve: { U13: 30, U15: 40, U18: 60, U21: 70, Senior: 70 },
  Compound: { U13: 30, U15: 40, U18: 50, U21: 50, Senior: 50 },
  Bowhunter: { U13: 30, U15: 40, U18: 50, U21: 50, Senior: 50 },
  Barebow: { U13: 30, U15: 30, U18: 50, U21: 50, Senior: 50 }
};
for (const b of Object.values(OUT_DIST)) b["50+"] = b["60+"] = b["70+"] = b.Senior;
// Ask families for the birthday (sets age class, age-up alert and leaderboard group). Saved to the archer's roster profile.
let bdayEdit = false;
function birthdayBlock(a) {
  const has = /^\d{4}-\d{2}-\d{2}$/.test(String(a.birthDate || ""));
  if (coachView) return has ? "" : `<div class="pa-bday"><div><strong>No birthday on file for ${esc(a.firstName)}</strong><p class="muted-s">The family sees a box here asking them to add it.</p></div></div>`;
  if (has && !bdayEdit) return "";
  const y = new Date().getFullYear();
  return `<form class="pa-bday" id="pa-bday" data-rid="${esc(a.id)}" novalidate>
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#C8102E" stroke-width="2" aria-hidden="true"><rect x="3" y="9" width="18" height="12" rx="1"/><path d="M3 14h18M12 9V5M8 9V7M16 9V7"/></svg>
    <div class="pa-bday-txt"><strong class="pa-bday-h">${has ? `Update ${esc(a.firstName)}'s birthday` : `UPDATE your archer's birthday`}</strong>
      <p class="muted-s">${has ? "" : `We don't have ${esc(a.firstName)}'s birthday yet. `}It sets the USA Archery age class and the move-up reminder. Only coaches and your family can see it.</p></div>
    <label class="field"><span>${esc(a.firstName)}'s birthday</span><input type="date" name="bday" required min="${y - 30}-01-01" max="${y - 3}-12-31" value="${has ? esc(a.birthDate) : ""}"></label>
    <div class="pa-bday-acts"><button class="btn btn-red" type="submit">Save birthday</button>${has ? `<button type="button" class="link-btn" data-bdaycancel>Cancel</button>` : ""}</div>
    <p class="join-error pa-wide" id="pa-bday-err" role="alert" hidden></p></form>`;
}

/* ---------- WhatsApp numbers (saved on the archer's roster profile) ---------- */
const WA_RELS = ["Mom", "Dad", "Archer", "Guardian", "Grandparent", "Other"];
let waEdit = false;
const waList = (a) => Array.isArray(a.whatsapp) ? a.whatsapp.filter((c) => c && c.phone) : [];
// US numbers: 10 digits → +1. Numbers that start with + keep their country code.
function normPhone(v) {
  const t = String(v || "").trim(), d = t.replace(/\D/g, "");
  if (t.startsWith("+")) return d.length >= 8 && d.length <= 15 ? "+" + d : "";
  if (d.length === 10) return "+1" + d;
  if (d.length === 11 && d[0] === "1") return "+" + d;
  return "";
}
const fmtPhone = (p) => { const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(p || ""); return m ? `(${m[1]}) ${m[2]}-${m[3]}` : p; };
const waSnoozed = (a) => { try { return +localStorage.getItem("spx-wa-later-" + a.id) > Date.now(); } catch { return false; } };
function waRow(c, i) {
  return `<div class="pa-wa-row" data-warow>
    <label class="field"><span>Who</span><select name="rel">${WA_RELS.map((r) => `<option${r === (c.rel || (i === 0 ? "Mom" : i === 1 ? "Dad" : "Archer")) ? " selected" : ""}>${r}</option>`).join("")}</select></label>
    <label class="field"><span>Name</span><input name="nm" maxlength="40" value="${esc(c.name || "")}" placeholder="e.g. Sarah"></label>
    <label class="field"><span>WhatsApp number</span><input name="ph" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" value="${esc(c.phone ? fmtPhone(c.phone) : "")}" placeholder="(281) 555-0123"></label>
    <button type="button" class="link-btn danger pa-wa-del" data-wadel aria-label="Remove this number">Remove</button></div>`;
}
// Top-of-page box: asks for numbers until saved, and is the editor when "Edit" is tapped.
function whatsappBlock(a) {
  const list = waList(a);
  if (coachView) return list.length ? "" : `<div class="pa-bday pa-wa"><div><strong>No WhatsApp numbers for ${esc(a.firstName)}</strong><p class="muted-s">The family sees a box here asking them to add them.</p></div></div>`;
  if (list.length && !waEdit) return "";
  if (!list.length && !waEdit && waSnoozed(a)) return "";
  const rows = (list.length ? list : [{}, {}]).map(waRow).join("");
  const others = kids.filter((k) => k.id !== a.id);
  return `<form class="pa-wa-form" id="pa-wa" data-rid="${esc(a.id)}" novalidate>
    <div class="pa-wa-head">
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#25D366" stroke-width="2" aria-hidden="true"><path d="M3 21l1.7-5A8.5 8.5 0 1 1 8 19.3L3 21z"/><path d="M9 9.5c.5 2.5 2.5 4.5 5 5l1.3-1.3 2 1-.6 1.8c-4 .3-8.7-4.4-8.4-8.4L10.1 7l1 2z"/></svg>
      <div><strong class="pa-bday-h">${list.length ? `WhatsApp numbers for ${esc(a.firstName)}` : "Add phone numbers for WhatsApp updates"}</strong>
        <p class="muted-s">Team news, schedule changes and results come through WhatsApp. Add everyone who should get them: mom, dad, ${esc(a.firstName)}, or anyone else. Only coaches can see these numbers.</p></div></div>
    <div class="pa-wa-rows">${rows}</div>
    <button type="button" class="link-btn" data-waadd>+ Add another number</button>
    ${others.length ? `<p class="muted-s">Family numbers: these are shared with ${others.map((k) => esc(k.firstName)).join(" and ")}.</p>` : ""}
    <div class="pa-bday-acts"><button class="btn btn-red" type="submit">Save numbers</button>
      ${list.length ? `<button type="button" class="link-btn" data-wacancel>Cancel</button>` : `<button type="button" class="link-btn" data-walater>Remind me later</button>`}</div>
    <p class="join-error" id="pa-wa-err" role="alert" hidden></p></form>`;
}
// Left column summary once numbers are saved.
function whatsappSide(a) {
  const list = waList(a);
  if (!list.length || waEdit) return "";
  return `<div class="pa-box pa-side-box"><h2 class="pa-lab">WhatsApp updates</h2>
    ${kids.length > 1 ? `<span class="pa-famtag">Family</span>` : ""}
    <ul class="pa-wa-list">${list.map((c) => `<li><span>${esc(c.rel || "")}${c.name ? ` · ${esc(c.name)}` : ""}</span><span class="muted-s">${esc(fmtPhone(c.phone))}</span></li>`).join("")}</ul>
    ${coachView ? "" : `<button type="button" class="link-btn" data-waedit>${kids.length > 1 ? "Edit family numbers" : "Edit numbers"}</button>`}</div>`;
}


/* ---------- Parents who shoot: a free "parent archer" profile in the same family ---------- */
const myEmail = () => String(viewer && viewer.email || "").toLowerCase();
// Up to 2 parent archers per family login (mom and dad can both shoot).
const parentCount = () => kids.filter((k) => k.parentArcher && String(k.loginEmail || "") === myEmail()).length;
function parentInvite() {
  const n = parentCount();
  if (coachView || selfView || n >= 2 || !kids.some((k) => !isAdultRec(k))) return "";
  return `<div class="pa-box pa-side-box pa-addbox">
    <h2 class="pa-lab" style="color:#FF9A9A">${n ? "Does another parent shoot?" : "Do you shoot too?"}</h2>
    <p class="muted-s" style="color:#D4D4D4">${n ? "Add a second parent as an archer, also free. They share this family login and info." : "Add yourself as an archer. It's <strong>free for SPIDERx parents</strong>: track your own scores, records and goals."}</p>
    <p class="muted-s">You will NOT be listed on the website.</p>
    <button type="button" class="btn ${addPanel === "me" ? "btn-outline" : "btn-red"}" data-addpanel="me" aria-expanded="${addPanel === "me"}">${n ? "+ Add another parent" : "+ Add myself"}</button></div>`;
}
function parentForm() {
  const child = kids.find((k) => !isAdultRec(k)) || kids[0];
  const second = parentCount() > 0;
  const [pf, ...pl] = second ? [""] : String(child.parent || "").trim().split(/\s+/);
  const famName = child.lastName || pl.join(" ");
  const wa = waList(child);
  const y = new Date().getFullYear();
  return `<section class="pa-box pa-add" aria-labelledby="pa-me-h">
    <div class="pa-chart-head"><h2 class="pa-h2" id="pa-me-h">${second ? "Add another parent as an archer" : "Add yourself as an archer"}</h2><span><span class="pa-free">Free · adult (parent)</span> <button type="button" class="link-btn" data-closeadd>Close ✕</button></span></div>
    <form id="pa-me" class="pa-form" data-child="${esc(child.id)}" novalidate>
      <label class="field"><span>First name</span><input name="first" maxlength="60" required autocomplete="given-name" value="${esc(pf || "")}"></label>
      <label class="field"><span>Last name</span><input name="last" maxlength="60" required autocomplete="family-name" value="${esc(second ? "" : pl.join(" ") || child.lastName || "")}"></label>
      <p class="muted-s pa-wide">Adults are NOT listed on the website. Only your family and the coaches see this profile.</p>
      <label class="field"><span>Birthday</span><input name="bday" type="date" required min="${y - 100}-01-01" max="${y - 18}-12-31"></label>
      <label class="field"><span>Men / women</span><select name="g" required><option value="">Choose…</option><option value="Male">Men</option><option value="Female">Women</option></select></label>
      <label class="field"><span>Bow style</span><select name="bow" required><option value="">Choose…</option>${["Compound", "Recurve", "Barebow", "Fixed Pins / Bowhunter", "Traditional"].map((b) => `<option>${b}</option>`).join("")}</select></label>
      <label class="field"><span>Usual range (optional)</span><input name="club" maxlength="80" placeholder="e.g. Texas Archery"></label>
      <div class="pa-wide pa-famnote"><strong>You'll join the ${esc(famName)} family</strong>
        <span class="muted-s">Same login, same family info. You and ${esc(kids.filter((k) => !isAdultRec(k)).map((k) => k.firstName).join(" and "))} share the family email${wa.length ? ` and WhatsApp numbers (${wa.map((c) => esc(c.rel + (c.name ? " · " + c.name : ""))).join(", ")})` : " and WhatsApp numbers"}. Change a number once and it updates for everyone.</span></div>
      <p class="join-error pa-wide" id="pa-me-err" role="alert" hidden></p>
      <button class="btn btn-red pa-wide" type="submit">Add me →</button>
    </form></section>`;
}


/* ---------- Weekly challenges: up to 6 teammates, 7 days, only the people in it (and coaches) can see it ---------- */
let chals = [], invites = [], chalForm = false, chalMsg = "";
const CH_METRICS = { darrows: "Most arrows each day", dhigh: "High score each day", ou: "Over / Under your average", avg: "Best average score", best: "Best single score", arrows: "Most arrows (week total)", days: "Most days shot" };
const CH_HINT = { darrows: "2 points for the most arrows each day, 1 each for a tie", dhigh: "Your best round each day; 2 points for the high score, 1 each for a tie", ou: "Beat your own season average: over = 2, exactly = 1, under = 0, each day" };
const CH_DAILY = new Set(["darrows", "dhigh", "ou"]);
const CH_SCORE = new Set(["avg", "best", "dhigh", "ou"]);
// Today's entries from the OTHER archers stay sealed until midnight, so nobody can wait and beat them by one.
const chSealed = (c, rid, me) => !coachView && rid !== me && c.end >= todayYmd();
const chLog = (c, rid, me) => ((c.log || {})[rid] || []).filter((e) => e.d >= c.start && e.d <= c.end && !(chSealed(c, rid, me) && e.d >= todayYmd()));
// Season average on a target face (practice logged on the site + tournament rounds), for Over / Under.
const OU_ORGS = { nfaa5: ["nfaa", "tfaa", "sywab"], fita18: ["usa", "tsaa", "hlsr", "4h"], vegas: ["vegas", "s3da"], ringer: ["ringer"], lancaster: ["lancaster"], fita: ["usa", "tsaa"], otarget: ["usa", "tsaa"] };
function seasonAvg(a, faceId) {
  const f = FACE[faceId];
  if (!f) return { avg: null, n: 0 };
  const season = seasonOf(todayYmd()), vals = [];
  for (const l of logs) if (l.rosterId === a.id && l.type === "practice" && l.face === faceId && +l.outOf === f.out && seasonOf(l.date) === season) vals.push(+l.score);
  for (const h of historyFor(a)) {
    if (h.season !== season || h.program !== f.program || !(OU_ORGS[faceId] || []).includes(h.org) || !h.rounds) continue;
    for (const r of h.rs || Array(h.rounds).fill(h.perRound)) vals.push(f.out === 720 && h.rmax === 360 ? r * 2 : r);
  }
  return { avg: vals.length ? Math.round(vals.reduce((t, n) => t + n, 0) / vals.length) : null, n: vals.length };
}
const chDays = (c) => { const out = []; for (let d = c.start; d <= c.end; d = ymdAdd(d, 1)) out.push(d); return out; };
function chDayVal(c, rid, list) {
  if (c.metric === "darrows") { const n = list.reduce((t, e) => t + (+e.a || 0), 0); return n > 0 ? n : null; }
  const sc = list.filter((e) => e.s != null && e.s !== "");
  if (!sc.length) return null;
  return c.metric === "dhigh" ? Math.max(...sc.map((e) => chScore(c, rid, e))) : Math.max(...sc.map((e) => +e.s));
}
// Daily points: each finished day, the top value gets 2 (a tie at the top: 1 each). Over / Under: over your line 2, on it 1.
function chDaily(c, me) {
  const today = todayYmd(), done = c.end < today, ids = (c.members || []).filter((rid) => (c.status || {})[rid] === "in");
  const grid = {}, pts = {};
  for (const rid of ids) { grid[rid] = {}; pts[rid] = 0; }
  for (const d of chDays(c)) {
    const open = done || d < today;
    for (const rid of ids) {
      const all = ((c.log || {})[rid] || []).filter((e) => e.d === d);
      const hidden = !open && chSealed(c, rid, me);
      grid[rid][d] = { v: hidden ? null : chDayVal(c, rid, all), logged: all.length > 0, hidden, open, p: null };
    }
    if (!open || d > today) continue;
    if (c.metric === "ou") {
      for (const rid of ids) { const line = +((c.lines || {})[rid]), v = grid[rid][d].v; const p = v == null || !line ? 0 : v > line ? 2 : v === line ? 1 : 0; grid[rid][d].p = p; pts[rid] += p; }
    } else {
      const vs = ids.map((rid) => grid[rid][d].v).filter((v) => v != null);
      const top = vs.length ? Math.max(...vs) : null, n = ids.filter((rid) => grid[rid][d].v === top).length;
      for (const rid of ids) { const p = top != null && grid[rid][d].v === top ? (n > 1 ? 1 : 2) : 0; grid[rid][d].p = p; pts[rid] += p; }
    }
  }
  return { ids, grid, pts };
}
const ymdAdd = (ymd, n) => { const d = parseYmd(ymd); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const shortName = (k) => `${k.firstName} ${String(k.lastName || "").slice(0, 1)}.`.trim();
async function loadChallenges() {
  chals = []; invites = [];
  const seen = new Map();
  try {
    if (coachView) {
      for (const k of kids) (await getDocs(query(collection(db, "chal"), where("members", "array-contains", k.id)))).forEach((d) => seen.set(d.id, { id: d.id, ...d.data() }));
    } else {
      (await getDocs(query(collection(db, "chal"), where("emails", "array-contains", myEmail())))).forEach((d) => seen.set(d.id, { id: d.id, ...d.data() }));
    }
  } catch { /* none yet */ }
  chals = [...seen.values()];
  for (const k of kids) {
    try { (await getDocs(query(collection(db, "chalinv"), where("rid", "==", k.id)))).forEach((d) => invites.push({ id: d.id, ...d.data() })); } catch { /* none */ }
  }
}
// Fair play: compound uses the inner 10 (10s that aren't X count 9) when other bows are in it; barebow gets bonus points per 300 vs other bows.
// Per-archer handicap (hcap[rid] = { p: points per 300 round, i: "x" = only X's count 10 / "big" = full 10 ring / missing = auto by bow }).
function chInner(c, rid) {
  const h = (c.hcap || {})[rid] || {}, bow = (c.bows || {})[rid] || "", bows = Object.values(c.bows || {});
  if (h.i === "x") return true;
  if (h.i === "big") return false;
  return bow === "Compound" && bows.some((b) => b !== "Compound");
}
function chPoints(c, rid) {
  const h = (c.hcap || {})[rid] || {}, bow = (c.bows || {})[rid] || "", bows = Object.values(c.bows || {});
  if (h.p != null && h.p !== "") return +h.p || 0;
  return bow === "Barebow" && bows.some((b) => b !== "Barebow") ? +c.bonus || 0 : 0;
}
function chScore(c, rid, e) {
  let v = +e.s || 0;
  if (chInner(c, rid)) v -= +e.t || 0;
  v += chPoints(c, rid) * ((+e.o || 300) / 300);
  // A handicap can never push a round past a perfect score: 291 + 10 is 300, and ties go to X's.
  return Math.min(Math.round(v * 10) / 10, +e.o || 300);
}
const chHcapText = (c, rid) => { const p = chPoints(c, rid), parts = []; if (p) parts.push(`${p > 0 ? "+" : ""}${p}/300`); if (chInner(c, rid)) parts.push("X = 10"); return parts.join(" · "); };
function standings(c, me) {
  if (CH_DAILY.has(c.metric)) {
    const D = chDaily(c, me);
    return D.ids.map((rid) => ({ rid, name: (c.names || {})[rid] || "Archer", bow: (c.bows || {})[rid] || "", val: D.pts[rid], n: chLog(c, rid, me).length }))
      .sort((x, y) => y.val - x.val);
  }
  return (c.members || []).filter((rid) => (c.status || {})[rid] === "in").map((rid) => {
    const log = chLog(c, rid, me);
    const se = log.filter((e) => e.s != null && e.s !== "");
    const sc = se.map((e) => chScore(c, rid, e)), raw = se.map((e) => +e.s), xs = se.map((e) => +e.x || 0);
    let val = null, rawv = null, xv = null;
    if (c.metric === "avg" && sc.length) { val = one(sc.reduce((t, n) => t + n, 0) / sc.length); rawv = one(raw.reduce((t, n) => t + n, 0) / raw.length); xv = one(xs.reduce((t, n) => t + n, 0) / xs.length); }
    if (c.metric === "best" && sc.length) {
      let bi = 0; sc.forEach((v, i) => { if (v > sc[bi] || (v === sc[bi] && xs[i] > xs[bi])) bi = i; });
      val = sc[bi]; rawv = raw[bi]; xv = xs[bi];
    }
    if (c.metric === "arrows") val = log.reduce((t, e) => t + (+e.a || 0), 0);
    if (c.metric === "days") val = new Set(log.map((e) => e.d)).size;
    return { rid, name: (c.names || {})[rid] || "Archer", bow: (c.bows || {})[rid] || "", val, rawv, xv, n: c.metric === "avg" || c.metric === "best" ? sc.length : log.length };
  }).sort((x, y) => (y.val ?? -1) - (x.val ?? -1) || (y.xv ?? -1) - (x.xv ?? -1));
}
function challengeCard(c, a) {
  const today = todayYmd(), done = c.end < today, live = c.start <= today && !done;
  const rows = standings(c, a.id), face = FACE[c.face];
  const isScore = CH_SCORE.has(c.metric), daily = CH_DAILY.has(c.metric);
  const pending = (c.members || []).filter((rid) => !(c.status || {})[rid]).map((rid) => (c.names || {})[rid]).filter(Boolean);
  const winner = done && rows[0] && rows[0].val ? rows[0] : null;
  const tied = winner ? rows.filter((r) => r.val === winner.val) : [];
  const canLog = !coachView && live && (c.status || {})[a.id] === "in";
  const bow = (c.bows || {})[a.id] || "";
  const unit = daily ? "points" : c.metric === "arrows" ? "arrows" : c.metric === "days" ? "days" : "";
  const sealedToday = !done && (c.members || []).some((rid) => rid !== a.id && ((c.log || {})[rid] || []).some((e) => e.d === today));
  return `<div class="pa-chal${winner ? " is-done" : ""}">
    <div class="pa-chal-top"><strong>${esc(CH_METRICS[c.metric] || "")}${isScore && face ? ` · ${esc(face.name)}` : ""}</strong>
      <span class="muted-s">${esc(fmtDate(parseYmd(c.start)))}–${esc(fmtDate(parseYmd(c.end)))} · ${done ? "finished" : live ? `${Math.round((parseYmd(c.end) - parseYmd(today)) / 864e5) + 1} days left` : "starts " + esc(fmtDate(parseYmd(c.start)))}</span></div>
    ${winner ? `<p class="pa-chal-win">🏆 <strong>${tied.length > 1 ? `Tie: ${esc(tied.map((r) => r.rid === a.id ? a.firstName : r.name).join(" & "))}` : esc(winner.rid === a.id ? `${a.firstName} won!` : `${winner.name} won`)}</strong> with ${winner.val}${unit ? " " + unit : ""}</p>` : ""}
    ${CH_HINT[c.metric] ? `<p class="muted-s">${esc(CH_HINT[c.metric])}. Most points after 7 days wins.</p>` : ""}
    ${daily ? chDailyGrid(c, a, rows) : `<div class="pa-scroll"><table class="pa-table"><thead><tr><th>#</th><th>Archer</th>${isScore ? `<th class="num">Score</th><th class="num">Challenge</th><th class="num">X's</th>` : `<th class="num">${unit === "arrows" ? "Arrows" : "Days"}</th>`}<th class="num">${isScore ? "Rounds" : "Entries"}</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr${r.rid === a.id ? ` class="pa-lb-me"` : ""}><td>${r.val ? i + 1 : "–"}</td><td>${esc(r.name)}${r.rid === a.id ? " (you)" : ""} <span class="muted-s">${esc(r.bow)}${isScore && chHcapText(c, r.rid) ? ` · ${esc(chHcapText(c, r.rid))}` : ""}</span></td>${isScore ? `<td class="num">${r.rawv ?? "—"}</td><td class="num"><strong>${r.val ?? "—"}</strong></td><td class="num">${r.xv ?? "—"}</td>` : `<td class="num"><strong>${r.val || 0}</strong></td>`}<td class="num">${r.n}</td></tr>`).join("")}
    </tbody></table></div>`}
    ${!done && !coachView ? `<p class="muted-s pa-seal">🔒 Today's entries from the others show after midnight${sealedToday ? " (someone has already logged today)" : ""}. Yours shows right away.</p>` : ""}
    ${pending.length && !done ? `<p class="muted-s">Waiting on: ${esc(pending.join(", "))}</p>` : ""}
    ${isScore && (c.members || []).some((rid) => chHcapText(c, rid)) ? `<p class="muted-s">Handicaps: "X = 10" means only X's count as 10 (other 10s count 9); "+5/300" adds 5 points per 300 round. A handicap can't go past a perfect score, and ties go to the most X's.</p>` : ""}
    ${canLog ? `<form class="pa-form pa-form-row pa-chal-log" data-chal="${esc(c.id)}" novalidate>
      <label class="field"><span>Date</span><input name="d" type="date" value="${today}" min="${c.start}" max="${today < c.end ? today : c.end}" required></label>
      ${isScore ? `<label class="field"><span>Score${face ? ` (out of ${face.out})` : ""}</span><input name="s" type="number" min="0" max="1440" inputmode="numeric" required></label>
        <label class="field"><span>X's</span><input name="x" type="number" min="0" max="200" inputmode="numeric"></label>
        ${chInner(c, a.id) ? `<label class="field"><span>10s (not X)</span><input name="t" type="number" min="0" max="200" inputmode="numeric" required></label>` : ""}`
      : `<label class="field"><span>Arrows shot</span><input name="a" type="number" min="1" max="1000" inputmode="numeric" ${c.metric === "arrows" || c.metric === "darrows" ? "required" : ""}></label>`}
      <button class="btn btn-red" type="submit">Log it</button><p class="join-error pa-wide" role="alert" hidden></p></form>` : ""}
    ${!coachView && c.by === a.id && !done ? `<button type="button" class="link-btn danger" data-chaldel="${esc(c.id)}">Cancel this challenge</button>` : ""}
  </div>`;
}
function chDailyGrid(c, a, rows) {
  const D = chDaily(c, a.id), today = todayYmd(), days = chDays(c);
  const dn = (d) => { const x = parseYmd(d); return `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].at(x.getDay())} ${x.getDate()}`; };
  const cell = (rid, d) => {
    const g = D.grid[rid][d];
    if (g.hidden) return g.logged ? `<span class="pa-chd-lock">🔒</span>` : "";
    if (g.v == null) return g.open && d <= today ? `<span class="muted-s">–</span>` : "";
    return `${g.v}${g.p != null ? `<small class="pa-chd-p pa-chd-p${g.p}">${g.p ? "+" + g.p : "0"}</small>` : rid === a.id ? `<small class="muted-s">so far</small>` : ""}`;
  };
  return `<div class="pa-scroll"><table class="pa-table pa-chd"><thead><tr><th>Archer</th>${c.metric === "ou" ? `<th class="num">Line</th>` : ""}${days.map((d) => `<th class="num${d === today ? " is-today" : ""}">${dn(d)}</th>`).join("")}<th class="num">Points</th></tr></thead><tbody>
    ${rows.map((r) => `<tr${r.rid === a.id ? ` class="pa-lb-me"` : ""}><td>${esc(r.name)}${r.rid === a.id ? " (you)" : ""} <span class="muted-s">${esc(r.bow)}</span></td>${c.metric === "ou" ? `<td class="num">${(c.lines || {})[r.rid] ?? "—"}</td>` : ""}${days.map((d) => `<td class="num${d === today ? " is-today" : ""}">${cell(r.rid, d)}</td>`).join("")}<td class="num"><strong>${r.val}</strong></td></tr>`).join("")}
  </tbody></table></div>`;
}
function hcapRow(rid, name, bow) {
  return `<div class="pa-hcap-row" data-hc="${esc(rid)}"><span class="pa-hcap-name">${esc(name)} <small>${esc(bow || "")}</small></span>
    <label class="field"><span>Bonus points / 300</span><input name="hp_${esc(rid)}" type="number" min="-50" max="50" inputmode="numeric" placeholder="Auto"></label>
    <label class="field"><span>10s count as</span><select name="hi_${esc(rid)}"><option value="">Auto (by bow)</option><option value="big">Big 10</option><option value="x">X's only</option></select></label></div>`;
}
function challengesBlock(a) {
  const mine = chals.filter((c) => (c.members || []).includes(a.id) && (c.status || {})[a.id] === "in");
  const myInv = invites.filter((iv) => iv.rid === a.id);
  const today = todayYmd();
  const active = mine.filter((c) => c.end >= today).sort((x, y) => x.start.localeCompare(y.start));
  const past = mine.filter((c) => c.end < today).sort((x, y) => y.end.localeCompare(x.end));
  const won = past.filter((c) => { const r = standings(c, a.id)[0]; return r && r.val && r.rid === a.id; }).length;
  const pool = lbBoard && lbBoard.archers ? lbBoard.archers.filter((x) => x.id !== a.id && !lbHidden.has(x.id)) : [];
  const ccHtml = coachChalBlock(a);
  if (coachView && !mine.length && !myInv.length && !ccHtml) return "";
  const next = (() => { const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
  return `<section class="pa-box pa-chals" aria-labelledby="pa-ch-h">
    <div class="pa-chart-head"><div><h2 class="pa-h2" id="pa-ch-h">Challenges</h2>
      <p class="muted-s">${past.length ? `${a.firstName}: ${won} won, ${past.length} played · ` : ""}Only the people in a challenge (and coaches) can see it.</p></div>
      ${coachView ? "" : `<button type="button" class="btn ${chalForm ? "btn-outline" : "btn-red"} btn-sm" data-chalform>${chalForm ? "Cancel" : "+ New challenge"}</button>`}</div>
    ${chalMsg ? `<p class="pa-sent" role="status">${esc(chalMsg)}</p>` : ""}
    ${myInv.map((iv) => `<div class="pa-chal pa-chal-inv"><div><strong>${esc(iv.from)} challenged ${esc(a.firstName)}</strong>
      <p class="muted-s">${esc(CH_METRICS[iv.metric] || "")}${(iv.metric === "avg" || iv.metric === "best") && FACE[iv.face] ? ` · ${esc(FACE[iv.face].name)}` : ""} · ${esc(fmtDate(parseYmd(iv.start)))}–${esc(fmtDate(parseYmd(iv.end)))} · with ${esc((iv.names || []).join(", "))}</p></div>
      ${coachView ? "" : `<span class="pa-chal-acts"><button type="button" class="btn btn-red btn-sm" data-chalyes="${esc(iv.id)}">Accept</button><button type="button" class="btn btn-outline btn-sm" data-chalno="${esc(iv.id)}">Decline</button></span>`}</div>`).join("")}
    ${chalForm && !coachView ? (pool.length ? `<form id="pa-chalnew" class="pa-chal-new" data-rid="${esc(a.id)}" novalidate>
      <fieldset class="pa-chal-metrics"><legend class="pa-lab">What are you competing on?</legend>
        ${Object.entries(CH_METRICS).map(([k, v], i) => `<label class="pa-chal-metric"><input type="radio" name="metric" value="${k}"${i ? "" : " checked"}><span>${v}${CH_HINT[k] ? `<small>${esc(CH_HINT[k])}</small>` : ""}</span></label>`).join("")}</fieldset>
      <div class="pa-ou-line" id="pa-ou-line" hidden></div>
      <div class="pa-form pa-form-row">
        <label class="field"><span>Target face (score challenges)</span><select name="face">${FACES.map((f) => `<option value="${f.id}">${esc(f.name)}${f.hint ? ` (${esc(f.hint)})` : ""}</option>`).join("")}</select></label>
        <label class="field"><span>Starts (7 days)</span><input name="start" type="date" value="${today}" min="${today}"></label>
        <label class="field"><span>Barebow bonus per 300</span><input name="bonus" type="number" min="0" max="60" value="20" inputmode="numeric"></label>
      </div>
      <fieldset><legend class="pa-lab">Challenge who? (up to 6)</legend>
        <div class="pa-chal-pick">${pool.map((x) => `<label class="pa-chal-p"><input type="checkbox" name="who" value="${esc(x.id)}" data-n="${esc(x.n)}" data-bow="${esc(x.bow)}"><span>${esc(x.n)} <small>${esc(x.bow)}${x.ad ? " · adult" : ""}</small></span></label>`).join("")}</div></fieldset>
      <fieldset class="pa-hcap"><legend class="pa-lab">Handicaps (score challenges)</legend>
        <p class="muted-s">Even things out. Give anyone bonus points per 300 round (use a minus to take points away), and choose how their 10s count: <strong>Big 10</strong> (the whole 10 ring) or <strong>X's only</strong> (only X's count 10, other 10s count 9). Leave on Auto for the usual rule: compound shoots X's only and barebow gets the bonus above when other bows are in it.</p>
        <div class="pa-hcap-rows" id="pa-hcap-rows">${hcapRow(a.id, `${a.firstName} (you)`, (lbBoard.archers || []).find((x) => x.id === a.id)?.bow || bowOf(a.division))}</div></fieldset>
      <p class="join-error" id="pa-chal-err" role="alert" hidden></p>
      <button class="btn btn-red" type="submit">Send challenge →</button></form>`
      : `<p class="muted">Challenges aren't switched on yet. Ask a coach to turn them on.</p>`) : ""}
    ${ccHtml}
    ${active.map((c) => challengeCard(c, a)).join("")}
    ${past.slice(0, 3).map((c) => challengeCard(c, a)).join("")}
    ${!active.length && !past.length && !myInv.length && !chalForm && !ccHtml ? `<p class="muted">Challenge up to 6 teammates to a one-week contest: best average, best score, most arrows or most days shot.</p>` : ""}
    ${coachView || !lbBoard || !lbBoard.on ? "" : `<div class="pa-lb-opt"><span><strong>Let teammates challenge ${esc(a.firstName)}</strong><br><span class="muted-s">${lbHidden.has(a.id) ? `Off: ${esc(a.firstName)} isn't on other families' challenge lists.` : `Turn off and ${esc(a.firstName)} won't show up when other families pick who to challenge.`}</span></span>
      <button type="button" class="pa-switch" role="switch" aria-checked="${!lbHidden.has(a.id)}" aria-label="Let teammates challenge ${esc(a.firstName)}" data-lbopt="${esc(a.id)}"><span></span></button></div>`}
  </section>`;
}


/* ---------- Coach challenges: set by coaches; archers see only their own numbers until results are posted ---------- */
let cchals = [], ccEnt = {}, ccPosts = [];
const CC_METRIC_TXT = { avg: "Best average score", best: "Best single score", arrows: "Most arrows shot", days: "Most days shot", goal: "Hit a goal" };
async function loadCoachChallenges() {
  cchals = []; ccEnt = {}; ccPosts = [];
  const since = ymdAdd(todayYmd(), -45), seen = new Map();
  for (const k of kids) {
    try {
      (await getDocs(query(collection(db, "cchal"), where("members", "array-contains", k.id)))).forEach((d) => { const c = { id: d.id, ...d.data() }; if (c.end >= since) seen.set(d.id, c); });
    } catch { /* none */ }
  }
  cchals = [...seen.values()].sort((a, b) => b.start.localeCompare(a.start));
  for (const c of cchals) for (const k of kids) {
    if (!(c.members || []).includes(k.id)) continue;
    try { const sn = await getDoc(doc(db, "cchalent", `${c.id}_${k.id}`)); if (sn.exists()) ccEnt[`${c.id}_${k.id}`] = sn.data(); } catch { /* none */ }
  }
  try { (await getDocs(collection(db, "cchalpost"))).forEach((d) => { const p = { id: d.id, ...d.data() }; if (p.end >= since) ccPosts.push(p); }); } catch { /* none */ }
}
const ccPostCard = (p) => `<div class="pa-chal is-done pa-cc"><div class="pa-chal-top"><span><span class="pa-cc-tag">Coach challenge</span> <strong>${esc(p.name || CC_METRIC_TXT[p.metric] || "")} · results</strong></span>
    <span class="muted-s">${esc(fmtDate(parseYmd(p.start)))}–${esc(fmtDate(parseYmd(p.end)))}</span></div>
  <p class="pa-chal-win">🏆 ${(p.winners || []).map((w, i) => `${p.top === "goal" ? "" : ["1st", "2nd", "3rd", "4th", "5th"][i] + " "}<strong>${esc(w.n)}</strong>${w.v != null ? ` (${w.v}${p.unit ? " " + esc(p.unit) : ""})` : ""}`).join(" · ") || "No winners"}</p>
  <p class="muted-s">${p.top === "goal" ? `Everyone who hit ${p.goalN} ${esc(p.goalKind)}` : ""}${p.prize ? ` Prize: ${esc(p.prize)}.` : ""} Posted by Coach ${esc(p.by || "")}.</p></div>`;
function coachChalCard(c, a) {
  const today = todayYmd(), en = ccEnt[`${c.id}_${a.id}`] || {}, log = (en.log || []).filter((e) => e.d >= c.start && e.d <= c.end);
  const done = c.end < today, live = c.start <= today && !done;
  if (en.posted) return ccPostCard(en.posted);
  if (done) return ccPosts.some((p) => p.id === c.id) ? "" : `<div class="pa-chal pa-cc"><div class="pa-chal-top"><span><span class="pa-cc-tag">Coach challenge</span> <strong>${esc(c.name)}</strong></span><span class="muted-s">ended ${esc(fmtDate(parseYmd(c.end)))}</span></div><p class="muted-s">${en.out ? "You sat this one out." : "Results come from your coaches when they post them."}</p></div>`;
  const isScore = c.metric === "avg" || c.metric === "best";
  const sc = log.filter((e) => e.s != null).map((e) => +e.s), arrows = log.reduce((t, e) => t + (+e.a || 0), 0), days = new Set(log.map((e) => e.d)).size;
  const bow = (c.bows || {})[a.id] || "", mixed = Object.values(c.bows || {}).some((b) => b !== bow);
  const stat = (lab, v) => `<div class="pa-cc-stat"><span class="pa-lab">${lab}</span><span class="pa-big">${v}</span></div>`;
  const face = FACE[c.face];
  return `<div class="pa-chal pa-cc">
    <div class="pa-chal-top"><span><span class="pa-cc-tag">Coach challenge</span> <strong>${esc(c.name)}</strong></span>
      <span class="muted-s">${esc(CC_METRIC_TXT[c.metric])}${c.metric === "goal" ? `: ${c.goalN} ${esc(c.goalKind)}` : ""}${isScore && face ? ` · ${esc(face.name)}` : ""} · ${esc(fmtDate(parseYmd(c.start)))}–${esc(fmtDate(parseYmd(c.end)))} · ${live ? `${Math.round((parseYmd(c.end) - parseYmd(today)) / 864e5) + 1} days left` : "starts " + esc(fmtDate(parseYmd(c.start)))}${c.prize ? ` · Prize: ${esc(c.prize)}` : ""}</span></div>
    ${en.out ? `<p class="muted-s">${esc(a.firstName)} is sitting this one out.${coachView ? "" : ` <button type="button" class="link-btn" data-ccout="${esc(c.id)}" data-v="0">Join back in</button>`}</p>` : `
    <div class="pa-cc-stats">${isScore ? stat(c.metric === "avg" ? "Your average" : "Your best", sc.length ? (c.metric === "avg" ? one(sc.reduce((t, n) => t + n, 0) / sc.length) : Math.max(...sc)) : "—") + stat("Rounds", sc.length) : stat("Your arrows", arrows) + stat("Days logged", days)}
      ${c.metric === "goal" ? stat("Goal", `${c.goalKind === "arrows" ? arrows : days} / ${c.goalN}`) : ""}</div>
    ${!coachView && live ? `<form class="pa-form pa-form-row pa-chal-log pa-cc-log" data-cc="${esc(c.id)}" novalidate>
      <label class="field"><span>Date</span><input name="d" type="date" value="${today}" min="${c.start}" max="${today < c.end ? today : c.end}" required></label>
      ${isScore ? `<label class="field"><span>Score${face ? ` (out of ${face.out})` : ""}</span><input name="s" type="number" min="0" max="1440" inputmode="numeric" required></label>
        <label class="field"><span>X's</span><input name="x" type="number" min="0" max="200" inputmode="numeric"></label>
        ${bow === "Compound" && mixed ? `<label class="field"><span>10s (not X)</span><input name="t" type="number" min="0" max="200" inputmode="numeric" required></label>` : ""}`
      : `<label class="field"><span>Arrows shot</span><input name="a" type="number" min="${c.metric === "arrows" || c.goalKind === "arrows" ? 1 : 0}" max="1000" inputmode="numeric"></label>`}
      <button class="btn btn-red" type="submit">Log it</button><p class="join-error pa-wide" role="alert" hidden></p></form>` : ""}
    <p class="muted-s">Only your own numbers show. Coaches post the results when it ends.${coachView ? "" : ` <button type="button" class="link-btn" data-ccout="${esc(c.id)}" data-v="1">Sit this one out</button>`}</p>`}
  </div>`;
}
function coachChalBlock(a) {
  const mine = cchals.filter((c) => (c.members || []).includes(a.id)).map((c) => coachChalCard(c, a)).filter(Boolean);
  const postedIds = new Set(cchals.filter((c) => (ccEnt[`${c.id}_${a.id}`] || {}).posted).map((c) => c.id));
  const allPosts = ccPosts.filter((p) => !postedIds.has(p.id)).sort((x, y) => y.end.localeCompare(x.end)).slice(0, 3).map(ccPostCard);
  return [...mine, ...allPosts].join("");
}


/* ---------- Pin from an online tournament score: no score card needed (online results are official) ---------- */
const PIN_ROUND = { usa: "FITA 40cm", hlsr: "FITA 40cm", "4h": "FITA 40cm", vegas: "FITA 40cm", nfaa: "NFAA", tfaa: "NFAA", sywab: "NFAA" };
// USA Archery JOAD Indoor Nationals: Recurve and Barebow U15 and younger shoot a 60cm face (other USA shoots are 40cm); Vegas youth and young adult recurve too (not the
// Young Adult Championship). A 60cm score earns up to Red (Recurve) or Blue (Barebow).
function pinRound(h, bow) {
  const base = PIN_ROUND[h.org] || "";
  if (base !== "FITA 40cm" || !sixtyBow(bow)) return base;
  const c = String(h.cat || h.division || "");
  const m = /\bU(\d{1,2})\b/i.exec(c);
  if (h.org === "usa" && m && +m[1] <= 15 && /\bjoad\b/i.test(h.name || "") && /indoor/i.test(h.name || "")) return SIXTY_ROUND;
  if (h.org === "vegas" && bow === "Recurve" && /youth|young adult/i.test(c) && !/championship/i.test(c)) return SIXTY_ROUND;
  return base;
}
const pinBow = (d) => { const b = bowOf(d); return b === "Fixed Pins" || b === "Bowhunter" ? "Bowhunter" : b || "Compound"; };
// Compound pins need inner-10 scoring: USA Archery, or NFAA/TFAA scoring. Vegas (and other big-10 shoots) don't count.
const COMPOUND_PIN_ORGS = new Set(["usa", "nfaa", "tfaa", "sywab"]);
function pinChoices(a, hist) {
  return hist.filter((h) => !h.manual && !String(h.id).startsWith("fam-") && h.exact && h.bestRound != null && h.date
    && (h.program === "outdoor" ? h.rmax === 360 || h.rmax === 720 : !!PIN_ROUND[h.org] && (pinBow(h.bow || a.division) !== "Compound" || COMPOUND_PIN_ORGS.has(h.org))));
}
let pinShowAll = false;
function pinPanel(a, hist) {
  const list = pinChoices(a, hist), shown = pinShowAll ? list : list.slice(0, 8);
  return `<section class="pa-box pa-add" aria-labelledby="pa-pin-h">
    <div class="pa-chart-head"><h2 class="pa-h2" id="pa-pin-h">Pin shoot or a new pin</h2><button type="button" class="link-btn" data-closeadd>Close ✕</button></div>
    <div class="pa-pinshoot"><div><strong>Shot a club pin shoot or a coach's pin test?</strong><span class="muted-s">You'll add the score and a photo of the score card signed by the scorer or a parent. A coach approves the pin.</span></div>
      <button type="button" class="btn btn-red btn-sm" data-pinshoot>Report a pin shoot score →</button></div>
    <p class="muted-s" style="margin-top:14px"><strong>League night?</strong> Use <button type="button" class="link-btn" data-addpanel="league">+ League</button> and tick "Use this score for a Team SPIDERx pin".</p>
    <p class="muted-s"><strong>Online tournament scores add pins on their own</strong> when your coach refreshes results. If one is missing, pick it below; it's official, so no score card is needed.</p>
    ${shown.length ? `<div class="pa-scroll"><table class="pa-table"><thead><tr><th>Date</th><th>Tournament</th><th>Org</th><th class="num">Round score</th><th></th></tr></thead><tbody>
      ${shown.map((h, i) => `<tr><td class="muted-s">${esc(fmtDate(parseYmd(h.date)))}</td><td>${esc(h.name)}</td><td><span class="pa-orgtag" style="--oc:${ORG[h.org].color}">${esc(ORG[h.org].name)}</span> <span class="muted-s">${h.program}</span>${multiBowNow ? " " + bowChip(h) : ""}</td>
        <td class="num"><strong>${h.bestRound}</strong>${h.rounds > 1 ? ` <span class="muted-s">best of ${h.rounds}</span>` : ""}${h.rounds === 1 && h.xs ? ` <span class="muted-s">${h.xs}X</span>` : ""}</td>
        <td><button type="button" class="btn btn-red btn-sm" data-pinuse="${esc(h.id)}" data-pinbow="${esc(h.bow || "")}">Use this score</button></td></tr>`).join("")}
    </tbody></table></div>
    ${list.length > shown.length ? `<button type="button" class="link-btn" data-pinall>Show all ${list.length} ▼</button>` : ""}`
    : `<p class="muted">No online tournament scores that work for pins yet.</p>`}
    <p class="muted-s">Scored at practice? You'll need the score card signed by a parent or guardian. <button type="button" class="btn btn-outline btn-sm" ${'data-go="pin"'}>Report a practice score →</button></p>
  </section>`;
}


/* ---------- Pins to pick up (roster.pinOwed) and event pickups (pinpick) ---------- */
const owedOf = (a) => (Array.isArray(a.pinOwed) ? a.pinOwed : []).filter((k) => /^(indoor|outdoor):\d+(:r)?$/.test(k));
const REPLACE_COST = 2.5;
const isRep = (k) => String(k).endsWith(":r");
const pkText = (k) => { const [p, i] = String(k).split(":"); return PINS[+i] ? `${PINS[+i].name} ${p}${isRep(k) ? " (replacement)" : ""}` : k; };
const dueText = (keys) => { const n = keys.filter(isRep).length; return n ? `$${(n * REPLACE_COST).toFixed(2)} due at pickup (replacement${n > 1 ? "s" : ""})` : ""; };
const pkDot = (k) => { const i = +String(k).split(":")[1]; return PINS[i] ? `<span class="pa-dot pa-dot-s" style="background:${PINS[i].color}" aria-hidden="true"></span>` : ""; };
let picks = [], siteEvents = null, neverPick = null, neverMsg = "", pickMsg = "";
async function loadPicks() {
  picks = [];
  for (const k of kids) {
    try { (await getDocs(query(collection(db, "pinpick"), where("rosterId", "==", k.id)))).forEach((d) => picks.push({ id: d.id, ...d.data() })); } catch { /* none */ }
  }
}
function pickupSide(a) {
  const owed = owedOf(a);
  const mine = picks.filter((r) => r.rosterId === a.id && (r.status !== "done" || (r.doneAt && r.doneAt.toDate && Date.now() - r.doneAt.toDate() < 30 * 864e5)))
    .sort((x, y) => (y.createdAt && y.createdAt.seconds || 0) - (x.createdAt && x.createdAt.seconds || 0));
  const earned = [];
  for (const prog of ["indoor", "outdoor"]) for (let i = 0; i <= lvl(prog === "indoor" ? a.pinIndoor : a.pinOutdoor); i++) if (!owed.includes(`${prog}:${i}`) && !owed.includes(`${prog}:${i}:r`)) earned.push(`${prog}:${i}`);
  const lost = neverPick && neverPick.lost;
  const st = (r) => r.status === "new" ? `<span class="pa-st pa-st-wait">Waiting for coach</span>` : r.status === "ok" ? `<span class="pa-st pa-st-ok">✓ Approved</span>` : r.status === "no" ? `<span class="pa-st pa-st-no">Coach can't</span>` : `<span class="pa-st pa-st-done">Picked up</span>`;
  return `${neverPick && neverPick.rid === a.id ? `<form class="pa-never" id="pa-never" data-rid="${esc(a.id)}"${lost ? ` data-lost="1"` : ""}>
      <strong>${lost ? "Lost a pin? Get a replacement" : "Never got a pin?"}</strong>
      <label class="field"><span>Which pin</span><select name="pin">${earned.slice().reverse().map((k) => `<option value="${esc(k)}"${k === neverPick.k ? " selected" : ""}>${esc(pkText(k))}</option>`).join("")}</select></label>
      <label class="field"><span>Anything we should know? (optional)</span><input name="note" maxlength="200" placeholder="${lost ? "Fell off the quiver at Vegas" : "Earned at Gator Cup, never handed out"}"></label>
      <p class="muted-s">${lost ? `Replacements are <strong>$${REPLACE_COST.toFixed(2)}</strong>, paid when you pick it up at Texas Archery, Griffin Archery, or an event.` : `We'll switch it to <strong>To pick up</strong>. Get it at Texas Archery or Griffin Archery, or ask for it at an event.`}</p>
      <span class="pa-inv-acts"><button class="btn btn-red btn-sm">${lost ? `Yes, get a replacement ($${REPLACE_COST.toFixed(2)})` : "Yes, switch it"}</button><button type="button" class="link-btn" data-nevercancel>Cancel</button></span></form>` : ""}
    ${neverMsg ? `<p class="pa-sent" role="status">${esc(neverMsg)}</p>` : ""}
    ${owed.length ? `<div class="pa-owed"><div class="pa-lab pa-owed-h">${owed.length} pin${owed.length > 1 ? "s" : ""} to pick up</div>
      <div class="pa-owed-list">${owed.map((k) => `<span class="pa-owed-pin">${pkDot(k)} ${esc(pkText(k))}</span>`).join("")}</div>
      ${dueText(owed) ? `<p class="pa-due">${esc(dueText(owed))}</p>` : ""}
      <p class="muted-s">Pins wait for you at <strong>Texas Archery</strong> or <strong>Griffin Archery</strong>.${coachView ? "" : " Can't get there?"}</p>
      ${coachView ? "" : `<button type="button" class="btn btn-red btn-sm" data-addpanel="pickup">Pick up at an event →</button>`}</div>` : ""}
    ${mine.length ? `<div class="pa-picks">${mine.map((r) => `<div class="pa-pick">${st(r)} <strong>${(r.pins || []).map(pkText).map(esc).join(" + ")}</strong>
      <span class="muted-s">${esc((r.event && r.event.name) || "")}${r.when ? ` · ${esc(r.when)}` : ""}</span>
      ${r.status === "ok" ? `<span class="muted-s">${esc(r.coach || "A coach")} will have ${(r.pins || []).length > 1 ? "them" : "it"}${r.where ? `: ${esc(r.where)}` : ""}.</span>` : ""}
      ${r.status === "no" && r.reason ? `<span class="muted-s">“${esc(r.reason)}”</span>` : ""}
      ${r.status === "new" && !coachView ? `<button type="button" class="link-btn danger" data-pickcancel="${esc(r.id)}">Cancel request</button>` : ""}</div>`).join("")}</div>` : ""}
    ${!coachView && !neverPick && earned.length ? `<span class="pa-pk-links"><button type="button" class="link-btn" data-never="">Never got a pin?</button> · <button type="button" class="link-btn" data-lost="">Lost a pin?</button></span>` : ""}`;
}
function pickupForm(a) {
  const owed = owedOf(a), today = new Date().toISOString().slice(0, 10);
  const asked = new Set(picks.filter((r) => r.rosterId === a.id && (r.status === "new" || r.status === "ok")).flatMap((r) => r.pins || []));
  const evs = (siteEvents || []).filter((e) => e && e.name && e.show !== false && (e.end || e.start) >= today).sort((x, y) => String(x.start).localeCompare(String(y.start))).slice(0, 12);
  const evDate = (e) => { const f = (d) => fmtDate(parseYmd(d)); return e.end && e.end !== e.start ? `${f(e.start)} – ${f(e.end)}` : f(e.start); };
  return `<section class="pa-box pa-add" aria-labelledby="pa-pk-h">
    <div class="pa-chart-head"><h2 class="pa-h2" id="pa-pk-h">Pick up ${esc(a.firstName)}'s pins at an event</h2><button type="button" class="link-btn" data-closeadd>Close ✕</button></div>
    ${pickMsg ? `<p class="pa-sent" role="status">${esc(pickMsg)}</p>` : ""}
    ${!owed.length ? `<p class="muted">No pins to pick up right now. Never got one? Use "Never got a pin?" under Pins &amp; teams first.</p>` : `
    <form id="pa-pick" class="pa-pick-form" data-rid="${esc(a.id)}" novalidate>
      <fieldset class="pa-fs"><legend>1 · Which pins?</legend><div class="pa-pk-pins">${owed.map((k) => `<label class="pa-chk"><input type="checkbox" name="pins" value="${esc(k)}"${asked.has(k) ? "" : " checked"}> ${pkDot(k)} <span><strong>${esc(pkText(k))}</strong>${asked.has(k) ? ` <span class="muted-s">already asked</span>` : ""}</span></label>`).join("")}</div></fieldset>
      ${dueText(owed) ? `<p class="pa-due">Replacements are $${REPLACE_COST.toFixed(2)} each, paid when you pick them up.</p>` : ""}
      <fieldset class="pa-fs"><legend>2 · Which event?</legend><div class="pa-pk-evs">
        ${evs.map((e, i) => `<label class="pa-radio"><input type="radio" name="ev" value="${i}"${i === 0 ? " checked" : ""}> <span><strong>${esc(e.name)}</strong> <span class="muted-s">· ${esc(evDate(e))}${e.place ? ` · ${esc(e.place)}` : ""}</span></span></label>`).join("")}
        <label class="pa-radio"><input type="radio" name="ev" value="other"${evs.length ? "" : " checked"}> <span><strong>Another event</strong></span></label>
        <div class="pa-pk-other"><label class="field"><span>Event name</span><input name="evname" maxlength="100"></label><label class="field"><span>Date</span><input name="evdate" type="date"></label></div></div></fieldset>
      <div class="pa-pk-grid"><label class="field"><span>3 · Best day / time</span><input name="when" maxlength="60" placeholder="Saturday morning"></label>
        <label class="field"><span>Who's picking up?</span><input name="who" maxlength="60" placeholder="${esc(a.firstName)} + Mom"></label></div>
      <label class="field"><span>Note for the coach (optional)</span><input name="note" maxlength="200" placeholder="We shoot line 2 Saturday 8am"></label>
      <p class="join-error" id="pa-pick-err" role="alert" hidden></p>
      <button class="btn btn-red">Send pickup request →</button>
      <p class="muted-s">A coach approves it so someone is there with your pins.</p>
    </form>`}</section>`;
}
root.addEventListener("click", async (e) => {
  const nv = e.target.closest("[data-never]");
  const lo = e.target.closest("[data-lost]");
  if (nv || lo) { neverPick = { rid: kids[cur].id, k: nv ? nv.dataset.never : lo.dataset.lost, lost: !!lo }; neverMsg = ""; render(); document.getElementById("pa-never")?.scrollIntoView({ block: "center" }); return; }
  if (e.target.closest("[data-nevercancel]")) { neverPick = null; render(); return; }
  const pc = e.target.closest("[data-pickcancel]");
  if (pc) {
    if (!confirm("Cancel this pickup request?")) return;
    try { await deleteDoc(doc(db, "pinpick", pc.dataset.pickcancel)); picks = picks.filter((r) => r.id !== pc.dataset.pickcancel); } catch (ex) { alert("Couldn't cancel: " + saveError(ex)); }
    render();
  }
});
root.addEventListener("submit", async (e) => {
  if (e.target.id === "pa-never") {
    e.preventDefault();
    const f = e.target, a = kids.find((k) => k.id === f.dataset.rid), lostIt = !!f.dataset.lost, k = f.elements.pin.value + (lostIt ? ":r" : ""), note = f.elements.note.value.trim().slice(0, 200);
    try {
      await famSave(a.id, "pinOwed", { pin: k }, () => updateDoc(doc(db, "roster", a.id), { pinOwed: arrayUnion(k), pinOwedBy: myEmail(), pinOwedAt: serverTimestamp() }));
      await addDoc(collection(db, "pinnever"), { rosterId: a.id, name: `${a.firstName} ${a.lastName || ""}`.trim().slice(0, 120), pin: k, kind: lostIt ? "replace" : "never", note, by: myEmail(), createdAt: serverTimestamp() }).catch(() => {});
      a.pinOwed = [...owedOf(a), k];
      neverPick = null; neverMsg = lostIt ? `Replacement ${pkText(k).replace(" (replacement)", "")} pin is on the pick-up list. $${REPLACE_COST.toFixed(2)}, paid when you pick it up.` : `Switched: ${pkText(k)} is now "to pick up".`;
    } catch (ex) { neverMsg = "That didn't save: " + saveError(ex); }
    render();
    return;
  }
  if (e.target.id !== "pa-pick") return;
  e.preventDefault();
  const f = e.target, a = kids.find((k) => k.id === f.dataset.rid), err = (m) => { const x = $("#pa-pick-err"); x.textContent = m; x.hidden = false; };
  const pins = [...f.querySelectorAll('input[name="pins"]:checked')].map((i) => i.value);
  if (!pins.length) return err("Tick the pin(s) you need.");
  const today = new Date().toISOString().slice(0, 10);
  const evs = (siteEvents || []).filter((x) => x && x.name && x.show !== false && (x.end || x.start) >= today).sort((x, y) => String(x.start).localeCompare(String(y.start))).slice(0, 12);
  const pick = (f.querySelector('input[name="ev"]:checked') || {}).value;
  let event;
  if (pick === "other" || pick == null) {
    const n = f.elements.evname.value.trim(), d = f.elements.evdate.value;
    if (!n) return err("Type the event name.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return err("Pick the event date.");
    event = { name: n.slice(0, 100), date: d };
  } else { const ev = evs[+pick]; event = { name: String(ev.name).slice(0, 100), date: String(ev.start || ""), ...(ev.id ? { id: String(ev.id).slice(0, 60) } : {}) }; }
  const btn = f.querySelector("button.btn-red"); btn.disabled = true;
  try {
    const data = { rosterId: a.id, name: `${a.firstName} ${a.lastName || ""}`.trim().slice(0, 120), pins, event, when: f.elements.when.value.trim().slice(0, 60), who: f.elements.who.value.trim().slice(0, 60), note: f.elements.note.value.trim().slice(0, 200), by: myEmail(), status: "new", createdAt: serverTimestamp() };
    const ref = await addDoc(collection(db, "pinpick"), data);
    picks.push({ id: ref.id, ...data, createdAt: { seconds: Date.now() / 1000 } });
    addPanel = ""; pickMsg = "";
    neverMsg = `Sent! A coach will confirm who'll have ${a.firstName}'s pins at ${event.name}.`;
  } catch (ex) { btn.disabled = false; return err(saveError(ex)); }
  render();
});

/* ---------- Practice pin scores waiting for this parent's OK (pinclaims with pemail == this login) ---------- */
let pinOks = [], pinOkMsg = "";
function parentOkBlock() {
  if (coachView || selfView || (!pinOks.length && !pinOkMsg)) return "";
  return `<section class="pa-box pa-pinok" aria-labelledby="pa-pinok-h"><h2 class="pa-h2" id="pa-pinok-h">Pin score${pinOks.length > 1 ? "s" : ""} waiting for your OK</h2>
    ${pinOkMsg ? `<p class="pa-sent" role="status">${esc(pinOkMsg)}</p>` : ""}
    ${pinOks.map((c) => `<div class="pa-pinok-row">
      <span class="pin pin-md" style="--pin:${PINS[c.toPin].color}" aria-hidden="true"></span>
      <div class="pa-pinok-txt"><strong>${esc(c.first)} ${esc(c.last)}</strong> · ${esc(PINS[c.toPin].name)} ${esc(c.program)} pin <span class="muted-s">· ${c.kind === "league" ? "League" : c.kind === "pinshoot" ? "Club pin shoot" : "Practice"}</span>
        <div class="muted-s">${esc(c.score)}${c.x ? ` · ${esc(c.x)}X` : ""} · ${esc([c.bow, c.program === "indoor" ? c.round : c.distance, c.program === "indoor" && c.distance ? c.distance : ""].filter(Boolean).join(" · "))} · ${esc(c.place || "")} · ${esc(c.date || "")}</div>
        ${c.cardId ? `<button type="button" class="link-btn" data-okcard="${esc(c.cardId)}">📷 See the score card</button><img class="pa-pinok-img" id="okimg-${esc(c.cardId)}" alt="Score card" hidden>` : ""}</div>
      <div class="pa-pinok-acts"><button type="button" class="btn btn-red btn-sm" data-okyes="${esc(c.id)}">Yes, this is right</button><button type="button" class="link-btn danger" data-okno="${esc(c.id)}">Not right</button></div></div>`).join("")}
    <p class="muted-s">Only OK a score you saw shot, or a score card you signed. Your coach gives the final OK.</p></section>`;
}
root.addEventListener("click", async (e) => {
  const cardB = e.target.closest("[data-okcard]"), yes = e.target.closest("[data-okyes]"), no = e.target.closest("[data-okno]");
  if (cardB) {
    const img = document.getElementById("okimg-" + cardB.dataset.okcard);
    if (!img) return;
    if (!img.src) { try { const sn = await getDoc(doc(db, "pincards", cardB.dataset.okcard)); if (sn.exists()) img.src = sn.data().img; } catch { cardB.textContent = "Couldn't load the photo"; return; } }
    img.hidden = !img.hidden;
    return;
  }
  if (!yes && !no) return;
  const id = (yes || no).dataset.okyes || (yes || no).dataset.okno, c = pinOks.find((x) => x.id === id);
  if (!c) return;
  try {
    if (yes) await updateDoc(doc(db, "pinclaims", id), { status: "pending", parentOk: myEmail(), parentAt: serverTimestamp() });
    else {
      const why = prompt("What's not right? (optional, goes to the coach)") ;
      if (why === null) return;
      await updateDoc(doc(db, "pinclaims", id), { status: "declined", parentNo: myEmail(), parentAt: serverTimestamp(), reason: ("Parent didn't OK it" + (why.trim() ? ": " + why.trim() : "")).slice(0, 200) });
    }
    pinOks = pinOks.filter((x) => x.id !== id);
    pinOkMsg = yes ? `Thanks! ${c.first}'s score went to the coach for the final OK.` : "Got it. That score won't be used.";
  } catch (ex) { pinOkMsg = "That didn't save: " + saveError(ex); }
  render();
});

/* ---------- Parent gives someone a login: accinv/{email}__{rosterId}; they get in when they sign in with that email ---------- */
let myInvites = [], invForm = false, invMsg = "", rfamOpen = "";
// Archémon card orders sent with this login's email (cardorders, status shown on archemon.html?order=…).
let cardOrders = [];
const CARD_ST = { new: "Ordered · checking payment", paid: "Card being designed", change: "Updating your card", proof: "Versions ready: please pick one", approved: "Approved · going to print", printing: "Printing", shipped: "Shipped", ready: "Ready to pick up at Texas Archery", done: "Done" };
// Family tab: every archer in one list. Edit opens that archer's own settings (divisions, state, logins, photo).
// Membership numbers under the archer's name (Family → Your archers), with a Copy button each.
function memLine(k) {
  const list = (Array.isArray(k.memNums) ? k.memNums : []).filter((m) => m && m.num);
  if (!list.length) return "";
  return `<div class="pa-fmem">${list.map((m) => `<span class="pa-fmem-i"><b>${esc(m.org || "Membership")}</b> <button type="button" class="link-btn" data-copy="${esc(m.num)}" title="Copy">#${esc(m.num)} ⧉</button>${m.exp ? `<small>exp ${esc(m.exp)}</small>` : ""}</span>`).join("")}</div>`;
}
function familyArchers() {
  const row = (k, i) => {
    const st = stateCode(k.state), open = famEdit === i;
    const kp = kidPhoto(k), ph = kp ? `<img src="${esc(kp)}" alt="" loading="lazy">` : `<span>${esc((k.firstName || "?")[0])}</span>`;
    const dv = divisionsOf(k);
    return `<div class="pa-frow${open ? " is-open" : ""}">
      <div class="pa-frow-main">
        <span class="pa-fav">${ph}</span>
        <div class="pa-fname"><b>${esc(k.firstName)}</b><small>${esc([k.division || k.bow, isAdultRec(k) ? "adult" : ""].filter(Boolean).join(" · "))}</small></div>
        <div class="pa-fcell"><small>Division</small>${dv ? esc(["50+", "60+", "70+"].includes(dv.usa) ? `${dv.usa} or Senior` : dv.usa) : "—"}</div>
        <div class="pa-fcell"><small>State</small>${st ? `${esc(stateName(st))} ${flagImg(st)}` : `<span class="pa-warn">Not set</span>`}</div>
        <div class="pa-fcell"><small>Card photo</small>${kidPhoto(k) ? "✓ On file" : `<span class="pa-warn">None yet</span>`}</div>
        <button type="button" class="link-btn" data-famedit="${i}" aria-expanded="${open}">${open ? "Done" : "Edit"}</button>
      </div>
      ${memLine(k)}
      ${open ? `<div class="pa-frow-edit">${divisionsPanel(k)}${stateBox(k)}${memNumsBox(k)}${accessBox(k)}
        ${coachView ? "" : `<div><button type="button" class="btn btn-outline btn-sm" data-go="photo">Send a new photo of ${esc(k.firstName)}</button></div>`}</div>` : ""}
    </div>`;
  };
  return `<section class="pa-box pa-family" aria-labelledby="pa-fam-h"><div class="pa-chart-head"><h2 class="pa-h2" id="pa-fam-h">Your archers</h2><span class="muted-s">Edit changes one archer's details</span></div>
    ${kids.map(row).join("")}</section>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-famedit]");
  if (!b) return;
  const i = +b.dataset.famedit;
  famEdit = famEdit === i ? -1 : i;
  if (famEdit >= 0) cur = famEdit; // the archer's own settings work on the selected archer
  render();
});
// Membership box: prices right here, and a message to the coaches (lands in the Coaches page Inbox).
let pricesOpen = false, msgOpen = false, msgSent = "";
const RANGE_PRICES = { one: 40, family: 65 };
function pricesPanel() {
  const m = RENEW_PRICES.monthly, y = RENEW_PRICES.yearly;
  return `<div class="pa-prices"><h3 class="pa-mrow-h">Team SPIDERx membership</h3>
    <table class="pa-ptable"><thead><tr><th></th><th>1 archer</th><th>2 archers</th><th>3 archers</th></tr></thead><tbody>
      <tr><th>Monthly</th><td>$${m[0]}</td><td>$${m[1]}</td><td>$${m[2]}</td></tr>
      <tr><th>Yearly</th><td>$${y[0]}</td><td>$${y[1]}</td><td>$${y[2]}</td></tr></tbody></table>
    <h3 class="pa-mrow-h">Range membership <span class="muted-s">(optional, monthly)</span></h3>
    <table class="pa-ptable"><tbody><tr><th>1 archer</th><td>$${RANGE_PRICES.one} a month</td></tr><tr><th>Family</th><td>$${RANGE_PRICES.family} a month</td></tr></tbody></table>
    <p class="muted-s">Parents who shoot are free. Organization memberships and tournament entry fees aren't included. Pay or renew in OrgMyRange. <a href="about.html#prices" target="_blank" rel="noopener">See what's included →</a></p></div>`;
}
function msgPanel(fam) {
  if (msgSent) return `<div class="pa-msg"><p class="pa-sent" role="status">✓ Sent to the coaches. A coach will get back to you at <strong>${esc(msgSent)}</strong>.</p>
    <button type="button" class="link-btn" data-msgnew>Send another message</button></div>`;
  return `<form class="pa-msg" id="pa-msg" novalidate><h3 class="pa-mrow-h">Message the coaches</h3>
    <label class="pa-msg-lab">About<select name="about">${[...fam.map((k) => k.firstName), "Membership", "Something else"].map((t) => `<option>${esc(t)}</option>`).join("")}</select></label>
    <label class="pa-msg-lab">Message<textarea name="text" maxlength="1000" rows="4" required placeholder="Questions, schedule changes, anything for the coaches…"></textarea></label>
    <p class="muted-s">It goes to the coaches' Inbox on the website. A coach will get back to you at ${esc(String(viewer.email || ""))}.</p>
    <div class="pa-bday-acts"><button class="btn btn-red btn-sm" type="submit">Send</button><button type="button" class="link-btn" data-msgopen>Cancel</button></div>
    <p class="join-error" id="pa-msg-err" role="alert" hidden></p></form>`;
}
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-prices]")) { pricesOpen = !pricesOpen; render(); return; }
  if (e.target.closest("[data-msgopen]")) { msgOpen = !msgOpen; msgSent = ""; render(); if (msgOpen) document.querySelector("#pa-msg textarea")?.focus(); return; }
  if (e.target.closest("[data-msgnew]")) { msgSent = ""; msgOpen = true; render(); }
});
document.addEventListener("submit", async (e) => {
  if (e.target.id !== "pa-msg") return;
  e.preventDefault();
  const f = e.target, text = f.elements.text.value.trim(), err = document.getElementById("pa-msg-err");
  if (!text) { err.textContent = "Type a message first."; err.hidden = false; return; }
  const btn = f.querySelector('button[type="submit"]'); btn.disabled = true; btn.textContent = "Sending…";
  const email = String(viewer.email || "").toLowerCase();
  try {
    await addDoc(collection(db, "msgs"), { email, about: f.elements.about.value.slice(0, 80), text: text.slice(0, 1000), status: "new", createdAt: serverTimestamp() });
    msgSent = email; msgOpen = false; render();
  } catch (ex) {
    err.textContent = "Couldn't send: " + (ex.message || ex) + ". You can also email iamteamspiderx@gmail.com."; err.hidden = false;
    btn.disabled = false; btn.textContent = "Send";
  }
});
function cardOrdersBlock() {
  if (selfView || !cardOrders.length) return "";
  return `<section class="pa-box pa-member"><h2 class="pa-h3">Archémon card orders</h2><ul class="pa-orders" style="margin:8px 0 0;padding-left:18px;display:grid;gap:6px">${cardOrders.map((o) =>
    `<li><strong>${esc(o.cardName)}</strong> · ${o.status === "proof" ? `<strong class="pa-warn">${CARD_ST.proof}</strong>` : esc(CARD_ST[o.status] || o.status)} · <a href="archemon.html?order=${encodeURIComponent(o.id)}">Open order →</a></li>`).join("")}</ul></section>`;
}
let parentAccIds = [];
const isOwner = (a) => !coachView && !selfView && (String(a.loginEmail || "") === myEmail() || parentAccIds.includes(a.id));
function accessBox(a) {
  if (!isOwner(a)) return "";
  const mine = myInvites.filter((i) => i.rid === a.id);
  return `<div class="pa-box pa-side-box"><h2 class="pa-lab">Who can see ${esc(a.firstName)}</h2>
    <ul class="pa-wa-list"><li><span>You</span><span class="muted-s">parent · owner</span></li>
      ${mine.map((i) => `<li><span>${esc(i.email)}</span><span class="muted-s">${i.relation === "self" ? esc(a.firstName) : i.relation === "parent" ? "parent / guardian" : "family"} · <button type="button" class="link-btn danger" data-invrm="${esc(i.id)}">Remove</button></span></li>`).join("")}</ul>
    ${invMsg ? `<p class="pa-sent" role="status">${esc(invMsg)}</p>` : ""}
    ${invForm ? `<form id="pa-inv" class="pa-inv" data-rid="${esc(a.id)}" novalidate>
      <label class="field"><span>Their email</span><input name="email" type="email" autocomplete="off" maxlength="120" required placeholder="name@example.com"></label>
      <label class="field"><span>Who is it?</span><select name="rel"><option value="self">${esc(a.firstName)} (the archer)</option><option value="parent">Another parent / guardian</option><option value="family">Grandparent / family</option></select></label>
      <p class="muted-s">${esc(a.firstName)} sees scores, pins, goals, challenges and practice, not membership or payments. A parent or family member sees everything you see.</p>
      <p class="join-error" id="pa-inv-err" role="alert" hidden></p>
      <span class="pa-inv-acts"><button class="btn btn-red btn-sm" type="submit">Give access</button><button type="button" class="link-btn" data-invform>Cancel</button></span></form>`
      : `<button type="button" class="btn btn-outline btn-sm" data-invform>+ Give someone access</button>`}
    <p class="muted-s">We don't email them. Tell them to go to teamspiderx.com/myarchers and sign in with Google (or that email). They're in right away.</p></div>`;
}

// Exact age on a date (NFAA and the Texas Ringer go by age on the day you shoot).
const hasBday = (a) => /^\d{4}-\d{2}-\d{2}$/.test(String(a.birthDate || ""));
const ageOn = (bd, d) => { const [y, m, dd] = bd.split("-").map(Number); let age = d.getFullYear() - y; if (d.getMonth() + 1 < m || (d.getMonth() + 1 === m && d.getDate() < dd)) age--; return age; };
const nfaaClass = (age) => age < 12 ? "Cub" : age <= 14 ? "Youth" : age <= 17 ? "Young Adult" : age <= 49 ? "Adult" : age <= 59 ? "Senior" : age <= 69 ? "Silver Senior" : "Master Senior";
const ringerClass = (age) => age <= 13 ? "13U" : age <= 17 ? "17U" : "Adult";
const nextBday = (bd, from) => { const [, m, d] = bd.split("-").map(Number); let x = new Date(from.getFullYear(), m - 1, d); if (x < today0()) x = new Date(from.getFullYear() + 1, m - 1, d); return x; };
function divisionsOf(a) {
  const now = today0(), by = birthYearOf(a);
  if (!by) return null;
  const out = { usa: classIn(by, now.getFullYear()) };
  if (hasBday(a)) { const age = ageOn(a.birthDate, now); out.age = age; out.nfaa = nfaaClass(age); out.ringer = ringerClass(age); }
  return out;
}
// Under the player card: the archer's divisions once a birthday is on file.
// State: the parent, the archer's own login or a coach picks it. Shows as a flag on the card and next to the name.
function stateBox(a) {
  const k = stateCode(a.state);
  return `<div class="pa-state pa-divs"><label>State
    <span class="pa-state-row"><select data-state="${esc(a.id)}" aria-label="${esc(a.firstName)}'s state">${stateOptions(k)}</select>${flagImg(k)}</span></label>
    <p class="muted-s" style="margin:6px 0 0">Shows as a flag on ${esc(a.firstName)}'s player card${a.publicShow ? " and on Our Team" : ""}. Saves right away.</p></div>`;
}
root.addEventListener("change", async (e) => {
  const sel = e.target.closest("select[data-state]");
  if (!sel) return;
  const a = kids.find((k) => k.id === sel.dataset.state);
  if (!a) return;
  const v = stateCode(sel.value);
  sel.disabled = true;
  try {
    await famSave(a.id, "state", { state: v }, () => setDoc(doc(db, "roster", a.id), { state: v, stateBy: String(viewer.email || "").toLowerCase(), stateAt: serverTimestamp() }, { merge: true }));
    a.state = v;
    render();
  } catch (ex) { sel.disabled = false; alert("Couldn't save the state. " + (ex && ex.message ? ex.message : "")); }
});
function divisionsPanel(a) {
  const dv = divisionsOf(a);
  if (!dv) return "";
  const row = (org, val, note) => `<li><span class="pa-div-org">${org}</span><strong>${esc(val)}</strong><span class="muted-s">${note}</span></li>`;
  const usaTxt = ["50+", "60+", "70+"].includes(dv.usa) ? `${dv.usa} or Senior` : dv.usa;
  return `<div class="pa-divs"><p class="pa-lab">${esc(a.firstName)}'s divisions${dv.age != null ? ` · age ${dv.age}` : ""}${a.parentArcher ? " · adult (parent)" : a.adult ? " · adult" : ""}</p>
    <ul>${row("USA Archery", usaTxt, "changes Jan 1")}${dv.nfaa ? row("NFAA / TFAA", dv.nfaa, "changes on birthday") + row("Texas Ringer", dv.ringer, "changes on birthday") : ""}</ul>
    ${dv.nfaa ? "" : `<p class="muted-s">Add the full birthday to see NFAA and Texas Ringer divisions.</p>`}
    ${!coachView && hasBday(a) && !bdayEdit ? `<p class="muted-s">Birthday: ${esc(fmtDate(parseYmd(a.birthDate)))} · <button type="button" class="link-btn" data-bdayedit>Change</button></p>` : ""}</div>`;
}
// Move-up alerts: USA Archery on January 1 (shown Aug–Dec); NFAA and Texas Ringer on the birthday (shown 60 days ahead).
function ageUpBlock(a) {
  const dv = divisionsOf(a);
  if (!dv) return "";
  const now = today0(), y = now.getFullYear(), by = birthYearOf(a), items = [];
  if (now.getMonth() >= 7) {
    const from = classIn(by, y), to = classIn(by, y + 1);
    if (from !== to) {
      const bow = bowOf(a.division) || "Compound", d = OUT_DIST[bow] || OUT_DIST.Compound;
      items.push({ key: `usa-${y + 1}`, when: `January 1, ${y + 1}`, head: `USA Archery: ${from} → <strong>${to}</strong>`,
        notes: [d[from] !== d[to] ? `Outdoor distance (${esc(bow.toLowerCase())}): ${d[from]}m → <strong>${d[to]}m</strong>` : `Outdoor distance (${esc(bow.toLowerCase())}): stays ${d[to]}m`, "Indoor stays 18m"] });
    }
  }
  if (hasBday(a)) {
    const nb = nextBday(a.birthDate, now), days = Math.round((nb - now) / 864e5);
    if (days <= 60) {
      const before = dv.age, after = ageOn(a.birthDate, nb), when = fmtDate(nb), k = nb.toISOString().slice(0, 10);
      if (nfaaClass(before) !== nfaaClass(after)) items.push({ key: `nfaa-${k}`, when, head: `NFAA / TFAA: ${nfaaClass(before)} → <strong>${nfaaClass(after)}</strong>`, notes: ["Goes by age on the first day of each tournament"] });
      if (ringerClass(before) !== ringerClass(after)) items.push({ key: `ringer-${k}`, when, head: `Texas Ringer: ${ringerClass(before)} → <strong>${ringerClass(after)}</strong>`, notes: ["Goes by age on the day you shoot"] });
    }
  }
  const show = items.filter((it) => { try { return !localStorage.getItem(`spx-ageup-${a.id}-${it.key}`); } catch { return true; } });
  if (!show.length) return "";
  return `<div class="pa-ageup" role="status">
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#F5B942" stroke-width="2" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>
    <div><strong>${esc(a.firstName)} is moving up</strong>
      <ul>${show.map((it) => `<li>${it.head} on <strong>${esc(it.when)}</strong><span class="muted-s"> · ${it.notes.join(" · ")}</span></li>`).join("")}</ul></div>
    <button type="button" class="btn btn-outline btn-sm" data-ageup="${esc(show.map((it) => `${a.id}-${it.key}`).join("|"))}">Got it</button></div>`;
}

const PR_DAYS = 30;
const isRecent = (d) => { const x = parseYmd(d); return x && Date.now() - x.getTime() < PR_DAYS * 864e5; };
const kidPractice = (a) => logs.filter((l) => l.type === "practice" && l.rosterId === a.id);
let pubIds = new Set(); // tournaments on the public Results page
let titleMap = new Map(); // archer name key -> title lines for the player card (titles.js)
let bestMap = new Map(); // archer name key -> best scores (titles.js), for the open spots on the card
// Titles from results, then best scores for the spots left after records, titles and the family's own lines.
// A best score the family removed stays listed (so they can bring it back); the next best takes its spot.
const rawTitles = (a) => {
  const k = titleKey(a.firstName, a.lastName), t = titleMap.get(k) || [], hid = new Set(Array.isArray(a.tiHide) ? a.tiHide : []);
  const bw = bowOf(a.division) === "Fixed Pins" ? "Bowhunter" : bowOf(a.division);
  const room = Math.max(0, 3 - (Array.isArray(a.records) ? a.records.length : 0) - t.filter((x) => !hid.has(x.id)).length - (Array.isArray(a.accomp) ? a.accomp.filter(Boolean).length : 0));
  const out = []; let shown = 0;
  for (const b of bestLines(bestMap.get(k), bw, 10)) { if (hid.has(b.id)) out.push(b); else if (shown < room) { out.push(b); shown++; } }
  return [...t, ...out];
};
const kidTitles = (a) => applyTitleTweaks(rawTitles(a), a.tiHide, a.tiEdit); // after the family's approved hides / edits
function recordsBlock(a, hist) {
  const cards = [];
  for (const o of ORGS) for (const prog of ["indoor", "outdoor"]) {
    const list = hist.filter((h) => h.org === o.id && h.program === prog && h.bestRound != null);
    if (!list.length) continue;
    const b = list.reduce((m, h) => (h.bestRound > m.bestRound || (h.bestRound === m.bestRound && (+h.xs || 0) > (+m.xs || 0)) ? h : m), list[0]);
    // A tournament with a public Results page links to it, opened on this archer's row.
    const link = !b.manual && pubIds.has(b.id) ? `results.html?t=${encodeURIComponent(b.id)}&a=${encodeURIComponent(`${a.firstName} ${a.lastName}`)}` : "";
    cards.push({ color: o.color, lab: `${o.name} · ${prog === "indoor" ? "Indoor" : "Outdoor"}`, big: b.bestRound, max: o.id === "hlsr3d" ? "" : b.rmax, where: b.name, date: b.date, link, xs: b.rounds === 1 && b.xs ? `${b.xs}${o.id === "asa" || o.id === "hlsr3d" ? " 12s" : "X"}` : "" });
  }
  const pr = kidPractice(a);
  for (const f of FACES) {
    const list = pr.filter((l) => l.face === f.id);
    if (!list.length) continue;
    const b = list.reduce((m, l) => (l.score / l.outOf > m.score / m.outOf ? l : m), list[0]);
    cards.push({ color: "#A3A3A3", lab: `Practice · ${f.name}${f.hint ? ` (${f.hint})` : ""}`, big: b.score, max: b.outOf, where: b.location || "Practice", date: b.date, xs: Number.isInteger(b.xs) && b.xs ? `${b.xs}X` : "" });
  }
  if (!cards.length) return "";
  return `<section class="pa-box pa-prs"><h2 class="pa-h2">Personal records</h2>
    <div class="pa-pr-grid">${cards.map((c) => `<div class="pa-pr" style="--oc:${c.color}"><span class="pa-lab">${esc(c.lab)}</span>
      <span><span class="pa-big">${c.big}</span>${c.max ? ` <span class="muted-s">/ ${c.max}${c.xs ? " · " + esc(c.xs) : ""}</span>` : ""}</span>
      <span class="muted-s">${c.link ? `<a href="${c.link}" target="_blank" rel="noopener" class="pa-pr-link">${esc(c.where)} ↗</a>` : esc(c.where)} · ${esc(fmtDate(parseYmd(c.date)))}</span>${isRecent(c.date) ? `<span class="pa-newpr">New PR</span>` : ""}</div>`).join("")}</div>
    <p class="muted-s">Best single round for each organization (tournaments) and best score for each practice target face. Click a tournament to see its full results. “New PR” stays for ${PR_DAYS} days.</p></section>`;
}

let goalForm = false;
const goalLabel = (g) => g.kind === "org" ? `${(ORG[g.key] || ORG.other).name} (tournament round)` : `${(FACE[g.key] || { name: g.key }).name} practice`;
function goalProgress(a, g, hist) {
  if (g.kind === "org") {
    const list = hist.filter((h) => h.org === g.key && h.bestRound != null && String(h.date) >= g.date);
    return list.length ? Math.max(...list.map((h) => h.bestRound)) : null;
  }
  const list = kidPractice(a).filter((l) => l.face === g.key && String(l.date) >= g.date);
  return list.length ? Math.max(...list.map((l) => l.score)) : null;
}
function goalsBlock(a, hist) {
  const goals = logs.filter((l) => l.type === "goal" && l.rosterId === a.id).sort((x, y) => String(x.date).localeCompare(String(y.date)));
  if (coachView && !goals.length) return "";
  const today = todayYmd();
  const rows = goals.map((g) => {
    const best = goalProgress(a, g, hist), done = best != null && best >= g.target;
    const pct = best == null ? 0 : Math.max(4, Math.min(100, Math.round((best / g.target) * 100)));
    const days = g.by ? Math.round((parseYmd(g.by) - parseYmd(today)) / 864e5) : null;
    const meta = done ? `Reached with ${best}` : `${best == null ? "No score yet" : `Best so far: <strong>${best}</strong> · ${g.target - best} to go`}${days != null ? ` · ${days >= 0 ? `${days} day${days === 1 ? "" : "s"} left` : "past the date"}` : ""}`;
    return `<div class="pa-goal${done ? " is-done" : ""}">
      <div class="pa-goal-top"><strong>${g.target} · ${esc(goalLabel(g))}${g.by ? ` by ${esc(fmtDate(parseYmd(g.by)))}` : ""}</strong>
        <span class="muted-s">${meta}${coachView ? "" : ` · <button type="button" class="link-btn danger" data-dellog="${esc(g.id)}">Remove</button>`}</span></div>
      <div class="pa-goalbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${done ? 100 : pct}" aria-label="${esc(goalLabel(g))} goal"><i style="width:${done ? 100 : pct}%"></i></div></div>`;
  }).join("");
  const opts = `<optgroup label="Tournaments (best round)">${ORGS.filter((o) => o.id !== "other").map((o) => `<option value="org:${o.id}">${esc(o.name)}</option>`).join("")}</optgroup>
    <optgroup label="Practice">${FACES.map((f) => `<option value="practice:${f.id}">${esc(f.name)}${f.hint ? ` (${esc(f.hint)})` : ""}</option>`).join("")}</optgroup>`;
  return `<section class="pa-box pa-goals"><div class="pa-chart-head"><h2 class="pa-h2">Goals</h2>
      ${coachView ? "" : `<button type="button" class="btn btn-outline btn-sm" data-goalform>${goalForm ? "Cancel" : "+ Add a goal"}</button>`}</div>
    ${goalForm && !coachView ? `<form id="pa-goalform" class="pa-form pa-form-row pa-goalform" novalidate>
      <label class="field"><span>Goal for</span><select name="what">${opts}</select></label>
      <label class="field"><span>Score</span><input name="target" type="number" min="1" max="1440" inputmode="numeric" required></label>
      <label class="field"><span>By (optional)</span><input name="by" type="date" min="${today}"></label>
      <button class="btn btn-red" type="submit">Save goal</button>
      <p class="join-error pa-wide" id="pa-goal-err" role="alert" hidden></p></form>` : ""}
    ${rows || `<p class="muted">${coachView ? "No goals yet." : "Set a score to aim for, like 290 on NFAA by March. Every new score is checked automatically."}</p>`}
  </section>`;
}

// Practice average vs tournament average on the same target face, as points per round.
const FACE_ORGS = { vegas: ["vegas", "s3da"], nfaa5: ["nfaa", "tfaa", "sywab"], fita18: ["usa", "tsaa", "hlsr", "4h"], ringer: ["ringer"], lancaster: ["lancaster"], fita: ["usa", "tsaa"], nfaa: ["nfaa", "tfaa"], otarget: ["usa", "tsaa"], ofield: ["nfaa", "tfaa"] };
const faceRound = (f) => f.out > 420 ? f.out / 2 : f.out;
function gapBlock(a, hist) {
  const inSeason = (d) => seasonSel === "all" || seasonOf(d) === seasonSel;
  const rows = FACES.filter((f) => f.program === program).map((f) => {
    const pr = kidPractice(a).filter((l) => l.face === f.id && inSeason(l.date)).map((l) => (l.score / l.outOf) * faceRound(f));
    const tl = hist.filter((h) => h.program === program && (FACE_ORGS[f.id] || []).includes(h.org) && h.perRound != null && inSeason(h.date));
    if (pr.length < 3 || !tl.length) return "";
    const pAvg = one(pr.reduce((t, n) => t + n, 0) / pr.length);
    const rounds = tl.reduce((t, h) => t + (h.rounds || 1), 0);
    const tAvg = one(tl.reduce((t, h) => t + h.perRound * (h.rounds || 1), 0) / rounds);
    const d = one(tAvg - pAvg);
    const word = Math.abs(d) < 1.5 ? "about the same" : d < 0 ? "lower at tournaments" : "shoots better under pressure";
    return `<tr><th scope="row">${esc(f.name)}${f.hint ? ` <span class="muted-s">${esc(f.hint)}</span>` : ""}</th><td class="num">${pAvg} <span class="muted-s">(${pr.length})</span></td><td class="num">${tAvg} <span class="muted-s">(${tl.length})</span></td>
      <td><span class="${Math.abs(d) < 1.5 ? "" : d < 0 ? "pa-down" : "pa-up"}">${d > 0 ? "+" : ""}${d}</span> <span class="muted-s">${word}</span></td></tr>`;
  }).join("");
  if (!rows) return "";
  return `<section class="pa-box"><h2 class="pa-h2">Practice vs. tournament</h2>
    <p class="muted-s">Average points per round on the same target face${seasonSel === "all" ? "" : `, ${esc(seasonSel)} season`}. Shows whether tournament nerves cost points.</p>
    <div class="pa-scroll"><table class="pa-table"><thead><tr><th>Target face</th><th class="num">Practice avg</th><th class="num">Tournament avg</th><th>Difference</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="muted-s">Numbers in brackets are how many scores each average uses. A face shows once it has 3+ practice scores and 1+ tournament.</p></section>`;
}

// Team leaderboard: coaches publish the team list (lb/board); families can hide their archer (lbopt/{rosterId}).
let lbBoard = null, lbHidden = new Set(), lbMode = "tour", lbG = "", lbKey = "", lbAge = "", lbCache = null, lbFull = false;
function lbGroupFor(a) {
  const me = lbBoard && (lbBoard.archers || []).find((x) => x.id === a.id);
  const by = birthYearOf(a);
  return { bow: (me && me.bow) || bowOf(a.division), cls: by ? classIn(by, new Date().getFullYear()) : (me && me.cls) || "", g: (me && me.g) || genderOf(a.gender) };
}
function lbHistories() {
  if (lbCache && lbCache.n === results.length) return lbCache.map;
  const map = new Map();
  // Adults' tournament scores aren't public; the coach copies them onto the board for signed-in families.
  const have = new Set(results.map((p) => p.id));
  const extra = (lbBoard.adultResults || []).filter((p) => p && Array.isArray(p.sections) && !have.has(p.id));
  const saved = results;
  results = [...saved, ...extra];
  try { for (const x of lbBoard.archers || []) map.set(x.id, historyFor({ id: x.id, firstName: x.key, lastName: "" })); }
  finally { results = saved; }
  lbCache = { n: results.length, map };
  return map;
}
function leaderboardBlock(a) {
  if (!lbBoard || !lbBoard.on) return "";
  const grp = lbGroupFor(a);
  if (!grp.bow) return "";
  const gsel = lbG || grp.g || "all";
  // Your own archer always uses the age class from their saved birthday; everyone else uses the coach-published list.
  const team = (lbBoard.archers || []).map((x) => x.id === a.id ? { ...x, cls: grp.cls, bow: grp.bow, g: grp.g || x.g, ad: isAdultRec(a) || isAdultCls(grp.cls) } : x);
  if (!team.some((x) => x.id === a.id)) team.push({ id: a.id, n: `${a.firstName} ${String(a.lastName || "").slice(0, 1)}.`, key: nameKey(`${a.firstName}${a.lastName}`), bow: grp.bow, cls: grp.cls, g: grp.g });
  const adultOf = (x) => x.ad === true || isAdultCls(x.cls);
  const meAdult = isAdultRec(a) || isAdultCls(grp.cls);
  const sameBow = team.filter((x) => x.bow === grp.bow && (x.id === a.id ? true : !lbHidden.has(x.id) && adultOf(x) === meAdult));
  // Age: your class when at least 3 archers in it are known, otherwise all ages (most birthdays aren't in yet).
  const known = grp.cls ? sameBow.filter((x) => x.cls === grp.cls).length : 0;
  const asel = lbAge || (known >= 3 ? grp.cls : "all");
  const pool = sameBow.filter((x) => (asel === "all" || x.cls === asel) && (gsel === "all" || x.g === gsel));
  const inSeason = (d) => seasonSel === "all" || seasonOf(d) === seasonSel;
  let keys = [], rowsFor;
  if (lbMode === "practice" && lbBoard.practice) {
    keys = FACES.filter((f) => f.program === program && pool.some((x) => x.pr && x.pr[f.id])).map((f) => ({ id: f.id, name: f.name }));
    rowsFor = (k) => pool.map((x) => x.pr && x.pr[k] ? { x, best: x.pr[k].best, avg: x.pr[k].avg } : null).filter(Boolean);
  } else {
    const H = lbHistories();
    const stats = (x, k) => {
      const l = (H.get(x.id) || []).filter((h) => h.org === k && h.program === program && h.bestRound != null && inSeason(h.date));
      if (!l.length) return null;
      const r = l.reduce((t, h) => t + (h.rounds || 1), 0);
      return { x, best: Math.max(...l.map((h) => h.bestRound)), avg: one(l.reduce((t, h) => t + h.perRound * (h.rounds || 1), 0) / r) };
    };
    keys = ORGS.filter((o) => pool.some((x) => stats(x, o.id))).map((o) => ({ id: o.id, name: o.name }));
    rowsFor = (k) => pool.map((x) => stats(x, k)).filter(Boolean);
  }
  if (!keys.some((k) => k.id === lbKey)) lbKey = (keys.find((k) => rowsFor(k.id).some((r) => r.x.id === a.id)) || keys[0] || {}).id || "";
  const rows = lbKey ? rowsFor(lbKey).sort((p, q) => q.best - p.best || q.avg - p.avg) : [];
  const meIdx = rows.findIndex((r) => r.x.id === a.id);
  const gName = { M: "Men", W: "Women", all: "Men & women" }[gsel];
  const hidden = lbHidden.has(a.id);
  return `<section class="pa-box pa-lb">
    <div class="pa-chart-head"><div><h2 class="pa-h2">Team leaderboard</h2>
      <p class="muted-s">${esc(bowLabel(grp.bow))} · ${asel === "all" ? (meAdult ? "adults" : "all youth ages") : esc(asel)} · ${gName} · ${seasonSel === "all" ? "all seasons" : esc(seasonSel) + " season"} · ${program}${meIdx >= 0 ? ` · <strong>${esc(a.firstName)} is ${ordinal(meIdx + 1)} of ${rows.length}</strong>` : ""}</p></div>
      ${lbBoard.practice ? `<div class="pa-chips" role="group" aria-label="Scores"><button type="button" aria-pressed="${lbMode !== "practice"}" data-lbmode="tour">Tournaments</button><button type="button" aria-pressed="${lbMode === "practice"}" data-lbmode="practice">Practice</button></div>` : ""}</div>
    <div class="pa-lb-filters"><div class="pa-chips" role="group" aria-label="Men or women">${[["M", "Men"], ["W", "Women"], ["all", "Everyone"]].map(([v, l]) => `<button type="button" aria-pressed="${gsel === v}" data-lbg="${v}">${l}</button>`).join("")}</div>
      <div class="pa-chips" role="group" aria-label="Age class">${grp.cls ? `<button type="button" aria-pressed="${asel === grp.cls}" data-lbage="${esc(grp.cls)}">${esc(grp.cls)} only</button>` : ""}<button type="button" aria-pressed="${asel === "all"}" data-lbage="all">${meAdult ? "All adults" : "All ages"}</button></div></div>
    ${keys.length ? `<div class="pa-chips" role="group" aria-label="Organization or target face">${keys.map((k) => `<button type="button" aria-pressed="${k.id === lbKey}" data-lbkey="${k.id}">${esc(k.name)}</button>`).join("")}</div>
    <div class="pa-scroll"><table class="pa-table"><thead><tr><th>#</th><th>Archer</th><th class="num">Best</th><th class="num">Average</th></tr></thead><tbody>
      ${rows.map((r, i) => ({ r, i })).filter(({ r, i }) => lbFull || i < 5 || r.x.id === a.id).map(({ r, i }) => `<tr${r.x.id === a.id ? ` class="pa-lb-me"` : ""}><td>${i + 1}</td><td>${esc(r.x.n)}${r.x.id === a.id ? " (you)" : ""}</td><td class="num">${r.best}</td><td class="num">${r.avg}</td></tr>`).join("")}
    </tbody></table></div>${rows.length > 5 ? `<button type="button" class="link-btn" data-lbfull>${lbFull ? "Show top 5 ▲" : `Show all ${rows.length} ▼`}</button>` : ""}` : `<p class="muted">No ${lbMode === "practice" ? "practice" : "tournament"} scores in this group ${seasonSel === "all" ? "yet" : "this season"}.</p>`}
    ${asel !== "all" ? `<p class="muted-s">Only archers with a birthday on file are placed in an age class. Others show under All ages.</p>` : ""}
    <p class="muted-s">First name and last initial only. Seen only by signed-in SPIDERx families, never on the public website.${lbMode === "practice" ? " Practice scores are entered by families." : " Best = best single round."}</p>
    ${coachView ? "" : `<div class="pa-lb-opt"><span><strong>Show ${esc(a.firstName)} on team leaderboards</strong><br><span class="muted-s">${hidden ? `Hidden: other families don't see ${esc(a.firstName)}.` : `Turn off to hide ${esc(a.firstName)}. You'll still see the board.`}</span></span>
      <button type="button" class="pa-switch" role="switch" aria-checked="${!hidden}" aria-label="Show ${esc(a.firstName)} on team leaderboards" data-lbopt="${esc(a.id)}"><span></span></button></div>`}
  </section>`;
}
function pinLine(i, label, done, note) {
  const p = PINS[i];
  return `<li class="pa-pin${done ? "" : " pa-pin-next"}"><span class="pa-dot" style="${done ? `background:${p.color}` : ""}" aria-hidden="true"></span>
    <div><strong>${esc(label)}</strong><span class="muted-s">${esc(note)}</span></div></li>`;
}
// Where a pin came from: the tournament (or score report), the score, and what the pin needed.
function pinSource(a, hit, prog, pin) {
  if (!hit || !(hit.how === "tournament" || hit.how === "score") || hit.score == null) return "";
  const sel = columnFor(chart, prog, hit.bow || "", hit.round || "");
  const need = sel ? needText(chart, sel, pin, hit.distance || "") : "";
  const tour = hit.how === "tournament";
  const what = [hit.place, prog === "outdoor" && hit.distance ? hit.distance : ""].filter(Boolean).map(esc).join(" · ");
  const lead = tour ? "✓ From a tournament" : hit.coachEntered ? "Score entered by a coach" : "Score report · approved by a coach";
  return `<li class="pa-pin-src${tour ? " is-tour" : ""}"><span class="pa-src-lead">${lead}</span>
    ${what ? `<span><strong>${what}</strong></span>` : ""}
    <span class="pa-src-score">${tour && prog === "outdoor" ? "Best half" : "Shot"} <strong>${esc(hit.score)}</strong>${hit.x ? ` · ${esc(hit.x)}X` : ""}${need ? ` <span class="muted-s">· ${esc(PINS[pin].name)} needs ${esc(need)}</span>` : ""}</span>
    ${hit.resultId ? `<a href="results.html?t=${encodeURIComponent(hit.resultId)}" target="_blank" rel="noopener" class="pa-src-link">See the results ↗</a>` : ""}</li>`;
}
function pinsBlock(a) {
  const log = (a.pinLog || []).slice().sort((x, y) => String(x.at || "").localeCompare(String(y.at || "")));
  const out = [];
  for (const prog of ["indoor", "outdoor"]) {
    const have = lvl(prog === "indoor" ? a.pinIndoor : a.pinOutdoor);
    const name = prog === "indoor" ? "Indoor" : "Outdoor";
    if (have >= 0) {
      const hit = [...log].reverse().find((l) => l.program === prog && l.pin === have);
      const when = hit && hit.at ? fmtDate(parseYmd(hit.at)) : "";
      const src = pinSource(a, hit, prog, have);
      out.push(pinLine(have, `${name}: ${PINS[have].name} pin${PINS[have].elite && have === 7 ? " · SPIDERx Elite" : ""}`, true, src ? (hit.date ? `Earned ${fmtDate(parseYmd(hit.date))}` : hit.at ? `Earned ${fmtDate(parseYmd(hit.at))}` : "") : [when ? `Earned ${when}` : "", hit && hit.score ? `score ${hit.score}` : ""].filter(Boolean).join(" · ") || "Current pin"));
      if (src) out.push(src);
      const owedK = `${prog}:${have}`;
      const ow = owedOf(a);
      out.push(`<li class="pa-pin-st">${ow.includes(owedK) ? `<span class="pa-st pa-st-wait">To pick up</span>` : ow.includes(owedK + ":r") ? `<span class="pa-st pa-st-wait">Replacement to pick up · $${REPLACE_COST.toFixed(2)}</span>`
        : `<span class="pa-st pa-st-done">✓ Picked up</span>${coachView ? "" : ` <button type="button" class="link-btn" data-never="${prog}:${have}">Never got it?</button> <button type="button" class="link-btn" data-lost="${prog}:${have}">Lost it?</button>`}`}</li>`);
    } else out.push(`<li class="pa-pin"><span class="pa-dot pa-dot-none" aria-hidden="true"></span><div><strong>${name}: no pin yet</strong><span class="muted-s">Report a score to get started</span></div></li>`);
    const next = have + 1;
    if (next <= 10) {
      const need = nextNeed(a, prog, next);
      out.push(pinLine(next, `Next ${prog}: ${PINS[next].name}${next === 7 ? " (joins SPIDERx Elite)" : next === 9 ? " (joins Gold Team)" : next === 10 ? " (joins Platinum Team)" : ""}`, false, need ? `Needs ${need}` : "See the pin chart"));
    }
  }
  return out.join("");
}
function nextNeed(a, prog, i) {
  const bow = /bowhunter|fixed/i.test(a.bow || a.division || "") ? "Bowhunter" : /recurve/i.test(a.bow || a.division || "") ? "Recurve" : /barebow/i.test(a.bow || a.division || "") ? "Barebow" : "Compound";
  if (prog === "outdoor") {
    const b = bow === "Bowhunter" ? "Compound" : bow;
    const col = chart.outdoor.cols.findIndex((c) => c.bow === b);
    return col < 0 ? "" : needText(chart, { key: "outdoor", col }, i, "");
  }
  for (const key of ["indoorCompound", "indoorRecurve"]) {
    const cols = chart[key].cols.map((c, col) => ({ c, col })).filter((x) => x.c.bow === bow);
    if (cols.length) return cols.map(({ c, col }) => `${needText(chart, { key, col }, i, "")} (${c.round})`).join(" or ");
  }
  return "";
}
function cardFor(a) {
  const cut = (a.photoUrl && (a.cutUrl || cutMap[a.photoUrl])) || cutMap[(window.DEFAULT_PHOTOS || {})["elite-" + `${a.firstName} ${a.lastName}`.toLowerCase().replace(/ /g, "-")]] || "";
  return pcardHTML({ tag: "div", name: `${a.firstName} ${a.lastName}`.trim(), sub: a.division || a.bow || "", pi: lvl(a.pinIndoor), po: lvl(a.pinOutdoor),
    badge: a.badge, usa: a.usaTeam ? { y: a.usaYear || "" } : null, rec: a.records, acc: a.accomp, ti: kidTitles(a), cut, fit: a.cardFit, st: stateCode(a.state) });
}
/* ---------- Tabs: Overview · Scores · Goals · Family (remembered per browser) ----------
   Every block is tagged data-pt with the tab(s) it belongs to; CSS hides the rest. Notices and open forms show on every tab. */
// Family is its own tab next to the kids (not under one kid): membership, every archer, logins. Kids have Overview · Scores · Goals.
let gearN = 0; // Gear Swap things needing the family (red dot on the Gear Swap tab)
const PA_TABS = [["overview", "Overview"], ["scores", "Scores"], ["goals", "Goals"], ["setup", "🏹 Setup"]];
/* ---------- 🏹 Setup tab: bows (compound, recurve, barebow), arrows and a wingspan log (setups/{rosterId}) ---------- */
const SU_BOWS = {
  compound: { name: "Compound", model: [["model", "Bow brand & model", "Hoyt Ventum 33"]],
    nums: [["ata", "Axle to axle (ATA)", "in"], ["brace", "Brace height", "in"], ["dlActual", "Draw length · actual", "in"], ["dlModule", "Draw length · module setting", "in"], ["peak", "Peak draw weight", "lb"], ["hold", "Holding weight", "lb"]] },
  recurve: { name: "Recurve", model: [["riser", "Bow manufacturer & model (riser)", "Hoyt Xceed"], ["limbs", "Limbs brand & model", "Uukha Sx50 · 32 lb @ 28\""]],
    nums: [["brace", "Brace height", "in"], ["dl", "Actual draw length", "in"], ["dw", "Actual draw weight at your draw length", "lb"], ["tTop", "Top tiller", "in"], ["tBot", "Bottom tiller", "in"]] },
  barebow: { name: "Barebow", model: [["riser", "Bow manufacturer & model (riser)", "Gillo GQ"], ["limbs", "Limbs brand & model", "WNS Explore W1 · 30 lb @ 28\""]],
    nums: [["brace", "Brace height", "in"], ["dl", "Actual draw length", "in"], ["dw", "Actual draw weight at your draw length", "lb"], ["tTop", "Top tiller", "in"], ["tBot", "Bottom tiller", "in"]] }
};
const SU_ARROW_FOR = ["Compound", "Recurve", "Barebow", "Indoor", "Outdoor", "Other"];
const suCache = new Map();
let suEdit = null; // { id, what: "compound"|"recurve"|"barebow"|"arrow"|"wing", i }
let suMsg = "";
const suToday = () => new Date().toLocaleDateString("en-CA");
// "26 1/2", "26½", "26.5" → 26.5 (for the tiller difference and wingspan growth)
function suNum(v) {
  const s = String(v ?? "").trim().replace(",", ".");
  if (!s) return NaN;
  const FR = { "¼": 0.25, "½": 0.5, "¾": 0.75, "⅛": 0.125, "⅜": 0.375, "⅝": 0.625, "⅞": 0.875 };
  let m = s.match(/^(\d+(?:\.\d+)?)?\s*([¼½¾⅛⅜⅝⅞])/); if (m) return (+m[1] || 0) + FR[m[2]];
  m = s.match(/^(\d+)\s+(\d+)\/(\d+)/); if (m) return +m[1] + m[2] / m[3];
  m = s.match(/^(\d+)\/(\d+)/); if (m) return m[1] / m[2];
  m = s.match(/^\d+(?:\.\d+)?/); return m ? +m[0] : NaN;
}
function suFrac(x) { // 0.125 → "⅛"
  const w = Math.floor(x + 1e-9), f = Math.round((x - w) * 8) / 8, F = { 0.125: "⅛", 0.25: "¼", 0.375: "⅜", 0.5: "½", 0.625: "⅝", 0.75: "¾", 0.875: "⅞" };
  if (f === 1) return String(w + 1);
  return (w ? String(w) : f ? "" : "0") + (F[f] || "");
}
async function suLoad(a) {
  if (suCache.has(a.id)) return;
  suCache.set(a.id, null);
  let d = {};
  try { const s = await getDoc(doc(db, "setups", a.id)); if (s.exists()) d = s.data(); } catch { d = { err: true }; }
  suCache.set(a.id, d);
  const box = document.getElementById("pa-su-" + a.id); if (box) box.outerHTML = setupBlock(a);
}
const suVal = (v, u) => v ? `<b>${esc(v)}${u && !/[a-z"]$/i.test(String(v)) ? `<small>${u}</small>` : ""}</b>` : `<b class="pa-su-none">—</b>`;
function suTiller(b) {
  const t = suNum(b.tTop), o = suNum(b.tBot);
  if (isNaN(t) || isNaN(o)) return "";
  const d = Math.abs(t - o);
  return `Tiller difference: ${suFrac(d)} in${d < 1e-9 ? " (even)" : t > o ? " (top longer)" : " (bottom longer)"}`;
}
function suBowCard(a, k, b) {
  const B = SU_BOWS[k];
  if (suEdit && suEdit.id === a.id && suEdit.what === k) return suBowForm(a, k, b || {});
  if (!b) return "";
  const lines = B.model.map(([f, l]) => b[f] ? `<p class="${f === "model" || f === "riser" ? "pa-su-model" : "muted-s pa-su-sub"}">${f === "limbs" ? "Limbs: " : ""}${esc(b[f])}</p>` : "").join("");
  const nums = B.nums.map(([f, l, u]) => `<div class="pa-su-kv${f === "dw" ? " pa-su-wide" : ""}"><i>${esc(f === "dw" && b.dl ? `Actual draw weight at ${b.dl}${/"|in/.test(b.dl) ? "" : " in"}` : l)}</i>${suVal(b[f], u)}</div>`).join("");
  const tl = k !== "compound" ? suTiller(b) : "";
  return `<div class="pa-su-card"><div class="pa-su-ch"><h3>${B.name}</h3>${b.at ? `<span class="muted-s">Updated ${esc(b.at)}</span>` : ""}<button type="button" class="link-btn" data-su-edit="${k}" data-rid="${esc(a.id)}">Edit</button></div>
    ${lines}<div class="pa-su-grid">${nums}</div>${tl ? `<p class="muted-s pa-su-tl">${tl}</p>` : ""}</div>`;
}
function suBowForm(a, k, b) {
  const B = SU_BOWS[k];
  const field = ([f, l, ph], u) => `<label class="field"><span>${esc(l)}</span><span class="pa-su-in"><input name="${f}" maxlength="${u ? 12 : 80}" ${u ? 'inputmode="decimal"' : ""} value="${esc(b[f] || "")}" placeholder="${esc(ph || "")}">${u ? `<em>${u}</em>` : ""}</span></label>`;
  return `<form class="pa-su-card pa-su-form" data-su-form="${k}" data-rid="${esc(a.id)}">
    <div class="pa-su-ch"><h3>${B.name}</h3></div>
    ${B.model.map((m) => field(m)).join("")}
    <div class="pa-su-two">${B.nums.map(([f, l, u]) => field([f, l, u === "lb" ? "lb" : "in"], u)).join("")}</div>
    ${k === "compound" ? `<p class="muted-s">Holding weight is what you hold at full draw (peak weight × let-off).</p>` : `<p class="muted-s">Actual draw weight is what you pull at your draw length, not the number on the limbs. Tiller is measured from the limb pocket to the string on each limb.</p>`}
    <p class="muted-s">Fractions are fine: 26½, 26 1/2 or 26.5.</p>
    <div class="pa-su-btns"><button class="btn btn-red btn-sm" type="submit">Save</button><button type="button" class="btn btn-outline btn-sm" data-su-cancel>Cancel</button>${b && Object.keys(b).length ? `<button type="button" class="link-btn danger" data-su-delbow="${k}" data-rid="${esc(a.id)}">Remove this bow</button>` : ""}</div></form>`;
}
function setupBlock(a) {
  if (!suCache.has(a.id)) suLoad(a);
  const d = suCache.get(a.id);
  if (!d) return `<section class="pa-sec pa-su" id="pa-su-${esc(a.id)}"><div class="pa-sec-h"><h2 class="pa-h2">🏹 Bow setup</h2></div><p class="muted">Loading…</p></section>`;
  if (d.err) return `<section class="pa-sec pa-su" id="pa-su-${esc(a.id)}"><div class="pa-sec-h"><h2 class="pa-h2">🏹 Bow setup</h2></div><p class="muted">Couldn't load the setup. Check your connection and try again.</p></section>`;
  const E = (w) => suEdit && suEdit.id === a.id && suEdit.what === w;
  const have = Object.keys(SU_BOWS).filter((k) => d[k] || E(k));
  const missing = Object.keys(SU_BOWS).filter((k) => !d[k] && !E(k));
  const arrows = Array.isArray(d.arrows) ? d.arrows : [];
  const ws = (Array.isArray(d.wingspan) ? d.wingspan : []).slice().sort((x, y) => String(y.d).localeCompare(String(x.d)));
  const fmtD = (s) => { const t = new Date(s + "T12:00"); return isNaN(t) ? esc(s) : t.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); };
  const arrowRow = (x, i) => E("arrow") && suEdit.i === i ? suArrowForm(a, x, i) : `<div class="pa-su-arw"><span class="pa-su-ico" aria-hidden="true">➶</span><div><b>${esc(x.model || "Arrows")}</b><div class="muted-s">${[x.len ? `${esc(x.len)}${/"|in/.test(x.len) ? "" : " in"}` : "", x.point ? `${esc(x.point)}${/gr/i.test(x.point) ? "" : " gr"} point` : ""].filter(Boolean).join(" · ") || "Length and point weight not set"}</div></div>${x.bow ? `<span class="pa-su-tag">${esc(x.bow)}</span>` : ""}<button type="button" class="link-btn" data-su-arrow="${i}" data-rid="${esc(a.id)}">Edit</button></div>`;
  const w0 = ws[0], dlGuess = w0 && !isNaN(suNum(w0.v)) ? suFrac(suNum(w0.v) / 2.5) : "";
  const mx = Math.max(...ws.map((w) => suNum(w.v)).filter((n) => !isNaN(n)), 1), mn = Math.min(...ws.map((w) => suNum(w.v)).filter((n) => !isNaN(n)), mx);
  const spark = ws.length > 1 ? `<div class="pa-su-spark" aria-hidden="true">${ws.slice(0, 10).reverse().map((w) => { const n = suNum(w.v); return `<i style="height:${isNaN(n) ? 10 : Math.round(25 + (n - mn) / Math.max(mx - mn, 0.01) * 75)}%"></i>`; }).join("")}</div>` : "";
  const wsRows = ws.map((w, i) => { const n = suNum(w.v), p = ws[i + 1] ? suNum(ws[i + 1].v) : NaN, dd = !isNaN(n) && !isNaN(p) ? n - p : NaN;
    return `<div class="pa-su-hrow"><b>${esc(w.v)}${/"|in/.test(w.v) ? "" : " in"}</b><span>${fmtD(w.d)}${i === ws.length - 1 ? " · first entry" : !isNaN(dd) && dd ? ` · ${dd > 0 ? "+" : "−"}${suFrac(Math.abs(dd))} in` : ""}<button type="button" class="link-btn danger" data-su-wsdel="${i}" data-rid="${esc(a.id)}" aria-label="Delete this measurement">✕</button></span></div>`; });
  const wsShown = suEdit && suEdit.id === a.id && suEdit.wsAll ? wsRows : wsRows.slice(0, 4);
  const hist = (Array.isArray(d.hist) ? d.hist : []).slice(-6).reverse();
  return `<section class="pa-sec pa-su" id="pa-su-${esc(a.id)}" aria-labelledby="pa-su-h">
    <div class="pa-sec-h"><h2 class="pa-h2" id="pa-su-h">🏹 ${esc(a.firstName)}'s bow setup</h2><span class="muted-s">${coachView ? "Coaches and the family can edit this." : "Your coaches can see this."}</span></div>
    ${suMsg ? `<p class="pa-su-ok" role="status">${esc(suMsg)}</p>` : ""}
    <div class="pa-su-cols">
      <div class="pa-su-col">
        ${have.map((k) => suBowCard(a, k, d[k])).join("")}
        ${missing.length ? `<div class="pa-su-addbows">${missing.map((k) => `<button type="button" class="btn btn-outline btn-sm" data-su-edit="${k}" data-rid="${esc(a.id)}">＋ ${SU_BOWS[k].name}</button>`).join("")}</div>` : ""}
      </div>
      <div class="pa-su-col">
        <div class="pa-su-card"><div class="pa-su-ch"><h3>Arrows</h3>${E("arrow") && suEdit.i === -1 ? "" : `<button type="button" class="link-btn" data-su-arrow="-1" data-rid="${esc(a.id)}">＋ Add arrows</button>`}</div>
          ${arrows.map(arrowRow).join("") || (E("arrow") ? "" : `<p class="muted-s">No arrows yet. Add as many sets as you use.</p>`)}
          ${E("arrow") && suEdit.i === -1 ? suArrowForm(a, {}, -1) : ""}</div>
        <div class="pa-su-card"><div class="pa-su-ch"><h3>Wingspan</h3>${E("wing") ? "" : `<button type="button" class="link-btn" data-su-wing data-rid="${esc(a.id)}">＋ New measurement</button>`}</div>
          ${E("wing") ? `<form class="pa-su-wsf" data-su-wsform data-rid="${esc(a.id)}"><label class="field"><span>Wingspan (fingertip to fingertip)</span><span class="pa-su-in"><input name="v" inputmode="decimal" maxlength="12" required placeholder="66½"><em>in</em></span></label>
            <label class="field"><span>Measured on</span><input name="d" type="date" required value="${suToday()}" max="${suToday()}"></label>
            <div class="pa-su-btns"><button class="btn btn-red btn-sm" type="submit">Save</button><button type="button" class="btn btn-outline btn-sm" data-su-cancel>Cancel</button></div></form>` : ""}
          ${w0 ? `<div class="pa-su-ws"><div><span class="pa-su-big">${esc(w0.v)}<small>${/"|in/.test(w0.v) ? "" : " in"}</small></span><div class="muted-s">${fmtD(w0.d)}</div></div>${spark}</div>
            ${dlGuess ? `<p class="pa-su-tip">≈ ${dlGuess} in draw length (wingspan ÷ 2.5). A starting point; your coach sets the final one.</p>` : ""}
            <div class="pa-su-hist">${wsShown.join("")}</div>${wsRows.length > 4 ? `<button type="button" class="link-btn" data-su-wsall data-rid="${esc(a.id)}">${suEdit && suEdit.wsAll ? "Show less" : `Show all ${wsRows.length} entries`}</button>` : ""}`
            : E("wing") ? "" : `<p class="muted-s">Measure fingertip to fingertip with arms straight out. Every measurement is kept, so you can see growth.</p>`}</div>
        ${hist.length ? `<div class="pa-su-card"><div class="pa-su-ch"><h3>Setup history</h3></div><div class="pa-su-hist">${hist.map((h) => `<div class="pa-su-hrow"><b>${esc(h.t)}</b><span>${fmtD(h.d)}</span></div>`).join("")}</div></div>` : ""}
      </div>
    </div></section>`;
}
function suArrowForm(a, x, i) {
  return `<form class="pa-su-arf" data-su-arform="${i}" data-rid="${esc(a.id)}">
    <label class="field"><span>Arrow brand &amp; model</span><input name="model" maxlength="80" required value="${esc(x.model || "")}" placeholder="Easton X10 · 450"></label>
    <div class="pa-su-two"><label class="field"><span>Arrow length</span><span class="pa-su-in"><input name="len" inputmode="decimal" maxlength="12" value="${esc(x.len || "")}" placeholder="28¾"><em>in</em></span></label>
    <label class="field"><span>Point weight</span><span class="pa-su-in"><input name="point" inputmode="numeric" maxlength="12" value="${esc(x.point || "")}" placeholder="110"><em>gr</em></span></label></div>
    <label class="field"><span>Used with</span><select name="bow"><option value="">—</option>${SU_ARROW_FOR.map((b) => `<option${x.bow === b ? " selected" : ""}>${b}</option>`).join("")}</select></label>
    <div class="pa-su-btns"><button class="btn btn-red btn-sm" type="submit">${i < 0 ? "Add arrows" : "Save"}</button><button type="button" class="btn btn-outline btn-sm" data-su-cancel>Cancel</button>${i >= 0 ? `<button type="button" class="link-btn danger" data-su-ardel="${i}" data-rid="${esc(a.id)}">Remove</button>` : ""}</div></form>`;
}

const suShort = () => new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
async function suSave(a, patch, histLines, msg) {
  const d = { ...(suCache.get(a.id) || {}) };
  Object.assign(d, patch);
  const hist = [...(Array.isArray(d.hist) ? d.hist : []), ...histLines.map((t) => ({ t: t.slice(0, 120), d: suToday() }))].slice(-40);
  const out = { hist, at: serverTimestamp(), by: myEmail() };
  for (const k of ["compound", "recurve", "barebow", "arrows", "wingspan"]) if (d[k] !== undefined && d[k] !== null) out[k] = d[k];
  await setDoc(doc(db, "setups", a.id), out);
  d.hist = hist; delete d.err;
  for (const k of ["compound", "recurve", "barebow"]) if (d[k] === null) delete d[k];
  suCache.set(a.id, d); suEdit = null; suMsg = msg;
}
function suRedraw(a) { const box = document.getElementById("pa-su-" + a.id); if (box) box.outerHTML = setupBlock(a); }
root.addEventListener("click", async (e) => {
  const t = e.target.closest("[data-su-edit],[data-su-arrow],[data-su-wing],[data-su-cancel],[data-su-wsall],[data-su-wsdel],[data-su-ardel],[data-su-delbow]");
  if (!t) return;
  const a = kids.find((k) => k.id === (t.dataset.rid || (t.closest("[data-rid]") || {}).dataset?.rid)) || kids[cur];
  if (!a) return;
  suMsg = "";
  if (t.dataset.suEdit) suEdit = { id: a.id, what: t.dataset.suEdit };
  else if (t.dataset.suArrow != null) suEdit = { id: a.id, what: "arrow", i: +t.dataset.suArrow };
  else if (t.hasAttribute("data-su-wing")) suEdit = { id: a.id, what: "wing" };
  else if (t.hasAttribute("data-su-cancel")) suEdit = null;
  else if (t.hasAttribute("data-su-wsall")) suEdit = { id: a.id, wsAll: !(suEdit && suEdit.wsAll) };
  else {
    const d = suCache.get(a.id) || {};
    try {
      if (t.dataset.suWsdel != null) {
        const ws = (d.wingspan || []).slice().sort((x, y) => String(y.d).localeCompare(String(x.d)));
        const w = ws[+t.dataset.suWsdel]; if (!w || !confirm(`Delete the ${w.v} in wingspan from ${w.d}?`)) return;
        await suSave(a, { wingspan: (d.wingspan || []).filter((x) => x !== w) }, [], "Measurement deleted.");
      } else if (t.dataset.suArdel != null) {
        const x = (d.arrows || [])[+t.dataset.suArdel]; if (!x || !confirm(`Remove ${x.model || "these arrows"}?`)) return;
        await suSave(a, { arrows: d.arrows.filter((_, i) => i !== +t.dataset.suArdel) }, [`Arrows removed: ${x.model || ""}`], "Arrows removed.");
      } else if (t.dataset.suDelbow) {
        const k = t.dataset.suDelbow; if (!confirm(`Remove the ${SU_BOWS[k].name} setup?`)) return;
        await suSave(a, { [k]: null }, [`${SU_BOWS[k].name} removed`], `${SU_BOWS[k].name} removed.`);
      }
    } catch (err) { suMsg = "Couldn't save: " + err.message; }
  }
  suRedraw(a);
});
root.addEventListener("submit", async (e) => {
  const f = e.target;
  if (!f.matches("[data-su-form],[data-su-arform],[data-su-wsform]")) return;
  e.preventDefault();
  const a = kids.find((k) => k.id === f.dataset.rid); if (!a) return;
  const d = suCache.get(a.id) || {};
  const val = (n) => String(f.elements[n]?.value || "").trim().slice(0, 80);
  try {
    if (f.dataset.suForm) {
      const k = f.dataset.suForm, B = SU_BOWS[k], old = d[k] || {}, nb = {};
      for (const [fld] of [...B.model, ...B.nums]) { const v = val(fld); if (v) nb[fld] = v; }
      if (!Object.keys(nb).length) { suEdit = null; return suRedraw(a); }
      nb.at = suShort();
      const lines = [];
      if (!d[k]) lines.push(`${B.name} added`);
      else for (const [fld, l, u] of [...B.model, ...B.nums]) if ((old[fld] || "") !== (nb[fld] || "") && (old[fld] || nb[fld])) lines.push(`${B.name} ${l.toLowerCase().replace(/ \(.*\)/, "")}: ${old[fld] || "—"} → ${nb[fld] || "—"}${u && nb[fld] && !/[a-z"]$/i.test(nb[fld]) ? " " + u : ""}`);
      await suSave(a, { [k]: nb }, lines.slice(0, 6), `${B.name} saved.`);
    } else if (f.dataset.suArform != null) {
      const i = +f.dataset.suArform, x = { model: val("model"), len: val("len"), point: val("point"), bow: val("bow") };
      Object.keys(x).forEach((k2) => { if (!x[k2]) delete x[k2]; });
      const list = [...(Array.isArray(d.arrows) ? d.arrows : [])];
      if (i < 0) { if (list.length >= 20) throw new Error("20 arrow sets is the limit"); list.push(x); } else list[i] = x;
      await suSave(a, { arrows: list }, [i < 0 ? `New arrows: ${x.model}` : `Arrows updated: ${x.model}`], i < 0 ? "Arrows added." : "Arrows saved.");
    } else {
      const v = val("v"), dt = val("d");
      if (isNaN(suNum(v))) { suMsg = "Enter the wingspan in inches, like 66½ or 66.5."; return suRedraw(a); }
      const list = [...(Array.isArray(d.wingspan) ? d.wingspan : []), { v, d: dt || suToday() }].slice(-60);
      await suSave(a, { wingspan: list }, [], "Wingspan saved.");
    }
  } catch (err) { suMsg = "Couldn't save: " + err.message; }
  suRedraw(a);
});

let famEdit = -1; // Family tab: which archer's settings are open
let paTab = (() => { try { const q = location.hash === "#gear" ? "gear" : new URLSearchParams(location.search).get("tab"); if (q) localStorage.setItem("pa-tab", q); const t = localStorage.getItem("pa-tab"); return t === "family" || t === "trips" || t === "gear" || t === "coach" || PA_TABS.some(([id]) => id === t) ? t : "overview"; } catch { return "overview"; } })();
const tabBar = () => `<nav class="pa-tabbar" role="tablist" aria-label="Sections">${PA_TABS.map(([id, name]) => `<button type="button" role="tab" data-patab="${id}" aria-selected="${id === paTab}">${name}</button>`).join("")}</nav>`;
function setTab(t) {
  paTab = t;
  try { localStorage.setItem("pa-tab", t); } catch { /* private browsing */ }
  root.dataset.patab = t;
  root.querySelectorAll("[data-patab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.patab === t)));
  const bar = root.querySelector(".pa-tabbar");
  if (bar && bar.getBoundingClientRect().top < 0) bar.scrollIntoView({ block: "start" });
}
root.addEventListener("click", (e) => {
  const b = e.target.closest("[data-patab]");
  const famLike = (x) => x === "family" || x === "trips" || x === "gear" || x === "coach";
  if (b && (b.closest(".pa-tabbar") || b.closest(".pa-expalert") || b.closest(".pa-tabs"))) { if (b.closest(".pa-tabs") || famLike(b.dataset.patab) !== famLike(paTab)) { setTab(b.dataset.patab); render(); } else setTab(b.dataset.patab); }
  if (b && b.closest(".pa-expalert")) {
    // Scroll to the Membership box, below the sticky site header.
    const m = document.getElementById("pa-member"), hd = document.querySelector(".site-header");
    const off = hd && ["sticky", "fixed"].includes(getComputedStyle(hd).position) ? hd.getBoundingClientRect().height : 0;
    if (m) window.scrollTo({ top: m.getBoundingClientRect().top + window.scrollY - off - 12, behavior: "smooth" });
  }
  // Buttons elsewhere that open a form jump to the tab where it shows.
  if (e.target.closest("[data-addpanel]") && paTab !== "scores" && paTab !== "family") setTab("scores");
});
// Latest result for the Overview tab.
function latestBlock(hist) {
  const h = hist.find((x) => x.score) || hist[0];
  if (!h) return "";
  return `<section class="pa-box pa-latest"><span class="ts-label">Latest result</span>
    <div class="pa-latest-row"><div><strong>${esc(h.name)}</strong><span class="muted-s">${esc([ORG[h.org] && ORG[h.org].name, h.date ? fmtDate(parseYmd(h.date)) : "", h.place].filter(Boolean).join(" · "))}</span></div>
      <b class="pa-latest-score">${h.score ?? "—"}</b></div>
    <button type="button" class="link-btn" data-patab="scores">All scores →</button></section>`;
}
root.addEventListener("click", (e) => { const b = e.target.closest(".pa-latest [data-patab]"); if (b) setTab("scores"); });
/* ---------- Season by the numbers (calendar year; this year vs last year up to the same date) ----------
   Counted from the same history as Scores, so it changes as soon as results are added or refreshed. */
let ysPick = "";
const ARROWS_PER_ROUND = (org, prog) => prog === "outdoor" ? 36 : org === "asa" || org === "hlsr3d" ? 20 : ["nfaa", "tfaa", "sywab", "ringer"].includes(org) ? 60 : 30;
// "Hit the middle": the top ring for each kind of face. Real counts where the results list them (USA Archery 10s,
// Ringer 7s, 3D 12s); 5-spot 5s (TFAA, NFAA, SYWAB) and Vegas 10s are estimated from the score as the fewest the
// archer could have hit (score − 4 × arrows, or score − 9 × arrows), never fewer than the X's listed.
// Which face needs a family count: 5-spot 5s (TFAA, NFAA, SYWAB indoor) or Vegas 10s.
const VEGAS_FACE = new Set(["vegas", "s3da"]); // shot on a Vegas 3-spot, 30 arrows, out of 300
const midFace = (h) => h.score && h.program !== "outdoor" && ["tfaa", "nfaa", "sywab"].includes(h.org) && !(+h.tens > 0) ? { ring: 5, label: "5s" }
  : h.score && VEGAS_FACE.has(h.org) && !(+h.tens > 0) ? { ring: 10, label: "10s" } : null;
const midArrows = (h) => (h.rounds || 1) * (VEGAS_FACE.has(h.org) ? 30 : 60);
function middleOf(h) {
  const x = +h.xs || 0, t = +h.tens || 0, n = h.rounds || 1;
  if (h.midFam && midFace(h)) return { n: h.midFam.n, kind: VEGAS_FACE.has(h.org) ? "10s · Vegas" : `5s · ${h.org.toUpperCase()}`, est: false };
  if ((h.org === "asa" || h.org === "hlsr3d") && x > 0) return { n: x, kind: "12s · 3D", est: false };
  if (t > 0) return h.org === "ringer" ? { n: t, kind: "7s · Ringer", est: false } : { n: t, kind: `10s · ${(ORGS.find((o) => o.id === h.org) || {}).name || "10-ring"}`, est: false };
  if (h.score && h.program !== "outdoor" && ["tfaa", "nfaa", "sywab"].includes(h.org)) return { n: Math.max(x, h.score - 4 * 60 * n), kind: `5s · ${h.org.toUpperCase()}`, est: true };
  if (h.score && VEGAS_FACE.has(h.org)) return { n: Math.max(x, h.score - 9 * 30 * n), kind: "10s · Vegas", est: true };
  if (x > 0) return { n: x, kind: "X's", est: false };
  return null;
}
function ysSum(list) {
  const o = { t: list.length, arrows: 0, pts: 0, mid: 0, midBy: {}, hasMid: false, top5: 0, pod: 0 };
  for (const h of list) {
    if (h.score) { o.pts += h.score; o.arrows += (h.rounds || 1) * ARROWS_PER_ROUND(h.org, h.program); }
    const m = middleOf(h);
    if (m) { o.mid += m.n; o.hasMid = true; const k = m.kind + (m.est ? "|est" : ""); const e = o.midBy[k] || (o.midBy[k] = { n: 0, est: m.est, kind: m.kind }); e.n += m.n; }
    if (h.rank && h.rank <= 5) o.top5++;
    if (h.podium) o.pod++;
  }
  return o;
}
function yearStatsBlock(a, hist) {
  const yrOf = (h) => String(h.date || "").slice(0, 4);
  const now = new Date(), Y = String(now.getFullYear()), L = String(now.getFullYear() - 1);
  const md = `${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const years = [...new Set(hist.map(yrOf).filter((y) => /^\d{4}$/.test(y)))].sort().reverse();
  if (!years.length) return "";
  const pick = ysPick || (years.includes(Y) ? Y : years[0]);
  const all = pick === "all";
  const list = hist.filter((h) => all || yrOf(h) === pick);
  const prevY = all ? "" : String(+pick - 1);
  // This year compares with last year up to today's date; a finished year compares with the whole year before.
  const prev = all ? [] : hist.filter((h) => yrOf(h) === prevY && (pick !== Y || String(h.date).slice(5, 10) <= md));
  const c = ysSum(list), p = ysSum(prev), hasPrev = !all && prev.length > 0;
  const vsLab = pick === Y && md < "12-31" ? `by ${now.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${prevY}` : `in ${prevY}`;
  const fmt = (n) => Math.round(n).toLocaleString("en-US");
  const delta = (x, y) => {
    if (!hasPrev) return "";
    if (!y) return x ? `<span class="ts-up">New</span> · ` : "";
    const pc = Math.round((x - y) / y * 100);
    return `<span class="${pc >= 0 ? "ts-up" : "ts-down"}">${pc >= 0 ? "▲" : "▼"} ${Math.abs(pc)}%</span> · `;
  };
  const midTile = (c, p) => {
    const parts = Object.entries(c.midBy).sort((x, y) => y[1].n - x[1].n);
    const anyEst = parts.some(([, e]) => e.est);
    return `<div class="ts-tile pa-ys-mid"><span class="ts-label">Hit the middle</span><span class="ts-big">${fmt(c.mid)}</span>
      <span class="ts-vs">${hasPrev ? `${delta(c.mid, p.mid)}${fmt(p.mid)} ${vsLab}` : ""}</span>
      ${parts.length ? `<details class="pa-ys-more"><summary>See breakdown</summary><div class="pa-ys-chips">${parts.map(([, e]) => `<span class="${e.est ? "est" : ""}"><b>${fmt(e.n)}</b> ${esc(e.kind)}${e.est ? " <em>est.</em>" : ""}</span>`).join("")}</div>
      ${anyEst ? `<small class="muted-s">est. = worked out from the score (at least this many). Know the real count? Enter it in Scores.</small>` : ""}</details>` : ""}</div>`;
  };
  const tile = (label, val, prevVal, red, note) => `<div class="ts-tile"><span class="ts-label">${label}</span><span class="ts-big${red ? " ts-red" : ""}">${fmt(val)}</span>
    <span class="ts-vs">${hasPrev ? `${delta(val, prevVal)}${fmt(prevVal)} ${vsLab}` : note || ""}</span></div>`;
  // Best score this season for each kind of tournament (same organization, indoor/outdoor and number of rounds).
  const keyOf = (h) => `${h.org}|${h.program}|${h.rounds || 1}`;
  const before = hist.filter((h) => !all && yrOf(h) < pick && h.score);
  const bestBy = new Map();
  for (const h of list.filter((x) => x.score)) { const k = keyOf(h); if (!bestBy.has(k) || h.score > bestBy.get(k).score) bestBy.set(k, h); }
  const bests = [...bestBy.values()].map((h) => {
    const old = before.filter((x) => keyOf(x) === keyOf(h)).reduce((m, x) => Math.max(m, x.score), 0);
    return { h, pr: !all && old > 0 && h.score > old };
  }).sort((x, y) => (y.pr - x.pr) || String(y.h.date).localeCompare(String(x.h.date))).slice(0, 6);
  const nPr = bests.filter((b) => b.pr).length;
  const orgN = (id) => (ORGS.find((o) => o.id === id) || {}).name || id.toUpperCase();
  const kindLab = (h) => `${orgN(h.org)}${h.program === "outdoor" ? " · outdoor" : ""}${(h.rounds || 1) > 1 ? ` · ${h.rounds} rounds` : ""}`;
  const comp = (label, x, y) => { const m = Math.max(1, x, y); return `<div class="ts-comp"><span>${label}</span><div>
    <div class="ts-crow"><div class="ts-cbar" style="width:${x / m * 82}%"></div><b>${fmt(x)}</b></div>
    <div class="ts-crow"><div class="ts-cbar ts-cbar-last" style="width:${y / m * 82}%"></div><em>${fmt(y)}</em></div></div></div>`; };
  return `<section class="pa-sec pa-ys" aria-labelledby="pa-ys-h">
    <div class="pa-ys-head"><div><h2 class="pa-h2" id="pa-ys-h">${esc(a.firstName)}'s ${all ? "career" : esc(pick)} by the numbers</h2>
      <p class="muted-s">Every tournament in ${esc(a.firstName)}'s Scores. Updates as results come in.${hasPrev && pick === Y ? ` Changes compare with ${prevY} up to the same date.` : ""}</p></div>
      <div class="ts-pill" role="group" aria-label="Year">${[...years.slice(0, 2), "all"].map((y) => `<button type="button" data-ys="${y}" class="${y === pick ? "on" : ""}" aria-pressed="${y === pick}">${y === "all" ? "All years" : y}</button>`).join("")}</div></div>
    <div class="ts-tiles">
      ${tile("Tournaments shot", c.t, p.t, true)}
      ${tile("Scoring arrows", c.arrows, p.arrows, false, c.t ? `about ${fmt(c.arrows / c.t)} per tournament` : "")}
      ${tile("Points scored", c.pts, p.pts)}
      ${c.hasMid || p.hasMid ? midTile(c, p) : tile("Top 5 finishes", c.top5, p.top5)}
    </div>
    <div class="ts-two">
      <div class="ts-card"><div class="ts-card-head"><h3 class="ts-h3">Best scores ${all ? "ever" : "this season"}</h3>${nPr ? `<span class="acc-state acc-state-ok">${nPr} new PR${nPr > 1 ? "s" : ""}</span>` : ""}</div>
        ${bests.length ? bests.map((b) => `<div class="pa-ys-best"><span><strong>${esc(kindLab(b.h))}</strong><br><span class="muted-s">${esc(b.h.name)}</span></span>
          <span class="pa-ys-score">${b.pr ? `<span class="acc-state acc-state-ok">New PR</span>` : ""}<b>${fmt(b.h.score)}</b></span></div>`).join("") : `<p class="muted-s">No scores yet.</p>`}</div>
      ${hasPrev ? `<div class="ts-card"><div class="ts-card-head"><h3 class="ts-h3">${esc(pick)} vs ${esc(prevY)}</h3><span class="ts-key"><i></i> ${esc(pick)} <i class="last"></i> ${esc(prevY)}</span></div>
        ${comp("Tournaments", c.t, p.t)}${comp("Points", c.pts, p.pts)}${comp("Top 5 finishes", c.top5, p.top5)}${comp("Podiums", c.pod, p.pod)}</div>` : ""}
    </div>
  </section>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-ys]"); if (!b) return;
  ysPick = b.dataset.ys; render();
  document.getElementById("pa-ys-h")?.scrollIntoView({ block: "nearest" });
});
/* ---------- Family-entered middle hits (5s on a 5-spot, 10s at Vegas). Saved to archerlog as type "middle". ---------- */
let midOpen = "";
function midRange(h) {
  const f = midFace(h), A = midArrows(h), x = +h.xs || 0, top = f.ring - 1;
  return { lo: Math.max(x, h.score - top * A, 0), hi: Math.min(A, Math.floor(h.score / f.ring)), A };
}
function midForm(h) {
  const f = midFace(h), r = midRange(h);
  return `<tr class="pa-rfam-row"><td colspan="7"><form class="pa-midform" data-key="${esc(h.midKey)}" data-date="${esc(h.date)}" data-program="${h.program}" data-old="${esc(h.midFam ? h.midFam.id : "")}">
    <strong class="pa-rfam-lab">How many ${f.label} at ${esc(h.name)}?</strong>
    <span class="muted-s pa-rfam-lab">Count every arrow that scored ${f.ring}${h.xs ? `, X's included (${h.xs} X's)` : ", X's included"}. With a ${h.score} over ${r.A} arrows it's between <strong>${r.lo}</strong> and <strong>${r.hi}</strong>.</span>
    <span class="pa-rfam-ins"><label><span class="muted-s">${f.label}</span><input type="number" name="n" min="${r.lo}" max="${r.hi}" inputmode="numeric" value="${h.midFam ? h.midFam.n : ""}" aria-label="Number of ${f.label}"></label></span>
    <span class="pa-rfam-acts"><button class="btn btn-red btn-sm" type="submit">Save</button>${h.midFam ? `<button type="button" class="link-btn danger" data-midclear="${esc(h.midFam.id)}">Use the estimate</button>` : ""}<button type="button" class="link-btn" data-midopen="${esc(h.midKey)}">Cancel</button></span>
    <span class="pa-rfam-err" role="alert"></span></form></td></tr>`;
}
root.addEventListener("click", async (e) => {
  const o = e.target.closest("[data-midopen]");
  if (o) { midOpen = midOpen === o.dataset.midopen ? "" : o.dataset.midopen; render(); return; }
  const c = e.target.closest("[data-midclear]");
  if (c) {
    try { await deleteDoc(doc(db, "archerlog", c.dataset.midclear)); logs = await loadLogs(); midOpen = ""; render(); }
    catch (ex) { const err = c.closest("form").querySelector(".pa-rfam-err"); err.textContent = saveError(ex); }
  }
});
root.addEventListener("submit", async (e) => {
  if (!e.target.classList.contains("pa-midform")) return;
  e.preventDefault();
  const f = e.target, a = kids[cur], err = f.querySelector(".pa-rfam-err");
  const h = historyFor(a).find((x) => x.midKey === f.dataset.key);
  if (!h) return;
  const r = midRange(h), n = f.elements.n.value === "" ? NaN : +f.elements.n.value;
  if (!Number.isInteger(n)) { err.textContent = "Enter a whole number."; return; }
  if (n < r.lo || n > r.hi) { err.textContent = `With a score of ${h.score} that has to be between ${r.lo} and ${r.hi}.`; return; }
  const btn = f.querySelector('button[type="submit"]'); btn.disabled = true;
  try {
    await addDoc(collection(db, "archerlog"), {
      rosterId: a.id, email: String(viewer.email).toLowerCase(), type: "middle", tid: f.dataset.key, program: f.dataset.program === "outdoor" ? "outdoor" : "indoor",
      date: /^\d{4}-\d{2}-\d{2}$/.test(f.dataset.date) ? f.dataset.date : todayYmd(), n, createdAt: serverTimestamp()
    });
    if (f.dataset.old) await deleteDoc(doc(db, "archerlog", f.dataset.old)).catch(() => {});
    logs = await loadLogs();
    midOpen = "";
    render();
  } catch (ex) { btn.disabled = false; err.textContent = saveError(ex); }
});
/* ---------- Renew or confirm a membership (Join page → "Sign in to renew" → myarchers.html?renew=1) ----------
   The family is already signed in, so their archers and contact details are filled in from the roster.
   It sends the same sign-up the Join page does (signups, kind "renew" or "existing"), so coaches see it on the Sign-ups tab. */
const RENEW_ORG = "https://orgmyrange.com/texas_archery/cgi-bin/reservation_login.cgi";
const RENEW_PRICES = { monthly: [30, 50, 65], yearly: [300, 500, 650] };
let renewOpen = new URLSearchParams(location.search).get("renew") === "1", renewDone = null, renewPacket = "";
getDoc(doc(db, "site", "packet")).then((p) => { if (p.exists() && p.data().url) renewPacket = p.data().url; }).catch(() => {});
const renewName = (plan, n) => { n = Math.min(Math.max(n, 1), 3); return plan === "yearly" ? `New Yearly Team SPIDERx (${n} Archer)` : `New Team SPIDERx (${n} Archer)`; };
const renewJoin = (names) => names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1] : names[0] || "";
async function renewKey(a) {
  const nk = String(`${a.firstName || ""}${a.lastName || ""}`).toLowerCase().normalize("NFD").replace(/[^a-z]/g, "");
  let c = String(a.email || "").toLowerCase().split(/[\s,;/]+/).find((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) || "";
  if (!c) { const d = String(a.phone || "").split(/[,;/]|\bor\b/i).map((p) => p.replace(/\D/g, "")).find((p) => p.length >= 10); c = d ? d.slice(-10) : ""; }
  if (!c || !nk) return "";
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`spiderx-v1|${c}|${nk}`));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function renewBox() {
  if (coachView || selfView) return "";
  if (renewDone) {
    const d = renewDone, names = renewJoin(d.names);
    return `<section class="pa-box pa-renew pa-renew-done" aria-live="polite"><div class="pa-renew-head"><h2 class="h3">✓ Sent to the coaches</h2><button type="button" class="link-btn" data-renewx>Close</button></div>
      ${d.kind === "renew" ? `<p>Thanks, ${esc(d.parentFirst)}. Last step: pay for ${esc(names)}'s membership in OrgMyRange. A coach confirms it once the payment shows up.</p>
        <ol class="pa-renew-steps"><li>Open OrgMyRange and sign in (or create an account with the same email).</li><li>Go to <strong>Memberships</strong>.</li><li>Pick <strong>${esc(d.membership)}</strong> (${esc(d.price)}) and finish checkout.</li></ol>
        <a class="btn btn-red" href="${RENEW_ORG}" target="_blank" rel="noopener">Open OrgMyRange →</a>`
      : `<p>Thanks, ${esc(d.parentFirst)}. A coach will confirm ${esc(names)}'s membership in OrgMyRange. If we can't find a payment, we'll reach out with how to start one.</p>`}
    </section>`;
  }
  if (!renewOpen) return "";
  const fam = kids;
  const p0 = fam[0] || {}, parent = String(p0.parent || "").trim(), sp = parent.split(/\s+/);
  const pFirst = isAdultRec(p0) ? p0.firstName : sp[0] || "", pLast = isAdultRec(p0) ? p0.lastName : sp.slice(1).join(" ");
  const email = String(p0.email || viewer.email || "").split(/[\s,;/]+/)[0];
  const phone = String(p0.phone || "").split(/[,;/]|\bor\b/i)[0].trim();
  const photoOk = !fam.some((k) => k.photoRelease === false);
  return `<form class="pa-box pa-renew" id="pa-renew" novalidate>
    <div class="pa-renew-head"><div><p class="eyebrow">Renew or confirm</p><h2 class="h3">Confirm your membership</h2></div><button type="button" class="link-btn" data-renewx>Not now</button></div>
    <p class="muted-s">We filled this in from the team list. Fix anything that's changed, then confirm. A coach takes it from there.</p>
    <fieldset class="pa-renew-fs"><legend>Archers on this membership</legend>
      ${fam.map((k, i) => `<label class="check"><input type="checkbox" name="kid" value="${esc(k.id)}" ${i < 3 ? "checked" : ""}> ${esc(k.firstName)} ${esc(k.lastName || "")}${isAdultRec(k) ? " <span class='muted-s'>(adult)</span>" : ""}</label>`).join("")}
      <small class="muted-s">Up to 3 archers on one family membership.</small></fieldset>
    <fieldset class="pa-renew-fs"><legend>Parent or guardian</legend>
      <div class="pa-renew-grid">
        <label class="field"><span>First name</span><input name="parentFirst" maxlength="60" value="${esc(pFirst)}" autocomplete="given-name"></label>
        <label class="field"><span>Last name</span><input name="parentLast" maxlength="60" value="${esc(pLast)}" autocomplete="family-name"></label>
        <label class="field"><span>Email</span><input name="email" type="email" maxlength="120" value="${esc(email)}" autocomplete="email"></label>
        <label class="field"><span>Mobile phone</span><input name="phone" type="tel" maxlength="30" value="${esc(phone)}" autocomplete="tel"></label>
      </div></fieldset>
    <fieldset class="pa-renew-fs"><legend>What would you like to do?</legend>
      <label class="join-plan"><input type="radio" name="kind" value="renew" checked><span><strong>Start or renew my membership</strong><span class="muted-s">Shows the payment steps for OrgMyRange next</span></span></label>
      <label class="join-plan"><input type="radio" name="kind" value="existing"><span><strong>I think I'm already paying</strong><span class="muted-s">A coach will check it in OrgMyRange</span></span></label>
      <div class="pa-renew-existing" hidden>
        <div class="pa-renew-grid">
          <label class="field"><span>How do you pay?</span><select name="plan"><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select></label>
          <label class="field"><span>Name on the OrgMyRange account (if different)</span><input name="accountName" maxlength="80"></label>
        </div></div></fieldset>
    <div class="pa-renew-checks">
      <label class="check"><input type="checkbox" name="waiver"> I've read and agree to the <a href="${esc(renewPacket || "join.html")}" target="_blank" rel="noopener">registration packet</a>.</label>
      <label class="check"><input type="checkbox" name="photoOk" ${photoOk ? "checked" : ""}> Team SPIDERx may use photos of my archer(s) on the website and social media.</label>
      <label class="check"><input type="checkbox" name="textOk" checked> It's OK to text me about practices and tournaments.</label>
    </div>
    <p class="join-error" id="pa-renew-err" role="alert" hidden></p>
    <button class="btn btn-red btn-lg" type="submit">Confirm and send to coaches</button>
  </form>`;
}
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-renewopen]")) { renewOpen = true; renewDone = null; render(); document.getElementById("pa-renew")?.scrollIntoView({ block: "start" }); return; }
  if (e.target.closest("[data-renewx]")) {
    renewOpen = false; renewDone = null;
    if (new URLSearchParams(location.search).get("renew")) history.replaceState(null, "", location.pathname);
    render();
  }
});
document.addEventListener("change", (e) => {
  if (e.target.name === "kind" && e.target.closest("#pa-renew")) e.target.closest("#pa-renew").querySelector(".pa-renew-existing").hidden = e.target.value !== "existing";
});
document.addEventListener("submit", async (e) => {
  if (e.target.id !== "pa-renew") return;
  e.preventDefault();
  const f = e.target, el = f.elements, errEl = document.getElementById("pa-renew-err");
  const fail = (m, x) => { errEl.textContent = m; errEl.hidden = false; if (x && x.focus) x.focus(); };
  errEl.hidden = true;
  const ids = [...f.querySelectorAll('input[name="kid"]:checked')].map((x) => x.value);
  const pick = kids.filter((k) => ids.includes(k.id));
  if (!pick.length) return fail("Please tick at least one archer.");
  if (pick.length > 3) return fail("A family membership covers up to 3 archers. Untick one, and send the others separately.");
  const parentFirst = el.parentFirst.value.trim(), parentLast = el.parentLast.value.trim(), email = el.email.value.trim(), phone = el.phone.value.trim();
  if (!parentFirst || !parentLast) return fail("Please enter the parent or guardian's name.", parentFirst ? el.parentLast : el.parentFirst);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Please enter a valid email address.", el.email);
  if (phone.replace(/\D/g, "").length < 10) return fail("Please enter a mobile phone number.", el.phone);
  if (!el.waiver.checked) return fail("Please read and agree to the registration packet to continue.", el.waiver);
  const kind = (f.querySelector('input[name="kind"]:checked') || {}).value === "existing" ? "existing" : "renew";
  const plan = kind === "existing" ? (el.plan.value === "yearly" ? "yearly" : "monthly") : "monthly";
  const btn = f.querySelector('button[type="submit"]'); btn.disabled = true; btn.textContent = "Sending…";
  try {
    const archers = await Promise.all(pick.map(async (k) => { const o = { first: k.firstName, last: k.lastName || "" }; const key = await renewKey(k); if (key) o.key = key; return o; }));
    const membership = renewName(plan, archers.length);
    const data = { kind, archers, parentFirst, parentLast, email, phone, plan, membership, waiver: true, photoOk: el.photoOk.checked, textOk: el.textOk.checked,
      status: kind === "existing" ? "verify" : "pending", source: "website", createdAt: serverTimestamp() };
    if (kind === "existing" && el.accountName.value.trim()) data.accountName = el.accountName.value.trim().slice(0, 80);
    await addDoc(collection(db, "signups"), data);
    const n = Math.min(archers.length, 3);
    renewDone = { kind, parentFirst, names: archers.map((a) => a.first), membership, price: `$${RENEW_PRICES[plan][n - 1]} a month, 12-month commitment` };
    renewOpen = false;
    if (new URLSearchParams(location.search).get("renew")) history.replaceState(null, "", location.pathname);
    render();
    window.scrollTo({ top: 0 });
  } catch (ex) {
    btn.disabled = false; btn.textContent = "Confirm and send to coaches";
    fail("Sorry, we couldn't send this. Please try again, or email IamTeamSPIDERx@gmail.com.");
  }
});
/* ---------- Card accomplishments: up to 3 lines under the name on the Our Team card ----------
   The family sends them (accreqs/{rosterId}); a coach approves before they show. Records show instead when the archer has any. */
let accReqs = {}, accEdit = "";
async function loadAccReqs() {
  accReqs = {};
  await Promise.all(kids.map((k) => getDoc(doc(db, "accreqs", k.id)).then((s) => { if (s.exists()) accReqs[k.id] = s.data(); }).catch(() => {})));
}
// In the edit form: each automatic title can be reworded or removed (a coach approves, like typed lines).
function accAutoRows(a, r) {
  const raw = rawTitles(a);
  if (!raw.length) return "";
  const pend = r && r.status === "new";
  const hide = new Set(pend && Array.isArray(r.hide) ? r.hide : a.tiHide || []), edit = (pend && r.edit) || a.tiEdit || {};
  const firstBest = raw.findIndex((t) => t.k === "best");
  return `${firstBest === 0 ? "" : `<p class="pa-lab pa-acc-sub">From results · automatic</p>`}
    <div class="acc-auto">${raw.map((t, i) => `${i === firstBest ? `<p class="pa-lab pa-acc-sub">Best scores · fill open spots</p>` : ""}<div class="acc-auto-row" data-tid="${esc(t.id)}" data-orig="${esc(t.t)}">
      <input name="ti${i}" maxlength="44" value="${esc(edit[t.id] || t.t)}" aria-label="Automatic line ${i + 1}"${hide.has(t.id) ? " disabled" : ""}>
      <label class="acc-auto-rm"><input type="checkbox" name="tih${i}"${hide.has(t.id) ? " checked" : ""}> Remove</label></div>`).join("")}</div>
    <p class="pa-lab pa-acc-sub">Your own lines</p>`;
}
document.addEventListener("change", (e) => {
  const c = e.target.closest(".acc-auto-rm input");
  if (c) { const inp = c.closest(".acc-auto-row").querySelector("input[name^=ti]"); inp.disabled = c.checked; }
});
function accBox(a) {
  if (isAdultRec(a)) return "";
  const live = Array.isArray(a.accomp) ? a.accomp.filter(Boolean) : [];
  const r = accReqs[a.id], hasRec = Array.isArray(a.records) && a.records.length;
  const state = r && r.status === "new" ? `<span class="acc-state acc-state-wait">⏳ Waiting for a coach to check</span>`
    : r && r.status === "declined" ? `<span class="acc-state acc-state-no">A coach didn't approve the last change</span>` : "";
  if (accEdit === a.id && !coachView) {
    const v = live;
    return `<form class="pa-box pa-side-box" id="pa-acc" data-rid="${esc(a.id)}" novalidate><h2 class="pa-lab">Card accomplishments</h2>
      <p class="muted-s">Up to 3 short lines under ${esc(a.firstName)}'s name on the player card. Titles from results come first, then your lines, then best scores fill any spots left. Changes show on the card right away.</p>
      ${accAutoRows(a, null)}
      <div class="acc-lines">${[0, 1, 2].map((i) => `<input name="acc${i}" maxlength="40" value="${esc(v[i] || "")}" placeholder="${["e.g. 2026 TFAA State Champion", "e.g. Vegas Shoot · 4th place", "e.g. 3 perfect 300s this season"][i]}" aria-label="Accomplishment ${i + 1}">`).join("")}</div>
      <p class="muted-s">40 characters each.${hasRec ? ` ${esc(a.firstName)}'s records show on the card instead while ${esc(a.firstName)} holds them.` : ""}</p>
      <div class="pa-bday-acts"><button class="btn btn-red btn-sm" type="submit">Save</button><button type="button" class="link-btn" data-accx>Cancel</button></div>
      <p class="join-error" id="pa-acc-err" role="alert" hidden></p></form>`;
  }
  // What the card shows: titles from results (and records) come first; typed lines fill what's left of the 3 spots.
  const tiAll = kidTitles(a), hiddenN = rawTitles(a).length - tiAll.length;
  const ti = tiAll.filter((t) => t.k !== "best"), bs = tiAll.filter((t) => t.k === "best");
  const recN = hasRec ? a.records.length : 0;
  const spots = tiAll.length ? Math.max(0, 3 - recN - ti.length) : (hasRec ? 0 : 3);
  const auto = ti.length ? `<p class="pa-lab pa-acc-sub">From results · automatic</p>
    <ul class="pa-acc-list pa-acc-auto">${ti.slice(0, Math.max(0, 3 - recN)).map((t) => `<li>${esc(t.t)}</li>`).join("")}</ul>` : "";
  const bShown = bs.slice(0, Math.max(0, spots - Math.min(live.length, spots)));
  const bestHtml = bShown.length ? `<p class="pa-lab pa-acc-sub">Best scores · fill open spots</p>
    <ul class="pa-acc-list pa-acc-auto">${bShown.map((t) => `<li>🎯 ${esc(t.t)}</li>`).join("")}</ul>` : "";
  const typed = live.length ? `${ti.length ? `<p class="pa-lab pa-acc-sub">Typed by you</p>` : ""}<ul class="pa-acc-list">${live.map((t, i) => `<li class="${i < spots ? "" : "pa-acc-off"}">${esc(t)}${i < spots ? "" : ` <span class="muted-s">(not shown)</span>`}</li>`).join("")}</ul>` : "";
  const note = recN && !ti.length ? `${esc(a.firstName)}'s records fill the card while ${esc(a.firstName)} holds them.`
    : spots === 0 ? `The card is full with ${recN ? "records and " : ""}titles, so typed lines don't show right now.`
    : bShown.length ? `Best scores fill the open spot${bShown.length === 1 ? "" : "s"} until you add your own line.` : ti.length ? `${spots} spot${spots === 1 ? "" : "s"} left for your own lines.` : `Add up to 3 things ${esc(a.firstName)} is proud of. They show under the name on the player card.`;
  return `<div class="pa-box pa-side-box pa-accbox"><h2 class="pa-lab">Card accomplishments</h2>
    ${auto}${typed}${bestHtml}
    <p class="muted-s">${coachView && !live.length && !ti.length ? "None yet." : note}${ti.length || hiddenN ? " National, HLSR and state titles are added from results; you can reword or remove them." : ""}${hiddenN ? ` ${hiddenN} removed.` : ""}</p>
    ${state}
    ${coachView ? "" : `<div><button type="button" class="link-btn" data-accedit="${esc(a.id)}">${live.length || rawTitles(a).length || (r && r.status === "new") ? "Edit accomplishments" : "+ Add accomplishments"}</button></div>`}</div>`;
}
document.addEventListener("click", (e) => {
  const ed = e.target.closest("[data-accedit]");
  if (ed) { accEdit = ed.dataset.accedit; render(); return; }
  if (e.target.closest("[data-accx]")) { accEdit = ""; render(); }
});
document.addEventListener("submit", async (e) => {
  if (e.target.id !== "pa-acc") return;
  e.preventDefault();
  const f = e.target, rid = f.dataset.rid;
  const lines = [0, 1, 2].map((i) => f.elements["acc" + i].value.trim().slice(0, 40)).filter(Boolean);
  const btn = f.querySelector('button[type="submit"]'); btn.disabled = true; btn.textContent = "Saving…";
  // Saved straight to the archer (no coach approval). Coaches can still fix them from the Coaches page.
  const data = { accomp: lines, accompBy: String(viewer.email || "").toLowerCase(), accompAt: serverTimestamp() };
  // Automatic titles: which to remove and which were reworded (only the ones that changed).
  const rows = [...f.querySelectorAll(".acc-auto-row")];
  if (rows.length) {
    const hide = [], edit = {};
    for (const row of rows) {
      const id = row.dataset.tid, inp = row.querySelector("input[name^=ti]"), rm = row.querySelector(".acc-auto-rm input");
      if (rm.checked) { hide.push(id); continue; }
      const v = inp.value.trim().slice(0, 44);
      if (v && v !== row.dataset.orig) edit[id] = v;
    }
    data.tiHide = hide; data.tiEdit = edit;
  }
  try {
    const fv = { accomp: data.accomp }; if ("tiHide" in data) { fv.tiHide = data.tiHide; fv.tiEdit = data.tiEdit; }
    await famSave(rid, "accomp", fv, () => updateDoc(doc(db, "roster", rid), data));
    const k = kids.find((x) => x.id === rid);
    if (k) { k.accomp = lines; if (data.tiHide) { k.tiHide = data.tiHide; k.tiEdit = data.tiEdit; } }
    // An older request still waiting for a coach is replaced by this save.
    if (accReqs[rid]) { deleteDoc(doc(db, "accreqs", rid)).catch(() => {}); delete accReqs[rid]; }
    accEdit = "";
    render();
  } catch (ex) {
    btn.disabled = false; btn.textContent = "Save";
    const el = document.getElementById("pa-acc-err"); el.hidden = false; el.textContent = saveError(ex);
  }
});

// Alert at the top of every tab when a Team SPIDERx membership ends within 30 days (or has ended).
function expiryAlert() {
  if (selfView) return "";
  const fam = kids.filter((k) => !k.parentArcher && !(k.memberStatus === "waived" || k.feeWaived) && isMember(k));
  const due = fam.map((a) => ({ a, d: expiryOf(a) })).filter((x) => x.d).map((x) => ({ ...x, days: Math.round((x.d - today0()) / 864e5) }))
    .filter((x) => x.days <= 30).sort((x, y) => x.days - y.days);
  if (!due.length) return "";
  const first = due[0], names = [...new Set(due.map((x) => x.a.firstName))];
  const who = names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1] : names[0];
  const ended = first.days < 0;
  const when = ended ? `ended on ${fmtDate(first.d)}` : first.days === 0 ? "ends today" : `ends in ${first.days} day${first.days === 1 ? "" : "s"} (${fmtDate(first.d)})`;
  return `<div class="pa-expalert ${ended ? "is-ended" : ""}" role="alert">
    <div><strong>${ended ? "⚠ Team SPIDERx membership ended" : "Team SPIDERx membership ends soon"}</strong>
      <span>${esc(who)}'s membership ${esc(when)}. Renew in OrgMyRange to stay on the team${ended ? "" : " without a gap"}.</span></div>
    <div class="pa-expalert-acts"><a class="btn btn-red btn-sm" href="${ORGMYRANGE}" target="_blank" rel="noopener">Renew in OrgMyRange ↗</a>
      <button type="button" class="btn btn-outline btn-sm" data-patab="family">Membership details</button></div>
  </div>`;
}

// "Heads up!" when a membership number (USA Archery, NFAA, S3DA…) expires within 30 days or has expired.
// The expiry is typed by the family, so read the usual forms: 8/26/27, 08/26/2027, 2027-08-26, 8/2027.
function parseExp(v) {
  const t = String(v || "").trim();
  let m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t))) return new Date(+m[1], +m[2] - 1, +m[3]);
  if ((m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2}|\d{4})$/.exec(t))) return new Date(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1] - 1, +m[2]);
  if ((m = /^(\d{1,2})[\/.-](\d{2}|\d{4})$/.exec(t))) return new Date(m[2].length === 2 ? 2000 + +m[2] : +m[2], +m[1], 0); // month/year: end of that month
  return null;
}
// Where families renew an organization membership or register for its events.
const ORG_SITES = [["USA Archery", "https://usarchery.sport80.com/", "Membership · USA Archery events"], ["NFAA", "https://nfaausa.sport80.com/home", "Membership · NFAA events"], ["S3DA", "https://s3da.sport80.com/home", "Membership · S3DA events"]];
const orgSite = (org) => { const o = String(org || "").toLowerCase(); return (ORG_SITES.find(([n]) => o.includes(n.toLowerCase().split(" ")[0])) || [])[1] || ""; };
let memSnooze = (() => { try { return JSON.parse(localStorage.getItem("spx-memsnooze") || "{}"); } catch { return {}; } })();
// Gear Swap things waiting on this family: offers to answer, counters, accepted offers to pay, drop-offs, pickups.
function gearAlert() {
  if (coachView || !gearData) return "";
  const { list, sales, offIn, offOut, buys, pend } = gearData;
  const hrs = (ms) => Math.max(1, Math.round((ms - Date.now()) / 36e5));
  const title = (id) => (list.find((g) => g.id === id) || {}).title || "your item";
  const rows = [
    ...(pend ? [`<li>📋 <b>${pend} Gear Swap listing${pend > 1 ? "s" : ""} waiting for approval</b> <a href="gear-manage.html">Open Gear Swap manager →</a></li>`] : []),
    ...offIn.filter((o) => o.status === "open").map((o) => `<li>💬 <b>New offer: ${gearMoney(o.amount)}</b> on your ${esc(o.title || title(o.gearId))} (${gearMoney(o.listPrice)}) · ${hrs(o.expiresAt)} h to answer</li>`),
    ...offOut.filter((o) => o.status === "countered").map((o) => `<li>↩️ <b>The seller countered ${gearMoney(o.counter)}</b> on ${esc(o.title)} (you offered ${gearMoney(o.amount)})</li>`),
    ...offOut.filter((o) => o.status === "accepted").map((o) => `<li>✅ <b>Your offer was accepted: ${gearMoney(o.final)}</b> for ${esc(o.title)} · pay within ${hrs(o.payBy)} h <a href="gear.html?item=${esc(o.gearId)}">Pay now →</a></li>`),
    ...(gearData.qs || []).map((q) => `<li>❓ <b>New question</b> on your ${esc(q.title)}: “${esc(String(q.q).slice(0, 80))}”</li>`),
    ...list.filter((g) => sales[g.id] && sales[g.id].status === "paid" && !["shop", "shipped"].includes(g.where)).map((g) => `<li>🏷️ <b>${esc(g.title)} sold!</b> Please drop it off at ${esc(g.shop || (g.pickup || [])[0] || "the shop")}.</li>`),
    ...list.filter((g) => sales[g.id] && sales[g.id].status === "paidout" && (((sales[g.id].payoutAt || {}).seconds || 0) * 1000 > Date.now() - 14 * 864e5)).map((g) => `<li>🎁 <b>${gearMoney(sales[g.id].price || 0)} shop credit ready</b> at ${esc(sales[g.id].shop || g.shop || "the shop")} for your ${esc(g.title)}. Ask at the counter.</li>`),
    ...buys.filter((o) => o.status === "paid").map((o) => o.delivery === "ship" ? `<li>📦 <b>${esc(o.title)}</b> ${o.tracking ? `shipped (tracking ${esc(o.tracking)}). When it arrives, tap "I've got it".` : "the shop will ship it soon."}</li>` : `<li>📍 <b>Pick up ${esc(o.title)}</b> at ${esc(o.pickup)} (show your receipt), then tap "I've got it".</li>`),
  ];
  if (!rows.length) return "";
  // Dismissed: stays hidden until something new or different comes in (a new offer, a sale, a pickup...).
  const sig = gearSig(rows.join("|"));
  try { if (localStorage.getItem("pa-gear-x") === sig) return ""; } catch {}
  return `<div class="pa-expalert pa-gearalert" role="alert" data-gearsig="${sig}">
    <button type="button" class="pa-alert-x" data-gearx aria-label="Dismiss Gear Swap alert" title="Dismiss (it comes back if something new happens)">✕</button>
    <div><strong>🏷️ Gear Swap: ${rows.length === 1 ? "something needs you" : `${rows.length} things need you`}</strong><ul class="pa-memalert-l">${rows.join("")}</ul></div>
    <div class="pa-expalert-acts"><button type="button" class="btn btn-red btn-sm" data-gearjump>Open my Gear</button></div></div>`;
}
function gearSig(t) { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return h.toString(36); }
document.addEventListener("click", (e) => {
  const x = e.target.closest("[data-gearx]");
  if (x) { const box = x.closest(".pa-gearalert"); try { localStorage.setItem("pa-gear-x", box.dataset.gearsig); } catch {} box.remove(); return; }
  if (!e.target.closest("[data-gearjump]")) return;
  setTab("gear"); render(); window.scrollTo({ top: 0 });
});
function memNumAlert() {
  if (coachView) return "";
  const due = [];
  kids.forEach((k, i) => (Array.isArray(k.memNums) ? k.memNums : []).forEach((m) => {
    const d = m && m.num && parseExp(m.exp);
    if (!d || isNaN(d)) return;
    // "Got it" before it expires hides it until it has expired; then it shows again.
    const days = Math.round((d - today0()) / 864e5), key = `${k.id}|${m.org}|${m.exp}|${days < 0 ? "x" : "s"}`;
    if (days <= 30 && !memSnooze[key]) due.push({ k, i, m, d, days, key });
  }));
  if (!due.length) return "";
  due.sort((x, y) => x.days - y.days);
  const line = (x) => `<li><b>${esc(x.k.firstName)}'s ${esc(x.m.org || "membership")}</b> ${x.days < 0 ? `expired on ${esc(fmtDate(x.d))}` : x.days === 0 ? "expires today" : `expires in ${x.days} day${x.days === 1 ? "" : "s"} (${esc(fmtDate(x.d))})`}</li>`;
  const ended = due[0].days < 0;
  return `<div class="pa-expalert pa-memalert ${ended ? "is-ended" : ""}" role="alert">
    <div><strong>⏰ Heads up! ${due.length === 1 ? `${esc(due[0].m.org || "Membership")} renewal is coming up` : "Membership renewals are coming up"}</strong>
      <ul class="pa-memalert-l">${due.map(line).join("")}</ul>
      <span>Renew with the organization, then update the new expiration date on your archer's page so you're ready for registration.</span></div>
    <div class="pa-expalert-acts">${orgSite(due[0].m.org) ? `<a class="btn btn-red btn-sm" href="${orgSite(due[0].m.org)}" target="_blank" rel="noopener">Renew ${esc(due[0].m.org)} ↗</a>` : ""}<button type="button" class="btn ${orgSite(due[0].m.org) ? "btn-outline" : "btn-red"} btn-sm" data-memfix="${due[0].i}">Update the date</button>
      <button type="button" class="btn btn-outline btn-sm" data-memsnooze="${esc(due.map((x) => x.key).join("~~"))}">Got it</button></div>
  </div>`;
}
document.addEventListener("click", (e) => {
  const f = e.target.closest("[data-memfix]"), z = e.target.closest("[data-memsnooze]");
  if (f) {
    famEdit = +f.dataset.memfix; cur = famEdit; setTab("family"); render();
    setTimeout(() => { const box = document.querySelector(".pa-memnums"); if (box) { box.scrollIntoView({ behavior: "smooth", block: "center" }); box.querySelector(".pa-mn-exp")?.focus({ preventScroll: true }); } }, 50);
  }
  if (z) {
    z.dataset.memsnooze.split("~~").forEach((k) => { memSnooze[k] = Date.now(); });
    try { localStorage.setItem("spx-memsnooze", JSON.stringify(memSnooze)); } catch { /* */ }
    render();
  }
});
const nameList = (l) => l.length > 1 ? l.slice(0, -1).join(", ") + " and " + l[l.length - 1] : (l[0] || "");
function membershipBlock() {
  if (selfView) return "";
  const fam = kids.filter((k) => !k.parentArcher);
  if (!fam.length) return "";
  const members = fam.filter(isMember);
  const exp = fam.map(expiryOf).filter(Boolean).sort((x, y) => x - y)[0] || null;
  const days = exp ? Math.round((exp - today0()) / 864e5) : null;
  const waived = fam.length && fam.every((a) => a.memberStatus === "waived" || a.feeWaived);
  const sum = (f) => fam.reduce((n, a) => n + (+a[f] || 0), 0);
  const team = sum("teamFee"), range = sum("rangeFee");
  const plan = (fam.find((a) => a.plan) || {}).plan;
  const per = (p) => p === "yearly" ? " a year" : p === "monthly" ? " a month" : "";
  const n = Math.min(fam.length, 3);
  const pkg = plan === "yearly" ? `New Yearly Team SPIDERx (${n} Archer)` : `New Team SPIDERx (${n} Archer)`;
  const planLabel = [plan === "yearly" ? "Yearly" : plan === "monthly" ? "Monthly" : "", fam.length > 1 ? `${n}-archer family plan` : "1 archer"].filter(Boolean).join(" · ");
  const earliest = (f) => fam.map((a) => parseYmd(a[f])).filter(Boolean).sort((x, y) => x - y)[0] || null;
  const dayText = (d) => { const k = Math.round((d - today0()) / 864e5); return k < 0 ? `${-k} day${k === -1 ? "" : "s"} ago` : k === 0 ? "Today" : `In ${k} day${k === 1 ? "" : "s"}`; };
  const paidC = plan === "monthly" ? earliest("paidThrough") : null, rPaidC = earliest("rangePaidThrough");
  const paid = rollPaid(paidC, exp), rPaid = rollPaid(rPaidC);
  const autoTxt = (d, c) => d && c && d > c ? "Monthly auto-pay" : "";
  const hasRange = fam.some((a) => a.rangePlan || a.rangeFee != null || a.rangePaidThrough);
  let status, scls = "";
  if (!members.length) { status = "Not confirmed yet"; scls = "pa-warn"; }
  else if (days != null && days < 0) { status = "⚠ Expired"; scls = "pa-bad"; }
  else if (waived) { status = "✓ Fee waived"; scls = "pa-ok"; }
  else { status = members.length < fam.length ? `✓ Paid for ${nameList(members.map((a) => a.firstName))}` : "✓ Paid"; scls = "pa-ok"; }
  const needsPay = !members.length || (days != null && days <= 30);
  const cell = (lab, big, small = "", cls = "") => `<div><span class="pa-lab">${lab}</span><strong class="${cls}">${big}</strong><span class="muted-s">${small}</span></div>`;
  const pastDue = (d) => d && d < today0();
  const teamRow = waived ? `<div class="pa-mrow"><h3 class="pa-mrow-h">Team SPIDERx</h3><div class="pa-mgrid pa-mgrid-3">${cell("Fee", "Waived")}</div></div>`
    : `<div class="pa-mrow"><h3 class="pa-mrow-h">Team SPIDERx</h3><div class="pa-mgrid pa-mgrid-3">
      ${cell("Amount", team ? esc(money(team) + per(plan)) : "—", esc(planLabel))}
      ${paid ? cell("Paid through", esc(fmtDate(paid)), esc(autoTxt(paid, paidC) || dayText(paid))) : ""}
      ${cell(days != null && days < 0 ? "Ended" : "Membership ends", exp ? esc(fmtDate(exp)) : "—", days == null ? "" : esc(dayText(exp)), days != null && days <= 30 ? (days < 0 ? "pa-bad" : "pa-warn") : "")}
    </div></div>`;
  const rangeRow = hasRange ? `<div class="pa-mrow"><h3 class="pa-mrow-h">Range membership</h3><div class="pa-mgrid pa-mgrid-3">
      ${cell("Amount", range ? esc(money(range)) + " a month" : "—", fam.length > 1 && range >= 65 ? "Family" : "")}
      ${cell("Paid through", rPaid ? esc(fmtDate(rPaid)) : "—", rPaid ? esc(autoTxt(rPaid, rPaidC) || dayText(rPaid)) : "")}
    </div></div>` : "";
  return `<section class="pa-box pa-member" id="pa-member" aria-labelledby="pa-mem-h">
    <div class="pa-member-head"><div><p class="eyebrow">Family</p><h2 class="pa-h2" id="pa-mem-h">Membership</h2>
      <p class="pa-mstatus"><strong class="${scls}">${esc(status)}</strong> <span class="muted-s">· ${esc(nameList(fam.map((a) => a.firstName)))}</span></p></div>
      ${waived ? "" : `<a class="btn ${needsPay ? "btn-red" : "btn-outline"}" href="${ORGMYRANGE}" target="_blank" rel="noopener">${members.length ? "Renew" : "Pay"} in OrgMyRange ↗</a>`}</div>
    ${teamRow}${rangeRow}
    ${needsPay && !waived ? `<details class="pa-how" ${days != null && days <= 30 ? "open" : ""}><summary>How to ${members.length ? "renew" : "pay"} in OrgMyRange</summary><ol>
      <li>Open <a href="${ORGMYRANGE}" target="_blank" rel="noopener">OrgMyRange</a>.</li>
      <li>Never logged in? Choose "Forgot my username and password" to set up your account.</li>
      <li>Go to "Gift Cards / Range Time / Memberships / Range Passes".</li>
      <li>Click "Buy a Range Pass or Membership" and choose <strong>"${esc(pkg)}"</strong>${members.length ? " (that's the name OrgMyRange uses for renewals too)" : ""}.</li></ol>
      <p class="muted-s">Once it's paid, a coach marks it here. Questions? Email iamteamspiderx@gmail.com.</p></details>` : ""}
    <div class="pa-links"><a href="docs/Team-SPIDERx-Registration-2026-2027.pdf" data-packet target="_blank" rel="noopener">Registration packet (PDF)</a><button type="button" class="link-btn" data-prices aria-expanded="${pricesOpen}">Membership prices</button><button type="button" class="link-btn" data-msgopen aria-expanded="${msgOpen}">Message the coaches</button></div>
    ${pricesOpen ? pricesPanel() : ""}${msgOpen || msgSent ? msgPanel(fam) : ""}
    <div class="pa-orglinks"><h3 class="pa-mrow-h">Organization memberships</h3>
      <p class="muted-s">Renew a membership or register for an event. Then add or update the number under Your archers → Edit.</p>
      <div class="pa-orglinks-r">${ORG_SITES.map(([n, u, sub]) => `<a class="pa-orglink" href="${u}" target="_blank" rel="noopener"><b>${esc(n)} ↗</b><small>${esc(sub)}</small></a>`).join("")}</div></div>
  </section>`;
}

// Archers who shoot more than one bow: a Barebow | Compound | All switch on Scores and Goals.
let bowPick = (() => { try { return JSON.parse(localStorage.getItem("spx-bow") || "{}"); } catch { return {}; } })();
function bowState(a, all) {
  const n = {};
  for (const h of all) if (h.bow) n[h.bow] = (n[h.bow] || 0) + 1;
  const bows = Object.keys(n).sort((x, y) => n[y] - n[x]);
  if (bows.length < 2) return { multi: false, sel: "all", bows, n, list: all };
  let sel = bowPick[a.id];
  if (sel !== "all" && !bows.includes(sel)) sel = bows.includes(bowOf(a.division)) ? bowOf(a.division) : bows[0];
  return { multi: true, sel, bows, n, list: sel === "all" ? all : all.filter((h) => h.bow === sel) };
}
const bowSwitch = (bs) => bs.multi ? `<div class="pa-bowsw"><div class="pa-seg pa-seg-bow" role="group" aria-label="Which bow">${bs.bows.map((b) => `<button type="button" aria-pressed="${bs.sel === b}" data-bowsel="${esc(b)}">${BOW_ICON[b] || ""} ${esc(bowLabel(b))}<small>${bs.n[b]}</small></button>`).join("")}<button type="button" aria-pressed="${bs.sel === "all"}" data-bowsel="all">All bows</button></div>
  <span class="muted-s">${bs.sel === "all" ? "Every bow counted together." : `Only ${esc(bs.sel.toLowerCase())} scores are counted below.`}</span></div>` : "";
const bowChip = (h) => h.bow ? `<span class="pa-bowchip pa-bow-${esc(h.bow.toLowerCase())}">${esc(h.bow)}</span>` : "";
/* ---------- Gear Swap: your listings, buys and the sell form (gear.js does the form) ---------- */
let gearData = null, gearLoading = false, gearSell = null, gearSellEl = null, gearMsg = "";
const GEAR_ICON = { bow: "🏹", arrows: "➶", sight: "🔭", release: "✋", case: "🧳", clothing: "👕", accessories: "🧰", other: "🎯" };
const gearMoney = (n) => "$" + (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
(() => { const q = new URLSearchParams(location.search); if (q.get("sell") === "1") gearSell = { id: null }; else if (q.get("gearedit")) gearSell = { id: q.get("gearedit") }; })();
async function loadGear() {
  if (gearLoading || !viewer || coachView) return;
  gearLoading = true;
  try {
    const uid = viewer.uid;
    const [ls, buys, sales, offIn, offOut, qs] = await Promise.all([
      getDocs(query(collection(db, "gear"), where("sellerUid", "==", uid))),
      getDocs(query(collection(db, "gearorders"), where("buyerUid", "==", uid))),
      getDocs(query(collection(db, "gearorders"), where("sellerUid", "==", uid))),
      getDocs(query(collection(db, "gearoffers"), where("sellerUid", "==", uid))).catch(() => ({ docs: [] })),
      getDocs(query(collection(db, "gearoffers"), where("buyerUid", "==", uid))).catch(() => ({ docs: [] })),
      getDocs(query(collection(db, "gearqs"), where("sellerUid", "==", uid))).catch(() => ({ docs: [] })),
    ]);
    const ts = (x) => (x && x.seconds) || 0;
    const pend = amCoach ? (await getDocs(query(collection(db, "gear"), where("status", "==", "pending"))).catch(() => ({ size: 0 }))).size : 0;
    gearData = {
      pend, shipto: {},
      list: ls.docs.map((d) => ({ id: d.id, ...d.data() })).filter((g) => g.status !== "removed").sort((a, b) => ts(b.createdAt) - ts(a.createdAt)),
      buys: buys.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => ts(b.paidAt) - ts(a.paidAt)),
      sales: Object.fromEntries(sales.docs.map((d) => [d.id, d.data()])),
      offIn: offIn.docs.map((d) => ({ id: d.id, ...d.data() })),
      qs: qs.docs.map((d) => ({ id: d.id, ...d.data() })).filter((q) => q.status === "open"),
      offOut: offOut.docs.map((d) => ({ id: d.id, ...d.data() })).filter((o) => ["open", "countered", "accepted"].includes(o.status) || (["declined", "expired", "closed"].includes(o.status) && ((o.answeredAt && o.answeredAt.seconds) || (o.createdAt && o.createdAt.seconds) || 0) * 1000 > Date.now() - 3 * 864e5)),
    };
  } catch (e) { console.warn("gear", e); gearData = { list: [], buys: [], sales: {} }; }
  for (const [id, o] of Object.entries(gearData.sales)) if (o.delivery === "ship" && o.status === "paid") {
    const d = await getDoc(doc(db, "gearshipto", id)).catch(() => null); if (d && d.exists()) gearData.shipto[id] = d.data();
  }
  gearLoading = false;
  const n = gearData.qs.length + gearData.buys.filter((o) => o.status === "paid").length + gearData.offIn.filter((o) => o.status === "open").length + gearData.offOut.filter((o) => ["countered", "accepted"].includes(o.status)).length, el = document.getElementById("pa-gear-n");
  if (el) { el.textContent = n; el.hidden = !n; }
  const dot = document.getElementById("pa-bb-gdot"); if (dot) dot.hidden = !n;
  gearN = n; const tdot = document.getElementById("pa-tab-gdot"); if (tdot) tdot.hidden = !n;
  render();
  if (location.hash === "#gear" && !window.__gearScrolled) { window.__gearScrolled = true; setTimeout(() => document.getElementById("pa-gear")?.scrollIntoView({ block: "start" }), 80); }
}
function gearBlock() {
  if (!gearData) { loadGear(); return `<section class="pa-box pa-gear" id="pa-gear"><h2 class="pa-h2">🏷️ Gear</h2><p class="muted-s">Loading…</p></section>`; }
  if (gearSell) return `<section class="pa-box pa-gear" id="pa-gear"><div id="pa-gearsell-slot"></div></section>`;
  const { list, buys, sales, offIn, offOut } = gearData;
  const hrs = (ms) => Math.max(1, Math.round((ms - Date.now()) / 36e5));
  const done = (g) => { const o = sales[g.id]; return o && o.status === "paidout"; };
  const openList = list.filter((g) => !done(g)), openBuys = buys.filter((o) => o.status !== "paidout");
  const hist = list.filter(done).length + buys.filter((o) => o.status === "paidout").length;
  const msg = gearMsg ? `<p class="pa-gear-msg">${esc(gearMsg)}</p>` : "";
  if (!list.length && !buys.length && !offOut.length) return `<section class="pa-box pa-gear pa-gear-empty" id="pa-gear">${msg}<p>🏷️ <b>Outgrown gear?</b> Sell it to other SPIDERx families on Gear Swap. Drop it at Texas Archery or Griffin Archery and get your full price in shop credit when it sells.</p>
    <div class="pa-gear-btns"><button type="button" class="btn btn-red btn-sm" data-gearsell>＋ Sell something</button><a class="btn btn-outline btn-sm" href="gear.html">Browse Gear Swap →</a></div></section>`;
  const thumb = (src, cat) => src ? `<img class="pa-gear-th" src="${esc(src)}" alt="">` : `<span class="pa-gear-th">${GEAR_ICON[cat] || "🏷️"}</span>`;
  const pill = (t, k) => `<span class="gs-pill gs-p-${k}">${esc(t)}</span>`;
  const forSale = list.filter((g) => g.status === "live").length, soldWait = list.filter((g) => sales[g.id] && sales[g.id].status !== "paidout").length, toPick = buys.filter((o) => o.status === "paid").length;
  const newOffers = offIn.filter((o) => o.status === "open").length, offerAct = offOut.filter((o) => ["countered", "accepted"].includes(o.status)).length;
  const stats = [forSale && `${forSale} for sale`, soldWait && `${soldWait} sold`, toPick && `<b>${toPick} to pick up</b>`, newOffers && `<b>${newOffers} new offer${newOffers > 1 ? "s" : ""}</b>`, offerAct && `<b>${offerAct} offer${offerAct > 1 ? "s" : ""} need you</b>`].filter(Boolean);
  const offersFor = (g) => offIn.filter((o) => o.gearId === g.id && ["open", "countered", "accepted"].includes(o.status)).sort((a, b) => b.amount - a.amount).map((o) => `<div class="pa-offer${o.status === "open" ? " hot" : ""}">
      <div class="pa-offer-top"><b>${gearMoney(o.amount)} from a SPIDERx family</b><span class="muted-s">${o.status === "open" ? `${hrs(o.expiresAt)} h to answer` : ""}</span></div>
      ${o.note ? `<span class="muted-s">“${esc(o.note)}”</span>` : ""}
      ${o.status === "open" ? `<span class="muted-s">You'd get ${gearMoney(o.amount)}.</span><div class="pa-offer-btns"><button type="button" class="btn btn-red btn-sm" data-gearof="accept" data-of="${esc(o.id)}" data-amt="${o.amount}">Accept</button><button type="button" class="btn btn-outline btn-sm" data-gearof="counter" data-of="${esc(o.id)}" data-amt="${o.amount}" data-list="${o.listPrice}">Counter…</button><button type="button" class="link-btn" data-gearof="decline" data-of="${esc(o.id)}">Decline</button></div>`
        : o.status === "countered" ? `<span class="muted-s">You countered ${gearMoney(o.counter)} · waiting for the buyer (${hrs(o.expiresAt)} h).</span>`
        : `<span class="muted-s">Accepted at ${gearMoney(o.final)} · held while the buyer pays (${hrs(o.payBy)} h left).</span>`}</div>`).join("");
  const shipBox = (g, o) => { const a = (gearData.shipto || {})[g.id] || {};
    return `<div class="pa-offer hot"><b>📦 Ship to</b><span>${esc(a.name || "")}<br>${esc(a.line1 || "")}${a.line2 ? `, ${esc(a.line2)}` : ""}<br>${esc(a.city || "")}, ${esc(a.state || "")} ${esc(a.postal || "")}</span>
      ${o.tracking ? `<span class="muted-s">✓ Shipped · tracking ${esc(o.tracking)}. It completes when the buyer gets it (or 10 days after shipping).</span>`
      : `<div class="pa-offer-btns"><input class="pa-gear-in" data-trk="${esc(g.id)}" maxlength="80" placeholder="Tracking number (UPS, USPS, FedEx)"><button type="button" class="btn btn-red btn-sm" data-gearship="${esc(g.id)}">Mark shipped</button></div><span class="muted-s">Ship within 5 days. You're paid ${gearMoney((o.price || 0) + (o.shipCost || 0))} (item + shipping) after it arrives.</span>`}</div>`; };
  const qsFor = (g) => (gearData.qs || []).filter((q) => q.gearId === g.id).map((q) => `<div class="pa-offer hot"><b>❓ “${esc(q.q)}”</b>
      <textarea class="pa-gear-in" data-qa="${esc(q.id)}" rows="2" maxlength="800" placeholder="Your answer"></textarea>
      <div class="pa-offer-btns"><button type="button" class="btn btn-red btn-sm" data-gearans="${esc(q.id)}" data-pub="1">Answer</button><button type="button" class="btn btn-outline btn-sm" data-gearans="${esc(q.id)}" data-pub="0">Answer privately</button><button type="button" class="link-btn" data-gearqdel="${esc(q.id)}">Delete</button></div>
      <span class="muted-s">“Answer” also shows it on the listing for other buyers. “Answer privately” only sends it to the person who asked.</span></div>`).join("");
  const outRow = (o) => `<div class="pa-gear-row">${thumb(o.photo, "")}<div class="pa-gear-t"><b>${esc(o.title)}</b><span class="muted-s">Listed ${gearMoney(o.listPrice)} · you offered ${gearMoney(o.amount)}</span>
      ${o.status === "open" ? `${pill(`Waiting for the seller · ${hrs(o.expiresAt)} h`, "pending")}`
      : o.status === "countered" ? `${pill(`Seller countered ${gearMoney(o.counter)}`, "hold")}`
      : o.status === "accepted" ? `${pill(`Accepted at ${gearMoney(o.final)} · pay within ${hrs(o.payBy)} h`, "live")}`
      : pill({ declined: "Not accepted", expired: "Ran out", closed: "Item sold to someone else" }[o.status] || "", "no")}</div>
      ${o.status === "open" ? `<button type="button" class="link-btn" data-gearof="withdraw" data-of="${esc(o.id)}">Take back</button>`
      : o.status === "countered" ? `<span class="pa-gear-acts"><button type="button" class="btn btn-red btn-sm" data-gearof="take" data-of="${esc(o.id)}" data-amt="${o.counter}">Accept ${gearMoney(o.counter)}</button><button type="button" class="link-btn" data-gearof="withdraw" data-of="${esc(o.id)}">No thanks</button></span>`
      : o.status === "accepted" ? `<a class="btn btn-red btn-sm" href="gear.html?item=${esc(o.gearId)}">Pay now</a>` : ""}</div>`;
  const buyRow = (o) => `<div class="pa-gear-row">${thumb(o.photo, "")}<div class="pa-gear-t"><b>${esc(o.title)}</b><span class="muted-s">Paid ${gearMoney(o.total || 0)} · ${o.delivery === "ship" ? (o.tracking ? `📦 Shipped · tracking ${esc(o.tracking)}` : "📦 Ships within 5 days") : `📍 Pick up at ${esc(o.pickup)} (show your receipt)`}</span>${o.status === "paid" ? pill("Paid · waiting for hand-off", "hold") : pill("Picked up · thanks!", "live")}</div>${o.status === "paid" ? `<button type="button" class="btn btn-red btn-sm" data-geargot="${esc(o.id)}">I've got it</button>` : ""}</div>`;
  const listRow = (g) => {
    const o = sales[g.id];
    const shopN = g.shop || (g.pickup || [])[0] || "the shop";
    const st = o ? (o.status === "paid" ? [`Sold${o.guest ? " (buyer outside the club)" : ""} · ${g.where === "shop" || g.where === "shipped" ? (o.delivery === "ship" ? (o.tracking ? "shipped by the shop" : "the shop is shipping it") : "at the shop, waiting for the buyer") : `please drop it off at ${shopN}`}`, g.where === "shop" || g.where === "shipped" ? "sold" : "hold"]
      : [`The buyer has it · ${gearMoney(o.price || 0)} shop credit coming at ${o.shop || shopN}`, "live"])
      : { pending: ["Waiting for a coach", "pending"], live: ["For sale", "live"], reserved: ["Someone is paying now", "hold"], declined: ["Not approved", "no"], sold: ["Sold", "sold"] }[g.status] || ["", "no"];
    const edit = !o && ["pending", "live", "declined"].includes(g.status);
    return `<div class="pa-gear-row">${thumb((g.photos || [])[0], g.cat)}<div class="pa-gear-t"><b>${esc(g.title)}</b><span class="muted-s">${gearMoney(g.price)} · 📍 ${esc(shopN)}${!o && ["live", "reserved"].includes(g.status) ? ` · ${g.where === "shop" ? "at the shop ✓" : "still with you: drop it off any time"}` : ""}</span>${pill(st[0], st[1])}${g.status === "declined" && g.note ? `<span class="muted-s">Shop: ${esc(g.note)}</span>` : ""}</div>
      ${edit ? `<span class="pa-gear-acts"><button type="button" class="link-btn" data-gearedit="${esc(g.id)}">Edit</button><button type="button" class="link-btn" data-gearrm="${esc(g.id)}">Take down</button></span>` : ""}
</div>${o ? "" : offersFor(g)}${qsFor(g)}`;
  };
  return `<section class="pa-box pa-gear" id="pa-gear">${msg}
    <div class="pa-gear-head"><div><h2 class="pa-h2">🏷️ Gear</h2>${stats.length ? `<div class="pa-gear-stats">${stats.map((x) => `<span>${x}</span>`).join("")}</div>` : ""}</div>
      <div class="pa-gear-btns"><button type="button" class="btn btn-red btn-sm" data-gearsell>＋ Sell something</button><a class="btn btn-outline btn-sm" href="gear.html">Browse Gear Swap →</a></div></div>
    ${openBuys.length ? `<h3 class="pa-gear-sub">Your buys</h3>${openBuys.map(buyRow).join("")}` : ""}
    ${offOut.length ? `<h3 class="pa-gear-sub">Your offers</h3>${offOut.map(outRow).join("")}` : ""}
    ${openList.length ? `<h3 class="pa-gear-sub">Your listings</h3>${openList.map(listRow).join("")}` : ""}
    ${hist ? `<details class="pa-gear-hist"><summary>History (${hist})</summary>${buys.filter((o) => o.status === "paidout").map(buyRow).join("")}${list.filter(done).map((g) => `<div class="pa-gear-row">${thumb((g.photos || [])[0], g.cat)}<div class="pa-gear-t"><b>${esc(g.title)}</b><span class="muted-s">${gearMoney(g.price)}</span>${pill(`🎁 ${gearMoney((sales[g.id] || {}).price || g.price)} shop credit at ${(sales[g.id] || {}).shop || g.shop || (g.pickup || [])[0] || "the shop"}`, "sold")}</div></div>`).join("")}</details>` : ""}
    <p class="muted-s">💳 You're paid in shop credit: your full price at your shop (Texas Archery or Griffin Archery) once the buyer has it. Buyers pay the service fee on top.</p></section>`;
}
// The sell form keeps its own DOM between renders, so typing isn't lost.
function gearMount() {
  const slot = document.getElementById("pa-gearsell-slot");
  if (!slot || !gearSell) return;
  if (gearSellEl && gearSellEl.dataset.for === String(gearSell.id)) { slot.replaceWith(gearSellEl); return; }
  gearSellEl = document.createElement("div"); gearSellEl.dataset.for = String(gearSell.id); gearSellEl.className = "pa-gear-sell";
  gearSellEl.innerHTML = `<p class="muted-s">Loading the form…</p>`;
  slot.replaceWith(gearSellEl);
  import("./gear.js?v=13").then((m) => m.openSell(gearSellEl, viewer, gearSell.id, (saved, title, shop) => {
    gearSell = null; gearSellEl = null;
    gearMsg = saved ? `✓ Sent "${title}" for approval. ${shop || "The shop"} will put it up, usually within a day. Drop it at their counter any time (say it's for Gear Swap).` : "";
    history.replaceState(null, "", location.pathname + "?tab=gear");
    gearData = null; render();
    setTimeout(() => document.getElementById("pa-gear")?.scrollIntoView({ block: "start" }), 60);
  })).catch((e) => { console.error(e); gearSellEl.innerHTML = `<p class="muted-s">Couldn't open the form. <a href="gear.html">Try Gear Swap</a></p>`; });
}
document.addEventListener("click", async (e) => {
  const s = e.target.closest("[data-gearsell],[data-gearedit]");
  if (s) { gearSell = { id: s.dataset.gearedit || null }; gearMsg = ""; render(); setTimeout(() => document.getElementById("pa-gear")?.scrollIntoView({ block: "start" }), 60); return; }
  const ob = e.target.closest("[data-gearof]");
  if (ob) {
    const act = ob.dataset.gearof, body = { action: act, offer: ob.dataset.of };
    const amt = +ob.dataset.amt || 0;
    if (act === "accept" && !confirm(`Accept ${gearMoney(amt)}? The item is held for that buyer for 24 hours while they pay.`)) return;
    if (act === "take" && !confirm(`Accept the seller's ${gearMoney(amt)}? It's held for you for 24 hours; then pay from the listing.`)) return;
    if (act === "decline" && !confirm("Decline this offer?")) return;
    if (act === "withdraw" && !confirm("Take back / turn down this offer?")) return;
    if (act === "counter") {
      const v = prompt(`Counter with what price? (between ${gearMoney(amt + 1)} and ${gearMoney((+ob.dataset.list || 0) - 1)})`, "");
      if (v == null) return;
      body.amount = Math.round(+String(v).replace(/[^0-9.]/g, ""));
      if (!(body.amount > amt && body.amount < +ob.dataset.list)) { alert("That's outside the range."); return; }
    }
    ob.disabled = true;
    try {
      const r = await fetch("https://spx-alerts-435362402938.us-central1.run.app/gear", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (await viewer.getIdToken()) }, body: JSON.stringify(body) }).then((x) => x.json());
      if (!r.ok) { alert(r.error || "Couldn't do that. Try again."); ob.disabled = false; return; }
      gearMsg = { accept: "✓ Accepted. The buyer has 24 hours to pay.", counter: `✓ Counter of ${gearMoney(body.amount || 0)} sent.`, decline: "Declined.", take: "✓ Accepted. Pay from the listing within 24 hours.", withdraw: "Done." }[act] || "";
      if (act === "take") { location.href = `gear.html?item=${encodeURIComponent(ob.dataset.of.split("_")[0])}`; return; }
      gearData = null; render();
    } catch { alert("Couldn't reach Gear Swap. Try again."); ob.disabled = false; }
    return;
  }
  const gapi = async (body) => fetch("https://spx-alerts-435362402938.us-central1.run.app/gear", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (await viewer.getIdToken()) }, body: JSON.stringify(body) }).then((x) => x.json()).catch(() => ({ ok: false }));
  const ans = e.target.closest("[data-gearans]");
  if (ans) {
    const a = (document.querySelector(`[data-qa="${ans.dataset.gearans}"]`) || {}).value || "";
    if (!a.trim()) { alert("Type your answer first."); return; }
    ans.disabled = true;
    const r = await gapi({ action: "answer", q: ans.dataset.gearans, a: a.trim(), pub: ans.dataset.pub === "1" });
    if (!r.ok) { ans.disabled = false; alert(r.error || "Couldn't send. Try again."); return; }
    gearMsg = "✓ Answer sent."; gearData = null; render(); return;
  }
  const qd = e.target.closest("[data-gearqdel]");
  if (qd) {
    if (!confirm("Delete this question without answering?")) return;
    qd.disabled = true; await gapi({ action: "qdelete", q: qd.dataset.gearqdel }); gearData = null; render(); return;
  }
  const shp = e.target.closest("[data-gearship]");
  if (shp) {
    const t = ((document.querySelector(`[data-trk="${shp.dataset.gearship}"]`) || {}).value || "").trim();
    if (t.length < 5) { alert("Add the tracking number first."); return; }
    shp.disabled = true;
    try {
      await updateDoc(doc(db, "gearorders", shp.dataset.gearship), { tracking: t.slice(0, 80), shippedAt: serverTimestamp(), sellerHanded: true, sellerHandedAt: serverTimestamp() });
      await gapi({ action: "shipped", id: shp.dataset.gearship });
      gearMsg = "✓ Marked shipped. The buyer gets the tracking number."; gearData = null; render();
    } catch { shp.disabled = false; alert("Couldn't save. Try again."); }
    return;
  }
  const hand = e.target.closest("[data-gearhand]");
  if (hand) {
    if (!confirm("Did you drop it off at the shop for the buyer? A coach confirms once it's picked up, then the team pays you.")) return;
    hand.disabled = true;
    try { await updateDoc(doc(db, "gearorders", hand.dataset.gearhand), { sellerHanded: true, sellerHandedAt: serverTimestamp() }); gearMsg = "✓ Thanks! A coach confirms once the buyer picks it up."; gearData = null; render(); }
    catch { hand.disabled = false; alert("Couldn't save. Try again."); }
    return;
  }
  const got = e.target.closest("[data-geargot]");
  if (got) {
    if (!confirm("Do you have it in hand? This tells the team to pay the seller.")) return;
    got.disabled = true;
    try { await updateDoc(doc(db, "gearorders", got.dataset.geargot), { status: "received", receivedAt: serverTimestamp() }); gearMsg = "✓ Thanks! The team will pay the seller."; gearData = null; render(); }
    catch { got.disabled = false; alert("Couldn't save. Try again."); }
    return;
  }
  const rm = e.target.closest("[data-gearrm]");
  if (rm) {
    const g = (gearData?.list || []).find((x) => x.id === rm.dataset.gearrm);
    if (!g || !confirm(`Take down "${g.title}"?`)) return;
    const { id, ...rest } = g;
    try { await setDoc(doc(db, "gear", id), { ...rest, status: "removed", updatedAt: serverTimestamp() }); gearMsg = "Taken down."; gearData = null; render(); }
    catch { alert("Couldn't take it down. Try again."); }
  }
});

/* ---------- Coach view: coaches and Gear Swap managers ----------
   With no archers on their login, they get this instead of "No archers found": what's waiting, Parent view,
   phone alerts and Gear Swap. Coaches who also have archers get the same links in a 🧑‍🏫 Coach tab. */
const cnorm = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
async function loadCoachData() {
  const cnt = {}, size = (c, ...w) => getDocs(query(collection(db, c), ...w)).then((x) => x.size).catch(() => 0);
  let names = [];
  if (amStaff) {
    [cnt.msgs, cnt.logins, cnt.events, cnt.tours, cnt.signups] = await Promise.all([
      size("msgs", where("status", "==", "new")), size("accessreqs", where("status", "==", "pending")),
      size("eventreqs", where("status", "==", "pending")), size("tourreqs", where("status", "==", "pending")),
      size("signups", where("status", "in", ["pending", "paid", "verify"]))]);
    names = (await getDocs(collection(db, "roster")).catch(() => ({ docs: [] }))).docs
      .map((d) => ({ id: d.id, n: `${d.data().firstName || ""} ${d.data().lastName || ""}`.trim() })).filter((x) => x.n)
      .sort((x, y) => x.n.localeCompare(y.n));
  }
  if (amCoach) [cnt.gearTodo, cnt.gearSold] = await Promise.all([size("gear", where("status", "==", "pending")), size("gearorders", where("status", "==", "paid"))]);
  coachData = { cnt, names };
  render();
}
function coachLinks() {
  if (!coachData) { loadCoachData(); return `<section class="pa-box"><p class="muted-s">Loading what's waiting…</p></section>`; }
  const c = coachData.cnt, pl = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const staffLines = amStaff ? [[c.msgs, "message from a family", "messages from families"], [c.logins, "My Archers login request", "login requests"], [c.signups, "sign-up", "sign-ups"],
    [c.tours, "tournament from a family", "tournaments from families"], [c.events, "event from parents", "events from parents"]].filter((x) => x[0]) : [];
  const staffN = staffLines.reduce((t, x) => t + x[0], 0), gearN = (c.gearTodo || 0) + (c.gearSold || 0);
  const cards = [];
  if (amStaff) cards.push(`<div class="pa-cq"><b>🧑‍🏫 Coaches page${staffN ? `<span class="pa-cn">${staffN}</span>` : ""}</b>
    <span class="muted-s">${staffLines.length ? staffLines.map((x) => pl(...x)).join(" · ") : "Nothing new from families right now."}</span>
    <a class="btn btn-red btn-sm" href="coaches.html#inbox">Open Inbox →</a></div>`);
  if (amCoach) cards.push(`<div class="pa-cq"><b>🏷️ Gear Swap manager${gearN ? `<span class="pa-cn">${gearN}</span>` : ""}</b>
    <span class="muted-s">${gearN ? [c.gearTodo ? pl(c.gearTodo, "listing to approve", "listings to approve") : "", c.gearSold ? pl(c.gearSold, "sold item to hand over or ship", "sold items to hand over or ship") : ""].filter(Boolean).join(" · ") : "Nothing waiting right now."}</span>
    <a class="btn btn-red btn-sm" href="gear-manage.html?view=${c.gearTodo ? "todo" : c.gearSold ? "sold" : "todo"}">Open manager →</a></div>`);
  if (amStaff) cards.push(`<div class="pa-cq"><b>👀 Parent view</b><input type="search" id="pa-cfind" placeholder="Find an archer…" autocomplete="off" aria-label="Find an archer">
    <div id="pa-cfound" class="pa-cfound"></div><span class="muted-s">See exactly what a family sees.</span></div>`);
  return `<section class="pa-box pa-coachbox"><h2 class="pa-h2">Waiting for you</h2><div class="pa-cgrid">${cards.join("")}</div></section>`;
}
document.addEventListener("input", (e) => {
  if (e.target.id !== "pa-cfind") return;
  const q = cnorm(e.target.value), box = document.getElementById("pa-cfound");
  if (!box) return;
  const hits = q.length < 2 ? [] : ((coachData && coachData.names) || []).filter((x) => cnorm(x.n).includes(q)).slice(0, 8);
  box.innerHTML = hits.map((x) => `<a href="myarchers.html?view=${encodeURIComponent(x.id)}">${esc(x.n)} →</a>`).join("") || (q.length >= 2 ? `<span class="muted-s">No archer matches.</span>` : "");
});
document.addEventListener("click", (e) => {
  if (!e.target.closest("[data-wantreq]")) return;
  window.__wantRequest = true; coachHome = null; requestView(viewer);
});
function renderCoach() {
  if (!alertsLoaded) setTimeout(loadAlerts, 0);
  const roles = [amStaff ? (viewer.uid === HEAD_ADMIN_UID ? "Head admin" : "Coach") : "", amCoach && viewer.uid !== HEAD_ADMIN_UID ? "Gear Swap manager" : ""].filter(Boolean).join(" · ");
  if (!["coach", "gear"].includes(paTab)) paTab = "coach";
  root.innerHTML = `
  <div class="pa-top">
    ${bellHTML()}<div><p class="eyebrow">${amStaff ? "Coach" : "Gear Swap"}</p><h1 class="h2">My Archers</h1>
      <p class="pa-tagline">Next-gen archer management for SPIDERx families</p>
      <p class="muted">Signed in as ${esc(viewer.email)}${roles ? ` · ${esc(roles)}` : ""} · <button type="button" class="link-btn" data-signout>Sign out</button></p></div>
    <div class="pa-tabs" role="tablist" aria-label="Sections"><button type="button" role="tab" class="pa-coachtab" aria-selected="${paTab === "coach"}" data-patab="coach"><span aria-hidden="true">🧑‍🏫</span> ${amStaff ? "Coach" : "Home"}</button><button type="button" role="tab" class="pa-geartab" aria-selected="${paTab === "gear"}" data-patab="gear"><span aria-hidden="true">🏷️</span> Gear Swap<span class="pa-tabdot" id="pa-tab-gdot"${gearN ? "" : " hidden"}></span></button></div>
  </div>
  <div id="pa-install" class="pa-inst" hidden></div>
  <div data-pt="coach">${coachLinks()}</div>
  <div data-pt="coach">${alertsBox()}</div>
  <div data-pt="coach"><p class="muted-s pa-cown">Have your own archer on the team? Ask a coach to add your email to their record, or <button type="button" class="link-btn" data-wantreq>request access</button>.</p></div>
  <div data-pt="gear">${gearBlock()}</div>`;
  root.dataset.patab = paTab;
  installOffer();
  pushRefresh();
  appSync();
  gearMount();
}

/* ---------- 📝 Finish your archer's info ----------
   One card at the top lists what's missing for this archer (birthday, state, a WhatsApp number, a membership number)
   with a "Finish now" button that walks through only those, one short screen each. "Later" hides it until the app is
   opened again. Parents who shoot aren't asked (they're on the team free). Photo is offered, never required. */
const FIN_STEPS = { birth: "🎂 Birthday", state: "📍 Home state", wa: "💬 WhatsApp numbers", mem: "🪪 Membership numbers" };
function finMissing(a) {
  if (!a || a.parentArcher || coachHome) return [];
  return [!/^\d{4}-\d{2}-\d{2}$/.test(String(a.birthDate || "")) && "birth", !stateCode(a.state) && "state",
    !waList(a).length && "wa"].filter(Boolean);
}
const finLater = (a) => { try { return sessionStorage.getItem("spx-fin-later-" + a.id) === "1"; } catch { return false; } };
const finOn = (a) => !coachView && finMissing(a).length > 0 && !finLater(a);
function finishCard(a) {
  const miss = finMissing(a);
  if (!miss.length) return "";
  if (coachView) return `<div class="pa-fin pa-fin-coach"><b>📝 ${esc(a.firstName)} is missing: ${miss.map((k) => FIN_STEPS[k].replace(/^\S+\s/, "").toLowerCase()).join(", ")}</b><p class="muted-s">The family sees a "Finish ${esc(a.firstName)}'s info" card here.</p></div>`;
  if (finLater(a)) return "";
  const all = ["birth", "state", "wa"], done = all.length - miss.length;
  const others = kids.filter((k) => k.id !== a.id && finMissing(k).length);
  const why = { birth: "sets the age division", state: "flag on the player card", wa: "team updates", mem: "so results match" };
  return `<section class="pa-fin" aria-label="Finish ${esc(a.firstName)}'s info">
    <div class="pa-fin-h"><b>📝 Finish ${esc(a.firstName)}'s info</b><span class="muted-s">${miss.length} thing${miss.length === 1 ? "" : "s"} missing · about ${Math.max(1, miss.length)} min</span></div>
    <div class="pa-fin-bar"><span style="width:${Math.round(((done + 1) / (all.length + 1)) * 100)}%"></span></div>
    <ul class="pa-fin-list">${all.map((k) => `<li class="${miss.includes(k) ? "no" : "ok"}">${esc(FIN_STEPS[k].replace(/^\S+\s/, ""))}${miss.includes(k) ? ` <span class="muted-s">· ${why[k]}</span>` : ""}</li>`).join("")}</ul>
    <div class="pa-fin-acts"><button type="button" class="btn btn-red" data-finstart="${esc(a.id)}">Finish now →</button>
      <button type="button" class="link-btn" data-finlater="${esc(a.id)}">Later</button></div>
    ${others.length ? `<p class="muted-s pa-fin-more">${others.map((k) => esc(k.firstName)).join(" and ")} ${others.length === 1 ? "is" : "are"} missing info too.</p>` : ""}
  </section>`;
}
let finState = null;
function finStep() {
  const dlg = document.getElementById("pa-fin-dlg"); if (!dlg || !finState) return;
  const a = kids.find((k) => k.id === finState.id), steps = finState.steps, i = finState.i, key = steps[i];
  if (!a || i >= steps.length) {
    dlg.innerHTML = `<div class="pa-sheet-in pa-fin-done"><p style="font-size:44px;margin:6px 0">🎉</p><b class="pa-fin-title">${a ? esc(a.firstName) + "'s info is done" : "All done"}</b>
      <p class="muted">Thank you! ${a && !(a.photoUrl) ? `Want ${esc(a.firstName)} on a player card? <a href="photo.html">Send a photo</a>.` : ""}</p>
      <button type="button" class="btn btn-red" data-finclose>Close</button></div>`;
    return;
  }
  const y = new Date().getFullYear();
  const body = key === "birth" ? `<label class="field"><span>${esc(a.firstName)}'s birthday</span><input type="date" name="bday" required min="${y - 30}-01-01" max="${y - 3}-12-31"></label><p class="muted-s">Sets the USA Archery age class and the move-up reminder. Only coaches and your family see it.</p>`
    : key === "state" ? `<label class="field"><span>Home state</span><select name="st">${stateOptions("TX")}</select></label><p class="muted-s">Shows as a flag on ${esc(a.firstName)}'s player card.</p>`
    : key === "wa" ? `<p class="muted-s">Everyone who should get team updates: mom, dad, ${esc(a.firstName)}, grandparents. Only coaches see these.</p>
        ${[0, 1].map((n) => `<div class="pa-wa-row" data-warow><label class="field"><span>Who</span><select name="rel">${WA_RELS.map((r) => `<option${r === (n ? "Dad" : "Mom") ? " selected" : ""}>${r}</option>`).join("")}</select></label>
          <label class="field"><span>Name</span><input name="nm" maxlength="40"></label><label class="field"><span>WhatsApp number</span><input name="ph" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" placeholder="(281) 555-0123"></label></div>`).join("")}
        <button type="button" class="link-btn" data-finwaadd>+ Add another number</button>
        ${kids.length > 1 ? `<p class="muted-s">These are saved for ${kids.map((k) => esc(k.firstName)).join(", ")} too.</p>` : ""}`
    : `<p class="muted-s">Add the numbers you have. They help us match ${esc(a.firstName)}'s tournament results.</p>
        ${["USA Archery", "NFAA", "S3DA"].map((o) => `<div class="pa-fin-mn"><span>${o}</span><input name="mn-${o}" maxlength="40" placeholder="Member number"></div>`).join("")}`;
  dlg.innerHTML = `<form class="pa-sheet-in pa-fin-form" novalidate>
    <div class="pa-sheet-h"><b class="pa-fin-title">${esc(a.firstName)}'s info · ${i + 1} of ${steps.length}</b><button type="button" class="link-btn" data-finskip>Skip ›</button></div>
    <div class="pa-fin-steps">${steps.map((k, n) => `<span class="${n < i ? "ok" : n === i ? "on" : ""}"></span>`).join("")}</div>
    <p class="pa-fin-step">${FIN_STEPS[key]}</p>${body}
    <p class="join-error" data-finerr role="alert" hidden></p>
    <button class="btn btn-red pa-fin-save" type="submit">Save &amp; ${i + 1 < steps.length ? "next →" : "finish"}</button>
    <button type="button" class="link-btn pa-fin-x" data-finclose>Close</button></form>`;
}
function openFinish(id) {
  const a = kids.find((k) => k.id === id); if (!a) return;
  let dlg = document.getElementById("pa-fin-dlg");
  if (!dlg) {
    dlg = document.createElement("dialog"); dlg.id = "pa-fin-dlg"; dlg.className = "pa-sheet";
    dlg.addEventListener("click", (e) => {
      if (e.target.closest("[data-finclose]")) { dlg.close(); render(); return; }
      if (e.target.closest("[data-finskip]")) { finState.i++; finStep(); return; }
      if (e.target.closest("[data-finwaadd]")) { const r = dlg.querySelector("[data-warow]"); r.insertAdjacentHTML("afterend", r.outerHTML.replace(/ selected/g, "")); return; }
    });
    dlg.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target, a2 = kids.find((k) => k.id === finState.id), key = finState.steps[finState.i];
      const err = (m) => { const x = f.querySelector("[data-finerr]"); x.textContent = m; x.hidden = false; };
      const btn = f.querySelector(".pa-fin-save"); btn.disabled = true;
      try {
        if (key === "birth") {
          const v = f.elements.bday.value, yr = +v.slice(0, 4), now = new Date().getFullYear();
          if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || yr < now - 30 || yr > now - 3) { btn.disabled = false; return err("Please pick the birthday from the calendar."); }
          await famSave(a2.id, "birth", { birthDate: v, birthYear: yr }, () => setDoc(doc(db, "roster", a2.id), { birthDate: v, birthYear: yr, birthBy: String(viewer.email || "").toLowerCase(), birthAt: serverTimestamp() }, { merge: true }));
          a2.birthDate = v; a2.birthYear = yr;
        } else if (key === "state") {
          const v = stateCode(f.elements.st.value); if (!v) { btn.disabled = false; return err("Pick a state."); }
          await famSave(a2.id, "state", { state: v }, () => setDoc(doc(db, "roster", a2.id), { state: v, stateBy: String(viewer.email || "").toLowerCase(), stateAt: serverTimestamp() }, { merge: true }));
          a2.state = v;
        } else if (key === "wa") {
          const list = [];
          for (const row of f.querySelectorAll("[data-warow]")) {
            const rel = row.querySelector('[name="rel"]').value, name = row.querySelector('[name="nm"]').value.trim().slice(0, 40), raw = row.querySelector('[name="ph"]').value.trim();
            if (!raw && !name) continue;
            const phone = normPhone(raw);
            if (!phone) { btn.disabled = false; return err(`Please check the number for ${name || rel}. Use a 10-digit US number, or start with + and the country code.`); }
            if (!list.some((c) => c.phone === phone)) list.push({ rel: WA_RELS.includes(rel) ? rel : "Other", name, phone });
          }
          if (!list.length) { btn.disabled = false; return err("Add at least one WhatsApp number, or tap Skip."); }
          for (const k of [a2, ...kids.filter((k) => k.id !== a2.id && !waList(k).length)]) {
            await famSave(k.id, "whatsapp", { whatsapp: list }, () => setDoc(doc(db, "roster", k.id), { whatsapp: list, whatsappBy: String(viewer.email || "").toLowerCase(), whatsappAt: serverTimestamp() }, { merge: true }));
            k.whatsapp = list;
          }
        } else if (key === "mem") {
          const rows = ["USA Archery", "NFAA", "S3DA"].map((o) => ({ org: o, num: (f.elements["mn-" + o].value || "").trim().slice(0, 40), exp: "" })).filter((m) => m.num);
          if (!rows.length) { btn.disabled = false; return err("Add at least one number, or tap Skip."); }
          const keep = (Array.isArray(a2.memNums) ? a2.memNums : []).filter((m) => m && m.num && !rows.some((r) => r.org === m.org));
          const all = [...keep, ...rows].slice(0, 10);
          await famSave(a2.id, "memNums", { memNums: all }, () => updateDoc(doc(db, "roster", a2.id), { memNums: all, memNumsAt: serverTimestamp() }));
          a2.memNums = all;
        }
        finState.i++; finStep();
      } catch (ex) { btn.disabled = false; err(saveError(ex)); }
    });
    document.body.appendChild(dlg);
  }
  finState = { id, steps: finMissing(a), i: 0 };
  finStep(); dlg.showModal();
}
document.addEventListener("click", (e) => {
  const s = e.target.closest("[data-finstart]"); if (s) { const d = document.getElementById("pa-alerts-dlg"); if (d && d.open) d.close(); openFinish(s.dataset.finstart); return; }
  const l = e.target.closest("[data-finlater]"); if (l) { try { sessionStorage.setItem("spx-fin-later-" + l.dataset.finlater, "1"); } catch { /* */ } render(); }
});
/* ---------- 🔔 Alerts list ----------
   Every alert sent to this account (phone or not) is saved by the alerts service in alerts/{uid}/items. The bell at
   the top shows how many are new since the list was last opened (alerts/{uid}.seenAt); "New for you" on Overview
   shows the newest few. Older than 30 days are cleared. */
let alertItems = [], alertSeen = 0, alertsLoaded = false;
const alertMs = (x) => (x.at && x.at.toMillis ? x.at.toMillis() : 0);
const finTodo = () => (coachView ? [] : kids.filter((k) => finMissing(k).length).map((k) => ({ id: "fin-" + k.id, fin: k.id, title: `📝 ${k.firstName}'s info is missing ${finMissing(k).length} thing${finMissing(k).length === 1 ? "" : "s"}`, body: "Tap to finish it now.", url: "myarchers.html", at: null })));
const alertNew = () => (coachView ? [] : [...finTodo(), ...alertItems.filter((x) => alertMs(x) > alertSeen)]);
const alertIcon = (t) => { const m = String(t).match(/^(\p{Extended_Pictographic}\uFE0F?)\s*/u); return m ? [m[1], t.slice(m[0].length)] : ["🔔", t]; };
function alertWhen(ms) {
  const d = Date.now() - ms;
  if (d < 6e4) return "just now";
  if (d < 36e5) return `${Math.floor(d / 6e4)} min ago`;
  if (d < 864e5) return `${Math.floor(d / 36e5)} hr ago`;
  if (d < 2 * 864e5) return "Yesterday";
  return new Date(ms).toLocaleDateString("en-US", d < 6 * 864e5 ? { weekday: "short" } : { month: "short", day: "numeric" });
}
function bellHTML() {
  if (coachView || !viewer) return "";
  const n = alertNew().length;
  return `<button type="button" class="pa-bell${n ? " is-on" : ""}" data-bell aria-label="Alerts${n ? `, ${n} new` : ""}"><span aria-hidden="true">🔔</span>${n ? `<span class="pa-bell-n">${n > 9 ? "9+" : n}</span>` : ""}</button>`;
}
function alertRow(x, isNew) {
  const [ic, t] = alertIcon(x.title || "");
  if (x.fin) return `<button type="button" class="pa-al is-new pa-al-fin" data-finstart="${esc(x.fin)}"><i aria-hidden="true">📝</i><span class="pa-al-txt"><b>${esc(x.title.replace(/^📝\s*/, ""))}</b><span>${esc(x.body)}</span><small>To do</small></span><span class="pa-al-go" aria-hidden="true">›</span></button>`;
  return `<a class="pa-al${isNew ? " is-new" : ""}" href="${esc(x.url || "myarchers.html")}" data-alert="${esc(x.id)}"><i aria-hidden="true">${ic}</i>
    <span class="pa-al-txt"><b>${esc(t)}</b>${x.body ? `<span>${esc(x.body).replace(/\n/g, "<br>")}</span>` : ""}<small>${esc(alertWhen(alertMs(x)))}</small></span><span class="pa-al-go" aria-hidden="true">›</span></a>`;
}
function newBoxHTML() {
  const fresh = alertNew().filter((x) => !x.fin);
  if (!fresh.length) return `<div data-newbox hidden></div>`;
  return `<section class="pa-newbox" data-newbox aria-label="New for you"><div class="pa-newbox-h"><b>🔔 New for you</b><button type="button" class="link-btn" data-bell>See all (${fresh.length})</button></div>
    ${fresh.slice(0, 3).map((x) => alertRow(x, true)).join("")}</section>`;
}
function paintAlerts() {
  document.querySelectorAll(".pa-top [data-bell]").forEach((b) => { b.outerHTML = bellHTML(); });
  const nb = document.querySelector("[data-newbox]"); if (nb) nb.outerHTML = newBoxHTML();
}
async function loadAlerts() {
  if (!viewer || coachView) return;
  try {
    const [items, me] = await Promise.all([getDocs(query(collection(db, "alerts", viewer.uid, "items"), orderBy("at", "desc"), limit(60))), getDoc(doc(db, "alerts", viewer.uid))]);
    const cut = Date.now() - 30 * 864e5;
    alertItems = items.docs.map((d) => ({ id: d.id, ...d.data() })).filter((x) => { if (alertMs(x) && alertMs(x) < cut) { deleteDoc(doc(db, "alerts", viewer.uid, "items", x.id)).catch(() => {}); return false; } return true; });
    alertSeen = me.exists() && me.data().seenAt && me.data().seenAt.toMillis ? me.data().seenAt.toMillis() : 0;
    alertsLoaded = true;
    paintAlerts();
  } catch { /* the list isn't there yet */ }
}
function openAlerts() {
  let dlg = document.getElementById("pa-alerts-dlg");
  if (!dlg) {
    dlg = document.createElement("dialog"); dlg.id = "pa-alerts-dlg"; dlg.className = "pa-sheet";
    dlg.addEventListener("click", (e) => { if (e.target === dlg || e.target.closest("[data-close]")) dlg.close(); });
    document.body.appendChild(dlg);
  }
  const todo = finTodo();
  const fresh = new Set(alertNew().filter((x) => !x.fin).map((x) => x.id));
  const rows = alertItems.map((x) => alertRow(x, fresh.has(x.id)));
  dlg.innerHTML = `<div class="pa-sheet-in"><div class="pa-sheet-h"><b>🔔 Alerts</b><button type="button" class="link-btn" data-close>Close ✕</button></div>
    ${todo.length ? `<p class="pa-al-sec">To do</p>${todo.map((x) => alertRow(x, true)).join("")}` : ""}
    ${alertItems.length ? (fresh.size ? `<p class="pa-al-sec">New</p>${rows.filter((r, i) => fresh.has(alertItems[i].id)).join("")}` : "")
      + (alertItems.length > fresh.size ? `<p class="pa-al-sec">${fresh.size ? "Earlier" : "Last 30 days"}</p>${rows.filter((r, i) => !fresh.has(alertItems[i].id)).join("")}` : "")
      : todo.length ? "" : `<p class="muted pa-al-empty">No alerts yet. Challenges, new tournaments, results, pins, coach announcements and Gear Swap news will show up here.</p>`}
    <p class="muted-s pa-al-foot">Alerts from the last 30 days. Choose which ones go to your phone in Family → Phone alerts.</p></div>`;
  dlg.showModal();
  // Opening the list marks everything seen.
  if (fresh.size) { alertSeen = Date.now(); paintAlerts(); setDoc(doc(db, "alerts", viewer.uid), { seenAt: serverTimestamp() }).catch(() => {}); }
}
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-bell]")) { e.preventDefault(); openAlerts(); return; }
  const a = e.target.closest("[data-alert]");
  if (a) { const d = document.getElementById("pa-alerts-dlg"); if (d && d.open) d.close(); }
});
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && alertsLoaded) loadAlerts(); });

/* ---------- College archery resume (🎓) ----------
   resumes/{rosterId}: the family's choices (grad year, sections, videos, share-link id) + a coach's reference note.
   cv/{linkId}: the compiled page that the private share link (resume.html?t=…) shows. Refreshed when the family
   or a coach opens My Archers, so new tournament results show up by themselves. */
const CV_DEFAULT = { honors: true, indoor: true, outdoor: true, natpod: true, state: true, s3da: true, nfaa: true, pbs: true, chart: true, other: false, coach: true, videos: true, contact: false, usanum: false, photo: true };
const CV_SECTIONS = [["honors", "World & national titles and records"], ["indoor", "Indoor Nationals scores"], ["outdoor", "USA Archery outdoor scores"], ["natpod", "National top-3 finishes"], ["state", "State top-3 finishes"], ["s3da", "S3DA results"], ["nfaa", "NFAA results (incl. Vegas Shoot)"], ["pbs", "Personal bests"], ["chart", "Score progress chart"], ["other", "Lancaster & other big events"], ["photo", "Player photo"], ["coach", "Coach reference"], ["videos", "Video links"], ["usanum", "USA Archery member #"], ["contact", "Parent email"]];
const cvCfg = new Map(); // rosterId -> settings (or {} when none saved yet)
let cvMod = null;
const cvLib = () => cvMod || (cvMod = import("./resume.js?v=4"));
const cvAge = (a) => { const by = birthYearOf(a); return by ? new Date().getFullYear() - by : null; };
const cvShowCard = (a) => !isAdultRec(a) && (cvAge(a) == null || cvAge(a) >= 13);
const cvEv = (n) => String(n || "").replace(/\s*-\s*Combined Results\s*$/i, "").replace(/\s+/g, " ").trim();
const cvMon = (d) => { const x = parseYmd(d); return x ? x.toLocaleDateString("en-US", { month: "short", year: "numeric" }) : ""; };
function cvPlace(h) {
  const p = String(h.place || "").trim();
  if (!p) return h.rank ? `${ordinal(h.rank)}${h.of ? ` of ${h.of}` : ""}` : "";
  if (/ of /.test(p) || !h.of) return p;
  return /^(gold|silver|bronze)$/i.test(p) && h.rank ? `${p} · ${ordinal(h.rank)} of ${h.of}` : `${p} of ${h.of}`;
}
// Points possible for a result (rounds × round max), fixed up when a total is bigger than the rounds counted (a 1440 read as 720).
const cvOut = (h) => { let o = h.rounds && h.rmax ? h.rounds * h.rmax : null; if (o && h.score > o) o = h.program === "outdoor" ? (h.score <= 1440 ? 1440 : null) : (h.score <= 1200 ? 1200 : null); return o; };
// USA Archery outdoor distance from the bow and age class in the division ("Recurve U18 Men" → 60m).
// 2024 on: U15 is its own class (recurve 40m, compound / fixed pins 40m); before 2024 recurve U15 shot 50m and compound 30m.
function cvDist(cat, date) {
  const c = String(cat || ""), b = bowTag(c, ""), yr = +String(date || "").slice(0, 4) || 2026;
  const m = /\b(U13|U15|U18|U21|Senior|Collegiate|50\+|60\+|70\+|Master)/i.exec(c), age = m ? m[1].toUpperCase() : /cub/i.test(c) ? "U13" : "";
  if (!b || !age) return "";
  const adult = ["U21", "SENIOR", "COLLEGIATE"].includes(age), masters = /\+|MASTER/.test(age);
  if (b === "Recurve") return adult ? "70m" : age === "U18" || masters ? "60m" : age === "U15" ? (yr < 2024 ? "50m" : "40m") : age === "U13" ? "30m" : "";
  if (b === "Compound" || b === "Bowhunter") return adult || masters || age === "U18" ? "50m" : age === "U15" ? (yr < 2024 ? "30m" : "40m") : age === "U13" && yr >= 2024 ? "30m" : "";
  if (b === "Barebow") return adult || masters || age === "U18" ? "50m" : age === "U15" || age === "U13" ? "30m" : "";
  return "";
}
function cvRound(h) {
  const out = cvOut(h);
  return out === 720 ? "720 round" : out === 1440 ? "1440 round" : out === 360 ? "36 arrows" : out ? `out of ${out}` : "";
}
function cvPbLabel(prog, out) {
  if (prog === "indoor") return { 300: "18m · 30 arrows", 600: "18m · 60 arrows", 1200: "Indoor Nationals · 2 × 60" }[out] || `Indoor · out of ${out}`;
  return { 720: "720 round", 1440: "1440 round", 360: "36 arrows" }[out] || `Outdoor · out of ${out}`;
}
function compileCV(a, hist, cfg) {
  const show = { ...CV_DEFAULT, ...(cfg.show || {}) };
  const sc = hist.filter((h) => h.score && !h.live);
  const usa = sc.filter((h) => h.org === "usa");
  const indoor = usa.filter((h) => h.program === "indoor" && /indoor\s+national/i.test(h.name)).slice(0, 10)
    .map((h) => ({ y: (h.date || "").slice(0, 4), ev: cvEv(h.name), div: h.cat, score: h.score, outOf: cvOut(h), place: cvPlace(h) }));
  const big = (h) => /national|u\.?\s?s\.?\s+open|usat|\bworld|junior dream|olympic/i.test(h.name);
  const outdoor = usa.filter((h) => h.program === "outdoor").sort((x, y) => (big(y) - big(x)) || (y.date || "").localeCompare(x.date || "")).slice(0, 10)
    .sort((x, y) => (y.date || "").localeCompare(x.date || ""))
    .map((h) => ({ d: cvMon(h.date), ev: cvEv(h.name), div: h.cat, dist: cvDist(h.cat, h.date), round: cvRound(h), score: h.score, place: cvPlace(h) }));
  const state = sc.filter((h) => h.podium && h.rank && h.rank <= 3 && /\bstate\b/i.test(h.name) && !/united states/i.test(h.name)).slice(0, 10)
    .map((h) => ({ y: (h.date || "").slice(0, 4), ev: cvEv(h.name), div: h.cat, rank: h.rank, score: h.score }));
  const nat = (h) => /national|u\.?\s?s\.?\s+open|vegas shoot|\bvegas\b|lancaster|world/i.test(h.name);
  const row = (h) => ({ d: cvMon(h.date), y: (h.date || "").slice(0, 4), ev: cvEv(h.name), div: h.cat, score: h.score, place: cvPlace(h), rank: h.rank });
  const natpod = sc.filter((h) => h.podium && h.rank && h.rank <= 3 && nat(h)).slice(0, 12).map(row);
  const s3da = sc.filter((h) => h.org === "s3da").slice(0, 10).map(row);
  const nfaa = sc.filter((h) => ["nfaa", "tfaa", "sywab", "vegas"].includes(h.org)).slice(0, 10).map(row);
  const other = sc.filter((h) => ["lancaster", "hlsr", "asa", "other"].includes(h.org) && (nat(h) || /championship|classic|cup/i.test(h.name))).slice(0, 8).map(row);
  // Personal bests: the best total for each standard USA Archery / state round, most-shot rounds first.
  const groups = new Map();
  for (const h of sc.filter((x) => (x.org === "usa" || x.org === "tsaa") && cvOut(x))) {
    const out = cvOut(h), k = `${h.program}|${out}`;
    const g = groups.get(k) || { prog: h.program, out, n: 0, best: null }; g.n++;
    if (!g.best || h.score > g.best.score) g.best = h;
    groups.set(k, g);
  }
  const gl = [...groups.values()].sort((x, y) => y.n - x.n).slice(0, 4).sort((x, y) => (x.prog === y.prog ? x.out - y.out : x.prog === "indoor" ? -1 : 1));
  const pbs = gl.map((g) => ({ v: g.best.score, l: cvPbLabel(g.prog, g.out) + (g.prog === "outdoor" && cvDist(g.best.cat, g.best.date) ? ` · ${cvDist(g.best.cat, g.best.date)}` : ""), d: cvMon(g.best.date) }));
  // Chart: outdoor only. Best score each year in the outdoor round with the most years of scores (720 wins a tie),
  // with the distance shot that year (it changes as the archer moves up an age class).
  const yearsOf = (g) => { const by = new Map(); for (const h of sc.filter((x) => (x.org === "usa" || x.org === "tsaa") && x.program === "outdoor" && cvOut(x) === g.out)) { const y = +(h.date || "").slice(0, 4); if (y && (!by.has(y) || h.score > by.get(y).score)) by.set(y, h); } return [...by.entries()].sort((x, y) => x[0] - y[0]).slice(-6).map(([y, h]) => [y, h.score, cvDist(h.cat, h.date)]); };
  let chart = null, bestN = 1;
  for (const g of [...groups.values()].filter((g) => g.prog === "outdoor").sort((x, y) => (y.out === 720) - (x.out === 720))) {
    const pts = yearsOf(g); if (pts.length > bestN) { bestN = pts.length; chart = { label: `${g.out === 720 ? "720 round" : g.out === 1440 ? "1440 round" : `out of ${g.out}`}`, pts }; }
  }
  // Titles & records first on the page: world records, world titles, national records, national titles
  // (records come from the roster, set by coaches; titles come from 1st places in the results, as on the player card).
  const recs = (Array.isArray(a.records) ? a.records : []).filter((r) => r && r.t);
  const tis = kidTitles(a).filter((x) => x && x.t && (x.k === "world" || x.k === "national") && (x.p || 1) === 1);
  const tiRow = (x) => { const i = x.t.indexOf(" · "); return { lv: x.k, kind: "title", b: i > 0 ? x.t.slice(0, i) : x.t, t: i > 0 ? x.t.slice(i + 3) : "" }; };
  const recRow = (r) => ({ lv: r.lv === "world" ? "world" : "national", kind: "record", b: r.lv === "world" ? "World Record" : "National Record", t: `${r.t}${r.y ? " · " + r.y : ""}` });
  const honors = [...recs.filter((r) => r.lv === "world").map(recRow), ...tis.filter((x) => x.k === "world").map(tiRow),
    ...recs.filter((r) => r.lv !== "world").map(recRow), ...tis.filter((x) => x.k === "national").map(tiRow)].slice(0, 12);
  const usaNum = ((Array.isArray(a.memNums) ? a.memNums : []).find((m) => m && m.num && /usa/i.test(m.org || "")) || {}).num || "";
  const latest = hist.find((h) => h.cat) || {};
  return {
    v: 1, name: `${a.firstName || ""} ${a.lastName || ""}`.trim(), first: a.firstName || "",
    bow: bowLabel(bowOf(a.division) || latest.bow || "") || "", div: latest.cat || a.division || "", grad: cfg.grad || "",
    home: stateName(a.state) || "", team: "Team SPIDERx", usa: show.usanum ? usaNum : "", photo: show.photo ? kidPhoto(a) : "",
    email: show.contact ? String(a.loginEmail || a.parentEmail || "") : "",
    coachNote: show.coach ? cfg.coachNote || "" : "", coachName: show.coach ? cfg.coachName || "" : "",
    videos: show.videos ? (cfg.videos || []).filter((u) => /^https:\/\//i.test(u)).slice(0, 3) : [],
    show, honors: show.honors ? honors : [], indoor, outdoor, natpod, state, s3da, nfaa, other: show.other ? other : [], pbs, chart,
    updated: new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
  };
}
const cvSame = (x, y) => JSON.stringify({ ...x, updated: "" }) === JSON.stringify({ ...y, updated: "" });
async function loadCv(a) {
  if (cvCfg.has(a.id)) return cvCfg.get(a.id);
  cvCfg.set(a.id, {});
  try { const s = await getDoc(doc(db, "resumes", a.id)); if (s.exists()) cvCfg.set(a.id, s.data()); } catch { /* none yet */ }
  const cfg = cvCfg.get(a.id);
  // Keep the shared page in step with new results.
  if (cfg.token) {
    try {
      const d = compileCV(a, historyFor(a), cfg), s = await getDoc(doc(db, "cv", cfg.token));
      const old = s.exists() ? JSON.parse(s.data().json || "{}") : null;
      if (!old || !cvSame(old, d)) await setDoc(doc(db, "cv", cfg.token), { rid: a.id, json: JSON.stringify(d), at: serverTimestamp() });
    } catch { /* tries again next visit */ }
  }
  const box = document.getElementById("pa-cv-" + a.id); if (box) box.outerHTML = resumeCard(a);
  return cfg;
}
function resumeCard(a) {
  if (!cvShowCard(a)) return "";
  if (!cvCfg.has(a.id)) { loadCv(a); }
  const cfg = cvCfg.get(a.id) || {};
  return `<section class="pa-cv" id="pa-cv-${esc(a.id)}" aria-label="Archery Resume">
    <b class="pa-cv-t">🎓 Archery Resume</b>
    <p class="muted-s">One page with ${esc(a.firstName)}'s Indoor Nationals, USA Archery outdoor and state podium results, ready for college coaches.</p>
    <div class="pa-cv-acts"><button type="button" class="btn btn-red btn-sm" data-cvopen="${esc(a.id)}">${cfg.at ? "Edit resume" : "Build resume"} →</button>
      <button type="button" class="btn btn-outline btn-sm" data-cvprev="${esc(a.id)}">Preview</button></div>
    <p class="muted-s pa-cv-sub">${cfg.token ? "🔗 Share link is on · updates itself after every tournament" : "Updates itself after every tournament"}${cfg.coachNote ? " · ✓ coach reference added" : ""}</p>
  </section>`;
}
let cvState = null;
function cvDraw() {
  const dlg = document.getElementById("pa-cv-dlg"); if (!dlg || !cvState) return;
  const a = kids.find((k) => k.id === cvState.id); if (!a) return;
  const c = cvState.cfg, show = { ...CV_DEFAULT, ...(c.show || {}) }, d = compileCV(a, historyFor(a), c), y = new Date().getFullYear();
  const cnt = { honors: d.honors.length, indoor: d.indoor.length, outdoor: d.outdoor.length, natpod: d.natpod.length, state: d.state.length, s3da: d.s3da.length, nfaa: d.nfaa.length, other: compileCV(a, historyFor(a), { ...c, show: { ...show, other: true } }).other.length, pbs: d.pbs.length, chart: d.chart ? d.chart.pts.length : 0 };
  const link = c.token ? `${location.origin}/resume.html?t=${c.token}` : "";
  const canEdit = true; // everyone who sees this archer here is family or a coach (the database checks too)
  dlg.innerHTML = `<form class="pa-sheet-in pa-cv-form" novalidate>
    <div class="pa-sheet-h"><b class="pa-fin-title">🎓 ${esc(a.firstName)}'s Archery Resume</b><button type="button" class="link-btn" data-cvclose>Close</button></div>
    ${canEdit ? `<label class="field"><span>High school graduation year</span><select name="grad"><option value="">Not set</option>${Array.from({ length: 8 }, (_, i) => y + i).map((n) => `<option${String(c.grad) === String(n) ? " selected" : ""}>${n}</option>`).join("")}</select></label>
    <p class="pa-lab" style="margin:14px 0 4px">What goes on it</p>
    <div class="pa-cv-tg">${CV_SECTIONS.map(([k, t]) => `<label class="pa-al-row"><span><b>${t}</b><small>${k in cnt ? (cnt[k] ? `${cnt[k]} found · filled in automatically` : "None found yet") : k === "coach" ? (c.coachNote ? "✓ Your coach added a note" : "A coach adds this") : k === "videos" ? "Add links below" : k === "usanum" ? (d.usa || show.usanum ? "From the membership numbers" : "From the membership numbers") : k === "contact" ? "Off unless you want colleges to email you" : k === "photo" ? "The player card photo" : "Off to start"}</small></span><input type="checkbox" class="pa-al-sw" name="cv-${k}"${show[k] ? " checked" : ""}></label>`).join("")}</div>
    <p class="pa-lab" style="margin:14px 0 4px">Video links</p>
    ${[0, 1].map((i) => `<label class="field"><span class="sr-only">Video link ${i + 1}</span><input name="vid${i}" type="url" inputmode="url" maxlength="300" placeholder="https://youtube.com/…" value="${esc((c.videos || [])[i] || "")}"></label>`).join("")}
    ${coachView ? `<p class="pa-lab" style="margin:14px 0 4px">Coach reference (coaches only)</p>
      <label class="field"><span>Your name</span><input name="coachName" maxlength="60" value="${esc(c.coachName || "")}" placeholder="Coach name"></label>
      <label class="field"><span>A few sentences for college coaches</span><textarea name="coachNote" rows="3" maxlength="600">${esc(c.coachNote || "")}</textarea></label>` : c.coachNote ? `<p class="muted-s" style="margin-top:10px">✓ ${esc(c.coachName || "Your coach")} wrote: “${esc(c.coachNote)}”</p>` : ""}
    <p class="join-error" data-cverr role="alert" hidden></p>
    <div class="pa-cv-btns"><button class="btn btn-red" type="submit">Save</button>
      <button type="button" class="btn btn-outline" data-cvpdf>⬇ PDF</button>
      <button type="button" class="btn btn-outline" data-cvpreview>Preview</button></div>
    <div class="pa-cv-share"><p class="pa-lab" style="margin:16px 0 4px">Share with college coaches</p>
      ${link ? `<div class="pa-cv-link"><input readonly value="${esc(link)}" aria-label="Share link"><button type="button" class="btn btn-sm btn-red" data-cvcopy>Copy</button></div>
        <p class="muted-s">Anyone with this link can see the resume. It isn't listed or searchable. <button type="button" class="link-btn" data-cvoff>Turn off link</button></p>`
      : `<p class="muted-s">Make a private link to email or text to college coaches. It always shows the latest results.</p><button type="button" class="btn btn-outline btn-sm" data-cvon>🔗 Make share link</button>`}</div>`
    : `<p class="muted">Only ${esc(a.firstName)}'s family and coaches can change this resume.</p><div class="pa-cv-btns"><button type="button" class="btn btn-outline" data-cvpreview>Preview</button></div>`}
    <p class="muted-s" data-cvok hidden></p>
  </form>`;
}
function cvFromForm() {
  const f = document.querySelector("#pa-cv-dlg form"); if (!f || !f.elements.grad) return cvState.cfg;
  const c = { ...cvState.cfg };
  c.grad = /^\d{4}$/.test(f.elements.grad.value) ? f.elements.grad.value : "";
  c.show = Object.fromEntries(CV_SECTIONS.map(([k]) => [k, !!(f.elements["cv-" + k] || {}).checked]));
  c.videos = [0, 1].map((i) => String(f.elements["vid" + i].value || "").trim()).filter(Boolean);
  if (coachView && f.elements.coachNote) { c.coachNote = f.elements.coachNote.value.trim().slice(0, 600); c.coachName = f.elements.coachName.value.trim().slice(0, 60); }
  return c;
}
async function cvSave(c) {
  const a = kids.find((k) => k.id === cvState.id);
  const bad = (c.videos || []).find((u) => !/^https:\/\/\S+$/i.test(u));
  if (bad) throw new Error("Video links need to start with https://");
  const rec = { grad: c.grad || "", show: c.show || { ...CV_DEFAULT }, videos: (c.videos || []).slice(0, 3), token: c.token || "", by: String(viewer.email || "").toLowerCase(), at: serverTimestamp() };
  if (coachView) { rec.coachNote = c.coachNote || ""; rec.coachName = c.coachName || ""; rec.coachBy = String(viewer.email || "").toLowerCase(); }
  await setDoc(doc(db, "resumes", a.id), rec, { merge: true });
  const saved = { ...cvState.cfg, ...rec, at: true };
  if (saved.token) await setDoc(doc(db, "cv", saved.token), { rid: a.id, json: JSON.stringify(compileCV(a, historyFor(a), saved)), at: serverTimestamp() });
  cvState.cfg = saved; cvCfg.set(a.id, saved);
}
async function cvWindow(a, c, print) {
  const { cvHTML, CV_CSS } = await cvLib();
  const w = window.open("", "_blank");
  if (!w) return false;
  const d = compileCV(a, historyFor(a), c);
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(d.name)} · Archery resume</title><meta name="viewport" content="width=device-width, initial-scale=1">
    <link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700;800&family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
    <style>body{margin:0;background:#e9e9e9}.cvp{margin:16px auto;box-shadow:0 10px 40px #0002}.cv-bar{text-align:center;padding:12px;font:600 14px Inter,sans-serif}.cv-bar button{background:#C8102E;color:#fff;border:0;border-radius:8px;padding:9px 16px;font:700 14px Inter,sans-serif;cursor:pointer}${CV_CSS}</style></head>
    <body><div class="cv-bar cv-noprint"><button onclick="print()">⬇ Save as PDF / Print</button></div>${cvHTML(d)}${print ? `<script>document.fonts&&document.fonts.ready?document.fonts.ready.then(()=>setTimeout(()=>print(),300)):setTimeout(()=>print(),800)<\/script>` : ""}</body></html>`);
  w.document.close();
  return true;
}
function openCv(id, previewOnly) {
  const a = kids.find((k) => k.id === id); if (!a) return;
  cvState = { id, cfg: { ...(cvCfg.get(id) || {}) } };
  if (previewOnly) { cvWindow(a, cvState.cfg, false); return; }
  let dlg = document.getElementById("pa-cv-dlg");
  if (!dlg) {
    dlg = document.createElement("dialog"); dlg.id = "pa-cv-dlg"; dlg.className = "pa-sheet";
    const say = (m, bad) => { const x = dlg.querySelector(bad ? "[data-cverr]" : "[data-cvok]"), o = dlg.querySelector(bad ? "[data-cvok]" : "[data-cverr]"); if (o) o.hidden = true; if (x) { x.textContent = m; x.hidden = false; } };
    dlg.addEventListener("click", async (e) => {
      const a2 = kids.find((k) => k.id === cvState.id);
      if (e.target.closest("[data-cvclose]")) { dlg.close(); render(); return; }
      if (e.target.closest("[data-cvpreview]")) { if (!(await cvWindow(a2, cvFromForm(), false))) say("Your browser blocked the new window. Allow pop-ups for teamspiderx.com.", true); return; }
      if (e.target.closest("[data-cvpdf]")) { if (!(await cvWindow(a2, cvFromForm(), true))) say("Your browser blocked the new window. Allow pop-ups for teamspiderx.com.", true); else say("In the print window, choose “Save as PDF”."); return; }
      if (e.target.closest("[data-cvcopy]")) { const i = dlg.querySelector(".pa-cv-link input"); try { await navigator.clipboard.writeText(i.value); say("✓ Link copied."); } catch { i.select(); say("Press Ctrl+C (or ⌘C) to copy."); } return; }
      const on = e.target.closest("[data-cvon]"), off = e.target.closest("[data-cvoff]");
      if (on || off) {
        const b = on || off; b.disabled = true;
        try {
          const c = cvFromForm();
          if (on) { const r = crypto.getRandomValues(new Uint8Array(16)), A = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"; c.token = [...r].map((n) => A[n % A.length]).join(""); }
          else { const t = c.token; c.token = ""; if (t) await deleteDoc(doc(db, "cv", t)); }
          await cvSave(c); cvDraw(); say(on ? "✓ Share link made. Copy it and send it to college coaches." : "Share link turned off. Anyone who had it can no longer open the resume.");
        } catch (ex) { b.disabled = false; say("Couldn't save: " + (ex && ex.message ? ex.message : "try again"), true); }
      }
    });
    dlg.addEventListener("submit", async (e) => {
      e.preventDefault();
      const b = e.target.querySelector('button[type="submit"]'); b.disabled = true;
      try { await cvSave(cvFromForm()); cvDraw(); say("✓ Saved."); }
      catch (ex) { b.disabled = false; say(ex && ex.message && /https/.test(ex.message) ? ex.message : "Couldn't save. Check your connection and try again.", true); logSaveFail(ex); }
    });
    document.body.appendChild(dlg);
  }
  cvDraw(); dlg.showModal();
}
document.addEventListener("click", (e) => {
  const o = e.target.closest("[data-cvopen]"); if (o) { openCv(o.dataset.cvopen); return; }
  const p = e.target.closest("[data-cvprev]"); if (p) openCv(p.dataset.cvprev, true);
});

function render() {
  if (coachHome) return renderCoach();
  const a = kids[cur];
  const histAll = historyFor(a), bs = bowState(a, histAll), hist = bs.list;
  multiBowNow = bs.multi;
  const progs = ["indoor", "outdoor"];
  if (!program) program = (hist[0] || {}).program || (lvl(a.pinOutdoor) > lvl(a.pinIndoor) ? "outdoor" : "indoor");
  const inProg = hist.filter((h) => h.program === program);
  const seasons = [...new Set(inProg.map((h) => h.season).filter(Boolean))].sort().reverse();
  if (seasonSel !== "all" && !seasons.includes(seasonSel)) seasonSel = seasons[0] || "all";
  const mine = inProg.filter((h) => seasonSel === "all" || h.season === seasonSel);
  const scored = mine.filter((h) => h.perRound != null).slice().reverse();
  const scale = program === "outdoor" ? 360 : 300;
  // By organization: one row per org shot in this program (any season). Season best + average follow the season
  // filter; the personal record is all-time. Orgs not shot in the chosen season stay listed, dimmed, with their PR.
  const orgRow = (o) => {
    const ever = inProg.filter((h) => h.org === o.id), everScored = ever.filter((h) => h.bestRound != null);
    const list = scored.filter((h) => h.org === o.id);
    const pr = everScored.length ? everScored.reduce((m, h) => (h.bestRound > m.bestRound || (h.bestRound === m.bestRound && (+h.xs || 0) > (+m.xs || 0)) ? h : m), everScored[0]) : null;
    const prXs = pr && pr.rounds === 1 && pr.xs ? ` · ${pr.xs}${o.id === "asa" || o.id === "hlsr3d" ? " 12s" : "X"}` : "";
    const last = ever.reduce((m, h) => (String(h.date) > m ? String(h.date) : m), "");
    const lastTxt = last ? parseYmd(last).toLocaleDateString("en-US", { month: "short", year: "numeric" }) : "";
    const open = orgOpen === o.id;
    let best = null, avg = null, sub = "", guessed = false;
    if (list.length) {
      const b = list.reduce((m, h) => (h.bestRound > m.bestRound ? h : m), list[0]);
      const totalRounds = list.reduce((t, h) => t + h.rounds, 0);
      best = b.bestRound; avg = one(list.reduce((t, h) => t + h.perRound * h.rounds, 0) / totalRounds);
      guessed = list.some((h) => !h.exact);
      const xsList = list.filter((h) => h.xs != null && h.xs !== "");
      const xsTotal = ["nfaa", "tfaa", "sywab", "vegas", "s3da", "asa", "4h", "hlsr", "hlsr3d"].includes(o.id) && xsList.length ? xsList.reduce((t, h) => t + (+h.xs || 0), 0) : null;
      sub = `${o.id === "hlsr3d" ? "Qualifying + finals" : `Out of ${b.rmax}`}${xsTotal != null ? ` · ${xsTotal} ${o.id === "asa" || o.id === "hlsr3d" ? "12s" : "X's"}` : ""}${guessed ? " · *total split evenly" : ""}`;
    } else sub = lastTxt ? `Last shot ${lastTxt}` : "No scores yet";
    return `<div class="pa-orow${list.length ? "" : " is-dim"}${open ? " is-open" : ""}" style="--oc:${o.color}">
      <button type="button" class="pa-orow-btn" data-org="${o.id}" aria-expanded="${open}" aria-controls="pa-orgpanel">
        <span class="pa-orow-name"><i class="pa-odot"></i><span><b>${esc(o.name)}</b><small>${esc(sub)}</small></span></span>
        <span class="pa-orow-n" data-l="Season best">${best ?? "—"}</span>
        <span class="pa-orow-n" data-l="Average">${avg ?? "—"}</span>
        <span class="pa-orow-pr" data-l="Personal record">${pr ? `<b>${pr.bestRound}</b><small>${esc(pr.name)}${prXs} · ${esc(fmtDate(parseYmd(pr.date)))}${isRecent(pr.date) ? ` <span class="pa-newpr">New PR</span>` : ""}</small>` : "—"}</span>
        <span class="pa-orow-n pa-orow-ev" data-l="Events">${ever.length}</span>
        <span class="pa-orow-chev" aria-hidden="true">${open ? "▴" : "▾"}</span>
      </button></div>`;
  };
  const orgsHere = ORGS.filter((o) => inProg.some((h) => h.org === o.id));
  const activeOrgs = orgsHere.filter((o) => scored.some((h) => h.org === o.id));
  const idleOrgs = orgsHere.filter((o) => !activeOrgs.includes(o));
  const panelAfter = (o) => orgOpen === o.id ? orgPanel(o, inProg.filter((h) => h.org === o.id && (orgAll || seasonSel === "all" || h.season === seasonSel || !scored.some((x) => x.org === o.id))), seasonSel === "all" ? "all seasons" : `the ${seasonSel} season`) : "";
  const orgTable = orgsHere.length ? `<div class="pa-otable">
      <div class="pa-orow pa-orow-hd" aria-hidden="true"><span>Organization</span><span>Season best</span><span>Average</span><span>Personal record (all time)</span><span>Events</span><span></span></div>
      ${activeOrgs.map((o) => orgRow(o) + panelAfter(o)).join("")}
      ${idleOrgs.length ? `<div class="pa-orow-sep">${seasonSel === "all" ? "No score yet" : "Not shot this season"}</div>${idleOrgs.map((o) => orgRow(o) + panelAfter(o)).join("")}` : ""}
    </div>` : "";
  const podiums = mine.filter((h) => h.podium).length;
  if (orgOpen && orgOpen !== "practice" && orgOpen !== "league" && !orgsHere.some((o) => o.id === orgOpen)) orgOpen = "";
  const stat = (lab, big, small, cls = "") => `<div class="pa-stat"><span class="pa-lab">${lab}</span><span class="pa-big">${big ?? "—"}</span><span class="muted-s ${cls}">${small}</span></div>`;
  const pre = (page) => `data-go="${page}"`;

  const shown = tableAll ? mine : mine.slice(0, 5);
  root.innerHTML = `
  <div class="pa-top">
    ${bellHTML()}<div><p class="eyebrow">${coachView ? "Coach preview · what this parent sees" : "Parents"}</p><h1 class="h2">My Archers</h1>
      <p class="pa-tagline">Next-gen archer management for SPIDERx families</p>
      <p class="muted">${coachView ? "" : `Signed in as ${esc(viewer.email)} · `}<button type="button" class="link-btn" data-signout>Sign out</button></p></div>
    <div class="pa-tabs" role="tablist" aria-label="Choose archer or family">${kids.map((k, i) => `<button type="button" role="tab" aria-selected="${i === cur && !["family", "trips", "gear", "coach"].includes(paTab)}" data-kid="${i}">${esc(k.firstName)}${isAdultRec(k) ? " · adult" : ""}${flagImg(k.state)}${!coachView && finMissing(k).length ? `<i class="pa-fin-dot" title="Info missing"></i>` : ""}</button>`).join("")}<button type="button" role="tab" class="pa-famtab" aria-selected="${paTab === "family"}" data-patab="family"><span aria-hidden="true">👪</span> Family</button>${coachView ? "" : `<button type="button" role="tab" class="pa-geartab" aria-selected="${paTab === "gear"}" data-patab="gear"><span aria-hidden="true">🏷️</span> Gear Swap<span class="pa-tabdot" id="pa-tab-gdot"${gearN ? "" : " hidden"}></span></button>`}${!coachView && (amStaff || amCoach) ? `<button type="button" role="tab" class="pa-coachtab" aria-selected="${paTab === "coach"}" data-patab="coach"><span aria-hidden="true">🧑‍🏫</span> Coach</button>` : ""}${coachView ? "" : `<button type="button" role="tab" class="pa-triptab" aria-selected="${paTab === "trips"}" data-patab="trips"><span aria-hidden="true">🗓</span> My tournaments</button>`}</div>
  </div>
  ${coachView ? "" : `<div id="pa-install" class="pa-inst" hidden></div>${pushAskBlock()}`}
  ${expiryAlert()}
  ${memNumAlert()}
  ${gearAlert()}
  ${tabBar()}
  ${renewBox()}

  ${finishCard(a)}
  ${finOn(a) && !bdayEdit ? "" : birthdayBlock(a)}
  ${finOn(a) && !waEdit ? "" : whatsappBlock(a)}
  ${ageUpBlock(a)}
  ${parentOkBlock()}
  <div data-pt="family">${membershipBlock()}</div>
  <div class="pa-layout">
    <aside class="pa-side" aria-label="About ${esc(a.firstName)}">
      <div class="pa-card" data-pt="overview">${cardFor(a)}
        <div class="pa-card-acts"><button type="button" class="btn btn-outline btn-sm" ${pre("photo")}>Send a new photo</button></div></div>
      <div data-pt="overview">${accBox(a)}${memNumsCard(a)}</div>
      <div data-pt="family" class="pa-side-group">
      ${whatsappSide(a)}
      ${parentInvite()}
      </div>
      <div class="pa-box pa-side-box" data-pt="goals">
        <h2 class="pa-lab">Pins &amp; teams</h2>
        <ul class="pa-pins">${pinsBlock(a)}</ul>
        ${pickupSide(a)}
      </div>
      <div class="pa-box pa-side-box pa-addbox" data-pt="scores">
        <h2 class="pa-lab">Add a score</h2>
        ${coachView ? `<p class="muted-s">Families add tournaments, league nights, practice and pin shoot scores here. Tournaments and pins go to you to approve.</p>` : `
        <button type="button" class="btn ${addPanel === "tournament" ? "btn-outline" : "btn-red"}" data-addpanel="tournament" aria-expanded="${addPanel === "tournament"}">+ Tournament</button>
        <button type="button" class="btn ${addPanel === "league" ? "btn-red" : "btn-outline"}" data-addpanel="league" aria-expanded="${addPanel === "league"}">+ League</button>
        <button type="button" class="btn ${addPanel === "practice" ? "btn-red" : "btn-outline"}" data-addpanel="practice" aria-expanded="${addPanel === "practice"}">+ Practice</button>
        <button type="button" class="btn ${addPanel === "pin" ? "btn-red" : "btn-outline"}" data-addpanel="pin" aria-expanded="${addPanel === "pin"}">+ Pin shoot</button>
        <p class="muted-s">New pins and photos go to your coach to approve first.</p>`}
      </div>
    </aside>

    <div class="pa-main">
      ${addPanel === "tournament" ? `<div id="pa-addwrap">${addTournamentBlock(a)}</div>` : addPanel === "practice" ? `<div id="pa-addwrap">${practiceBlock(a)}</div>` : addPanel === "league" ? `<div id="pa-addwrap">${leagueBlock(a)}</div>` : addPanel === "me" ? `<div id="pa-addwrap">${parentForm()}</div>` : addPanel === "pin" ? `<div id="pa-addwrap">${pinPanel(a, histAll)}</div>` : addPanel === "pickup" ? `<div id="pa-addwrap">${pickupForm(a)}</div>` : ""}

      <div data-pt="trips">${tripsBlock()}</div>
      <div data-pt="setup">${setupBlock(a)}</div>
      <div data-pt="family">${familyArchers()}</div>
      <div data-pt="overview">${newBoxHTML()}${resumeCard(a)}${homeChalCard(a)}${yearStatsBlock(a, histAll)}${latestBlock(histAll)}</div>
      <section class="pa-sec" data-pt="goals" aria-labelledby="pa-glance-h">
        <div class="pa-sec-h"><h2 class="pa-h2" id="pa-glance-h">Goals &amp; challenges</h2></div>
        ${bowSwitch(bs)}
        ${goalsBlock(a, hist)}
        ${challengesBlock(a)}
      </section>
      <section class="pa-sec" data-pt="scores" aria-labelledby="pa-scores-h">
        <div class="pa-sec-h"><h2 class="pa-h2" id="pa-scores-h">Scores</h2><span class="muted-s">These filters apply to everything below.</span></div>
        ${bowSwitch(bs)}
        <div class="pa-filterbar">
          <div class="pa-seg" role="group" aria-label="Indoor or outdoor">${progs.map((p) => `<button type="button" aria-pressed="${p === program}" data-prog="${p}">${p === "indoor" ? "Indoor" : "Outdoor"}<small>${hist.filter((h) => h.program === p).length}</small></button>`).join("")}</div>
          ${seasons.length ? `<div class="pa-chips" role="group" aria-label="Season">${[...seasons, "all"].map((x) => `<button type="button" aria-pressed="${x === seasonSel}" data-season="${x}">${x === "all" ? "All seasons" : `${x} season`}</button>`).join("")}</div>` : ""}
        </div>
        <p class="muted-s pa-summary">${mine.length} ${program} tournament${mine.length === 1 ? "" : "s"} · ${podiums} podium${podiums === 1 ? "" : "s"} (top 3). Scores are per round, so a 2-round (600) or 4-round (1200) event compares with a single 300.</p>
        <div class="pa-box pa-obox">
          <div class="pa-chart-head"><h3 class="pa-h3">By organization · ${program}</h3><span class="muted-s">Per round · tap a row for its tournaments</span></div>
          ${orgTable || `<p class="muted">No ${program} tournament scores yet.</p>`}
          <p class="muted-s">Season best and average follow the season you pick. Personal record is the best single round ever, and Events counts every season.${PR_DAYS ? ` “New PR” stays for ${PR_DAYS} days.` : ""}</p>
        </div>
        <h3 class="pa-h3 pa-pl-h">Practice &amp; league · ${program}</h3>
        <div class="pa-orgs">${practiceCard(a)}${leagueCard(a)}</div>
        ${orgOpen === "practice" ? practicePanel(a) : orgOpen === "league" ? leaguePanel(a) : ""}

        <div class="pa-box">
          <div class="pa-chart-head"><h3 class="pa-h3">${tableAll ? "All" : "Latest"} ${program} tournaments</h3>
            ${mine.length > 5 ? `<button type="button" class="link-btn" data-tableall aria-expanded="${tableAll}">${tableAll ? "Show latest 5 ▲" : `Show all ${mine.length} ▼`}</button>` : ""}</div>
      ${mine.length ? `<div class="pa-scroll"><table class="pa-table"><thead><tr><th>Date</th><th>Tournament</th><th>Org</th><th>Division</th><th class="num">Score</th><th class="num">Xs</th><th class="num">Place</th></tr></thead><tbody>
        ${shown.map((h) => { const needR = !h.manual && !coachView && h.rounds > 1 && (!h.rs || h.famFix); return `<tr><td class="muted-s">${esc(fmtDate(parseYmd(h.date)))}</td><td>${h.manual ? `<strong>${esc(h.name)}</strong> <span class="pa-mine">Entered by family</span>${h.location ? `<br><span class="muted-s">${esc(h.location)}</span>` : ""}${coachView ? "" : ` <button type="button" class="link-btn" data-editlog="${esc(h.id)}">Edit</button>`} <button type="button" class="link-btn danger" data-dellog="${esc(h.id)}">Delete</button>` : `<a href="results.html?t=${encodeURIComponent(h.id)}">${esc(h.name)}</a>`}${h.live ? ` <span class="pa-live">Live</span>` : ""}${needR ? `<br><button type="button" class="link-btn pa-rfam-btn" data-rfam="${esc(h.tid)}" aria-expanded="${rfamOpen === h.tid}">${h.famFix ? "✎ Change round scores" : "✎ Enter round scores"}</button>` : ""}${!coachView && midFace(h) ? `<br><button type="button" class="link-btn pa-rfam-btn" data-midopen="${esc(h.midKey)}" aria-expanded="${midOpen === h.midKey}">${h.midFam ? `✎ Change ${midFace(h).label} (${h.midFam.n})` : `✎ Enter ${midFace(h).label}`}</button>` : ""}</td><td><span class="pa-orgtag" style="--oc:${ORG[h.org].color}">${esc(ORG[h.org].name)}</span></td><td class="muted-s">${esc(h.cat)}</td>
          <td class="num"><span class="pa-score">${h.score ?? "—"}</span>${h.rs ? `<br><span class="muted-s">${h.rs.join(" + ")}</span>${h.famFix ? `<br><span class="pa-mine">Manual entry</span>` : ""}` : h.rounds > 1 ? `<br><span class="muted-s">${h.rounds} rounds · ~${h.perRound} each</span>` : ""}</td><td class="num">${h.xs ?? ""}</td><td class="num${h.podium ? " pa-gold" : ""}">${esc(h.place)}</td></tr>${needR && rfamOpen === h.tid ? `<tr class="pa-rfam-row"><td colspan="7">
            <form class="pa-rfamform" data-tid="${esc(h.tid)}" data-total="${h.score}" data-date="${esc(h.date)}" data-program="${h.program}" data-old="${esc(h.famFix || "")}">
              <strong class="pa-rfam-lab">Round scores for ${esc(h.name)}</strong>
              <span class="muted-s pa-rfam-lab">They must add up to the published total of <strong>${h.score}</strong>.</span>
              <span class="pa-rfam-ins">${Array.from({ length: h.rounds }, (_, i) => `<label><span class="muted-s">Round ${i + 1}</span><input type="number" min="0" max="720" inputmode="numeric" aria-label="Round ${i + 1} score" value="${h.famFix ? h.rs[i] : ""}"></label>`).join("")}</span>
              <span class="pa-rfam-sum muted-s" aria-live="polite"></span>
              <span class="pa-rfam-acts"><button class="btn btn-red btn-sm" type="submit">Save</button><button type="button" class="link-btn" data-rfam="${esc(h.tid)}">Cancel</button></span>
              <span class="pa-rfam-err" role="alert"></span></form></td></tr>` : ""}${!coachView && midFace(h) && midOpen === h.midKey ? midForm(h) : ""}`; }).join("")}
      </tbody></table></div>` : `<p class="muted">No ${program} tournaments yet.</p>`}
          <div class="pa-results-cta">
            <button type="button" class="btn ${allOpen ? "btn-outline" : "btn-red"} btn-sm" data-allopen aria-expanded="${allOpen}" aria-controls="pa-all">${allOpen ? "Hide every event" : `Every event, all orgs &amp; seasons (${histAll.length})`}</button>
            <a class="btn btn-outline btn-sm" href="results.html">Team results →</a></div>
        </div>
        ${allOpen ? allEventsBlock(histAll) : ""}
        <details class="pa-fold" data-fold="yoy"${folds.yoy ? " open" : ""}><summary><span class="pa-h3">Year over year</span><span class="muted-s">The same event across years</span></summary>${yoyBlock(hist)}</details>
        ${(() => { const g = gapBlock(a, hist); return g ? `<details class="pa-fold" data-fold="gap"${folds.gap ? " open" : ""}><summary><span class="pa-h3">Practice vs. tournament</span><span class="muted-s">Do nerves cost points?</span></summary>${g}</details>` : ""; })()}
      </section>
    </div>
  </div>
  ${coachView ? "" : `<div data-pt="gear">${gearBlock()}</div>`}
  ${!coachView && (amStaff || amCoach) && paTab === "coach" ? `<div data-pt="coach">${coachLinks()}</div>` : ""}
  <div data-pt="family">${cardOrdersBlock()}</div>
  ${coachView ? "" : `<div data-pt="family">${alertsBox()}</div>`}`;
  root.dataset.patab = paTab;
  fillPacket();
  installOffer();
  pushRefresh();
  appSync();
  gearMount();
  if (appLogParam && !window.__appLogDone) { window.__appLogDone = true; history.replaceState(null, "", location.pathname); if (["practice", "league", "tournament", "pin"].includes(appLogParam)) openLog(appLogParam); }
}
// Scores can only be saved by a parent signed in with the emailed link (that confirms the email).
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
/* Family changes to an archer go in a small famedits record (checked on its own by the rules); the alerts service
   copies it onto the roster record. If that's refused (a coach, say), the old direct write is tried. */
const FAM_SYNC = "https://spx-alerts-435362402938.us-central1.run.app/famsync";
async function famSave(rid, kind, v, direct) {
  if (coachView) return direct();
  let ref;
  try { ref = await addDoc(collection(db, "famedits"), { rid, kind, v, by: myEmail(), at: serverTimestamp() }); }
  catch (ex) { if (ex && ex.code === "permission-denied") return direct(); throw ex; }
  try { await fetch(FAM_SYNC, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (await viewer.getIdToken()) }, body: JSON.stringify({ ids: [ref.id] }) }); }
  catch { /* the hourly sweep copies it */ }
}
/* A refused save is written to savefails so coaches see it in their Inbox the same day (not when a parent sends a screenshot). */
let lastAct = "";
document.addEventListener("submit", (e) => { const f = e.target; lastAct = f.id || f.getAttribute("data-form") || f.className.split(" ")[0] || "form"; }, true);
document.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) lastAct = (b.form && b.form.id) || b.id || Object.keys(b.dataset)[0] || (b.textContent || "").trim().slice(0, 30); }, true);
let sfSent = 0;
function logSaveFail(ex) {
  if (!viewer || coachView || sfSent >= 5 || !ex || ex.code !== "permission-denied") return;
  sfSent++;
  addDoc(collection(db, "savefails"), { uid: viewer.uid, email: String(viewer.email || "").toLowerCase(), verified: viewer.emailVerified !== false,
    where: String(lastAct).slice(0, 60), code: String(ex.code).slice(0, 40), msg: String(ex.message || "").slice(0, 300),
    archers: kids.map((k) => k.id).slice(0, 10), page: "myarchers", at: serverTimestamp() }).catch(() => {});
}
const saveError = (ex) => (logSaveFail(ex), ex && ex.code === "permission-denied")
  ? (viewer && viewer.emailVerified === false
    ? "This login can't save scores. Sign out, then sign in again with the emailed link."
    : "That isn't allowed for this archer. Ask a coach to check the parent email on the roster.")
  : "That didn't save. Please try again.";
/* ---------- add a tournament ---------- */
const BOWS = ["Compound", "Recurve", "Barebow", "Fixed Pins / Bowhunter", "Traditional", "Other"];
const todayYmd = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
let addMode = "find", found = [], sentNote = "", editingId = null, addPanel = "", tableAll = false;
const folds = { yoy: false, gap: false };
function addTournamentBlock(a) {
  if (coachView) return `<section class="pa-box"><h2 class="pa-h2">Add a tournament</h2><p class="muted-s">Parents can send a tournament with live scoring or enter scores themselves. Both wait in Coaches → Tournaments for approval.</p></section>`;
  const opt = (v, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(v)}</option>`;
  return `<section class="pa-box pa-add" aria-labelledby="pa-add-h">
    <div class="pa-chart-head"><h2 class="pa-h2" id="pa-add-h">${editingId ? "Edit tournament" : "Add a tournament"}</h2><button type="button" class="link-btn" data-closeadd>Close ✕</button></div>
    <div class="pa-seg pa-seg-s" role="group" aria-label="How to add">
      <button type="button" aria-pressed="${addMode === "find"}" data-addmode="find">Find it (live scoring)</button>
      <button type="button" aria-pressed="${addMode === "manual"}" data-addmode="manual">No live scoring? Enter it</button>
      <button type="button" aria-pressed="${addMode === "upcoming"}" data-addmode="upcoming">Upcoming (registration link)</button></div>
    ${sentNote ? `<p class="pa-sent" role="status">${sentNote}</p>` : ""}
    ${addMode === "upcoming" ? `
      <p class="muted-s">Know about a tournament the team should go to? Send it with the registration link. A coach checks it, then it shows on the Tournaments page for every family.</p>
      <form id="pa-upcoming" class="pa-form" novalidate>
        <label class="field pa-wide"><span>Tournament name</span><input name="name" required maxlength="120"></label>
        <label class="field"><span>Start date</span><input name="start" type="date" required min="${todayYmd()}"></label>
        <label class="field"><span>End date (optional)</span><input name="end" type="date" min="${todayYmd()}"></label>
        <label class="field"><span>Location</span><input name="place" maxlength="120" placeholder="Range, city"></label>
        <label class="field"><span>Organization</span><select name="org">${["USA Archery", "TSAA", "TFAA", "NFAA", "ASA", "Vegas", "Lancaster", "Texas Ringer", "4-H", "HLSR Target", "HLSR 3D", "Other"].map((o) => `<option>${o}</option>`).join("")}</select></label>
        <label class="field pa-wide"><span>Registration link</span><input name="link" type="url" required maxlength="500" placeholder="https://…"></label>
        <label class="field pa-wide"><span>Notes for the coaches (optional)</span><input name="notes" maxlength="300" placeholder="Divisions, deadlines, anything useful"></label>
        <p class="join-error pa-wide" id="pa-upcoming-err" role="alert" hidden></p>
        <button class="btn btn-red pa-wide" type="submit">Send to the coaches</button></form>`
    : addMode === "find" ? `
      <p class="muted-s">Search Between Ends and Eyes on Score. When you pick one, it goes to the coaches to approve. Then it's added to the Results page with every SPIDERx archer's score, not just ${esc(a.firstName)}'s.</p>
      <form id="pa-find" class="pa-findform" novalidate>
        <label class="field"><span>Tournament name or results link</span><input name="q" required maxlength="200" placeholder="e.g. JOAD Indoor Nationals"></label>
        <button class="btn btn-red" type="submit" id="pa-find-go">Search</button></form>
      <ul class="pa-found" id="pa-found">${found.map((t, i) => `<li><div><strong>${esc(t.name)}</strong><span class="muted-s">${esc(t.startDate)}${t.location ? ` · ${esc(t.location)}` : ""} · ${esc(t.label)}</span></div><button type="button" class="btn btn-outline btn-sm" data-sendt="${i}">Add this one</button></li>`).join("")}</ul>`
    : `
      <p class="muted-s">For shoots without live scoring. Only your family and the coaches see these.</p>
      <form id="pa-manual" class="pa-form" novalidate>
        <label class="field pa-wide"><span>Tournament name</span><input name="name" required maxlength="120"></label>
        <label class="field"><span>Date</span><input name="date" type="date" required max="${todayYmd()}"></label>
        <label class="field"><span>Location</span><input name="location" maxlength="120" placeholder="City or range"></label>
        <label class="field pa-wide"><span>Link to the posted results</span><input name="link" type="url" maxlength="500" placeholder="https://… (where the scores are posted online)"></label>
        <label class="field"><span>Indoor or outdoor</span><select name="program">${["indoor", "outdoor"].map((v) => `<option value="${v}"${v === program ? " selected" : ""}>${v === "indoor" ? "Indoor" : "Outdoor"}</option>`).join("")}</select></label>
        <label class="field"><span>Organization</span><select name="org">${ORGS.map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join("")}</select></label>
        <label class="field"><span>Bow type</span><select name="bow">${BOWS.map((b) => opt(b, /recurve/i.test(a.bow || "") ? "Recurve" : /barebow/i.test(a.bow || "") ? "Barebow" : /fixed|hunter/i.test(a.bow || "") ? "Fixed Pins / Bowhunter" : "Compound")).join("")}</select></label>
        <label class="field"><span>Division</span><input name="division" maxlength="60" placeholder="e.g. U15 Male"></label>
        <fieldset class="pa-rounds pa-wide"><legend>Score for each round (leave extra boxes empty)</legend>
          ${[1, 2, 3, 4].map((n) => `<label class="field"><span>Round ${n}</span><input name="r${n}" type="number" inputmode="numeric" min="0" max="1440"${n === 1 ? " required" : ""}></label>`).join("")}</fieldset>
        <label class="field"><span>Place</span><input name="place" type="number" min="1" max="999" inputmode="numeric"></label>
        <label class="field"><span>Out of how many archers (optional)</span><input name="of" type="number" min="1" max="9999" inputmode="numeric"></label>
        <label class="field"><span>Total X's (optional)</span><input name="xs" type="number" min="0" max="999" inputmode="numeric"></label>
        <p class="join-error pa-wide" id="pa-manual-err" role="alert" hidden></p>
        <button class="btn btn-red pa-wide" type="submit">${editingId ? "Save changes" : "Save tournament"}</button>${editingId ? `<button class="btn btn-outline pa-wide" type="button" data-canceledit>Cancel editing</button>` : ""}</form>`}
  </section>`;
}
async function findTournaments(q) {
  const out = [];
  const be = q.match(/betweenends\.com\/[^\s]*?(\d{3,})/i) || q.match(/tournament\/(\d+)/i);
  const eos = q.match(/(?:register|tournaments?|scoreboard|live)\/(\d+)/i);
  const nq = q.toLowerCase();
  await Promise.all([
    (async () => {
      try {
        const list = await (await fetch(`${BE_API}/tournaments/`)).json();
        list.filter((t) => be ? String(t.id) === be[1] : String(t.tournament_name || "").toLowerCase().includes(nq))
          .forEach((t) => out.push({ source: "be", extId: String(t.id), name: t.tournament_name, startDate: t.start_date || "", location: t.location || "", label: "Between Ends" }));
      } catch { /* */ }
    })(),
    (async () => {
      if (be) return;
      try {
        for (const status of ["live", "completed"]) {
          const d = await eosGet(`/tournaments/public?status=${status}&search=${encodeURIComponent(eos ? "" : q)}&page=1&limit=20`).catch(() => null);
          (d && d.items || []).filter((t) => !eos || String(t.id) === eos[1])
            .forEach((t) => out.push({ source: t.source === "archive" ? "eosa" : "eos", extId: String(t.id), name: t.tournamentName, startDate: String(t.startDate || "").slice(0, 10), location: t.venue || t.clubName || "", label: t.source === "archive" ? "Eyes on Score (archive)" : "Eyes on Score" }));
        }
      } catch { /* */ }
    })()
  ]);
  const seen = new Set();
  return out.filter((t) => { const k = t.source + t.extId; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((x, y) => (y.startDate || "").localeCompare(x.startDate || "")).slice(0, 15);
}
root.addEventListener("submit", async (e) => {
  const a = kids[cur];
  if (e.target.classList.contains("pa-rfamform")) {
    e.preventDefault();
    const f = e.target, err = f.querySelector(".pa-rfam-err");
    const vals = [...f.querySelectorAll("input")].map((i) => i.value === "" ? NaN : Math.round(+i.value));
    const total = +f.dataset.total, sum = vals.reduce((t, n) => t + n, 0);
    if (vals.some((n) => !(n >= 0))) { err.textContent = "Enter a score for every round."; return; }
    if (sum !== total) { err.textContent = `Those add up to ${sum}, but the total is ${total}.`; return; }
    try {
      await addDoc(collection(db, "archerlog"), {
        rosterId: a.id, email: String(viewer.email).toLowerCase(), type: "rounds", tid: f.dataset.tid, program: f.dataset.program,
        date: /^\d{4}-\d{2}-\d{2}$/.test(f.dataset.date) ? f.dataset.date : todayYmd(), rounds: vals, createdAt: serverTimestamp()
      });
      if (f.dataset.old) await deleteDoc(doc(db, "archerlog", f.dataset.old)).catch(() => {});
      logs = await loadLogs();
      rfamOpen = "";
      render();
    } catch (ex) { err.textContent = saveError(ex); }
    return;
  }
  if (e.target.id === "pa-find") {
    e.preventDefault();
    const q = e.target.elements.q.value.trim();
    if (q.length < 3) return;
    $("#pa-find-go").disabled = true; $("#pa-find-go").textContent = "Searching…";
    found = await findTournaments(q);
    sentNote = found.length ? "" : "No live-scoring tournament matched. Try fewer words, or enter it yourself.";
    render();
  }
  if (e.target.id === "pa-manual") {
    e.preventDefault();
    const f = e.target.elements, err = $("#pa-manual-err");
    const int = (v) => (v === "" ? null : Math.round(+v));
    const rounds = [f.r1, f.r2, f.r3, f.r4].map((x) => int(x.value)).filter((n) => n != null && n >= 0);
    const bad = (m) => { err.textContent = m; err.hidden = false; };
    if (!f.name.value.trim()) return bad("Please enter the tournament name.");
    if (!f.date.value) return bad("Please enter the date.");
    if (!rounds.length || rounds.some((n) => n > 1440)) return bad("Please enter a score for at least one round.");
    const place = int(f.place.value), of = int(f.of.value), xs = int(f.xs.value);
    if (xs != null && (xs < 0 || xs > 999)) return bad("X's should be a number from 0 to 999.");
    const link = f.link.value.trim();
    if (link && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(link)) return bad("The results link should start with https://");
    try {
      await addDoc(collection(db, "archerlog"), { ...(link ? { link: link.slice(0, 500) } : {}),
        rosterId: a.id, email: String(viewer.email).toLowerCase(), type: "tournament", program: f.program.value, date: f.date.value,
        location: f.location.value.trim(), name: f.name.value.trim(), org: f.org.value, bow: f.bow.value, division: f.division.value.trim(),
        rounds, ...(place ? { place } : {}), ...(of ? { of } : {}), ...(xs != null ? { xs } : {}), createdAt: serverTimestamp()
      });
      // Editing: the new copy is saved, so remove the old one.
      if (editingId) { await deleteDoc(doc(db, "archerlog", editingId)).catch(() => {}); editingId = null; }
      logs = await loadLogs();
      sentNote = `Saved ${esc(f.name.value.trim())}.`;
      program = f.program.value; seasonSel = "";
      render();
    } catch (ex) { bad(saveError(ex)); }
  }
  if (e.target.id === "pa-upcoming") {
    e.preventDefault();
    const f = e.target.elements, err = $("#pa-upcoming-err");
    const bad = (m) => { err.textContent = m; err.hidden = false; };
    const name = f.name.value.trim(), start = f.start.value, end = f.end.value, link = f.link.value.trim();
    if (!name) return bad("Please enter the tournament name.");
    if (!start) return bad("Please enter the start date.");
    if (end && end < start) return bad("The end date is before the start date.");
    if (!/^https:\/\/[^\s]+\.[^\s]+/i.test(link)) return bad("Please paste the registration link (it starts with https://).");
    try {
      await addDoc(collection(db, "eventreqs"), {
        name, start, end: end && end !== start ? end : "", place: f.place.value.trim(), org: f.org.value, link,
        notes: f.notes.value.trim(), rosterId: a.id, email: String(viewer.email).toLowerCase(), status: "pending", createdAt: serverTimestamp()
      });
      sentNote = `Thanks! <strong>${esc(name)}</strong> was sent to the coaches. It shows on the Tournaments page once a coach approves it.`;
      render();
    } catch (ex) { bad(saveError(ex)); }
    return;
  }
  if (e.target.id === "pa-practice") {
    e.preventDefault();
    try { localStorage.setItem("spx-lastface", e.target.elements.face.value); } catch { /* */ }
    const f = e.target.elements, err = $("#pa-practice-err");
    const score = Math.round(+f.score.value), outOf = Math.round(+f.outOf.value), face = FACE[f.face.value];
    const xs = f.xs.value === "" ? null : Math.round(+f.xs.value);
    const bad = (m) => { err.textContent = m; err.hidden = false; };
    if (!f.date.value) return bad("Please enter the date.");
    if (f.score.value === "" || !(score >= 0) || score > outOf) return bad(`Please enter a score from 0 to ${outOf}.`);
    if (!face) return bad("Please pick the target face.");
    if (xs != null && !(xs >= 0 && xs <= 200)) return bad("X's should be a number from 0 to 200.");
    try {
      await addDoc(collection(db, "archerlog"), {
        rosterId: a.id, email: String(viewer.email).toLowerCase(), type: "practice", program: face.program, date: f.date.value,
        location: f.location.value.trim(), score, outOf, face: face.id, ...(xs != null ? { xs } : {}), createdAt: serverTimestamp()
      });
      logs = await loadLogs();
      practiceKey = `${face.id}|${outOf}`; program = face.program; orgOpen = "practice";
      render();
      const n = $("#pa-practice-ok"); if (n) n.hidden = false;
    } catch (ex) { bad(saveError(ex)); }
  }
});

/* ---------- practice scores ---------- */
// Target faces a family can practice on. The face also says indoor or outdoor.
const FACES = [
  { id: "vegas", name: "Vegas", hint: "3-spot", program: "indoor", out: 300 },
  { id: "fita18", name: "FITA", hint: "indoor 40 cm", program: "indoor", out: 300 },
  { id: "fita60", name: "FITA", hint: "indoor 60 cm", program: "indoor", out: 300 },
  { id: "nfaa5", name: "NFAA", hint: "5-spot", program: "indoor", out: 300 },
  { id: "ringer", name: "Ringer", hint: "Texas Ringer", program: "indoor", out: 420 },
  { id: "lancaster", name: "Lancaster", hint: "11 ring", program: "indoor", out: 330 },
  { id: "fita", name: "FITA", hint: "outdoor 122 cm", program: "outdoor", out: 720 },
  { id: "nfaa", name: "NFAA", hint: "outdoor", program: "outdoor", out: 560 },
  { id: "otarget", name: "Outdoor Target", hint: "", program: "outdoor", out: 720 },
  { id: "ofield", name: "Outdoor Field", hint: "", program: "outdoor", out: 560 }
];
const FACE = Object.fromEntries(FACES.map((f) => [f.id, f]));
const PRACTICE_OUTS = [150, 280, 300, 330, 360, 420, 560, 600, 660, 720];
const PRACTICE_COLOR = "#FF2D2D";
let practiceKey = "";
// Practice scores for this archer and program, grouped by target face (and "out of", if a face was shot more than one way).
function practiceGroups(a) {
  const all = logs.filter((l) => l.type === "practice" && l.rosterId === a.id && l.program === program)
    .sort((x, y) => String(x.date).localeCompare(String(y.date)));
  const map = new Map();
  for (const l of all) {
    const k = `${FACE[l.face] ? l.face : ""}|${l.outOf}`;
    if (!map.has(k)) map.set(k, { key: k, face: FACE[l.face] || null, outOf: l.outOf, list: [] });
    map.get(k).list.push(l);
  }
  const groups = [...map.values()].sort((x, y) => y.list.length - x.list.length);
  for (const g of groups) {
    const twoWays = groups.filter((h) => h.face === g.face).length > 1;
    g.label = g.face ? `${g.face.name}${g.face.hint ? ` (${g.face.hint})` : ""}${twoWays || g.outOf !== g.face.out ? ` · out of ${g.outOf}` : ""}` : `Face not set · out of ${g.outOf}`;
    g.short = g.face ? g.face.name + (twoWays ? ` · ${g.outOf}` : "") : `Not set · ${g.outOf}`;
    const sc = g.list.map((l) => l.score);
    g.best = Math.max(...sc); g.avg = one(sc.reduce((t, n) => t + n, 0) / sc.length);
  }
  if (!groups.some((g) => g.key === practiceKey)) practiceKey = (groups[0] || {}).key || "";
  return { all, groups, sel: groups.find((g) => g.key === practiceKey) || null };
}
/* ---------- League nights: a family adds the score; it can also be sent for a Team SPIDERx pin ---------- */
const LEAGUE_COLOR = "#3B82F6";
const LEAGUE_PIN_ROUND = { vegas: "FITA 40cm", fita18: "FITA 40cm", fita60: "FITA 60cm", nfaa5: "NFAA" };
const leaguePinOk = (faceId) => !!LEAGUE_PIN_ROUND[faceId] || ["fita", "otarget"].includes(faceId);
const kidLeague = (a) => logs.filter((l) => l.type === "league" && l.rosterId === a.id).sort((x, y) => String(y.date).localeCompare(String(x.date)));
function leagueBlock(a) {
  if (coachView) return "";
  const past = [...new Set(logs.filter((l) => l.type === "league").map((l) => l.league).filter(Boolean))];
  const def = FACES.find((f) => f.program === program && leaguePinOk(f.id)) || FACES[0];
  const opts = (prog) => FACES.filter((f) => f.program === prog).map((f) => `<option value="${f.id}"${f === def ? " selected" : ""}>${esc(f.name)}${f.hint ? ` (${esc(f.hint)})` : ""}</option>`).join("");
  return `<section class="pa-box pa-practice" aria-labelledby="pa-lg-h">
    <div class="pa-chart-head"><h2 class="pa-h2" id="pa-lg-h">Add a league night for ${esc(a.firstName)}</h2>
      <span><button type="button" class="link-btn" data-org="league">See league scores</button> · <button type="button" class="link-btn" data-closeadd>Close ✕</button></span></div>
    <form id="pa-league" class="pa-form pa-form-row pa-form-practice" novalidate>
      <label class="field"><span>League</span><input name="league" maxlength="80" required list="pa-leagues" placeholder="League name" value="${esc(past[0] || "")}"><datalist id="pa-leagues">${past.map((n) => `<option value="${esc(n)}">`).join("")}</datalist></label>
      <label class="field"><span>Date</span><input name="date" type="date" required value="${todayYmd()}" max="${todayYmd()}"></label>
      <label class="field"><span>Week (optional)</span><input name="week" type="number" min="1" max="52" inputmode="numeric"></label>
      <label class="field"><span>Round / face</span><select name="face"><optgroup label="Indoor">${opts("indoor")}</optgroup><optgroup label="Outdoor">${opts("outdoor")}</optgroup></select></label>
      <label class="field"><span>Score</span><input name="score" type="number" min="0" max="1440" inputmode="numeric" required></label>
      <label class="field"><span>10s / X's (optional)</span><input name="xs" type="number" min="0" max="200" inputmode="numeric"></label>
      <label class="field pa-wide"><span>Note (optional)</span><input name="note" maxlength="120" placeholder="e.g. new sight setting"></label>
      <label class="pa-lgpin pa-wide"><input type="checkbox" name="pin"> <span><strong>Use this score for a Team SPIDERx pin</strong>
        <span class="muted-s">Next you'll see which pin it earns and add a photo of the score card, signed by the league official or a parent. A coach approves the pin.</span></span></label>
      <button class="btn btn-red" type="submit">Save league score</button>
      <p class="join-error pa-wide" id="pa-league-err" role="alert" hidden></p>
      <p class="pa-sent pa-wide" id="pa-league-ok" role="status" hidden>Saved to league scores.</p></form>
  </section>`;
}
function leagueCard(a) {
  const all = kidLeague(a).filter((l) => l.program === program), open = orgOpen === "league";
  const byFace = {};
  for (const l of all) (byFace[l.face] = byFace[l.face] || []).push(+l.score);
  const top = Object.entries(byFace).sort((x, y) => y[1].length - x[1].length)[0];
  const best = top ? Math.max(...top[1]) : null, avg = top ? one(top[1].reduce((t, n) => t + n, 0) / top[1].length) : null;
  return `<button type="button" class="pa-org pa-org-btn${open ? " is-open" : ""}" style="--oc:${LEAGUE_COLOR}" data-org="league" aria-expanded="${open}" aria-controls="pa-orgpanel"><span class="pa-org-name">League</span>
    ${top ? `<div class="pa-org-row"><div><span class="pa-lab">Best</span><span class="pa-big">${best}</span></div><div><span class="pa-lab">Average</span><span class="pa-big pa-big-s">${avg}</span></div></div>
      <span class="muted-s">${esc(FACE[top[0]] ? FACE[top[0]].name + (FACE[top[0]].hint ? " (" + FACE[top[0]].hint + ")" : "") : "")} · ${all.length} league night${all.length === 1 ? "" : "s"}</span>`
    : `<span class="pa-big">—</span><span class="muted-s">No ${program} league scores yet</span>`}
    <span class="pa-org-more">${open ? "Hide league ▲" : top ? "View league ▼" : "Add a league night ▼"}</span></button>`;
}
function leaguePanel(a) {
  const all = kidLeague(a).filter((l) => l.program === program);
  if (!all.length) return `<div class="pa-orgpanel" id="pa-orgpanel"><p class="muted">No ${program} league scores yet.${coachView ? "" : ` <button type="button" class="link-btn" data-addpanel="league">+ Add a league night</button>`}</p></div>`;
  return `<div class="pa-orgpanel" id="pa-orgpanel"><div class="pa-scroll"><table class="pa-table"><thead><tr><th>Date</th><th>League</th><th>Round</th><th class="num">Score</th><th class="num">10s/X</th><th></th></tr></thead><tbody>
    ${all.map((l) => `<tr><td class="muted-s">${esc(fmtDate(parseYmd(l.date)))}</td><td><strong>${esc(l.league || "")}</strong>${l.week ? ` <span class="muted-s">· week ${esc(l.week)}</span>` : ""}${l.note ? `<br><span class="muted-s">${esc(l.note)}</span>` : ""}</td>
      <td class="muted-s">${esc(FACE[l.face] ? FACE[l.face].name + (FACE[l.face].hint ? " (" + FACE[l.face].hint + ")" : "") : "")}</td><td class="num"><strong>${esc(l.score)}</strong> <span class="muted-s">/ ${esc(l.outOf)}</span></td><td class="num">${l.xs != null ? esc(l.xs) : "—"}</td>
      <td>${coachView ? "" : `<button type="button" class="link-btn danger" data-dellog="${esc(l.id)}">Delete</button>`}</td></tr>`).join("")}
  </tbody></table></div><p class="muted-s">League scores are for tracking. They don't count as tournaments. Ticking "Use this score for a Team SPIDERx pin" sends one to a coach for a pin.</p></div>`;
}
root.addEventListener("submit", async (e) => {
  if (e.target.id !== "pa-league") return;
  e.preventDefault();
  const a = kids[cur], f = e.target.elements, err = $("#pa-league-err");
  err.hidden = true;
  const face = FACE[f.face.value], score = parseInt(f.score.value, 10), xs = f.xs.value === "" ? null : parseInt(f.xs.value, 10), week = f.week.value === "" ? null : parseInt(f.week.value, 10);
  const league = f.league.value.trim();
  const bad = (m, el) => { err.textContent = m; err.hidden = false; if (el) el.focus(); };
  if (!league) return bad("Please enter the league name.", f.league);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date.value) || f.date.value > todayYmd()) return bad("Please pick the date (not in the future).", f.date);
  if (!face) return bad("Please pick the round.", f.face);
  if (!Number.isInteger(score) || score < 0 || score > face.out) return bad(`Score should be 0 to ${face.out}.`, f.score);
  if (xs != null && (!Number.isInteger(xs) || xs < 0 || xs > 200)) return bad("10s / X's should be 0 to 200.", f.xs);
  if (week != null && (!Number.isInteger(week) || week < 1 || week > 52)) return bad("Week should be 1 to 52.", f.week);
  if (f.pin.checked && !leaguePinOk(face.id)) return bad("Pins use FITA, Vegas or NFAA indoor rounds, or an outdoor target round. Untick the pin box to just save this score.", f.face);
  const data = { rosterId: a.id, email: String(viewer.email).toLowerCase(), type: "league", program: face.program, date: f.date.value, league: league.slice(0, 80), face: face.id, score, outOf: face.out, createdAt: serverTimestamp() };
  if (xs != null) data.xs = xs;
  if (week != null) data.week = week;
  if (f.note.value.trim()) data.note = f.note.value.trim().slice(0, 120);
  e.target.querySelector("button[type=submit]").disabled = true;
  try { await addDoc(collection(db, "archerlog"), data); }
  catch (ex) { e.target.querySelector("button[type=submit]").disabled = false; return bad("Couldn't save. Please try again."); }
  if (f.pin.checked) {
    const card = { kind: "league", program: face.program, bow: pinBow(a.division), round: LEAGUE_PIN_ROUND[face.id] || "", score, x: xs != null && xs <= 72 ? xs : 0, date: data.date, place: data.league };
    try { sessionStorage.setItem("spx-prefill", JSON.stringify({ first: a.firstName, last: a.lastName, contact: a.email || viewer.email, card })); } catch { /* */ }
    location.href = "awards.html#report";
    return;
  }
  logs = await loadLogs(); program = face.program; orgOpen = "league"; addPanel = ""; render();
});
root.addEventListener("click", (e) => {
  if (!e.target.closest("[data-pinshoot]")) return;
  const a = kids[cur];
  try { sessionStorage.setItem("spx-prefill", JSON.stringify({ first: a.firstName, last: a.lastName, contact: a.email || viewer.email, card: { kind: "pinshoot", program, bow: pinBow(a.division) } })); } catch { /* */ }
  location.href = "awards.html#report";
});
function practiceCard(a) {
  const { all, sel } = practiceGroups(a), open = orgOpen === "practice";
  return `<button type="button" class="pa-org pa-org-btn${open ? " is-open" : ""}" style="--oc:${PRACTICE_COLOR}" data-org="practice" aria-expanded="${open}" aria-controls="pa-orgpanel"><span class="pa-org-name">Practice</span>
    ${sel ? `<div class="pa-org-row"><div><span class="pa-lab">Best</span><span class="pa-big">${sel.best}</span></div>
      <div><span class="pa-lab">Average</span><span class="pa-big pa-big-s">${sel.avg}</span></div></div>
      <span class="muted-s">${esc(sel.label)} · out of ${sel.outOf} · ${all.length} practice score${all.length === 1 ? "" : "s"}</span>`
    : `<span class="pa-big">—</span><span class="muted-s">No ${program} practice scores yet</span>`}
    <span class="pa-org-more">${open ? "Hide practice ▲" : sel ? "View practice ▼" : "Add a practice score ▼"}</span></button>`;
}
function practicePanel(a) {
  const { groups, sel } = practiceGroups(a);
  const avg = (arr) => arr.length ? one(arr.reduce((t, n) => t + n, 0) / arr.length) : null;
  let body = `<p class="muted">No ${program} practice scores yet.${coachView ? "" : " Add one below and watch the chart grow."}</p>`;
  if (sel) {
    const pts = sel.list, sc = pts.map((l) => l.score);
    const last5 = avg(sc.slice(-5)), prev5 = avg(sc.slice(-10, -5));
    const trend = last5 != null && prev5 != null ? one(last5 - prev5) : null;
    const xs = pts.filter((l) => Number.isInteger(l.xs));
    const stat = (lab, big, small, cls = "") => `<div class="pa-stat"><span class="pa-lab">${lab}</span><span class="pa-big">${big ?? "—"}</span><span class="muted-s ${cls}">${small}</span></div>`;
    body = `<div class="pa-stats">
      ${stat("Best", sel.best, `out of ${sel.outOf}`)}
      ${stat("Average", sel.avg, `${sc.length} practice${sc.length > 1 ? "s" : ""}${xs.length ? ` · ${avg(xs.map((l) => l.xs))} X's avg` : ""}`)}
      ${stat("Last 5", last5, trend == null ? "average of the latest 5" : `${trend >= 0 ? "+" : ""}${trend} vs the 5 before`, trend > 0 ? "pa-ok" : "")}
      ${stat("Latest", sc[sc.length - 1], esc(fmtDate(parseYmd(pts[pts.length - 1].date))))}
    </div>
    ${lineChart(pts.map((l) => ({ date: l.date, v: l.score, label: `${fmtDate(parseYmd(l.date))}${l.location ? ` · ${l.location}` : ""}: ${l.score}` })), sel.outOf, PRACTICE_COLOR)}
    <div class="pa-scroll"><table class="pa-table"><thead><tr><th>Date</th><th>Target face</th><th>Location</th><th class="num">Score</th><th class="num">X's</th>${coachView ? "" : "<th><span class=\"sr-only\">Delete</span></th>"}</tr></thead><tbody>
    ${pts.slice().reverse().map((l) => `<tr><td class="muted-s">${esc(fmtDate(parseYmd(l.date)))}</td><td>${esc(sel.short)}</td><td class="muted-s">${esc(l.location || "")}</td>
      <td class="num"><span class="pa-score">${l.score}</span> <span class="muted-s">/ ${l.outOf}</span></td><td class="num">${Number.isInteger(l.xs) ? l.xs : ""}</td>
      ${coachView ? "" : `<td class="num"><button type="button" class="link-btn danger" data-dellog="${esc(l.id)}">Delete</button></td>`}</tr>`).join("")}
    </tbody></table></div>`;
  }
  return `<div class="pa-box pa-orgpanel" style="--oc:${PRACTICE_COLOR}" id="pa-orgpanel">
    <div class="pa-chart-head"><div><h3 class="pa-h3">${program === "indoor" ? "Indoor" : "Outdoor"} practice</h3>
      <p class="muted-s">Progress for each target face${sel ? ` · ${esc(sel.label)}` : ""}</p></div>
      <div class="pa-chips" role="group" aria-label="Target face">${groups.map((g) => `<button type="button" aria-pressed="${g.key === practiceKey}" data-pface="${esc(g.key)}">${esc(g.short)} <small>${g.list.length}</small></button>`).join("")}
        <button type="button" data-org="practice" aria-label="Close practice">Close</button></div></div>
    ${body}
    ${coachView ? "" : `<button type="button" class="btn btn-outline btn-sm pa-more" data-addpanel="practice">+ Add a practice score</button>`}
  </div>`;
}
// The add form stays near the bottom of the page.
function practiceBlock(a) {
  if (coachView) return "";
  const lastFace = (() => { try { return localStorage.getItem("spx-lastface") || ""; } catch { return ""; } })();
  const def = FACES.find((f) => f.id === lastFace) || FACES.find((f) => f.program === program) || FACES[0];
  const opts = (prog) => FACES.filter((f) => f.program === prog).map((f) => `<option value="${f.id}"${f === def ? " selected" : ""}>${esc(f.name)}${f.hint ? ` (${esc(f.hint)})` : ""}</option>`).join("");
  return `<section class="pa-box pa-practice" aria-labelledby="pa-pr-h">
    <div class="pa-chart-head"><h2 class="pa-h2" id="pa-pr-h">Add a practice score</h2>
      <span><button type="button" class="link-btn" data-org="practice">See practice progress</button> · <button type="button" class="link-btn" data-closeadd>Close ✕</button></span></div>
    <form id="pa-practice" class="pa-form pa-form-row pa-form-practice" novalidate>
      <label class="field"><span>Date</span><input name="date" type="date" required value="${todayYmd()}" max="${todayYmd()}"></label>
      <label class="field"><span>Target face</span><select name="face"><optgroup label="Indoor">${opts("indoor")}</optgroup><optgroup label="Outdoor">${opts("outdoor")}</optgroup></select></label>
      <label class="field"><span>Location</span><input name="location" maxlength="120" placeholder="e.g. Texas Archery"></label>
      <label class="field"><span>Score</span><input name="score" type="number" min="0" max="1440" inputmode="numeric" required></label>
      <label class="field"><span>Out of</span><select name="outOf">${PRACTICE_OUTS.map((o) => `<option value="${o}"${o === def.out ? " selected" : ""}>${o}</option>`).join("")}</select></label>
      <label class="field"><span>X's (optional)</span><input name="xs" type="number" min="0" max="200" inputmode="numeric"></label>
      <button class="btn btn-red" type="submit">Add practice score</button>
      <p class="join-error pa-wide" id="pa-practice-err" role="alert" hidden></p>
      <p class="pa-sent pa-wide" id="pa-practice-ok" role="status" hidden>Saved.</p></form>
  </section>`;
}
function lineChart(pts, max, color) {
  if (pts.length < 2) return "";
  const W = 760, H = 220, L = 50, R = 20, T = 16, B = 36;
  const vs = pts.map((p) => p.v);
  let lo = Math.min(...vs), hi = Math.max(...vs);
  const pad = Math.max(3, (hi - lo) * 0.15);
  lo = Math.max(0, Math.floor((lo - pad) / 5) * 5); hi = Math.min(max, Math.ceil((hi + pad) / 5) * 5);
  if (hi <= lo) hi = lo + 10;
  const x = (i) => L + i * (W - L - R) / (pts.length - 1);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const grid = [lo, Math.round((lo + hi) / 2), hi].map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="#262626"/><text x="${L - 10}" y="${(y(v) + 4).toFixed(1)}" fill="#A3A3A3" font-size="12" text-anchor="end">${v}</text>`).join("");
  const step = Math.ceil(pts.length / 8);
  const labels = pts.map((p, i) => (i % step === 0 || i === pts.length - 1) ? `<text x="${x(i).toFixed(1)}" y="${H - 12}" fill="#A3A3A3" font-size="12" text-anchor="middle">${esc(fmtDate(parseYmd(p.date), false))}</text>` : "").join("");
  return `<svg class="pa-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Practice scores from ${vs[0]} to ${vs[vs.length - 1]}">${grid}<polyline points="${pts.map((p, i) => `${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ")}" fill="none" stroke="${color}" stroke-width="3"/>${pts.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="5" fill="${color}"><title>${esc(p.label)}</title></circle>`).join("")}${labels}</svg>`;
}

root.addEventListener("click", async (e) => {
  const am = e.target.closest("[data-addmode]"), st = e.target.closest("[data-sendt]"), dl = e.target.closest("[data-dellog]"), po = e.target.closest("[data-pface]");
  if (am) { addMode = am.dataset.addmode; sentNote = ""; editingId = null; render(); return; }
  if (e.target.closest("[data-canceledit]")) { editingId = null; render(); return; }
  const ed = e.target.closest("[data-editlog]");
  if (ed) {
    const l = logs.find((x) => x.id === ed.dataset.editlog);
    if (!l) return;
    editingId = l.id; addMode = "manual"; sentNote = ""; addPanel = "tournament";
    render();
    const f = $("#pa-manual").elements;
    f.name.value = l.name || ""; f.date.value = l.date || ""; f.location.value = l.location || ""; f.program.value = l.program || "indoor";
    f.org.value = l.org || "other"; f.bow.value = l.bow || f.bow.value; f.division.value = l.division || "";
    ["r1", "r2", "r3", "r4"].forEach((k, i) => { f[k].value = (l.rounds || [])[i] ?? ""; });
    f.place.value = l.place || ""; f.of.value = l.of || ""; f.xs.value = l.xs ?? ""; f.link.value = l.link || "";
    $("#pa-manual").scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  if (po) { practiceKey = po.dataset.pface; render(); return; }
  if (e.target.closest("[data-waedit]")) { waEdit = true; render(); $("#pa-wa")?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
  if (e.target.closest("[data-wacancel]")) { waEdit = false; render(); return; }
  if (e.target.closest("[data-walater]")) { try { localStorage.setItem("spx-wa-later-" + kids[cur].id, String(Date.now() + 14 * 864e5)); } catch { /* */ } render(); return; }
  if (e.target.closest("[data-waadd]")) { const box = $("#pa-wa .pa-wa-rows"); if (box.children.length < 8) { box.insertAdjacentHTML("beforeend", waRow({ rel: "Other" }, 9)); box.lastElementChild.querySelector("input").focus(); } return; }
  const wd = e.target.closest("[data-wadel]");
  if (wd) { const box = wd.closest(".pa-wa-rows"); wd.closest("[data-warow]").remove(); if (!box.children.length) box.insertAdjacentHTML("beforeend", waRow({}, 0)); return; }
  const co = e.target.closest("[data-ccout]");
  if (co) {
    const a = kids[cur], id = `${co.dataset.ccout}_${a.id}`, out = co.dataset.v === "1";
    try {
      if (ccEnt[id]) await updateDoc(doc(db, "cchalent", id), { out });
      else await setDoc(doc(db, "cchalent", id), { cid: co.dataset.ccout, rid: a.id, log: [], out });
      chalMsg = out ? "OK, sitting this one out." : "You're back in.";
    } catch (ex) { chalMsg = "That didn't save: " + saveError(ex); }
    await loadCoachChallenges(); render(); return;
  }
  const rf = e.target.closest("[data-rfam]");
  if (rf) { rfamOpen = rfamOpen === rf.dataset.rfam ? "" : rf.dataset.rfam; render(); if (rfamOpen) document.querySelector(".pa-rfamform input")?.focus(); return; }
  if (e.target.closest("[data-invform]")) { invForm = !invForm; invMsg = ""; render(); return; }
  const ir = e.target.closest("[data-invrm]");
  if (ir) {
    if (!confirm("Remove this login's access?")) return;
    try { await deleteDoc(doc(db, "accinv", ir.dataset.invrm)); myInvites = myInvites.filter((i) => i.id !== ir.dataset.invrm); invMsg = "Access removed."; }
    catch (ex) { invMsg = "Couldn't remove: " + saveError(ex); }
    render(); return;
  }
  if (e.target.closest("[data-pinall]")) { pinShowAll = true; render(); return; }
  const pu = e.target.closest("[data-pinuse]");
  if (pu) {
    const a = kids[cur], h = historyFor(a).find((x) => x.id === pu.dataset.pinuse && (!pu.dataset.pinbow || x.bow === pu.dataset.pinbow));
    if (!h) return;
    const pb = pinBow(h.bow || a.division);
    const online = { tid: h.id, program: h.program, bow: pb, round: h.program === "indoor" ? pinRound(h, pb) : "", score: Math.round(h.bestRound),
      x: h.rounds === 1 && h.xs ? +h.xs : 0, date: h.date, place: h.name.slice(0, 120), org: ORG[h.org].name };
    try { sessionStorage.setItem("spx-prefill", JSON.stringify({ first: a.firstName, last: a.lastName, contact: a.email || viewer.email, online })); } catch { /* */ }
    location.href = "awards.html#report";
    return;
  }
  if (e.target.closest("[data-chalform]")) { chalForm = !chalForm; chalMsg = ""; render(); return; }
  const cy = e.target.closest("[data-chalyes]"), cn = e.target.closest("[data-chalno]"), cd = e.target.closest("[data-chaldel]");
  if (cy || cn) {
    const iv = invites.find((x) => x.id === (cy || cn).dataset[cy ? "chalyes" : "chalno"]);
    if (!iv) return;
    (cy || cn).disabled = true;
    try {
      const up = cy ? { [`status.${iv.rid}`]: "in", emails: arrayUnion(myEmail()), lastBy: iv.rid } : { [`status.${iv.rid}`]: "out", lastBy: iv.rid };
      if (cy && iv.metric === "ou") {
        const k = kids.find((x) => x.id === iv.rid), sa = k ? seasonAvg(k, iv.face) : { avg: null, n: 0 };
        let lv = sa.n >= 3 ? sa.avg : null;
        if (lv == null) {
          const typed = prompt(`Over / Under: what's your usual score on this target? (Only ${sa.n} round${sa.n === 1 ? "" : "s"} on the site this season, so type your own line.)`, sa.avg || "");
          if (typed === null) { (cy || cn).disabled = false; return; }
          lv = Math.round(+typed);
          if (!(lv > 0)) { chalMsg = "Enter a number for your line."; render(); return; }
        } else if (!confirm(`Your line is ${lv} (your season average from ${sa.n} rounds). Beat it each day for 2 points. Accept?`)) { (cy || cn).disabled = false; return; }
        up[`lines.${iv.rid}`] = lv;
      }
      await updateDoc(doc(db, "chal", iv.cid), up);
      await deleteDoc(doc(db, "chalinv", iv.id)).catch(() => {});
      chalMsg = cy ? "You're in! Log your scores during the week." : "Challenge declined.";
    } catch (ex) { chalMsg = "That didn't save: " + saveError(ex); }
    await loadChallenges(); render(); return;
  }
  if (cd) {
    if (!confirm("Cancel this challenge for everyone?")) return;
    try {
      const c = chals.find((x) => x.id === cd.dataset.chaldel);
      for (const rid of c.members || []) await deleteDoc(doc(db, "chalinv", `${c.id}_${rid}`)).catch(() => {});
      await deleteDoc(doc(db, "chal", c.id)); chalMsg = "Challenge cancelled.";
    } catch (ex) { chalMsg = "Couldn't cancel: " + saveError(ex); }
    await loadChallenges(); render(); return;
  }
  const ap = e.target.closest("[data-addpanel]");
  if (ap && ap.dataset.addpanel === "pickup" && siteEvents === null) { try { const ev = await loadSite("events"); siteEvents = JSON.parse(ev.json || "[]"); } catch { siteEvents = []; } }
  if (ap) { addPanel = addPanel === ap.dataset.addpanel ? "" : ap.dataset.addpanel; editingId = null; sentNote = ""; pickMsg = ""; render(); if (addPanel) $("#pa-addwrap")?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
  if (e.target.closest("[data-closeadd]")) { addPanel = ""; editingId = null; render(); return; }
  if (e.target.closest("[data-tableall]")) { tableAll = !tableAll; render(); return; }
  if (e.target.closest("[data-bdayedit]")) { bdayEdit = true; render(); $("#pa-bday")?.scrollIntoView({ block: "center" }); return; }
  if (e.target.closest("[data-bdaycancel]")) { bdayEdit = false; render(); return; }
  const au = e.target.closest("[data-ageup]");
  if (au) { try { au.dataset.ageup.split("|").forEach((k) => localStorage.setItem("spx-ageup-" + k, "1")); } catch { /* */ } render(); return; }
  if (e.target.closest("[data-goalform]")) { goalForm = !goalForm; render(); return; }
  const lm = e.target.closest("[data-lbmode]"), lg2 = e.target.closest("[data-lbg]"), lk = e.target.closest("[data-lbkey]"), lo = e.target.closest("[data-lbopt]");
  if (lm) { lbMode = lm.dataset.lbmode; render(); return; }
  if (lg2) { lbG = lg2.dataset.lbg; render(); return; }
  if (lk) { lbKey = lk.dataset.lbkey; render(); return; }
  const la = e.target.closest("[data-lbage]");
  if (la) { lbAge = la.dataset.lbage; render(); return; }
  if (e.target.closest("[data-lbfull]")) { lbFull = !lbFull; render(); return; }
  if (lo) {
    const rid = lo.dataset.lbopt, hide = !lbHidden.has(rid);
    lo.disabled = true;
    try {
      if (hide) await setDoc(doc(db, "lbopt", rid), { hide: true, by: String(viewer.email || "").toLowerCase(), at: serverTimestamp() });
      else await deleteDoc(doc(db, "lbopt", rid));
      hide ? lbHidden.add(rid) : lbHidden.delete(rid);
    } catch { alert("That didn't save. Please try again."); }
    render(); return;
  }
  if (dl) {
    if (!confirm("Delete this score?")) return;
    try { await deleteDoc(doc(db, "archerlog", dl.dataset.dellog)); logs = logs.filter((l) => l.id !== dl.dataset.dellog); render(); } catch { alert("That didn't delete. Please try again."); }
    return;
  }
  if (st) {
    const t = found[+st.dataset.sendt], a = kids[cur];
    st.disabled = true;
    try {
      await addDoc(collection(db, "tourreqs"), {
        source: t.source, extId: t.extId, name: String(t.name || "").slice(0, 200), startDate: t.startDate || "", location: String(t.location || "").slice(0, 200),
        rosterId: a.id, email: String(viewer.email).toLowerCase(), status: "pending", createdAt: serverTimestamp()
      });
      sentNote = `Thanks! <strong>${esc(t.name)}</strong> was sent to the coaches. Once a coach approves it, it's added to the Results page with every SPIDERx archer's score.`;
      found = [];
    } catch { sentNote = "That didn't send. Please try again."; }
    render();
  }
});
root.addEventListener("click", (e) => {
  const bw = e.target.closest("[data-bowsel]");
  if (bw) { bowPick[kids[cur].id] = bw.dataset.bowsel; try { localStorage.setItem("spx-bow", JSON.stringify(bowPick)); } catch { /* */ } orgOpen = ""; render(); return; }
  const k = e.target.closest("[data-kid]"), p = e.target.closest("[data-prog]"), r = e.target.closest("[data-season]"), g = e.target.closest("[data-go]");
  const og = e.target.closest("[data-org]"), oa = e.target.closest("[data-orgall]"), ao = e.target.closest("[data-allopen]"), am = e.target.closest("[data-allmore]"), yk = e.target.closest("[data-yoy]"), ym = e.target.closest("[data-yoymode]");
  if (og) {
    orgOpen = orgOpen === og.dataset.org ? "" : og.dataset.org; render();
    if (orgOpen) $("#pa-orgpanel")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    return;
  }
  if (oa) { orgAll = oa.dataset.orgall === "1"; render(); return; }
  if (ao) { allOpen = !allOpen; allShown = 15; render(); if (allOpen) $("#pa-all")?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
  if (am) { allShown += 15; render(); return; }
  if (yk) {
    const key = yk.dataset.yoy;
    yoyPick = yoyPick.includes(key) ? yoyPick.filter((x) => x !== key) : [...yoyPick, key].slice(-4);
    if (!yoyPick.length) yoyPick = [key];
    render(); return;
  }
  if (ym) { yoyMode = ym.dataset.yoymode; render(); return; }
  if (k) { cur = +k.dataset.kid; program = ""; seasonSel = ""; orgOpen = ""; yoyPick = null; if (["family", "trips", "gear", "coach"].includes(paTab)) { paTab = "overview"; try { localStorage.setItem("pa-tab", "overview"); } catch { /* */ } } render(); }
  else if (p) { program = p.dataset.prog; seasonSel = ""; orgOpen = ""; render(); }
  else if (r) { seasonSel = r.dataset.season; render(); }
  else if (g) {
    const a = kids[cur];
    try { sessionStorage.setItem("spx-prefill", JSON.stringify({ first: a.firstName, last: a.lastName, contact: a.email || viewer.email })); } catch { /* */ }
    location.href = g.dataset.go === "pin" ? "awards.html#report" : "photo.html";
  }
});
let packetUrl = null;
async function fillPacket() {
  if (packetUrl === null) packetUrl = (await loadSite("packet")).url || "";
  if (packetUrl) document.querySelectorAll("[data-packet]").forEach((l) => { l.href = packetUrl; });
}

// "All events" filters.
root.addEventListener("change", (e) => {
  if (e.target.name === "face" && e.target.form && e.target.form.id === "pa-practice") {
    const face = FACE[e.target.value];
    if (face) e.target.form.elements.outOf.value = String(face.out);
    return;
  }
  const f = e.target.closest("[data-allf]");
  if (!f) return;
  allF[f.dataset.allf] = f.value; allShown = 15;
  render();
  root.querySelector(`[data-allf="${f.dataset.allf}"]`)?.focus();
});

/* ---------- chart dots: tap or hover to see the score (works on phones too) ---------- */
const tipBox = document.createElement("div");
tipBox.className = "pa-tip";
tipBox.setAttribute("role", "status");
tipBox.hidden = true;
document.body.appendChild(tipBox);
const DOT = ".pa-chart circle, .pa-chart rect[width='12']";
function dotTip(el) {
  // Move the SVG <title> into data-tip so the browser's own slow tooltip doesn't double up.
  const t = el.querySelector("title");
  if (t) { el.dataset.tip = t.textContent; t.remove(); }
  return el.dataset.tip || "";
}
function showTip(el) {
  const text = dotTip(el);
  if (!text) return;
  tipBox.textContent = text;
  tipBox.hidden = false;
  const r = el.getBoundingClientRect();
  const half = Math.min(140, tipBox.offsetWidth / 2);
  const x = Math.max(half + 8, Math.min(window.innerWidth - half - 8, r.left + r.width / 2));
  tipBox.style.left = `${x + window.scrollX}px`;
  tipBox.style.top = `${r.top + window.scrollY - 10}px`;
}
root.addEventListener("pointerover", (e) => { const d = e.target.closest(DOT); if (d && e.pointerType === "mouse") showTip(d); });
root.addEventListener("pointerout", (e) => { if (e.target.closest(DOT) && e.pointerType === "mouse") tipBox.hidden = true; });
document.addEventListener("click", (e) => { const d = e.target.closest(DOT); if (d) showTip(d); else tipBox.hidden = true; });
window.addEventListener("scroll", () => { tipBox.hidden = true; }, { passive: true });

// Save a goal (archerlog type "goal").
root.addEventListener("submit", async (e) => {
  if (e.target.id !== "pa-goalform") return;
  e.preventDefault();
  const f = e.target.elements, a = kids[cur], [kind, key] = f.what.value.split(":");
  const target = Math.round(+f.target.value), by = f.by.value || "";
  const err = (m) => { const x = $("#pa-goal-err"); x.textContent = m; x.hidden = false; };
  if (!(target > 0 && target <= 1440)) return err("Please enter the score to aim for.");
  const prog = kind === "practice" ? (FACE[key] || {}).program || "indoor" : program || "indoor";
  try {
    const data = { rosterId: a.id, email: String(viewer.email || "").toLowerCase(), type: "goal", program: prog, date: todayYmd(), kind, key, target, by, createdAt: serverTimestamp() };
    const ref = await addDoc(collection(db, "archerlog"), data);
    logs.push({ id: ref.id, ...data });
    goalForm = false;
    render();
  } catch (ex) { err(saveError(ex)); }
});

// Save the birthday to the archer's roster profile (rules allow a family to change only these fields).
root.addEventListener("submit", async (e) => {
  if (e.target.id !== "pa-bday") return;
  e.preventDefault();
  const f = e.target, a = kids.find((k) => k.id === f.dataset.rid), v = f.elements.bday.value;
  const err = (m) => { const x = $("#pa-bday-err"); x.textContent = m; x.hidden = false; };
  const yr = +v.slice(0, 4), now = new Date().getFullYear();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || yr < now - 30 || yr > now - 3) return err("Please pick the birthday from the calendar.");
  const btn = f.querySelector('button[type="submit"]'); btn.disabled = true; btn.textContent = "Saving…";
  try {
    await famSave(a.id, "birth", { birthDate: v, birthYear: yr }, () => setDoc(doc(db, "roster", a.id), { birthDate: v, birthYear: yr, birthBy: String(viewer.email || "").toLowerCase(), birthAt: serverTimestamp() }, { merge: true }));
    a.birthDate = v; a.birthYear = yr; bdayEdit = false;
    render();
  } catch (ex) { btn.disabled = false; btn.textContent = "Save birthday"; err(saveError(ex)); }
});

// Remember which folded sections are open across re-renders.
root.addEventListener("toggle", (e) => { const d = e.target; if (d.dataset && d.dataset.fold) folds[d.dataset.fold] = d.open; }, true);

// Save WhatsApp numbers to the roster profile (rules let a family change only these fields).
root.addEventListener("submit", async (e) => {
  if (e.target.id !== "pa-wa") return;
  e.preventDefault();
  const f = e.target, err = (m) => { const x = $("#pa-wa-err"); x.textContent = m; x.hidden = false; };
  const list = [];
  for (const row of f.querySelectorAll("[data-warow]")) {
    const rel = row.querySelector('[name="rel"]').value, name = row.querySelector('[name="nm"]').value.trim().slice(0, 40), raw = row.querySelector('[name="ph"]').value.trim();
    if (!raw && !name) continue;
    const phone = normPhone(raw);
    if (!phone) { row.querySelector('[name="ph"]').focus(); return err(`Please check the number for ${name || rel}. Use a 10-digit US number, or start with + and the country code.`); }
    if (!list.some((c) => c.phone === phone)) list.push({ rel: WA_RELS.includes(rel) ? rel : "Other", name, phone });
  }
  if (!list.length) return err("Add at least one WhatsApp number.");
  const targets = [kids.find((k) => k.id === f.dataset.rid), ...kids.filter((k) => k.id !== f.dataset.rid)];
  const btn = f.querySelector('button[type="submit"]'); btn.disabled = true; btn.textContent = "Saving…";
  try {
    for (const k of targets) {
      await famSave(k.id, "whatsapp", { whatsapp: list }, () => setDoc(doc(db, "roster", k.id), { whatsapp: list, whatsappBy: String(viewer.email || "").toLowerCase(), whatsappAt: serverTimestamp() }, { merge: true }));
      k.whatsapp = list;
    }
    waEdit = false;
    render();
  } catch (ex) { btn.disabled = false; btn.textContent = "Save numbers"; err(saveError(ex)); }
});

// Create the parent's own free archer profile (rules: signed-in, owns the child named in childId, own email only).
root.addEventListener("submit", async (e) => {
  if (e.target.id !== "pa-me") return;
  e.preventDefault();
  const f = e.target.elements, err = (m, el) => { const x = $("#pa-me-err"); x.textContent = m; x.hidden = false; el && el.focus(); };
  const first = f.first.value.trim().slice(0, 60), last = f.last.value.trim().slice(0, 60), bday = f.bday.value, y = new Date().getFullYear();
  if (!first) return err("Please enter your first name.", f.first);
  if (!last) return err("Please enter your last name.", f.last);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(bday) || +bday.slice(0, 4) > y - 18 || +bday.slice(0, 4) < y - 100) return err("Please pick your birthday from the calendar.", f.bday);
  if (!f.g.value) return err("Please choose men or women.", f.g);
  if (!f.bow.value) return err("Please choose your bow style.", f.bow);
  const child = kids.find((k) => k.id === e.target.dataset.child);
  const email = myEmail();
  const slugp = (t) => String(t).toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  let id = `${slugp(first)}-${slugp(last)}-parent`.slice(0, 100);
  if (kids.some((k) => k.id === id)) id = `${id}-2`;
  const data = {
    firstName: first, lastName: last, gender: f.g.value, division: f.bow.value, birthDate: bday, birthYear: +bday.slice(0, 4),
    club: f.club.value.trim().slice(0, 80), email, loginEmail: email, parent: `${first} ${last}`, phone: String(child.phone || "").slice(0, 30),
    parentArcher: true, memberStatus: "parent", publicShow: false, childId: child.id,
    notes: `Parent archer (free), added on My Archers ${new Date().toLocaleDateString("en-US")}.`, createdAt: serverTimestamp()
  };
  const wa = waList(child);
  if (wa.length) data.whatsapp = wa;
  const btn = e.target.querySelector('button[type="submit"]'); btn.disabled = true; btn.textContent = "Adding…";
  try {
    await setDoc(doc(db, "roster", id), data);
    kids.push({ id, ...data });
    addPanel = ""; cur = kids.length - 1; program = ""; seasonSel = "all";
    render();
    window.scrollTo({ top: 0 });
  } catch (ex) {
    btn.disabled = false; btn.textContent = "Add me →";
    err((logSaveFail(ex), ex) && ex.code === "permission-denied" ? "We couldn't add you. You may already have an archer profile, or your email isn't verified yet. Ask a coach to help." : saveError(ex));
  }
});

// New challenge + logging challenge scores.
root.addEventListener("submit", async (e) => {
  const f = e.target;
  if (f.id === "pa-chalnew") {
    e.preventDefault();
    const err = (m) => { const x = $("#pa-chal-err"); x.textContent = m; x.hidden = false; };
    const me = kids.find((k) => k.id === f.dataset.rid);
    const who = [...f.querySelectorAll('input[name="who"]:checked')].map((i) => i.value);
    if (!who.length) return err("Pick at least one archer to challenge.");
    if (who.length > 6) return err("You can challenge up to 6 archers.");
    const start = f.elements.start.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || start < todayYmd()) return err("Pick a start date from today on.");
    const metric = f.elements.metric.value, end = ymdAdd(start, 6);
    let lines = null;
    if (metric === "ou") {
      const lv = Math.round(+(f.elements.ouline ? f.elements.ouline.value : ""));
      if (!(lv > 0)) return err("Over / Under: enter your line (your average score on that target).");
      lines = { [me.id]: lv };
    }
    const board = lbBoard.archers || [];
    const meB = board.find((x) => x.id === me.id);
    const names = { [me.id]: meB ? meB.n : shortName(me) }, bows = { [me.id]: (meB && meB.bow) || bowOf(me.division) };
    for (const id of who) { const x = board.find((b) => b.id === id); names[id] = x ? x.n : "Archer"; bows[id] = x ? x.bow : ""; }
    const hcap = {};
    for (const id of [me.id, ...who]) {
      const pv = f.elements["hp_" + id] ? f.elements["hp_" + id].value.trim() : "", iv = f.elements["hi_" + id] ? f.elements["hi_" + id].value : "";
      const h = {};
      if (pv !== "") { const n = Math.round(+pv); if (!Number.isFinite(n) || n < -50 || n > 50) return err("Bonus points must be between -50 and 50."); h.p = n; }
      if (iv === "x" || iv === "big") h.i = iv;
      if (Object.keys(h).length) hcap[id] = h;
    }
    const btn = f.querySelector('button[type="submit"]'); btn.disabled = true; btn.textContent = "Sending…";
    try {
      const ref = await addDoc(collection(db, "chal"), { ...(Object.keys(hcap).length ? { hcap } : {}), ...(lines ? { lines } : {}),
        by: me.id, metric, face: f.elements.face.value, start, end, bonus: Math.max(0, Math.min(60, Math.round(+f.elements.bonus.value || 0))),
        members: [me.id, ...who], names, bows, emails: [myEmail()], status: { [me.id]: "in" }, log: {}, lastBy: me.id, createdAt: serverTimestamp()
      });
      for (const rid of who) {
        await setDoc(doc(db, "chalinv", `${ref.id}_${rid}`), { cid: ref.id, rid, from: names[me.id], metric, face: f.elements.face.value, start, end,
          names: Object.entries(names).filter(([k]) => k !== rid).map(([, v]) => v), createdAt: serverTimestamp() });
      }
      chalForm = false; chalMsg = `Challenge sent to ${who.map((id) => names[id]).join(", ")}. It starts ${fmtDate(parseYmd(start))}.`;
      // Phone alerts to the invited archers' families (the alerts service checks this family started it).
      auth.currentUser.getIdToken().then((tok) => fetch("https://spx-alerts-435362402938.us-central1.run.app/notify", { method: "POST", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" }, body: JSON.stringify({ kind: "challenge", id: ref.id }) })).catch(() => {});
      await loadChallenges(); render();
    } catch (ex) { btn.disabled = false; btn.textContent = "Send challenge →"; err(saveError(ex)); }
    return;
  }
  if (f.classList && f.classList.contains("pa-chal-log")) {
    e.preventDefault();
    const c = chals.find((x) => x.id === f.dataset.chal), a = kids[cur], el = f.elements;
    const errEl = f.querySelector(".join-error"), err = (m) => { errEl.textContent = m; errEl.hidden = false; };
    const entry = { id: Date.now(), d: el.d.value };
    if (!entry.d || entry.d < c.start || entry.d > c.end) return err("Pick a date inside the challenge week.");
    if (el.s) {
      const sc = Math.round(+el.s.value);
      if (!(sc > 0)) return err("Please enter the score.");
      entry.s = sc; entry.o = (FACE[c.face] || {}).out || 300; entry.x = Math.round(+el.x.value || 0);
      if (el.t) { if (el.t.value === "") return err("Compound: enter how many 10s were not X's."); entry.t = Math.round(+el.t.value || 0); }
    }
    if (el.a) { const n = Math.round(+el.a.value || 0); if ((c.metric === "arrows" || c.metric === "darrows") && !(n > 0)) return err("How many arrows?"); if (n) entry.a = n; }
    if (entry.s == null && !entry.a) return err("Add a score or arrows.");
    try {
      await updateDoc(doc(db, "chal", c.id), { [`log.${a.id}`]: arrayUnion(entry), lastBy: a.id });
      chalMsg = "Logged!";
      await loadChallenges(); render();
    } catch (ex) { err(saveError(ex)); }
  }
});

// Log a coach-challenge score or arrows (only the archer's own entry doc).
root.addEventListener("submit", async (e) => {
  const f = e.target;
  if (!f.classList || !f.classList.contains("pa-cc-log")) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const c = cchals.find((x) => x.id === f.dataset.cc), a = kids[cur], el = f.elements;
  const errEl = f.querySelector(".join-error"), err = (m) => { errEl.textContent = m; errEl.hidden = false; };
  const entry = { id: Date.now(), d: el.d.value };
  if (!entry.d || entry.d < c.start || entry.d > c.end) return err("Pick a date inside the challenge.");
  if (el.s) {
    const sc = Math.round(+el.s.value);
    if (!(sc > 0)) return err("Please enter the score.");
    entry.s = sc; entry.o = (FACE[c.face] || {}).out || +c.faceOut || 300; entry.x = Math.round(+el.x.value || 0);
    if (el.t) { if (el.t.value === "") return err("Compound: enter how many 10s were not X's."); entry.t = Math.round(+el.t.value || 0); }
  }
  if (el.a) { const n = Math.round(+el.a.value || 0); if ((c.metric === "arrows" || c.goalKind === "arrows") && !(n > 0)) return err("How many arrows?"); if (n) entry.a = n; }
  const id = `${c.id}_${a.id}`;
  try {
    if (ccEnt[id]) await updateDoc(doc(db, "cchalent", id), { log: arrayUnion(entry) });
    else await setDoc(doc(db, "cchalent", id), { cid: c.id, rid: a.id, log: [entry], out: false });
    chalMsg = "Logged!";
    await loadCoachChallenges(); render();
  } catch (ex) { err(saveError(ex)); }
}, true);

// Handicap rows follow the archers picked for a new challenge.
root.addEventListener("change", (e) => {
  const cb = e.target.closest && e.target.closest('#pa-chalnew input[name="who"]');
  if (!cb) return;
  const box = $("#pa-hcap-rows");
  if (cb.checked) { if (!box.querySelector(`[data-hc="${CSS.escape(cb.value)}"]`)) box.insertAdjacentHTML("beforeend", hcapRow(cb.value, cb.dataset.n, cb.dataset.bow)); }
  else box.querySelector(`[data-hc="${CSS.escape(cb.value)}"]`)?.remove();
});

// Give an email access to this archer.
root.addEventListener("submit", async (e) => {
  if (e.target.id !== "pa-inv") return;
  e.preventDefault();
  const f = e.target, a = kids.find((k) => k.id === f.dataset.rid), err = (m) => { const x = $("#pa-inv-err"); x.textContent = m; x.hidden = false; };
  const email = f.elements.email.value.trim().toLowerCase(), rel = f.elements.rel.value;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err("Please enter a valid email.");
  if (email === myEmail()) return err("That's your own email. You already have access.");
  const id = `${email}__${a.id}`;
  const btn = f.querySelector('button[type="submit"]'); btn.disabled = true;
  try {
    const data = { email, rid: a.id, relation: ["self", "parent", "family"].includes(rel) ? rel : "family", name: String(a.firstName || "").slice(0, 60), by: myEmail(), createdAt: serverTimestamp() };
    await setDoc(doc(db, "accinv", id), data);
    myInvites = [...myInvites.filter((i) => i.id !== id), { id, ...data }];
    invForm = false; invMsg = `Done. ${email} can now sign in at teamspiderx.com/myarchers and see ${a.firstName}.`;
    render();
  } catch (ex) { btn.disabled = false; err((logSaveFail(ex), ex) && ex.code === "permission-denied" ? "We couldn't add that. Only a parent login can give access. Try signing out and back in, or ask a coach." : saveError(ex)); }
});

// Running total while typing round scores.
root.addEventListener("input", (e) => {
  const f = e.target.closest(".pa-rfamform");
  if (!f) return;
  const vals = [...f.querySelectorAll("input")].map((i) => +i.value || 0), sum = vals.reduce((t, n) => t + n, 0), total = +f.dataset.total;
  const out = f.querySelector(".pa-rfam-sum");
  out.textContent = `Adds up to ${sum} of ${total}${sum === total ? " ✓" : ""}`;
  out.classList.toggle("is-ok", sum === total);
});

// Over / Under: show the creator's line under the format picker.
root.addEventListener("change", (e) => {
  const f = e.target.closest("#pa-chalnew");
  if (!f || !["metric", "face"].includes(e.target.name)) return;
  const box = document.getElementById("pa-ou-line"), me = kids.find((k) => k.id === f.dataset.rid);
  if (!box || !me) return;
  const on = f.elements.metric.value === "ou";
  box.hidden = !on;
  if (!on) { box.innerHTML = ""; return; }
  const sa = seasonAvg(me, f.elements.face.value);
  box.innerHTML = `<label class="field"><span>Your line (score to beat each day)</span><input name="ouline" type="number" min="1" max="1440" inputmode="numeric" value="${sa.avg ?? ""}"${sa.n >= 3 ? " readonly" : ""}></label>
    <p class="muted-s">${sa.n >= 3 ? `Your season average on ${esc(FACE[f.elements.face.value].name)}: ${sa.avg} from ${sa.n} rounds. Everyone else's line is their own average, set when they accept.` : `Only ${sa.n} round${sa.n === 1 ? "" : "s"} on this target this season, so type your usual score.`}</p>`;
});

/* ---------------- My tournaments (trips) + membership numbers ----------------
   A family adds tournaments from our Upcoming list (homepage button, the calendar, or the list here). Each trip has
   who's going, a Registered box, and the same travel checklist: hotel, flights, rental car. Trips are private to the
   family emails in `owners` (trips/{id}); only "registered" goes to coaches (tripregs/{id}, no travel details). */
const tYmd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
let teamEvents = [], trips = [], tripOpen = "", tripSec = -1, calMonth = "", calPick = "", tripNew = null;
const isOwnKey = (k) => String(k || "").startsWith("own-");
const TRIP_TYPES = {
  hotel: { ic: "🏨", name: "Hotel", f: [["a", "Check-in", "date"], ["b", "Check-out", "date"], ["c", "Hotel name", "", 2], ["d", "Address", "", 2], ["e", "Confirmation #", "", 2]] },
  flight: { ic: "✈️", name: "Flights", f: [["-", "Going"], ["a", "Departure date", "date"], ["b", "Airline"], ["c", "Flight #"], ["e", "Confirmation #"], ["d", "Departs (airport · time)", "", 2], ["g", "Arrives (airport · time)", "", 2],
    ["-", "Coming home"], ["h", "Departure date", "date"], ["i", "Airline"], ["j", "Flight #"], ["n", "Confirmation #"], ["k", "Departs (airport · time)", "", 2], ["m", "Arrives (airport · time)", "", 2]] },
  car: { ic: "🚗", name: "Rental car", f: [["a", "Pick up", "date"], ["b", "Return", "date"], ["c", "Company"], ["e", "Confirmation #"]] }
};
const famEmails = () => {
  const s = new Set([String(viewer && viewer.email || "").toLowerCase()]);
  for (const k of kids) for (const [f, v] of Object.entries(k)) if (/email/i.test(f) && typeof v === "string" && /@/.test(v)) s.add(v.trim().toLowerCase());
  return [...s].filter(Boolean).slice(0, 8);
};
const evKey = (e) => String(e.id || `${e.start}|${e.name}`);
const evEndD = (e) => e.end || e.start;
const tripFor = (key) => trips.find((t) => t.key === key);
const fmtRange = (s, e) => {
  if (!s) return "";
  const a = parseYmd(s), b = e && e !== s ? parseYmd(e) : null;
  const m = (d) => d.toLocaleDateString("en-US", { month: "short" });
  return b ? (a.getMonth() === b.getMonth() ? `${m(a)} ${a.getDate()}–${b.getDate()}, ${b.getFullYear()}` : `${m(a)} ${a.getDate()} – ${m(b)} ${b.getDate()}, ${b.getFullYear()}`) : `${m(a)} ${a.getDate()}, ${a.getFullYear()}`;
};
async function loadTrips() {
  if (coachView || !viewer) return;
  try { const ev = await loadSite("events"); teamEvents = JSON.parse(ev.json || "[]").filter((e) => e.start && e.show !== false); } catch { teamEvents = []; }
  try {
    trips = (await getDocs(query(collection(db, "trips"), where("owners", "array-contains", String(viewer.email || "").toLowerCase())))).docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch { trips = []; }
  for (const t of trips) t.items = mergeFlights(t.items);
  trips.sort((a, b) => String(a.start).localeCompare(String(b.start)));
}
const tripDefaults = () => [{ t: "hotel", done: false }, { t: "flight", done: false }, { t: "car", done: false }];
// Trips made before flights were one section had "going" and "coming home" flights: show them as one Flights section.
function mergeFlights(items) {
  const list = Array.isArray(items) ? items : [];
  const gi = list.findIndex((x) => x.t === "flight" && /going/i.test(x.l || "")), hi = list.findIndex((x) => x.t === "flight" && /home|return|back/i.test(x.l || ""));
  if (gi < 0 || hi < 0) return list;
  const g = list[gi], h = list[hi];
  const m = { t: "flight", done: !!(g.done && h.done), a: g.a, b: g.b, c: g.c, d: g.d, e: g.e, g: g.g, h: h.a, i: h.b, j: h.c, k: h.d, m: h.g, n: h.e };
  for (const k of Object.keys(m)) if (m[k] === undefined || m[k] === "") delete m[k];
  return list.map((x, j) => (j === gi ? m : x)).filter((_, j) => j !== hi);
}
async function addTrip(e) {
  const have = tripFor(evKey(e));
  if (have) return have;
  const data = { owners: famEmails(), key: evKey(e), name: String(e.name || "").slice(0, 160), start: e.start, end: e.end || e.start, place: String(e.place || "").slice(0, 160),
    link: /^https?:\/\//i.test(e.link || "") ? e.link : "", org: String(e.org || "").slice(0, 40), archers: kids.filter((k) => !k.parentArcher).map((k) => k.id).slice(0, 10),
    registered: false, items: tripDefaults(), notes: "", ...(e.shared ? { shared: true } : {}), createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
  const ref = await addDoc(collection(db, "trips"), data);
  const t = { id: ref.id, ...data };
  trips.push(t); trips.sort((a, b) => String(a.start).localeCompare(String(b.start)));
  return t;
}
async function saveTrip(t, fields) {
  Object.assign(t, fields);
  const { id, ...rest } = t;
  await setDoc(doc(db, "trips", id), { ...rest, updatedAt: serverTimestamp() });
}
async function syncReg(t) {
  const ref = doc(db, "tripregs", t.id);
  if (t.registered) {
    const names = kids.filter((k) => t.archers.includes(k.id)).map((k) => `${k.firstName} ${k.lastName || ""}`.trim()).slice(0, 10);
    await setDoc(ref, { owners: t.owners, key: t.key, name: t.name, start: t.start, names, updatedAt: serverTimestamp() });
  } else { try { await deleteDoc(ref); } catch { /* wasn't there */ } }
}
const doneN = (t) => (t.items || []).filter((x) => x.done).length;
function tripSummary(x) {
  if (x.t === "hotel") return [x.c, x.a && x.b ? `${x.a} → ${x.b}` : x.a, x.e && `#${x.e}`].filter(Boolean).join(" · ");
  if (x.t === "flight") {
    const leg = (dt, al, no, dep, arr) => [dt, [al, no].filter(Boolean).join(" "), dep && arr ? `${dep} → ${arr}` : dep || arr].filter(Boolean).join(" · ");
    const go = leg(x.a, x.b, x.c, x.d, x.g), home = leg(x.h, x.i, x.j, x.k, x.m);
    return [go && `Going: ${go}`, home && `Home: ${home}`].filter(Boolean).join("  ·  ");
  }
  return [x.c, x.a && x.b ? `${x.a} → ${x.b}` : x.a, x.e && `#${x.e}`].filter(Boolean).join(" · ");
}
function tripSection(t, x, i) {
  const T = TRIP_TYPES[x.t] || TRIP_TYPES.hotel, open = tripSec === i, sum = tripSummary(x);
  const title = x.t === "flight" ? `Flights${x.l ? " · " + x.l : ""}` : T.name;
  return `<div class="pt-sec${open ? " is-open" : ""}">
    <div class="pt-sech"><label class="pt-cb"><input type="checkbox" data-tdone="${i}"${x.done ? " checked" : ""} aria-label="${esc(title)} done"><span></span></label>
      <span class="pt-ico" aria-hidden="true">${T.ic}</span><b>${esc(title)}</b>
      <button type="button" class="link-btn" data-tsec="${i}">${open ? "Close" : sum ? "Open" : "Add details"}</button></div>
    ${open ? `<div class="pt-fields">${T.f.map(([k, lab, type, w]) => k === "-" ? `<p class="pt-fh">${esc(lab)}</p>` : `<label class="pt-f${w ? " w2" : ""}"><span>${esc(lab)}</span><input ${type === "date" ? 'type="date"' : 'type="text" maxlength="120"'} data-tf="${i}.${k}" value="${esc(x[k] || "")}"></label>`).join("")}
      <div class="pt-f w2 pt-rm"><button type="button" class="link-btn danger" data-tdel="${i}">${x.t === "flight" ? "Remove these flights" : `Remove this ${esc(T.name.toLowerCase())}`}</button></div></div>`
      : sum ? `<div class="pt-sum">${esc(sum)}</div>` : ""}
  </div>`;
}
function tripDetail(t) {
  const going = kids.filter((k) => t.archers.includes(k.id));
  return `<div class="pt-detail pa-box">
    <button type="button" class="link-btn pt-back" data-topen="">‹ My tournaments</button>
    <div class="pt-dh"><div><span class="pa-lab">${esc(fmtRange(t.start, t.end))}</span><h2 class="pa-h2">${esc(t.name)}</h2>
      <div class="pt-meta">${t.place ? `<span>📍 ${esc(t.place)}</span>` : ""}${t.org ? `<span>${esc(t.org)}</span>` : ""}${t.link ? `<a href="${esc(t.link)}" target="_blank" rel="noopener">Tournament site ↗</a>` : ""}</div></div>
      <span class="pt-dacts">${isOwnKey(t.key) && !onTeam(t) ? `<button type="button" class="link-btn" data-tedit>Edit</button>` : ""}<button type="button" class="link-btn danger" data-tremove>Remove</button></span></div>
    ${isOwnKey(t.key) ? ownStatus(t) : ""}
    <div class="pt-going"><span class="pa-lab">Who's going</span>${kids.map((k) => `<button type="button" class="pt-chip" aria-pressed="${t.archers.includes(k.id)}" data-tarch="${esc(k.id)}">${t.archers.includes(k.id) ? "✓ " : "+ "}${esc(k.firstName)}</button>`).join("")}</div>
    <label class="pt-reg${t.registered ? " is-on" : ""}"><span class="pt-cb"><input type="checkbox" data-treg${t.registered ? " checked" : ""}><span></span></span>
      <span><b>Registered</b><small>${t.registered ? `Coaches can see ${going.length ? esc(going.map((k) => k.firstName).join(" & ")) + " is" : "you're"} registered.` : "Tick this once you've signed up on the tournament site."} Travel details stay private 🔒</small></span></label>
    <p class="pa-lab pt-cl">Travel checklist · ${doneN(t)} of ${(t.items || []).length} done</p>
    ${(t.items || []).map((x, i) => tripSection(t, x, i)).join("")}
    <div class="pt-adds"><button type="button" class="link-btn" data-tadd="hotel">+ Another hotel</button><button type="button" class="link-btn" data-tadd="flight">+ More flights</button><button type="button" class="link-btn" data-tadd="car">+ Another rental car</button></div>
    <label class="pt-f w2 pt-notes"><span>Notes</span><textarea data-tnotes maxlength="2000" rows="3" placeholder="Practice times, packing list, who's driving…">${esc(t.notes || "")}</textarea></label>
  </div>`;
}
const onTeam = (t) => teamEvents.some((e) => evKey(e) === t.key);
function ownStatus(t) {
  if (onTeam(t)) return `<div class="pt-own is-ok">✓ <b>On the team calendar.</b> A coach approved it, so every family can see it and add it.</div>`;
  if (t.shared) return `<div class="pt-own">⏳ <b>Sent to the coaches.</b> Once a coach approves it, it shows on the team calendar and the homepage.</div>`;
  return `<div class="pt-own">🔒 <b>Only your family sees this.</b> <button type="button" class="link-btn" data-tshare>Share with the team →</button></div>`;
}
const OWN_ORGS = ["USA Archery", "TSAA", "TFAA", "NFAA", "S3DA", "ASA", "Vegas", "Lancaster", "Texas Ringer", "4-H", "HLSR Target", "HLSR 3D", "Other"];
// Add (tripNew = {start}) or edit (tripNew = {id}) a tournament that isn't on the team list.
function tripForm(n) {
  const t = n.id ? trips.find((x) => x.id === n.id) : null, v = t || n;
  return `<form class="pt-detail pa-box pt-new" id="pt-new" novalidate>
    <button type="button" class="link-btn pt-back" data-tcancel>‹ My tournaments</button>
    <h2 class="pa-h2">${t ? "Edit tournament" : "Add your own tournament"}</h2>
    <p class="muted-s">For a tournament that isn't on the team calendar yet. It goes in your My tournaments with the same Registered box and travel checklist.</p>
    <div class="pt-fields pt-newf">
      <label class="pt-f w4"><span>Tournament name</span><input name="name" required maxlength="120" value="${esc(v.name || "")}"></label>
      <label class="pt-f"><span>Start date</span><input name="start" type="date" required value="${esc(v.start || "")}"></label>
      <label class="pt-f"><span>End date (optional)</span><input name="end" type="date" value="${esc(v.end && v.end !== v.start ? v.end : "")}"></label>
      <label class="pt-f w2"><span>Location</span><input name="place" maxlength="120" placeholder="Range, city" value="${esc(v.place || "")}"></label>
      <label class="pt-f w2"><span>Organization</span><select name="org">${OWN_ORGS.map((o) => `<option${o === (v.org || "USA Archery") ? " selected" : ""}>${o}</option>`).join("")}</select></label>
      <label class="pt-f w2"><span>Sign-up / registration link</span><input name="link" type="url" maxlength="500" placeholder="https://…" value="${esc(v.link || "")}"></label>
    </div>
    ${t && t.shared ? "" : `<label class="pt-reg pt-share"><span class="pt-cb"><input type="checkbox" name="share"><span></span></span>
      <span><b>Share with the team</b><small>A coach checks it, then it shows on the team calendar and the homepage so other families can sign up and add it. Needs the sign-up link. Your hotel, flights and notes stay private 🔒</small></span></label>
    <label class="pt-f w4 pt-sharenote" hidden><span>Note for the coaches (optional)</span><input name="notes" maxlength="300" placeholder="Divisions, deadlines, anything useful"></label>`}
    <p class="join-error" id="pt-new-err" role="alert" hidden></p>
    <div class="pt-newacts"><button class="btn btn-red" type="submit">${t ? "Save" : "Add to My tournaments"}</button><button type="button" class="link-btn" data-tcancel>Cancel</button></div>
  </form>`;
}
const newKey = () => "own-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
async function shareTrip(t, notes = "") {
  const rid = (kids.find((k) => !k.parentArcher) || kids[0] || {}).id;
  if (!rid) throw new Error("No archer on this account.");
  await setDoc(doc(db, "eventreqs", t.key), { name: t.name.slice(0, 120), start: t.start, end: t.end && t.end !== t.start ? t.end : "", place: String(t.place || "").slice(0, 120),
    org: String(t.org || "").slice(0, 40), link: t.link, notes: String(notes || "").slice(0, 300), rosterId: rid, email: String(viewer.email).toLowerCase(), status: "pending", createdAt: serverTimestamp() });
  await saveTrip(t, { shared: true });
}
document.addEventListener("change", (e) => {
  if (e.target.matches('#pt-new [name="share"]')) { const n = document.querySelector(".pt-sharenote"); if (n) n.hidden = !e.target.checked; e.target.closest(".pt-reg")?.classList.toggle("is-on", e.target.checked); }
});
document.addEventListener("submit", async (e) => {
  if (e.target.id !== "pt-new") return;
  e.preventDefault();
  const f = e.target.elements, err = document.getElementById("pt-new-err");
  const bad = (m) => { err.textContent = m; err.hidden = false; };
  const name = f.name.value.trim(), start = f.start.value, end = f.end.value || start, link = f.link.value.trim(), share = f.share && f.share.checked;
  if (!name) return bad("Please enter the tournament name.");
  if (!start) return bad("Please enter the start date.");
  if (end < start) return bad("The end date is before the start date.");
  if (link && !/^https:\/\/[^\s]+\.[^\s]+/i.test(link)) return bad("The link should start with https://");
  if (share && !link) return bad("To share with the team, paste the sign-up link so other families can register.");
  const info = { name, start, end, place: f.place.value.trim().slice(0, 160), org: f.org.value, link };
  const btn = e.target.querySelector('[type="submit"]'); btn.disabled = true;
  try {
    let t = tripNew && tripNew.id ? trips.find((x) => x.id === tripNew.id) : null;
    if (t) await saveTrip(t, info);
    else t = await addTrip({ id: newKey(), ...info });
    if (share) await shareTrip(t, f.notes ? f.notes.value.trim() : "");
    trips.sort((a, b) => String(a.start).localeCompare(String(b.start)));
    tripNew = null; tripOpen = t.id; tripSec = -1; calMonth = start.slice(0, 7); calPick = "";
    render(); document.querySelector(".pt-right")?.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (ex) { btn.disabled = false; bad("Couldn't save: " + (ex.message || ex)); }
});
function tripCal() {
  const today = tYmd(new Date());
  if (!calMonth) { const nx = [...trips, ...teamEvents].map((e) => evEndD(e)).filter((d) => d >= today).sort()[0]; calMonth = (nx || today).slice(0, 7); }
  const [Y, M] = calMonth.split("-").map(Number);
  const first = new Date(Y, M - 1, 1), days = new Date(Y, M, 0).getDate();
  const evs = teamEvents.map((e) => ({ e, mine: !!tripFor(evKey(e)) }));
  for (const t of trips) if (!teamEvents.some((e) => evKey(e) === t.key)) evs.push({ e: { id: t.key, name: t.name, start: t.start, end: t.end, place: t.place }, mine: true });
  const cells = [];
  for (let i = 0; i < first.getDay(); i++) cells.push(`<div class="pt-d is-x"></div>`);
  for (let d = 1; d <= days; d++) {
    const ds = `${calMonth}-${String(d).padStart(2, "0")}`;
    const on = evs.filter(({ e }) => e.start <= ds && evEndD(e) >= ds);
    cells.push(`<div class="pt-d${ds === today ? " is-today" : ""}" data-tday="${ds}" title="Add a tournament on this day"><span class="pt-dn">${d}</span>${on.map(({ e, mine }) => `<button type="button" class="pt-ev ${mine ? "is-mine" : ""}" data-tcal="${esc(evKey(e))}" title="${esc(e.name)}"><span>${esc(String(e.name).replace(/^(20\d\d)\s+|\s+(20\d\d)$/g, "").replace(/^(Indoor|Outdoor)\s+/i, ""))}</span></button>`).join("")}</div>`);
  }
  const mName = first.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const pick = calPick && evs.find(({ e }) => evKey(e) === calPick);
  return `<div class="pa-box pt-calbox">
    <div class="pt-mh"><button type="button" class="link-btn" data-tmon="-1" aria-label="Previous month">‹</button><b>${esc(mName)}</b><button type="button" class="link-btn" data-tmon="1" aria-label="Next month">›</button></div>
    <div class="pt-cal">${["S", "M", "T", "W", "T", "F", "S"].map((x) => `<span class="pt-dw">${x}</span>`).join("")}${cells.join("")}</div>
    <div class="pt-lg"><span><i class="pt-sw is-mine"></i>In My tournaments</span><span><i class="pt-sw"></i>Other team tournaments</span><button type="button" class="link-btn pt-lg-add" data-tnew>+ Add your own</button></div>
    ${pick && !pick.mine ? `<div class="pt-pick"><div><b>${esc(pick.e.name)}</b><small>${esc(fmtRange(pick.e.start, pick.e.end))}${pick.e.place ? " · " + esc(pick.e.place) : ""}</small></div>
      ${pick.e.link ? `<a class="btn btn-outline btn-sm" href="${esc(pick.e.link)}" target="_blank" rel="noopener">Register ↗</a>` : ""}<button type="button" class="btn btn-red btn-sm" data-tadd-ev="${esc(calPick)}">+ Add to My tournaments</button></div>` : ""}
  </div>`;
}
function tripRow(t) {
  const a = parseYmd(t.start), mon = a.toLocaleDateString("en-US", { month: "short" }).toUpperCase();
  const b = t.end && t.end !== t.start ? parseYmd(t.end) : null;
  const going = kids.filter((k) => t.archers.includes(k.id)).map((k) => k.firstName).join(", ");
  return `<button type="button" class="pt-row${tripOpen === t.id ? " is-on" : ""}" data-topen="${esc(t.id)}"><span class="pt-dt"><small>${mon}</small>${a.getDate()}${b ? "–" + b.getDate() : ""}</span>
    <span class="pt-rn"><b>${esc(t.name)}</b><small>${esc([t.place, going, `checklist ${doneN(t)} of ${(t.items || []).length}`].filter(Boolean).join(" · "))}</small></span>
    <span class="pt-pill ${t.registered ? "is-ok" : ""}">${t.registered ? "Registered" : "Not registered"}</span></button>`;
}
function tripsBlock() {
  if (coachView) return "";
  const today = tYmd(new Date());
  const mine = trips.filter((t) => (t.end || t.start) >= today), past = trips.filter((t) => (t.end || t.start) < today).reverse();
  const more = teamEvents.filter((e) => evEndD(e) >= today && !tripFor(evKey(e))).sort((x, y) => x.start.localeCompare(y.start));
  const open = trips.find((t) => t.id === tripOpen);
  return `<div class="pt-wrap${open || tripNew ? " has-open" : ""}">
    <div class="pt-left">
      ${tripCal()}
      <section class="pa-box"><div class="pa-chart-head"><h2 class="pa-h2">My tournaments</h2><span class="muted-s">${mine.length} coming up · <button type="button" class="link-btn" data-tnew>+ Add your own</button></span></div>
        ${mine.length ? mine.map(tripRow).join("") : `<p class="muted">Nothing yet. Add a tournament from the calendar or the list below.</p>`}
        ${past.length ? `<details class="pt-past"><summary>Past (${past.length})</summary>${past.map(tripRow).join("")}</details>` : ""}
        ${more.length ? `<p class="pa-lab pt-more-h">More team tournaments</p>${more.slice(0, 12).map((e) => {
          const a = parseYmd(e.start);
          return `<div class="pt-row is-more"><span class="pt-dt"><small>${a.toLocaleDateString("en-US", { month: "short" }).toUpperCase()}</small>${a.getDate()}</span><span class="pt-rn"><b>${esc(e.name)}</b><small>${esc(e.place || "")}${e.link ? ` · <a href="${esc(e.link)}" target="_blank" rel="noopener">Sign up ↗</a>` : ""}</small></span><button type="button" class="btn btn-red btn-sm" data-tadd-ev="${esc(evKey(e))}">+ Add</button></div>`;
        }).join("")}` : ""}
      </section>
    </div>
    <div class="pt-right">${tripNew ? tripForm(tripNew) : open ? tripDetail(open) : `<div class="pa-box pt-empty"><p class="muted">Pick a tournament to see its info, mark it Registered and fill in hotel, flights and rental car.</p></div>`}</div>
  </div>`;
}
async function tripAct(fn, okMsg) {
  try { await fn(); render(); } catch (err) { alert("Couldn't save: " + (err.message || err)); render(); }
}
document.addEventListener("click", async (e) => {
  const t = trips.find((x) => x.id === tripOpen);
  let b;
  if ((b = e.target.closest("[data-tmon]"))) { const [Y, M] = calMonth.split("-").map(Number); const d = new Date(Y, M - 1 + Number(b.dataset.tmon), 1); calMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; calPick = ""; render(); return; }
  if ((b = e.target.closest("[data-tnew]"))) { tripNew = { start: "" }; tripOpen = ""; render(); document.querySelector(".pt-right")?.scrollIntoView({ behavior: "smooth", block: "start" }); setTimeout(() => document.querySelector('#pt-new [name="name"]')?.focus({ preventScroll: true }), 0); return; }
  if ((b = e.target.closest("[data-tcancel]"))) { tripNew = null; render(); return; }
  if (!e.target.closest("[data-tcal]") && (b = e.target.closest("[data-tday]"))) { tripNew = { start: b.dataset.tday }; tripOpen = ""; calPick = ""; render(); document.querySelector(".pt-right")?.scrollIntoView({ behavior: "smooth", block: "start" }); setTimeout(() => document.querySelector('#pt-new [name="name"]')?.focus({ preventScroll: true }), 0); return; }
  if ((b = e.target.closest("[data-tcal]"))) { const tr = tripFor(b.dataset.tcal); if (tr) { tripOpen = tr.id; tripSec = -1; calPick = ""; } else calPick = calPick === b.dataset.tcal ? "" : b.dataset.tcal; render(); if (tr) document.querySelector(".pt-right")?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
  if ((b = e.target.closest("[data-tadd-ev]"))) {
    const ev = teamEvents.find((x) => evKey(x) === b.dataset.taddEv); if (!ev) return;
    b.disabled = true;
    return tripAct(async () => { const tr = await addTrip(ev); tripNew = null; tripOpen = tr.id; tripSec = -1; calPick = ""; });
  }
  if ((b = e.target.closest("[data-topen]"))) { tripNew = null; tripOpen = b.dataset.topen; tripSec = -1; render(); if (tripOpen) document.querySelector(".pt-right")?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
  if (!t) return;
  if (e.target.closest("[data-tedit]")) { tripNew = { id: t.id }; render(); return; }
  if (e.target.closest("[data-tshare]")) {
    if (!t.link) { tripNew = { id: t.id }; render(); setTimeout(() => { const c = document.querySelector('#pt-new [name="share"]'); if (c) { c.checked = true; c.dispatchEvent(new Event("change", { bubbles: true })); } document.querySelector('#pt-new [name="link"]')?.focus(); }, 0); return; }
    if (!confirm(`Send ${t.name} to the coaches? Once approved it shows on the team calendar and the homepage. Your travel details stay private.`)) return;
    return tripAct(() => shareTrip(t));
  }
  if ((b = e.target.closest("[data-tsec]"))) { const i = +b.dataset.tsec; tripSec = tripSec === i ? -1 : i; render(); return; }
  if ((b = e.target.closest("[data-tarch]"))) { const id = b.dataset.tarch; const arch = t.archers.includes(id) ? t.archers.filter((x) => x !== id) : [...t.archers, id]; return tripAct(async () => { await saveTrip(t, { archers: arch }); if (t.registered) await syncReg(t); }); }
  if ((b = e.target.closest("[data-tadd]"))) { const items = [...t.items, { t: b.dataset.tadd, done: false }]; tripSec = items.length - 1; return tripAct(() => saveTrip(t, { items })); }
  if ((b = e.target.closest("[data-tdel]"))) { const i = +b.dataset.tdel; if (!confirm("Remove this section and what's typed in it?")) return; const items = t.items.filter((_, j) => j !== i); tripSec = -1; return tripAct(() => saveTrip(t, { items })); }
  if (e.target.closest("[data-tremove]")) {
    if (!confirm(`Remove ${t.name} from My tournaments? Its hotel, flight and car details will be deleted.`)) return;
    return tripAct(async () => { await deleteDoc(doc(db, "trips", t.id)); try { await deleteDoc(doc(db, "tripregs", t.id)); } catch { /* */ } trips = trips.filter((x) => x.id !== t.id); tripOpen = ""; });
  }
});
document.addEventListener("change", (e) => {
  const t = trips.find((x) => x.id === tripOpen);
  if (!t) return;
  const el = e.target;
  if (el.matches("[data-treg]")) return tripAct(async () => { await saveTrip(t, { registered: el.checked }); await syncReg(t); });
  if (el.matches("[data-tdone]")) { const i = +el.dataset.tdone; const items = t.items.map((x, j) => (j === i ? { ...x, done: el.checked } : x)); return tripAct(() => saveTrip(t, { items })); }
  if (el.matches("[data-tf]")) { const [i, k] = el.dataset.tf.split("."); const items = t.items.map((x, j) => (j === +i ? { ...x, [k]: el.value.trim().slice(0, 120) } : x)); saveTrip(t, { items }).catch((err) => alert("Couldn't save: " + err.message)); return; }
  if (el.matches("[data-tnotes]")) { saveTrip(t, { notes: el.value.slice(0, 2000) }).catch((err) => alert("Couldn't save: " + err.message)); }
});

// Membership numbers, per archer (Family → Your archers → Edit). USA Archery, NFAA and S3DA to start; add or delete any.
const MEM_ORGS = ["USA Archery", "NFAA", "S3DA", "ASA", "TSAA", "TFAA", "4-H"];
function memNumsBox(k) {
  const list = Array.isArray(k.memNums) ? k.memNums : [{ org: "USA Archery" }, { org: "NFAA" }, { org: "S3DA" }];
  return `<div class="pa-box pa-side-box pa-memnums" data-memfor="${esc(k.id)}"><h2 class="pa-lab">${esc(k.firstName)}'s membership numbers</h2>
    ${list.map((m) => `<div class="pa-mn"><input class="pa-mn-org" list="pa-mn-orgs" maxlength="30" value="${esc(m.org || "")}" aria-label="Organization">
      <input class="pa-mn-num" maxlength="40" value="${esc(m.num || "")}" placeholder="Number" aria-label="${esc(m.org || "Membership")} number">
      <input class="pa-mn-exp" maxlength="10" value="${esc(m.exp || "")}" placeholder="Expires MM/DD/YYYY" aria-label="Expires">
      <button type="button" class="link-btn pa-mn-x" data-memdel aria-label="Delete ${esc(m.org || "this")} number">✕</button></div>`).join("")}
    <datalist id="pa-mn-orgs">${MEM_ORGS.map((o) => `<option value="${esc(o)}">`).join("")}</datalist>
    <div><button type="button" class="link-btn" data-memadd>+ Add a membership</button> <span class="muted-s" data-memsaved></span></div></div>`;
}
async function saveMemNums(box) {
  const id = box.dataset.memfor, k = kids.find((x) => x.id === id); if (!k) return;
  const rows = [...box.querySelectorAll(".pa-mn")].map((r) => ({ org: r.querySelector(".pa-mn-org").value.trim().slice(0, 30), num: r.querySelector(".pa-mn-num").value.trim().slice(0, 40), exp: r.querySelector(".pa-mn-exp").value.trim().slice(0, 10) }))
    .filter((m) => m.org || m.num).slice(0, 10);
  const s = box.querySelector("[data-memsaved]");
  try { await famSave(id, "memNums", { memNums: rows }, () => updateDoc(doc(db, "roster", id), { memNums: rows, memNumsAt: serverTimestamp() })); k.memNums = rows; if (s) s.textContent = "Saved ✓";
    const row = box.closest(".pa-frow"), line = row && row.querySelector(":scope > .pa-fmem"), html = memLine(k);
    if (row) { if (line) line.outerHTML = html || ""; else if (html) row.querySelector(".pa-frow-main").insertAdjacentHTML("afterend", html); } }
  catch (err) { logSaveFail(err); if (s) s.textContent = "Couldn't save: " + err.message; }
}
document.addEventListener("change", (e) => { const box = e.target.closest(".pa-memnums"); if (box && e.target.matches("input")) saveMemNums(box); });
document.addEventListener("click", (e) => {
  const box = e.target.closest(".pa-memnums"); if (!box) return;
  if (e.target.closest("[data-memdel]")) { e.target.closest(".pa-mn").remove(); saveMemNums(box); }
  if (e.target.closest("[data-memadd]")) {
    const k = kids.find((x) => x.id === box.dataset.memfor); if (!k) return;
    k.memNums = [...(Array.isArray(k.memNums) ? k.memNums : [{ org: "USA Archery" }, { org: "NFAA" }, { org: "S3DA" }]), { org: "" }];
    render(); setTimeout(() => { const r = document.querySelectorAll(`.pa-memnums[data-memfor="${k.id}"] .pa-mn-org`); r[r.length - 1]?.focus(); }, 0);
  }
});
// Overview: the numbers to copy when filling out a registration.
function memNumsCard(a) {
  const list = (Array.isArray(a.memNums) ? a.memNums : []).filter((m) => m.num);
  if (!list.length) return "";
  return `<div class="pa-box pa-side-box"><h2 class="pa-lab">Membership #s</h2>${list.map((m) => `<div class="pa-mnv"><span><b>${esc(m.org)}</b>${m.exp ? `<small>exp ${esc(m.exp)}</small>` : ""}</span><button type="button" class="link-btn" data-copy="${esc(m.num)}" title="Copy">${esc(m.num)} ⧉</button></div>`).join("")}</div>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-copy]"); if (!b) return;
  navigator.clipboard?.writeText(b.dataset.copy).then(() => { const t = b.textContent; b.textContent = "Copied ✓"; setTimeout(() => { b.textContent = t; }, 1200); }).catch(() => {});
});
