// Team SPIDERx Awards page: pin score charts (from site/pinchart, editable by coaches) and "Report a pin".
// Report a pin finds the archer the same way the Join page does: scrambled keys of parent email/phone + name
// (site/memberKeys). The archer's current pins come from site/pinlevels, keyed the same way, so the roster
// itself is never read here. Reports go to the coach-only "pinclaims" collection for approval.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, collection, addDoc, doc, getDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import { PINS, CHART_KEYS, mergeChart, fmtReq, columnFor, distancesFor, highestPin, needText, jerseyFor, isTenYards, indoorDistLabel, TEN_YARD_MAX, SIXTY_MAX, sixtyBow } from "./pins-core.js?v=6";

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
  indoor: [[0, 7, "Maroon · Navy · Pink", "jb-blue"], [7, 2, "Black", "jb-black"], [9, 1, "Gold", "jb-gold"], [10, 1, "Platinum", "jb-plat"]],
  outdoor: [[0, 7, "Maroon · Navy · Pink", "jb-blue"], [7, 2, "Black", "jb-black"], [9, 2, "Gold", "jb-gold"]]
};
const NOTES = {
  indoorCompound: "* Purple through Red pins: 11U shoots at 10 yards, everyone else at 20 yards. White and up must be shot at 20 yards (or 18m). Use either a 40cm FITA target (30 arrows) or an NFAA target (60 arrows), and read the column for the round you shot.",
  indoorRecurve: "* Purple through Red pins: 11U shoots at 10 yards, everyone else at 20 yards. White and up must be shot at 20 yards (or 18m). Use either a 40cm FITA target (30 arrows) or an NFAA target (60 arrows), and read the column for the round you shot. A 60cm FITA target (U15 and younger at USA Archery JOAD Indoor Nationals, Vegas youth recurve) uses the FITA 40cm column but only counts up to Red for recurve and up to Blue for barebow; higher pins need the 40cm target.",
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
  syncKind();
  if (online) applyOnline(); else if (cardPre) applyCardPre(); else sf.score.focus();
});
// Fill the score form from a league or pin shoot score sent from My Archers (the score card photo is still needed).
function applyCardPre() {
  const sf = $("#pr-score").elements, p = cardPre;
  [...sf.kind].forEach((r) => { r.checked = r.value === (p.kind || "league"); });
  [...sf.program].forEach((r) => { r.checked = r.value === p.program; });
  if (p.bow) sf.bow.value = p.bow;
  syncForm();
  if (p.program === "indoor" && p.round) { sf.round.value = p.round; sf.idist.value = "20 yd"; }
  syncForm();
  if (p.score != null && p.score !== "") sf.score.value = p.score;
  sf.x.value = p.x || "";
  if (p.date) sf.date.value = p.date;
  if (p.place) sf.place.value = p.place;
  syncKind(); preview();
  ($("#pr-card-f") || sf.score).scrollIntoView({ behavior: "smooth", block: "center" });
}
// Fill the score form from an online tournament result and lock the score details.
function applyOnline() {
  const sf = $("#pr-score").elements;
  [...sf.program].forEach((r) => { r.checked = r.value === online.program; });
  sf.bow.value = online.bow;
  syncForm();
  if (online.program === "indoor") { if (online.round) sf.round.value = online.round; sf.idist.value = "20 yd"; }
  syncForm();
  sf.score.value = online.score; sf.x.value = online.x || "";
  sf.date.value = online.date; sf.place.value = online.place;
  for (const n of ["score", "x", "date", "place"]) sf[n].readOnly = true;
  $("#pr-card-f").hidden = true;
  let note = $("#pr-online");
  if (!note) { note = document.createElement("div"); note.id = "pr-online"; note.className = "pr-online"; $("#pr-score").prepend(note); }
  note.innerHTML = `<strong>✓ Online tournament result</strong> · ${esc(online.place)} (${esc(online.org || "")}, ${esc(online.date)}). Online results are official, so <strong>no score card is needed</strong>.
    ${online.program === "outdoor" ? " Pick the distance it was shot at below." : ""} <button type="button" class="link-btn" id="pr-online-off">Use a different score instead</button>`;
  $("#pr-online-off").addEventListener("click", () => {
    online = null; note.remove(); $("#pr-card-f").hidden = false;
    for (const n of ["score", "x", "date", "place"]) sf[n].readOnly = false;
    sf.score.value = ""; sf.x.value = ""; sf.place.value = ""; preview(); syncKind();
  });
  preview();
  syncCard();
}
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
  return { f, program, bow, round: program === "indoor" ? f.round.value : "", distance: program === "outdoor" ? f.distance.value : f.idist.value, sel,
    score: parseInt(f.score.value, 10), x: parseInt(f.x.value, 10) || 0 };
}
function syncForm() {
  const c = current();
  $("#pr-round-f").hidden = c.program !== "indoor";
  const o60 = c.f.round.querySelector("[data-rb]");
  if (o60) { o60.hidden = o60.disabled = !sixtyBow(c.bow); if (o60.disabled && o60.selected) { c.f.round.value = "FITA 40cm"; return syncForm(); } }
  $("#pr-idist-f").hidden = c.program !== "indoor";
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
  if (c.program === "indoor" && !c.distance) {
    box.className = "pr-preview pr-short";
    box.innerHTML = `<strong>What distance was it shot from?</strong> Pick 10 yards or 20 yards above. At 10 yards, Red is the highest pin you can earn.`;
    return;
  }
  const have = found.levels[c.program === "indoor" ? 0 : 1];
  const best = highestPin(chart, c.sel, c.score, c.x, c.distance);
  const label = c.program === "indoor" ? `${c.bow} · ${c.round} · ${indoorDistLabel(c.distance)}` : `${c.bow} · ${c.distance}`;
  if (best <= have && c.sel.face60 && have >= c.sel.max60) {
    box.className = "pr-preview pr-short";
    box.innerHTML = `<strong>${PINS[c.sel.max60].name} is the highest ${esc(c.bow.toLowerCase())} pin on a 60cm target.</strong> ${esc(found.first)} already has ${esc(PINS[have].name)}, so the next pin, ${have < 10 ? `<strong>${PINS[have + 1].name}</strong>, ` : ""}needs a score shot on the 40cm target.`;
    return;
  }
  if (best <= have && isTenYards(c.sel, c.distance) && have >= TEN_YARD_MAX) {
    box.className = "pr-preview pr-short";
    box.innerHTML = `<strong>Red is the highest pin at 10 yards.</strong> ${esc(found.first)} already has ${esc(PINS[have].name)}, so the next pin, ${have < 10 ? `<strong>${PINS[have + 1].name}</strong>, ` : ""}needs a score shot at 20 yards (or 18m).`;
    return;
  }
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
    <p class="muted-s">${esc(label)}.${c.sel.face60 && best === c.sel.max60 ? ` ${PINS[c.sel.max60].name} is the highest ${c.bow.toLowerCase()} pin on a 60cm target; ${PINS[c.sel.max60 + 1].name} and up need the 40cm target.` : ""}${isTenYards(c.sel, c.distance) && best === TEN_YARD_MAX ? " Red is the highest pin at 10 yards; White and up are shot at 20 yards." : ""}${count > 1 ? " Pins skipped on the way up are marked Fast-tracked, so no separate score is needed." : ""}</p>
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
let online = null; // a tournament result picked on My Archers: official, so no score card is needed
let cardPre = null; // a league or pin shoot score typed on My Archers: fill the form, card still needed
const kindOf = () => online ? "tournament" : ($("#pr-score").elements.kind.value || "practice");
// Practice, league and club pin shoot scores all need a signed score card, and can go to a parent first.
const CARD_KINDS = ["practice", "league", "pinshoot"];
const approverOf = () => CARD_KINDS.includes(kindOf()) ? ($("#pr-score").elements.approver.value || "coach") : "coach";
const cardNeeded = () => !!claim && !online && (CARD_KINDS.includes(kindOf()) || claim.toPin >= CARD_REQUIRED_FROM);
function syncKind() {
  const sf = $("#pr-score").elements, practice = CARD_KINDS.includes(kindOf()), parent = approverOf() === "parent", kd = kindOf();
  $("#pr-kind-f").hidden = !!online;
  $("#pr-appr-f").hidden = !!online || !practice;
  $("#pr-pemail-f").hidden = !parent;
  if (parent && !sf.pemail.value && found && /@/.test(found.contact)) sf.pemail.value = found.contact.trim().toLowerCase();
  $("#pr-kind-note").innerHTML = practice
    ? `${kd === "league" ? "League" : kd === "pinshoot" ? "Club pin shoot" : "Practice"} scores need a photo of the score card, <strong>signed by ${kd === "practice" ? "a parent or guardian" : "the scorer or a parent"}</strong>.`
    : "Online tournament results add pins on their own. Use this for a tournament that isn't online.";
  $("#pr-appr-note").innerHTML = parent
    ? "We'll ask them to OK it on My Archers (they sign in with this email at teamspiderx.com/myarchers). Then your coach gives the final OK."
    : "Your coach checks the score card and approves it.";
  sf.place.placeholder = kd === "league" ? "League name" : kd === "pinshoot" ? "Club or range (pin shoot)" : practice ? "Club or range" : "Tournament name";
  $("#pr-send").textContent = parent ? "Send to parent →" : "Send to coach →";
  syncCard();
}
$("#pr-kind-f").addEventListener("change", syncKind);
$("#pr-appr-f").addEventListener("change", syncKind);
function syncCard() {
  const need = cardNeeded();
  $("#pr-card-need").textContent = need ? (claim.toPin >= CARD_REQUIRED_FROM || kindOf() !== "practice" ? `(required for ${PINS[claim.toPin].name})` : "(required, signed by a parent or guardian)") : "(optional)";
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
  const kind = kindOf(), approver = approverOf(), pemail = String(f.pemail.value || "").trim().toLowerCase();
  if (approver === "parent" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(pemail)) { err.textContent = "Please enter the parent or guardian's email so they can OK it."; err.hidden = false; return f.pemail.focus(); }
  if (cardNeeded() && !cardData) { err.textContent = CARD_KINDS.includes(kind) ? "This score needs a photo of the signed score card. Please add one above." : `A score card photo is required for the ${PINS[claim.toPin].name} pin. Please add one above.`; err.hidden = false; $("#pr-card-f").scrollIntoView({ block: "center" }); return; }
  const data = {
    key: found.key, first: found.first, last: found.last, contact: found.contact,
    program: claim.program, bow: claim.bow, col: claim.col, score: claim.score,
    date, place, fromPin: claim.fromPin, toPin: claim.toPin, status: approver === "parent" ? "parent" : "pending", source: "website", createdAt: serverTimestamp(),
    kind, approver
  };
  if (approver === "parent") data.pemail = pemail;
  if (claim.round) data.round = claim.round;
  if (claim.distance) data.distance = claim.distance;
  if (claim.x) data.x = claim.x;
  if (online) data.resultId = String(online.tid).slice(0, 120);
  $("#pr-send").disabled = true;
  try {
    if (cardData) {
      const card = await addDoc(collection(db, "pincards"), { img: cardData, createdAt: serverTimestamp(), ...(approver === "parent" ? { pemail } : {}) });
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
    <h3 class="h2" style="font-size:44px">${approver === "parent" ? "Sent for a parent's OK!" : "Sent to your coach!"}</h3>
    <p>${approver === "parent" ? `Next: <strong>${esc(pemail)}</strong> signs in at <a href="myarchers.html">teamspiderx.com/myarchers</a> and OKs the score. Then your coach gives the final OK and ${esc(found.first)}'s ${claim.toPin - claim.fromPin > 1 ? "new pins go" : `${PINS[claim.toPin].name} pin goes`} on.`
      : `Your coach will approve ${esc(found.first)}'s ${claim.toPin - claim.fromPin > 1 ? "new pins" : `${PINS[claim.toPin].name} pin`} soon.`}</p>
    ${n !== null ? `<p class="muted-s">Next up: the <strong>${PINS[n].name}</strong> pin${n === 7 ? ". That one makes " + esc(found.first) + " SPIDERx Elite" : ""}. Jersey level right now: ${esc(jerseyFor(Math.max(claim.toPin, found.levels[claim.program === "indoor" ? 1 : 0])))}.</p>` : ""}
    <div class="btn-row"><button type="button" class="btn btn-red" id="pr-again">Report another score</button></div></div>`;
  $("#pr-done").hidden = false;
  $("#pr-again").addEventListener("click", () => location.reload());
});

await loadChart();
renderTabs();
renderTable();

// Coming from My Archers: fill in the archer and parent email, and find the archer straight away.
try {
  const pre = JSON.parse(sessionStorage.getItem("spx-prefill") || "null");
  if (pre && pre.first) {
    sessionStorage.removeItem("spx-prefill");
    const f = findForm.elements;
    f.first.value = pre.first; f.last.value = pre.last || ""; f.contact.value = pre.contact || "";
    if (pre.online && pre.online.score) online = pre.online;
    if (pre.card && pre.card.kind) cardPre = pre.card;
    findForm.requestSubmit();
  }
} catch { /* storage blocked */ }
