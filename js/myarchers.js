// Team SPIDERx: My Archers, the parents' page.
// A parent signs in with a link emailed to them (Firebase email-link sign-in, no password). The database only lets
// them read roster entries whose loginEmail is their own email (Coaches page keeps loginEmail in step with the
// parent email). Tournament stats come from the public results coaches already publish. New pins and photos go
// through the Awards and Photo pages, so a coach approves them first.
// Coaches can open any family with ?view=<roster id> (the "Parent view" link on the Roster).
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, sendSignInLinkToEmail, isSignInWithEmailLink, signInWithEmailLink, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, collection, query, where, getDocs, getDoc, doc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, HEAD_ADMIN_UID } from "./firebase-config.js";
import { pcardHTML } from "./pcard.js?v=6";
import { PINS, mergeChart, needText } from "./pins-core.js?v=3";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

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
function signInView(msg) {
  root.innerHTML = `
  <div class="pa-signin">
    <p class="eyebrow">Parents</p>
    <h1 class="h2">Sign in to My Archers</h1>
    <p class="lead">Use the email you gave when your archer joined. We'll email you a sign-in link, so there's no password to remember.</p>
    <form id="pa-form" novalidate>
      <label class="field"><span>Parent email</span><input type="email" name="email" autocomplete="email" required maxlength="120" value="${esc(localStorage.getItem(EMAIL_KEY) || "")}"></label>
      <p class="join-error" id="pa-err" role="alert" ${msg ? "" : "hidden"}>${esc(msg || "")}</p>
      <button class="btn btn-red btn-lg" type="submit" id="pa-send">Email me a sign-in link</button>
    </form>
    <p class="muted-s">Not on the team yet? <a href="join.html">Join the team</a>. Email not working? Ask a coach to check the email on the roster.</p>
  </div>`;
  $("#pa-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = e.target.elements.email.value.trim().toLowerCase();
    const err = $("#pa-err");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { err.textContent = "Please enter your email address."; err.hidden = false; return; }
    $("#pa-send").disabled = true;
    try {
      await sendSignInLinkToEmail(auth, email, { url: location.origin + location.pathname, handleCodeInApp: true });
      try { localStorage.setItem(EMAIL_KEY, email); } catch { /* private mode */ }
      sentView(email);
    } catch (ex) {
      $("#pa-send").disabled = false;
      err.textContent = "That didn't go through. Please try again in a minute, or email iamteamspiderx@gmail.com.";
      err.hidden = false;
    }
  });
}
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
let kids = [], results = [], chart = mergeChart(null), cutMap = {}, viewer = null, coachView = false;
let cur = 0, program = "", roundSel = "";

async function isCoach(user) {
  if (user.uid === HEAD_ADMIN_UID) return true;
  try { return (await getDoc(doc(db, "coaches", user.email.toLowerCase()))).exists(); } catch { return false; }
}
async function loadResults() {
  try {
    const j = await (await fetch(RESULTS_URL)).json();
    return (j.documents || []).map((d) => { try { return JSON.parse(d.fields.data.stringValue); } catch { return null; } })
      .filter((p) => p && Array.isArray(p.sections));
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
  viewer = user;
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
      kids = (await getDocs(query(collection(db, "roster"), where("loginEmail", "==", email)))).docs.map((d) => ({ id: d.id, ...d.data() }));
    }
  } catch {
    kids = [];
  }
  kids.sort((a, b) => String(a.firstName).localeCompare(String(b.firstName)));
  if (!kids.length) {
    const coach = await isCoach(user);
    root.innerHTML = `<div class="pa-signin"><p class="eyebrow">Parents</p><h1 class="h2">No archers found</h1>
      <p class="lead">${coach ? "You're signed in as a coach. Open a family from Coaches → Roster → <strong>Parent view</strong>."
        : `We couldn't find an archer with <strong>${esc(user.email)}</strong> as the parent email. Ask a coach to check the email on the roster, then sign in again.`}</p>
      <button class="btn btn-outline" type="button" data-signout>Sign out</button></div>`;
    return;
  }
  const [res, pc, cm] = await Promise.all([loadResults(), loadSite("pinchart"), loadSite("cutouts")]);
  results = res;
  try { chart = mergeChart(pc.json ? JSON.parse(pc.json) : null); } catch { chart = mergeChart(null); }
  try { cutMap = cm.data ? JSON.parse(cm.data) : {}; } catch { cutMap = {}; }
  cur = 0; program = ""; roundSel = "";
  render();
});
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-signout]")) signOut(auth).then(() => { location.href = location.pathname; });
});

/* ---------- tournament history for one archer ---------- */
// Indoor or outdoor: from the tournament name, then the arrow count, then the time of year.
function programOf(p, row) {
  const n = `${p.name || ""} ${p.source === "tfaa" ? "tfaa" : ""}`;
  if (p.venue === "indoor" || p.venue === "outdoor") return p.venue;
  if (/indoor|vegas|tfaa|lancaster/i.test(n)) return "indoor";
  if (/outdoor|target|field|3-?d|usat|720|gator cup|showdown|buckeye/i.test(n)) return "outdoor";
  if (row && row.arrows > 1) return row.arrows % 72 === 0 ? "outdoor" : "indoor";
  const d = parseYmd(p.startDate);
  return d && d.getMonth() >= 3 && d.getMonth() <= 9 ? "outdoor" : "indoor";
}
// Which scores belong on the same chart line: the same round. Between Ends gives the arrow count
// (60 arrows = a 600 round); TFAA league shoots are 300 rounds; anything else is grouped by the tournament's
// name without the year and numbers ("Texas Ringer"), so different rounds never get mixed.
function roundOf(p, row) {
  if (row.arrows > 1) return String(row.arrows * 10);
  if (p.source === "tfaa") return "300";
  return String(p.name || "Other").replace(/\b(19|20)\d\d\b/g, "").replace(/[-#]?\s*\d+\s*$/, "").replace(/\s+/g, " ").trim() || "Other";
}
const roundLabel = (r) => /^\d+$/.test(r) ? `${r} rounds` : r;
function historyFor(a) {
  const key = nameKey(`${a.firstName}${a.lastName}`);
  const out = [];
  for (const p of results) {
    const mine = (s) => s.rows.filter((r) => nameKey(r.name) === key);
    const qualSec = p.sections.find((s) => !s.bracket && mine(s).length);
    const brSec = p.sections.find((s) => s.bracket && mine(s).length);
    if (!qualSec && !brSec) continue;
    const q = qualSec ? mine(qualSec)[0] : null, b = brSec ? mine(brSec)[0] : null;
    const settled = b && !/^(In |Advancing)/.test(b.finish || "");
    const rank = b && b.rank ? b.rank : q && q.rank ? q.rank : null;
    const place = b && b.finish ? b.finish.split(" · ")[0] : q && q.rank ? `${ordinal(q.rank)}${q.of ? ` of ${q.of}` : ""}` : "";
    const row = q || b;
    out.push({
      id: p.id, name: p.name, location: p.location || "", date: p.startDate || "", program: programOf(p, row),
      score: q && q.total ? q.total : null, xs: q ? q.inner : null, innerLabel: qualSec ? qualSec.innerLabel || "Xs" : "Xs",
      max: q && q.total ? roundOf(p, q) : null, cat: row.cat || "", place, rank,
      podium: !!rank && rank <= 3 && (b ? settled : true), live: p.status === "live"
    });
  }
  return out.sort((x, y) => (y.date || "").localeCompare(x.date || ""));
}

/* ---------- drawing ---------- */
function chartSVG(pts, max) {
  if (!pts.length) return `<p class="muted-s">No scores for this round yet.</p>`;
  const W = 760, H = 260, L = 50, R = 20, T = 20, B = 40;
  const scores = pts.map((p) => p.score);
  let lo = Math.min(...scores), hi = Math.max(...scores);
  const pad = Math.max(5, Math.round((hi - lo) * 0.15));
  lo = Math.max(0, Math.floor((lo - pad) / 5) * 5); hi = Math.min(max, Math.ceil((hi + pad) / 5) * 5);
  if (hi <= lo) hi = lo + 10;
  const t0 = parseYmd(pts[0].date)?.getTime() ?? 0, t1 = parseYmd(pts[pts.length - 1].date)?.getTime() ?? 1;
  const x = (p, i) => pts.length === 1 ? (L + W - R) / 2 : t1 > t0 ? L + ((parseYmd(p.date).getTime() - t0) / (t1 - t0)) * (W - L - R) : L + i * (W - L - R) / (pts.length - 1);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const ticks = [lo, Math.round((lo + hi) / 2), hi];
  const grid = ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="#262626"/><text x="${L - 10}" y="${(y(v) + 4).toFixed(1)}" fill="#A3A3A3" font-size="12" text-anchor="end">${v}</text>`).join("");
  const line = pts.map((p, i) => `${x(p, i).toFixed(1)},${y(p.score).toFixed(1)}`).join(" ");
  const dots = pts.map((p, i) => `<circle cx="${x(p, i).toFixed(1)}" cy="${y(p.score).toFixed(1)}" r="5" fill="#FF2D2D"><title>${esc(p.name)}: ${p.score}</title></circle>`).join("");
  const labels = pts.map((p, i) => (i === 0 || i === pts.length - 1 || pts.length <= 6) ? `<text x="${x(p, i).toFixed(1)}" y="${H - 14}" fill="#A3A3A3" font-size="12" text-anchor="middle">${esc(fmtDate(parseYmd(p.date), false))}</text>` : "").join("");
  const first = pts[0].score, last = pts[pts.length - 1].score;
  return `<svg class="pa-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Scores from ${first} to ${last}">${grid}<polyline points="${line}" fill="none" stroke="#FF2D2D" stroke-width="3"/>${dots}${labels}</svg>`;
}
function pinLine(i, label, done, note) {
  const p = PINS[i];
  return `<li class="pa-pin${done ? "" : " pa-pin-next"}"><span class="pa-dot" style="${done ? `background:${p.color}` : ""}" aria-hidden="true"></span>
    <div><strong>${esc(label)}</strong><span class="muted-s">${esc(note)}</span></div></li>`;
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
      out.push(pinLine(have, `${name}: ${PINS[have].name} pin${PINS[have].elite && have === 7 ? " · SPIDERx Elite" : ""}`, true, [when ? `Earned ${when}` : "", hit && hit.score ? `score ${hit.score}` : ""].filter(Boolean).join(" · ") || "Current pin"));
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
    badge: a.badge, usa: a.usaTeam ? { y: a.usaYear || "" } : null, cut, fit: a.cardFit });
}

function membershipBlock() {
  const members = kids.filter(isMember);
  const exp = kids.map(expiryOf).filter(Boolean).sort((x, y) => x - y)[0] || null;
  const days = exp ? Math.round((exp - today0()) / 864e5) : null;
  const waived = kids.length && kids.every((a) => a.memberStatus === "waived" || a.feeWaived);
  const sum = (f) => kids.reduce((n, a) => n + (+a[f] || 0), 0);
  const team = sum("teamFee"), range = sum("rangeFee");
  const plan = (kids.find((a) => a.plan) || {}).plan, rplan = (kids.find((a) => a.rangePlan) || {}).rangePlan || plan;
  const per = (p) => p === "yearly" ? " a year" : p === "monthly" ? " a month" : "";
  const n = Math.min(kids.length, 3);
  const pkg = plan === "yearly" ? `New Yearly Team SPIDERx (${n} Archer)` : `New Team SPIDERx (${n} Archer)`;
  let status, scls = "";
  if (!members.length) { status = "Not confirmed yet"; scls = "pa-warn"; }
  else if (days != null && days < 0) { status = "⚠ Expired"; scls = "pa-bad"; }
  else if (waived) { status = "✓ Fee waived"; scls = "pa-ok"; }
  else { status = members.length < kids.length ? `✓ Paid for ${members.map((a) => a.firstName).join(", ")}` : "✓ Paid"; scls = "pa-ok"; }
  const needsPay = !members.length || (days != null && days <= 30);
  return `<section class="pa-box pa-member" aria-labelledby="pa-mem-h">
    <div class="pa-member-head"><div><p class="eyebrow">Family</p><h2 class="pa-h2" id="pa-mem-h">Membership</h2></div>
      ${waived ? "" : `<a class="btn ${needsPay ? "btn-red" : "btn-outline"}" href="${ORGMYRANGE}" target="_blank" rel="noopener">${members.length ? "Renew" : "Pay"} in OrgMyRange ↗</a>`}</div>
    <div class="pa-mgrid">
      <div><span class="pa-lab">Status</span><strong class="${scls}">${esc(status)}</strong><span class="muted-s">${esc(kids.map((a) => a.firstName).join(" and "))}</span></div>
      <div><span class="pa-lab">Team SPIDERx</span><strong>${waived ? "Waived" : team ? money(team) + per(plan) : "—"}</strong><span class="muted-s">${waived ? "" : esc(pkg)}</span></div>
      <div><span class="pa-lab">Range membership</span><strong>${range ? money(range) + per(rplan) : "—"}</strong><span class="muted-s">Texas Archery range</span></div>
      <div><span class="pa-lab">${days != null && days < 0 ? "Ended" : "Renews"}</span><strong class="${days != null && days <= 30 ? "pa-warn" : ""}">${exp ? fmtDate(exp) : "—"}</strong><span class="muted-s">${days == null ? "" : days < 0 ? `${-days} days ago` : days === 0 ? "Today" : `In ${days} days`}</span></div>
    </div>
    ${needsPay && !waived ? `<details class="pa-how"><summary>How to pay in OrgMyRange</summary><ol>
      <li>Open <a href="${ORGMYRANGE}" target="_blank" rel="noopener">OrgMyRange</a>.</li>
      <li>Never logged in? Choose "Forgot my username and password" to set up your account.</li>
      <li>Go to "Gift Cards / Range Time / Memberships / Range Passes".</li>
      <li>Click "Buy a Range Pass or Membership" and choose "${esc(pkg)}".</li></ol>
      <p class="muted-s">Once it's paid, a coach marks it here. Questions? Email iamteamspiderx@gmail.com.</p></details>` : ""}
    <div class="pa-links"><a href="docs/Team-SPIDERx-Registration-2026-2027.pdf" data-packet target="_blank" rel="noopener">Registration packet (PDF)</a><a href="join.html">Membership prices</a><a href="mailto:iamteamspiderx@gmail.com">Contact the coaches</a></div>
  </section>`;
}

function render() {
  const a = kids[cur];
  const hist = historyFor(a);
  const progs = ["indoor", "outdoor"];
  if (!program) program = (hist[0] || {}).program || (lvl(a.pinOutdoor) > lvl(a.pinIndoor) ? "outdoor" : "indoor");
  const mine = hist.filter((h) => h.program === program);
  const scored = mine.filter((h) => h.score);
  const rounds = [...new Set(scored.map((h) => h.max))].sort((x, y) => scored.filter((h) => h.max === y).length - scored.filter((h) => h.max === x).length || String(x).localeCompare(String(y)));
  if (!rounds.includes(roundSel)) roundSel = rounds[0] || "";
  const pts = scored.filter((h) => h.max === roundSel).slice().reverse();
  const outOf = /^\d+$/.test(roundSel) ? +roundSel : 0;
  const best = pts.length ? Math.max(...pts.map((p) => p.score)) : null;
  const bestAt = pts.find((p) => p.score === best);
  const avg = pts.length ? Math.round(pts.reduce((n, p) => n + p.score, 0) / pts.length) : null;
  const gain = pts.length > 1 ? pts[pts.length - 1].score - pts[0].score : null;
  const podiums = mine.filter((h) => h.podium).length;
  const stat = (lab, big, small, cls = "") => `<div class="pa-stat"><span class="pa-lab">${lab}</span><span class="pa-big">${big ?? "—"}</span><span class="muted-s ${cls}">${small}</span></div>`;
  const pre = (page) => `data-go="${page}"`;

  root.innerHTML = `
  <div class="pa-top">
    <div><p class="eyebrow">${coachView ? "Coach preview · what this parent sees" : "Parents"}</p><h1 class="h2">My Archers</h1>
      <p class="muted">${coachView ? "" : `Signed in as ${esc(viewer.email)} · `}<button type="button" class="link-btn" data-signout>Sign out</button></p></div>
    ${kids.length > 1 ? `<div class="pa-tabs" role="tablist" aria-label="Choose archer">${kids.map((k, i) => `<button type="button" role="tab" aria-selected="${i === cur}" data-kid="${i}">${esc(k.firstName)}</button>`).join("")}</div>` : ""}
  </div>

  <section class="pa-hero">
    <div class="pa-card">${cardFor(a)}
      <div class="pa-card-acts"><button type="button" class="btn btn-outline btn-sm" ${pre("photo")}>Send a new photo</button></div></div>
    <div class="pa-right">
      <div class="pa-seg" role="group" aria-label="Indoor or outdoor">${progs.map((p) => `<button type="button" aria-pressed="${p === program}" data-prog="${p}">${p === "indoor" ? "Indoor" : "Outdoor"}<small>${hist.filter((h) => h.program === p).length}</small></button>`).join("")}</div>
      <div class="pa-stats">
        ${stat("Best score", best, bestAt ? `${esc(fmtDate(parseYmd(bestAt.date)))}${outOf ? ` · out of ${outOf}` : ` · ${esc(roundSel)}`}` : "No scores yet")}
        ${stat("Average", avg, gain != null ? `${gain >= 0 ? "+" : ""}${gain} from first to latest` : pts.length ? "1 tournament so far" : "", gain > 0 ? "pa-ok" : "")}
        ${stat("Tournaments", mine.length, program === "indoor" ? "Indoor" : "Outdoor")}
        ${stat("Podiums", podiums, "Top 3 finishes")}
      </div>
      <div class="pa-box">
        <div class="pa-chart-head"><h2 class="pa-h2">Progress</h2>
          ${rounds.length > 1 ? `<div class="pa-chips" role="group" aria-label="Round">${rounds.map((r) => `<button type="button" aria-pressed="${r === roundSel}" data-round="${esc(r)}">${esc(roundLabel(r))}</button>`).join("")}</div>` : roundSel ? `<span class="muted-s">${esc(outOf ? `Scores out of ${outOf}` : roundSel)}</span>` : ""}</div>
        ${chartSVG(pts, outOf || Infinity)}
      </div>
    </div>
  </section>

  <section class="pa-lower">
    <div class="pa-box">
      <h2 class="pa-h2">${program === "indoor" ? "Indoor" : "Outdoor"} tournaments</h2>
      ${mine.length ? `<div class="pa-scroll"><table class="pa-table"><thead><tr><th>Date</th><th>Tournament</th><th>Division</th><th class="num">Score</th><th class="num">Xs</th><th class="num">Place</th></tr></thead><tbody>
        ${mine.map((h) => `<tr><td class="muted-s">${esc(fmtDate(parseYmd(h.date)))}</td><td><a href="results.html?t=${encodeURIComponent(h.id)}">${esc(h.name)}</a>${h.live ? ` <span class="pa-live">Live</span>` : ""}</td><td class="muted-s">${esc(h.cat)}</td>
          <td class="num pa-score">${h.score ?? "—"}</td><td class="num">${h.xs ?? ""}</td><td class="num${h.podium ? " pa-gold" : ""}">${esc(h.place)}</td></tr>`).join("")}
      </tbody></table></div>` : `<p class="muted">No ${program} tournaments yet. Results show up here once your coach adds the tournament.</p>`}
      <p class="muted-s">From the results coaches publish on the <a href="results.html">Results</a> page. A tournament missing? Email the coaches.</p>
    </div>
    <div class="pa-box">
      <h2 class="pa-h2">Pins &amp; teams</h2>
      <ul class="pa-pins">${pinsBlock(a)}</ul>
      <button type="button" class="btn btn-red" ${pre("pin")}>Report a new pin score</button>
      <p class="muted-s">New pins and photos go to your coach to approve first.</p>
    </div>
  </section>
  ${membershipBlock()}`;
  fillPacket();
}
root.addEventListener("click", (e) => {
  const k = e.target.closest("[data-kid]"), p = e.target.closest("[data-prog]"), r = e.target.closest("[data-round]"), g = e.target.closest("[data-go]");
  if (k) { cur = +k.dataset.kid; program = ""; roundSel = ""; render(); }
  else if (p) { program = p.dataset.prog; roundSel = ""; render(); }
  else if (r) { roundSel = r.dataset.round; render(); }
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
