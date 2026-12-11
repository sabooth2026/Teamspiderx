// Team SPIDERx Awards page: pin score charts (from site/pinchart, editable by coaches) and "Report a pin".
// Report a pin finds the archer the same way the Join page does: scrambled keys of parent email/phone + name
// (site/memberKeys). The archer's current pins come from site/pinlevels, keyed the same way, so the roster
// itself is never read here. Reports go to the coach-only "pinclaims" collection for approval.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, collection, addDoc, doc, getDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import { PINS, CHART_KEYS, mergeChart, fmtReq, columnFor, distancesFor, highestPin, needText, jerseyFor } from "./pins-core.js?v=1";

const db = getFirestore(initializeApp(firebaseConfig));
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pinDot = (i, cls = "") => `<span class="pin ${cls}" style="--pin:${PINS[i].color}" aria-hidden="true"></span>`;

let chart = mergeChart(null);
async function loadChart() {
  try {
    const snap = await getDoc(doc(db, "site", "pinchart"));
    if (snap.exists() && snap.data().json) chart = mergeChart(JSON.parse(snap.data().json));
  } catch { /* use the built-in chart */ }
}

/* ---------------- Score tables ---------------- */
const JERSEY_ROWS = {
  indoor: [[0, 7, "Blue · Pink · White", "jb-blue"], [7, 2, "Black", "jb-black"], [9, 1, "Gold", "jb-gold"], [10, 1, "Platinum", "jb-plat"]],
  outdoor: [[0, 7, "Blue · Pink · White", "jb-blue"], [7, 2, "Black", "jb-black"], [9, 2, "Gold", "jb-gold"]]
};
const NOTES = {
  indoorCompound: "* Purple through Red pins: 11U shoots at 10 yards, everyone else at 20 yards. Use either a 40cm FITA target (30 arrows) or an NFAA target (60 arrows), and read the column for the round you shot.",
  indoorRecurve: "* Purple through Red pins: 11U shoots at 10 yards, everyone else at 20 yards. Use either a 40cm FITA target (30 arrows) or an NFAA target (60 arrows), and read the column for the round you shot.",
  outdoor: "Shoot any one of the distances listed for a pin and reach that score. Bowhunters use the Compound scores."
};
let tab = "indoorCompound";
function renderTabs() {
  $("#aw-tabs").innerHTML = CHART_KEYS.map((k) => `<button type="button" class="chip" role="tab" aria-selected="${k === tab}" aria-pressed="${k === tab}" data-tab="${k}">${esc(chart[k].title)}</button>`).join("");
}
function cellHtml(key, v) {
  if (key !== "outdoor") return esc(fmtReq(v));
  return (v || []).map(([d, s]) => `<span class="aw-dist">${esc(d)}</span> ${esc(s)}`).join("<br>");
}
function renderTable() {
  const c = chart[tab];
  const jr = JERSEY_ROWS[tab === "outdoor" ? "outdoor" : "indoor"];
  const rows = c.rows.map((r, i) => {
    const j = jr.find(([start]) => start === i);
    const jcell = j ? `<td class="aw-jcell ${j[3]}" rowspan="${j[1]}"><span>${esc(j[2])}</span></td>` : "";
    const star = tab !== "outdoor" && i < 5 ? ` <span class="muted-s">*</span>` : "";
    return `<tr>${jcell}<th scope="row"><span class="aw-pin">${pinDot(i)}<span><strong>${PINS[i].name}</strong>${PINS[i].elite ? `<small>SPIDERx Elite</small>` : ""}</span>${star}</span></th>${r.map((v) => `<td>${cellHtml(tab, v)}</td>`).join("")}</tr>`;
  }).join("");
  $("#aw-table").innerHTML = `<table class="aw-table"><thead><tr><th scope="col" class="aw-jh">Jersey</th><th scope="col">Pin</th>${c.cols.map((col) => `<th scope="col" class="aw-colh">${esc(col.label)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>`;
  $("#aw-note").textContent = NOTES[tab];
}
$("#aw-tabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tab]");
  if (b) { tab = b.dataset.tab; renderTabs(); renderTable(); }
});

/* ---------------- Report a pin ---------------- */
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
let found = null; // {first, last, key, contact, levels:[indoor, outdoor]}
async function getSite(id) {
  try { const s = await getDoc(doc(db, "site", id)); return s.exists() ? s.data() : {}; } catch { return {}; }
}
const findForm = $("#pr-find");
findForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = findForm.elements, err = $("#pr-find-error");
  err.hidden = true;
  const first = f.first.value.trim(), last = f.last.value.trim(), contact = contactKey(f.contact.value);
  const show = (m, el) => { err.textContent = m; err.hidden = false; el.focus(); };
  if (!contact) return show("Please enter your email or a 10-digit phone number.", f.contact);
  if (!first) return show("Please enter your archer's first name.", f.first);
  if (!last) return show("Please enter your archer's last name.", f.last);
  $("#pr-find-go").disabled = true;
  const key = await sha256(`spiderx-v1|${contact}|${nameKey(first, last)}`);
  const [mk, pl] = await Promise.all([getSite("memberKeys"), getSite("pinlevels")]);
  $("#pr-find-go").disabled = false;
  if (!(mk.keys || []).includes(key)) {
    return show(`We couldn't find ${first} ${last} with that email or phone. Check the spelling, try the other parent's email or phone, or ask a coach.`, f.first);
  }
  const lv = (pl.levels || {})[key] || [-1, -1];
  found = { first, last, key, contact: f.contact.value.trim(), levels: [lv[0] ?? -1, lv[1] ?? -1] };
  findForm.hidden = true;
  const pinTxt = (i) => i >= 0 ? `<strong>${PINS[i].name}</strong>` : "none yet";
  const top = Math.max(found.levels[0], found.levels[1]);
  $("#pr-found").innerHTML = `<div class="pr-found">${top >= 0 ? pinDot(top, "pin-md") : ""}<div><div class="pr-found-name">✓ ${esc(first)} ${esc(last)}</div>
    <div class="muted-s">Indoor pin: ${pinTxt(found.levels[0])} · Outdoor pin: ${pinTxt(found.levels[1])}</div></div></div>`;
  $("#pr-found").hidden = false;
  $("#pr-score").hidden = false;
  const sf = $("#pr-score").elements;
  if (!sf.date.value) sf.date.value = new Date().toISOString().slice(0, 10);
  sf.date.max = new Date().toISOString().slice(0, 10);
  syncForm();
  sf.score.focus();
});
$("#pr-back").addEventListener("click", () => {
  found = null;
  $("#pr-found").hidden = true;
  $("#pr-score").hidden = true;
  findForm.hidden = false;
  findForm.elements.first.value = "";
  findForm.elements.last.value = "";
  findForm.elements.first.focus();
});

function current() {
  const f = $("#pr-score").elements;
  const program = f.program.value;
  const bow = f.bow.value;
  const sel = columnFor(chart, program, bow, f.round.value);
  return { f, program, bow, round: program === "indoor" ? f.round.value : "", distance: program === "outdoor" ? f.distance.value : "", sel,
    score: parseInt(f.score.value, 10), x: parseInt(f.x.value, 10) || 0 };
}
function syncForm() {
  const c = current();
  $("#pr-round-f").hidden = c.program !== "indoor";
  $("#pr-x-f").hidden = c.program !== "indoor";
  $("#pr-dist-f").hidden = c.program !== "outdoor";
  if (c.program === "outdoor" && c.sel) {
    const ds = distancesFor(chart, c.sel.col), keep = c.f.distance.value;
    c.f.distance.innerHTML = ds.map((d) => `<option ${d === keep ? "selected" : ""}>${d}</option>`).join("");
  }
  preview();
}
let claim = null;
function preview() {
  const box = $("#pr-preview"), send = $("#pr-send");
  claim = null;
  send.disabled = true;
  syncCard();
  if (!found) return;
  const c = current();
  if (!c.sel || !Number.isFinite(c.score)) { box.innerHTML = ""; return; }
  const have = found.levels[c.program === "indoor" ? 0 : 1];
  const best = highestPin(chart, c.sel, c.score, c.x, c.distance);
  const label = c.program === "indoor" ? `${c.bow} · ${c.round}` : `${c.bow} · ${c.distance}`;
  if (best <= have) {
    const next = have + 1;
    box.className = "pr-preview pr-short";
    box.innerHTML = next > 10 ? `<strong>${esc(found.first)} already has every ${c.program} pin!</strong>`
      : `<strong>Almost there!</strong> ${c.score} isn't enough for a new ${c.program} pin yet. The next one, <strong>${PINS[next].name}</strong>, needs ${esc(needText(chart, c.sel, next, c.distance))} (${esc(label)}).`;
    return;
  }
  const items = [];
  for (let i = Math.max(have - 0, 0); i <= Math.min(best + 1, 10); i++) {
    let tag, cls;
    if (i <= have) { tag = "Already earned"; cls = "pr-have"; }
    else if (i < best) { tag = "Fast-tracked"; cls = "pr-fast"; }
    else if (i === best) { tag = "Earned with this score"; cls = "pr-earn"; }
    else { tag = `Next: ${needText(chart, c.sel, i, c.distance)}`; cls = "pr-have"; }
    items.push(`<li class="${cls}">${pinDot(i)}<span class="pr-pin-name">${PINS[i].name}</span><span class="pr-tag">${esc(tag)}</span></li>`);
  }
  const count = best - have;
  box.className = "pr-preview pr-good";
  box.innerHTML = `<div class="pr-big">${c.score}${c.x ? ` · ${c.x}X` : ""} earns ${count} new ${c.program} pin${count === 1 ? "" : "s"}</div>
    <p class="muted-s">${esc(label)}.${count > 1 ? " Pins skipped on the way up are marked Fast-tracked, so no separate score is needed." : ""}</p>
    <ul class="pr-pins">${items.join("")}</ul>
    ${best >= 7 && have < 7 ? `<p class="pr-elite">★ The Black pin makes ${esc(found.first)} part of the SPIDERx Elite team!</p>` : ""}`;
  claim = { program: c.program, bow: c.bow, round: c.round, distance: c.distance, col: c.sel.key + ":" + c.sel.col, score: c.score, x: c.x, fromPin: have, toPin: best };
  send.disabled = false;
  syncCard();
}

/* ---------------- Score card photo ----------------
   Optional for most pins; required when the report reaches Black, Bronze, Silver or Gold (pins 7 to 10).
   The photo is shrunk in the browser and saved to the coach-only "pincards" collection. */
const CARD_REQUIRED_FROM = 7;
let cardData = null;
const cardNeeded = () => !!claim && claim.toPin >= CARD_REQUIRED_FROM;
function syncCard() {
  const need = cardNeeded();
  $("#pr-card-need").textContent = need ? `(required for ${PINS[claim.toPin].name})` : "(optional)";
  $("#pr-card-need").className = need ? "pr-card-req" : "";
  $("#pr-card-f").classList.toggle("pr-card-must", need && !cardData);
}
async function shrinkImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
    let max = 1600, q = 0.82, out = "";
    for (let tries = 0; tries < 8; tries++) {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const cv = document.createElement("canvas");
      cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
      const g = cv.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
      g.drawImage(img, 0, 0, cv.width, cv.height);
      out = cv.toDataURL("image/jpeg", q);
      if (out.length < 850000) return out;
      if (q > 0.6) q -= 0.1; else max = Math.round(max * 0.8);
    }
    throw new Error("too big");
  } finally { URL.revokeObjectURL(url); }
}
$("#pr-card").addEventListener("change", async (e) => {
  const file = e.target.files[0], err = $("#pr-score-error");
  if (!file) return;
  err.hidden = true;
  $("#pr-card-empty").innerHTML = "Getting the photo ready…";
  try {
    cardData = await shrinkImage(file);
    $("#pr-card-img").src = cardData;
    $("#pr-card-img").hidden = false;
    $("#pr-card-empty").hidden = true;
    $("#pr-card-clear").hidden = false;
  } catch {
    cardData = null;
    err.textContent = "That photo couldn't be used. Please try a different picture (JPG or PNG).";
    err.hidden = false;
    clearCard();
  }
  syncCard();
});
function clearCard() {
  cardData = null;
  $("#pr-card").value = "";
  $("#pr-card-img").hidden = true;
  $("#pr-card-img").removeAttribute("src");
  $("#pr-card-empty").hidden = false;
  $("#pr-card-empty").innerHTML = "📷 <strong>Add a photo of the score card</strong><br><small>Take a picture or choose one. Make sure the archer's name, score and date can be read.</small>";
  $("#pr-card-clear").hidden = true;
}
$("#pr-card-clear").addEventListener("click", () => { clearCard(); syncCard(); });
$("#pr-score").addEventListener("input", (e) => { if (["program", "bow", "round"].includes(e.target.name)) syncForm(); else preview(); });
$("#pr-score").addEventListener("change", (e) => { if (["program", "bow", "round", "distance"].includes(e.target.name)) syncForm(); });
$("#pr-score").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target.elements, err = $("#pr-score-error");
  err.hidden = true;
  if (!claim || !found) return;
  const place = f.place.value.trim(), date = f.date.value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { err.textContent = "Please enter the date it was shot."; err.hidden = false; return f.date.focus(); }
  if (!place) { err.textContent = "Please say where it was shot (tournament name or club pin shoot)."; err.hidden = false; return f.place.focus(); }
  if (date > new Date().toISOString().slice(0, 10)) { err.textContent = "The date can't be in the future."; err.hidden = false; return f.date.focus(); }
  if (cardNeeded() && !cardData) { err.textContent = `A score card photo is required for the ${PINS[claim.toPin].name} pin. Please add one above.`; err.hidden = false; $("#pr-card-f").scrollIntoView({ block: "center" }); return; }
  const data = {
    key: found.key, first: found.first, last: found.last, contact: found.contact,
    program: claim.program, bow: claim.bow, col: claim.col, score: claim.score,
    date, place, fromPin: claim.fromPin, toPin: claim.toPin, status: "pending", source: "website", createdAt: serverTimestamp()
  };
  if (claim.round) data.round = claim.round;
  if (claim.distance) data.distance = claim.distance;
  if (claim.x) data.x = claim.x;
  $("#pr-send").disabled = true;
  try {
    if (cardData) {
      const card = await addDoc(collection(db, "pincards"), { img: cardData, createdAt: serverTimestamp() });
      data.cardId = card.id;
    }
    await addDoc(collection(db, "pinclaims"), data);
  } catch (ex) {
    $("#pr-send").disabled = false;
    err.textContent = "That didn't go through. Please try again, or email iamteamspiderx@gmail.com.";
    err.hidden = false;
    return;
  }
  const n = claim.toPin + 1 <= 10 ? claim.toPin + 1 : null;
  $("#pr-find-panel").hidden = true;
  e.target.hidden = true;
  $("#pr-done").innerHTML = `<div class="pr-done">${pinDot(claim.toPin, "pin-xl")}
    <h3 class="h2" style="font-size:44px">Sent to your coach!</h3>
    <p>Your coach will approve ${esc(found.first)}'s ${claim.toPin - claim.fromPin > 1 ? "new pins" : `${PINS[claim.toPin].name} pin`} soon.</p>
    ${n !== null ? `<p class="muted-s">Next up: the <strong>${PINS[n].name}</strong> pin${n === 7 ? ". That one makes " + esc(found.first) + " SPIDERx Elite" : ""}. Jersey level right now: ${esc(jerseyFor(Math.max(claim.toPin, found.levels[claim.program === "indoor" ? 1 : 0])))}.</p>` : ""}
    <div class="btn-row"><button type="button" class="btn btn-red" id="pr-again">Report another score</button></div></div>`;
  $("#pr-done").hidden = false;
  $("#pr-again").addEventListener("click", () => location.reload());
});

/* ---------------- Elite & Pins: Team USA, SPIDERx Elite and Rising archers ----------------
   Reads the public team list (site/team) that coaches publish. It holds only archers switched on for the
   website, by the name setting coaches chose. Elite = a Black pin or higher, or an Elite/Gold/Platinum badge.
   Pins show only when coaches switch "Show archers' pins on the website" on. Until the list loads (or if it
   has nobody in a section), the built-in Team USA and Elite photo cards stay. */
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const BADGE_ELITE = ["Elite", "Gold", "Platinum"];
let ep = [], epFilter = "all", epPins = false;
const lvlOf = (v) => (Number.isInteger(v) ? v : -1);
function pinCell(i, label) {
  return Number.isInteger(i)
    ? `<span class="tpin">${pinDot(i)}<span><small>${label}</small>${PINS[i].name}</span></span>`
    : `<span class="tpin tpin-none"><span class="pin-empty" aria-hidden="true"></span><span><small>${label}</small>None yet</span></span>`;
}
async function sha(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
const slugOf = (n) => String(n || "").toLowerCase().replace(/ /g, "-");
async function loadEP() {
  let data = null, uploaded = {}, blocked = [];
  try {
    const [t, ph, pb] = await Promise.all([getDoc(doc(db, "site", "team")), getDoc(doc(db, "site", "photos")), getDoc(doc(db, "site", "photoblock"))]);
    if (t.exists() && t.data().data) data = JSON.parse(t.data().data);
    if (ph.exists()) uploaded = ph.data() || {};
    if (pb.exists()) blocked = pb.data().keys || [];
  } catch { /* not published yet: keep the built-in cards */ }
  if (!data) return;
  const st = data.settings || {};
  epPins = !!(st.pinsShow && st.pinsBoard !== false);
  const fullNames = st.nameMode !== "initial";
  const defaults = window.EP_PHOTOS || {};
  const fixed = window.EP_STATIC || { usa: [], elite: [] };
  const dyn = (data.archers || []).map((a) => {
    const pi = epPins ? lvlOf(a.pi) : -1, po = epPins ? lvlOf(a.po) : -1;
    return { ...a, pi, po, top: Math.max(pi, po), slug: (a.photoKey || "").replace(/^elite-/, "") || (fullNames ? slugOf(a.name) : "") };
  });
  const bySlug = new Map(dyn.filter((a) => a.slug).map((a) => [a.slug, a]));
  const used = new Set();
  const out = [];
  // Archers on the built-in Team USA and Elite lists always appear; pins/badges are added from the coaches' list.
  const add = async ([name, sl, img, nkey], baseTier) => {
    if (used.has(sl)) return;
    used.add(sl);
    const d = bySlug.get(sl);
    const noPhoto = d ? !!d.noPhoto : blocked.includes(await sha("photo|" + nkey));
    const key = (baseTier === "usa" ? "usa-" : "elite-") + sl;
    const photo = noPhoto ? "" : (d && d.photo) || uploaded[key] || uploaded["elite-" + sl] || img;
    out.push({ name: d ? d.name : name, division: d && d.division, ageClass: d && d.ageClass, badge: d && d.badge, usa: d && d.usa,
      pi: d ? d.pi : -1, po: d ? d.po : -1, top: d ? d.top : -1, photo, tier: (d && d.usa) || baseTier === "usa" ? "usa" : "elite" });
  };
  for (const f of fixed.usa) await add(f, "usa");
  for (const f of fixed.elite) await add(f, "elite");
  for (const a of dyn) {
    if (a.slug && used.has(a.slug)) continue;
    const usaKey = "usa-" + a.slug, eKey = "elite-" + a.slug;
    const photo = a.noPhoto ? "" : a.photo || (fullNames ? (a.usa && (uploaded[usaKey] || defaults[usaKey])) || uploaded[eKey] || defaults[eKey] || "" : "");
    const tier = a.usa ? "usa" : (a.top >= 7 || BADGE_ELITE.includes(a.badge)) ? "elite" : "rising";
    out.push({ ...a, photo, tier });
  }
  const brank = (a) => BADGE_ELITE.indexOf(a.badge); // Platinum > Gold > Elite > none
  ep = out.sort((x, y) => y.top - x.top || brank(y) - brank(x) || x.name.localeCompare(y.name));
  $("#ep-usa").dataset.live = "1";
  $("#ep-elite").dataset.live = "1";
  const rising = ep.some((a) => a.tier === "rising" && a.top >= 0);
  $('[data-ep="rising"]').hidden = !(epPins && rising);
  $('[data-ep="indoor"]').hidden = !epPins;
  $('[data-ep="outdoor"]').hidden = !epPins;
  renderEP();
}
function bigCard(a) {
  const isUsa = a.tier === "usa";
  const usaYear = a.usa && a.usa.y ? " " + esc(a.usa.y) : "";
  const usaLine = isUsa ? `★ Team USA${usaYear}${a.usa && a.usa.d ? " · " + esc(a.usa.d) : ""}` : "";
  const sub = [a.division || a.bow, a.ageClass].filter(Boolean).join(" · ");
  return `<article class="ep-card${isUsa ? " ep-card-usa" : ""}">
    <div class="ep-photo-wrap">${a.photo ? `<img class="ep-photo" src="${esc(a.photo)}" alt="${esc(a.name)}" loading="lazy">` : `<div class="ep-photo ep-logo" aria-hidden="true"><img src="images/spider-logo.png" alt=""></div>`}${isUsa ? `<span class="ep-usa-tag">★ Team USA${usaYear}</span>` : ""}</div>
    <div class="ep-body">
      <div class="ep-who">${a.top >= 0 ? pinDot(a.top, "pin-md") : ""}<div><div class="ep-name">${esc(a.name)}</div>${sub ? `<div class="muted-s">${esc(sub)}</div>` : ""}</div></div>
      ${epPins && a.top >= 0 ? `<div class="pb-pins">${pinCell(a.pi >= 0 ? a.pi : null, "Indoor")}${pinCell(a.po >= 0 ? a.po : null, "Outdoor")}</div>` : ""}
      <div class="pb-foot">${a.top >= 0 ? `<span>Jersey: <strong>${esc(jerseyFor(a.top))}</strong></span>` : ""}${isUsa ? `<span class="ep-usa-line">${usaLine}</span>` : `<span class="pb-elite">★ ${a.badge && a.badge !== "Elite" ? esc(a.badge) + " · " : ""}SPIDERx Elite</span>`}</div>
    </div></article>`;
}
function smallCard(a) {
  const sub = [a.division || a.bow, a.ageClass].filter(Boolean).join(" · ");
  const next = a.top < 10 ? PINS[a.top + 1].name : "";
  return `<article class="ep-card ep-card-small"><div class="ep-body">
    <div class="ep-who">${pinDot(a.top, "pin-md")}<div><div class="ep-name">${esc(a.name)}</div>${sub ? `<div class="muted-s">${esc(sub)}</div>` : ""}</div></div>
    <div class="pb-pins">${pinCell(a.pi >= 0 ? a.pi : null, "Indoor")}${pinCell(a.po >= 0 ? a.po : null, "Outdoor")}</div>
    ${next ? `<div class="pb-foot"><span>Next: <strong>${next}</strong>${a.top < 7 ? " · Black makes Elite" : ""}</span></div>` : ""}</div></article>`;
}
function renderEP() {
  const q = String($("#ep-q").value || "").toLowerCase().trim();
  $$("#ep-filter [data-ep]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.ep === epFilter));
  const match = (a) => (!q || a.name.toLowerCase().includes(q))
    && (epFilter === "all" || epFilter === a.tier || (epFilter === "indoor" && a.pi >= 0) || (epFilter === "outdoor" && a.po >= 0));
  const byProgram = (list) => epFilter === "indoor" ? [...list].sort((x, y) => y.pi - x.pi || x.name.localeCompare(y.name))
    : epFilter === "outdoor" ? [...list].sort((x, y) => y.po - x.po || x.name.localeCompare(y.name)) : list;
  let shown = 0;
  for (const [tier, box, sec] of [["usa", "#ep-usa", "#team-usa"], ["elite", "#ep-elite", "#elite"], ["rising", "#ep-rising", "#rising"]]) {
    const el = $(box);
    const wantTier = epFilter === "all" || epFilter === tier || epFilter === "indoor" || epFilter === "outdoor";
    if (tier !== "rising" && el.dataset.live !== "1") {
      // Built-in photo cards (before coaches fill this section in): filter by name only.
      const cards = $$(".ep-card-static", el);
      let n = 0;
      cards.forEach((c) => { const ok = wantTier && epFilter !== "indoor" && epFilter !== "outdoor" && (!q || c.textContent.toLowerCase().includes(q)); c.hidden = !ok; if (ok) n++; });
      $(sec).hidden = !n; shown += n;
      $(box + "-n").textContent = n ? `${n} archer${n === 1 ? "" : "s"}` : "";
      continue;
    }
    const list = byProgram(ep.filter((a) => a.tier === tier && match(a) && (tier !== "rising" || a.top >= 0)));
    el.innerHTML = list.map(tier === "rising" ? smallCard : bigCard).join("");
    $(sec).hidden = !list.length; shown += list.length;
    $(box + "-n").textContent = list.length ? `${list.length} archer${list.length === 1 ? "" : "s"}` : "";
  }
  $("#ep-none").hidden = shown > 0;
  $("#ep-live").textContent = `${shown} archer${shown === 1 ? "" : "s"} shown`;
}
$("#ep-filter").addEventListener("click", (e) => { const b = e.target.closest("[data-ep]"); if (b) { epFilter = b.dataset.ep; renderEP(); } });
$("#ep-q").addEventListener("input", renderEP);
renderEP();

await loadChart();
renderTabs();
renderTable();
loadEP();
