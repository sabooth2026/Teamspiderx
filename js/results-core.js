// Team SPIDERx: shared results engine for the Coaches page and the public results pages.
// Pulls scores from Between Ends (direct) and Eyes on Score (through our relay), then keeps only
// the archers that `isOurs(firstName, lastName, key)` accepts.

export const BE_API = "https://resultsapi.herokuapp.com";
// Eyes on Score only accepts browser requests from its own app, so we go through our own relay
// (Cloud Run "eos-proxy" in the teamspiderx project), which fetches the same public data server-side.
export const EOS_RELAY = "https://eos-proxy-435362402938.us-central1.run.app/";

export const norm = (v) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");

export async function eosGet(path) {
  const [p, q = ""] = path.split("?");
  const url = EOS_RELAY + "?path=" + encodeURIComponent(p) + (q ? "&" + q : "");
  let r;
  try { r = await fetch(url); } catch { throw new Error("Couldn't reach Eyes on Score right now. Try again in a minute."); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.success === false) throw new Error(j.error || `Eyes on Score answered ${r.status}`);
  return j.data;
}

// Names match even when punctuation or spacing differs ("El-Abid" = "El Abid" = "ElAbid").
export const nameKey = (first, last) => String(`${first ?? ""}${last ?? ""}`).toLowerCase().normalize("NFD").replace(/[^a-z]/g, "");

// Arrow codes from Between Ends:
//   X = inner 10 (World Archery rounds), a = inner 11 (11-point rounds), T = 10, 1-9 = value, M = miss.
//   Anything else (E = arrow not shot) is not counted as an arrow.
export function scoreString(str) {
  let total = 0, inner = 0, tens = 0, n = 0;
  for (const c of String(str || "")) {
    if (c === "X") { total += 10; inner++; n++; }
    else if (c === "a") { total += 11; inner++; n++; }
    else if (c === "T") { total += 10; tens++; n++; }
    else if (c === "M") { n++; }
    else if (/[1-9]/.test(c)) { total += +c; n++; }
  }
  return { total, inner, tens, arrows: n };
}

export function ordinal(n) {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// Between Ends elimination brackets. Each bracket ("mgs" group) is a list of match slots laid out
// from the final outward: slots 0-1 = gold final, 2-3 = bronze match, 4-7 = semifinals, 8-15 = quarterfinals,
// 16-31, 32-63 and 64-127 = earlier rounds. Slots 2i and 2i+1 meet; sts = 1 marks the winner, fsc the set/match score.
const ROUND = { 2: "Semifinal", 3: "Quarterfinal", 4: "1/8 round", 5: "1/16 round", 6: "1/32 round", 7: "1/64 round" };
function bracketRows(evId, e, isOurs) {
  const rows = [];
  for (const g of e.mgs || []) {
    const slots = g.mrs || [];
    if (slots.length < 4) continue;
    const at = (i) => slots[i] || {};
    const firstRound = 2 ** Math.floor(Math.log2(slots.length / 2));
    const entrants = new Set();
    for (let i = firstRound; i < slots.length; i++) if (at(i).aid) entrants.add(at(i).aid);
    const qual = new Map((g.qrnk || []).map((x) => [String(x.name || "").toLowerCase(), x]));
    const best = new Map(); // archer -> furthest slot reached (lowest index)
    slots.forEach((m, i) => { if (m.aid && (!best.has(m.aid) || i < best.get(m.aid))) best.set(m.aid, i); });
    for (const [aid, i] of best) {
      const m = at(i), opp = at(i ^ 1);
      const key = `${evId}:${aid}`;
      if (!isOurs(m.fnm, m.lnm, key)) continue;
      let place, finish;
      if (i < 2) {
        if (m.sts === 1) { place = 1; finish = "Gold"; }
        else if (opp.sts === 1) { place = 2; finish = "Silver"; }
        else { place = 1; finish = "In gold final"; }
      } else if (i < 4) {
        if (m.sts === 1) { place = 3; finish = "Bronze"; }
        else if (opp.sts === 1) { place = 4; finish = "4th"; }
        else { place = 3; finish = "In bronze match"; }
      } else {
        const k = Math.floor(Math.log2(i));
        place = 2 ** (k - 1) + 1;
        const lost = opp.sts === 1 && m.sts !== 1;
        finish = lost ? `T-${ordinal(place)} · ${ROUND[k] || "Eliminations"}` : `Advancing · ${ROUND[k] || "Eliminations"}`;
      }
      const q = qual.get(`${m.fnm} ${m.lnm}`.toLowerCase());
      rows.push({
        name: `${m.fnm} ${m.lnm}`, cat: g.nm, target: m.tgt || "", rank: place, of: entrants.size, finish,
        total: q ? q.qscr : 0, inner: q ? q.qtb1 || 0 : 0, tens: 0, arrows: q ? 1 : 0, key
      });
    }
  }
  return rows;
}

// Between Ends: one section per event. Each row's key is "<eventId>:<archerId>".
export async function computeBe(extId, isOurs) {
  const tour = await fetch(`${BE_API}/tournaments/${extId}`).then((r) => r.json());
  const sections = [];
  for (const ev of tour.events || []) {
    const [e, sc] = await Promise.all([
      fetch(`${BE_API}/events/${ev.id}`).then((r) => r.json()),
      fetch(`${BE_API}/events/${ev.id}/scores`).then((r) => r.json()).catch(() => ({}))
    ]);
    // Head-to-head elimination brackets: final placings (gold, silver, bronze, round reached).
    if (e.etp === "MatchEvent") {
      const rows = bracketRows(ev.id, e, isOurs);
      sections.push({ name: "Final placings (elimination brackets)", rows, innerLabel: "Xs", bracket: true });
      continue;
    }
    // Team events and anything else without per-archer arrow scores.
    if (!(e.cgs || []).length) continue;
    const scores = (sc && sc.ars) || {};
    // USA Archery shoots are usually 2 or 4 rounds of 30 arrows (300 each). The arrow string runs through every
    // round in order, so split it evenly into the event's rounds (rds) and score each one: rs = [[score, Xs], …].
    const nR = Math.max(1, +e.rds || 1);
    const roundsOf = (str) => {
      if (nR < 2 || !str) return null;
      const size = Math.round(str.length / nR);
      const out = [];
      for (let i = 0; i < nR; i++) { const q = scoreString(str.slice(i * size, (i + 1) * size)); if (q.arrows) out.push([q.total, q.inner]); }
      return out.length ? out : null;
    };
    const all = Object.values(scores).join("");
    const innerLabel = all.includes("a") && !all.includes("X") ? "11s" : "Xs";
    const rows = [];
    for (const cg of e.cgs || []) {
      const field = cg.ars.map((a) => ({ aid: a.aid, r: e.rps[a.aid], s: scoreString(scores[a.aid]) })).filter((x) => x.r);
      const ranked = [...field].sort((a, b) => b.s.total - a.s.total || b.s.inner - a.s.inner || b.s.tens - a.s.tens);
      for (const x of field) {
        const key = `${ev.id}:${x.aid}`;
        if (!isOurs(x.r.fnm, x.r.lnm, key)) continue;
        const rank = x.s.arrows ? ranked.findIndex((y) => y.aid === x.aid) + 1 : null;
        const rs = roundsOf(scores[x.aid]);
        rows.push({ name: `${x.r.fnm} ${x.r.lnm}`, cat: cg.nm, target: (x.r.tgt || []).join(", "), ...x.s, rank, of: field.length, key, ...(rs ? { rs } : {}) });
      }
    }
    sections.push({ name: e.enm || ev.event_name, rows, innerLabel });
  }
  return {
    meta: { name: tour.tournament_name, location: tour.location || "", startDate: tour.start_date || "", endDate: tour.end_date || "" },
    sections
  };
}

// Eyes on Score: one section for the qualification scoreboard. Each row's key is the archer's normalized name.
// isOurs(first, last, key, athleteKey) may return a roster name (a string) when it matched by the Eyes on Score
// athlete code: the row then uses that name, and keeps the name typed at the event as listedAs.
export async function computeEos(extId, isOurs) {
  const sb = await eosGet(`/tournaments/${extId}/scoreboard`);
  const t = sb.tournament || {};
  const innerLabel = ((t.scoring && t.scoring.keys) || []).includes("X") ? "Xs" : "Top";
  const rows = [];
  for (const g of sb.standings || []) {
    const cat = [g.division && g.division.name, g.bowClass && g.bowClass.name, g.gender].filter(Boolean).join(" · ");
    (g.archers || []).forEach((a, i) => {
      const key = nameKey(a.firstName, a.lastName);
      const hit = isOurs(a.firstName, a.lastName, key, a.athleteKey || null);
      if (!hit) return;
      const raw = `${a.firstName} ${a.lastName}`, canon = typeof hit === "string" && nameKey(hit, "") !== key ? hit : "";
      const arrows = (a.ends || []).reduce((n, e) => n + (e.arrows || []).length, 0);
      rows.push({ name: canon || raw, cat, target: a.bale || "", total: a.totalScore || 0, inner: a.xCount || 0, tens: a.tenCount || 0, arrows, rank: arrows ? i + 1 : null, of: g.archers.length,
        key: canon ? nameKey(canon, "") : key, ...(canon ? { listedAs: raw } : {}) });
    });
  }
  return {
    meta: { name: t.tournamentName || "", location: t.venue || "", startDate: (t.startDate || "").slice(0, 10), endDate: "" },
    sections: [{ name: t.tournamentName || "Qualification", rows, innerLabel }]
  };
}

// Eyes on Score archive (pre-2026 eyesonscore.com events, plus archive copies of newer shoots).
// Each group has entries with qualifying place/score and, when the event had eliminations,
// a final place, the round reached and any medal.
const ARCH_ROUND = { R128: "1/64 round", R64: "1/32 round", R32: "1/16 round", R16: "1/8 round", QF: "Quarterfinal", SF: "Semifinal", F: "Final" };
const niceName = (n) => (/[a-z]/.test(n) ? n : n.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()));
export async function computeEosArchive(extId, isOurs) {
  const d = await eosGet(`/archive/events/${extId}/results`);
  const ev = d.event || {};
  const qual = [], finals = [];
  for (const g of d.groups || []) {
    const of = g.archerCount || (g.entries || []).length;
    for (const e of g.entries || []) {
      const name = niceName(String(e.name || "").trim());
      const parts = name.split(" ");
      const first = parts.shift() || "", last = parts.join(" ");
      const key = nameKey(first, last);
      if (!isOurs(first, last, key)) continue;
      const tc = e.tieCounts || [];
      const nr = Math.max(1, +((ev.format || {}).rounds) || 1);
      const days = (e.days || []).filter((x) => x.total);
      const rs = nr > 1 && days.length === nr ? days.map((x) => [x.total, (x.tieCounts || [])[0] || 0]) : null;
      const base = { name, cat: g.label || "", target: ((e.bales || [])[0] || {}).bale || "", total: e.total || 0, inner: tc[0] || 0, tens: tc[1] || 0, arrows: e.total ? 1 : 0, key,
        ...(rs ? { rs } : nr > 1 ? { nr } : {}) };
      qual.push({ ...base, rank: e.place || null, of });
      const el = e.elimination;
      if (ev.hasEliminations && el && (e.finalPlace || el.roundReached)) {
        // The archive gives each archer an exact final place; "medal" marks the medal match they shot in,
        // so the place decides the label (the bronze-match loser is 4th, not bronze).
        const fp = e.finalPlace || null;
        let finish;
        if (fp && fp <= 3) finish = ["Gold", "Silver", "Bronze"][fp - 1];
        else if (fp === 4) finish = "4th";
        else if (!fp && el.medal === "gold") finish = "Gold";
        else finish = `${fp ? ordinal(fp) + " · " : ""}${ARCH_ROUND[el.roundReached] || "Eliminations"}`;
        finals.push({ ...base, rank: fp || (el.medal === "gold" ? 1 : null), of, finish });
      }
    }
  }
  const sections = [{ name: "Qualifying round", rows: qual, innerLabel: "Xs" }];
  if (ev.hasEliminations) sections.push({ name: "Final placings (eliminations)", rows: finals, innerLabel: "Xs", bracket: true });
  return {
    meta: { name: ev.name || "", location: ev.venue || "", startDate: ((ev.days || [])[0] || {}).date || "", endDate: ((ev.days || []).slice(-1)[0] || {}).date || "" },
    sections
  };
}

// Texas Field Archery Association (texasfieldarchery.org). Public HTML pages, read through our relay.
//   /results                -> season menu (select#season, option value = season id)
//   /results/season/:id     -> that season's tournaments (date range | name, linked to /results/:id once posted)
//   /results/:id            -> one table: division rows (results-dgp), style rows (results-fi),
//                              archer rows (results-score: place | "Last, First" | score | Xs | I/Os)
async function tfaaGet(path) {
  const html = await eosGet("/tfaa" + path);
  return new DOMParser().parseFromString(html, "text/html");
}
const clean = (t) => String(t || "").replace(/\s+/g, " ").trim();
function isoDate(mdY) {
  const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(mdY || "");
  return m ? `${m[3]}-${m[1]}-${m[2]}` : "";
}
export async function tfaaSeasons() {
  const doc = await tfaaGet("/results");
  return [...doc.querySelectorAll("select#season option")]
    .map((o) => ({ id: o.value, name: clean(o.textContent) }))
    .filter((o) => o.id && o.id !== "0" && !/test/i.test(o.name));
}
export async function tfaaSeason(id) {
  const doc = await tfaaGet(`/results/season/${encodeURIComponent(id)}`);
  return [...doc.querySelectorAll("table tr")].map((tr) => {
    const td = tr.querySelectorAll("td");
    if (td.length < 2) return null;
    const dates = clean(td[0].textContent).split(" - ");
    const name = clean(td[1].textContent);
    const a = td[1].querySelector("a[href]");
    const m = a && /\/results\/(\d+)/.exec(a.getAttribute("href"));
    const loc = (/^(.*?)\s*-\s*\d+$/.exec(name) || [null, name])[1];
    return { name, loc, id: m ? m[1] : "", startDate: isoDate(dates[0]), endDate: isoDate(dates[1] || dates[0]) };
  }).filter(Boolean);
}
export async function computeTfaa(extId, isOurs) {
  const doc = await tfaaGet(`/results/${encodeURIComponent(extId)}`);
  const title = clean((doc.querySelector("title") || {}).textContent).replace(/^Results\s*-\s*/i, "");
  const heading = [...doc.querySelectorAll("h1,h2,h3")].map((h) => clean(h.textContent)).find((t) => /\d{2}\/\d{2}\/\d{4}/.test(t)) || "";
  const dates = heading.match(/\d{2}\/\d{2}\/\d{4}/g) || [];
  let div = "", style = "";
  const all = [];
  for (const tr of doc.querySelectorAll("table.table-results tr")) {
    const cls = tr.className || "";
    if (cls.includes("results-dgp")) { div = clean(tr.textContent); continue; }
    if (cls.includes("results-fi")) { style = clean((tr.cells[0] || tr).textContent); continue; }
    if (!cls.includes("results-score")) continue;
    const c = [...tr.cells].map((td) => clean(td.textContent));
    const [last, first = ""] = c[1].split(",").map((x) => x.trim());
    all.push({ group: style + "|" + div, cat: [style, div].filter(Boolean).join(" · "), first, last, place: parseInt(c[0], 10) || null, score: parseInt(c[2], 10) || 0, xs: parseInt(c[3], 10) || 0 });
  }
  const sizes = {};
  all.forEach((r) => { sizes[r.group] = (sizes[r.group] || 0) + 1; });
  const rows = [];
  for (const r of all) {
    const key = nameKey(r.first, r.last);
    if (!isOurs(r.first, r.last, key)) continue;
    rows.push({ name: `${r.first} ${r.last}`.trim(), cat: r.cat, target: "", total: r.score, inner: r.xs, tens: 0, arrows: r.score ? 1 : 0, rank: r.place, of: sizes[r.group], key });
  }
  return {
    meta: { name: title, location: "", startDate: isoDate(dates[0]), endDate: isoDate(dates[1] || dates[0]) },
    sections: [{ name: "Scores", rows, innerLabel: "Xs" }]
  };
}

// source: "be" = Between Ends, "eos" = Eyes on Score (live system), "eosa" = Eyes on Score archive, "tfaa" = Texas Field Archery.
// ASA Pro/Am (asaarchery.com event scores, one table per class, read through our relay).
// extId = "<year>-<tournament id>-<event>" (event e.g. "pro-am"). Each row: total / 12s and each round's score / 12s.
export async function computeAsa(extId, isOurs) {
  const [year, tournament, ...ev] = String(extId).split("-");
  const d = await eosGet(`/asa/event?year=${encodeURIComponent(year)}&tournament=${encodeURIComponent(tournament)}&event=${encodeURIComponent(ev.join("-"))}`);
  const rows = [];
  for (const c of d.classes || []) {
    for (const r of c.rows || []) {
      const parts = String(r.name || "").trim().split(/\s+/);
      const first = parts[0] || "", last = parts.length > 1 ? parts[parts.length - 1] : "";
      const key = nameKey(first, last);
      if (!isOurs(first, last, key)) continue;
      const rs = (r.rounds || []).length > 1 ? r.rounds.map((x) => [x[0], x[1]]) : null;
      rows.push({ name: `${first} ${last}`.trim(), cat: c.name, target: "", total: r.total || 0, inner: r.x || 0, tens: 0, arrows: r.total ? 1 : 0,
        rank: r.rank || null, of: c.rows.length, key, ...(rs ? { rs } : {}) });
    }
  }
  const t = d.tournament || {};
  return { meta: { name: `${year} ASA ${t.name || "Pro/Am"}`.trim(), location: "", startDate: "", endDate: "" },
    sections: [{ name: "ASA scores by class", rows, innerLabel: "12s" }] };
}
// Read an ASA scores link: ?filter[year]=2026&filter[tournament_id]=114&filter[event_template_alias]=pro-am
export function parseAsaLink(link) {
  let u; try { u = new URL(link); } catch { return null; }
  if (!/asaarchery\.com$/i.test(u.hostname)) return null;
  const g = (k) => u.searchParams.get(`filter[${k}]`) || "";
  return { year: g("year"), tournament: g("tournament_id"), event: g("event_template_alias") };
}
export async function asaMenus(year) {
  const d = await eosGet(`/asa/event${year ? `?year=${encodeURIComponent(year)}` : ""}`);
  return d.menus || {};
}
// Ianseo (ianseo.net): every individual qualification list of a competition, read through our relay.
// Names there are "LASTNAME Firstname"; each round column (e.g. Fri, Sat) is a round; X = X count.
const titleCase = (s) => String(s || "").toLowerCase().replace(/(^|[\s'-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
export async function computeIanseo(extId, isOurs) {
  const d = await eosGet(`/ianseo/event?id=${encodeURIComponent(extId)}`);
  const rows = [];
  for (const c of d.classes || []) {
    for (const r of c.rows || []) {
      const first = titleCase(String(r.first || "").split(/\s+/)[0] || ""), last = titleCase(r.last || "");
      const key = nameKey(first, last);
      if (!isOurs(first, last, key)) continue;
      const rr = (r.rounds || []).filter((n) => n != null);
      rows.push({ name: `${first} ${last}`.trim(), cat: c.name, target: "", total: r.total || 0, inner: r.x ?? 0, tens: r.tens ?? 0, arrows: r.total ? 1 : 0,
        rank: r.rank || null, of: c.rows.length, key, ...(rr.length > 1 ? { rs: rr.map((n) => [n, 0]) } : {}) });
    }
  }
  return { meta: { name: d.name || "Ianseo competition", location: d.location || "", startDate: d.startDate || "", endDate: d.endDate || "", organizer: d.organizer || "" },
    sections: [{ name: "Qualification", rows, innerLabel: "Xs" }] };
}
export function parseIanseoLink(link) {
  const m = /toId=(\d+)/i.exec(link) || /TourData\/\d{4}\/(\d+)\//i.exec(link) || /^(\d{3,7})$/.exec(String(link).trim());
  return m ? m[1] : null;
}
export function computeResults(source, extId, isOurs) {
  if (source === "asa") return computeAsa(extId, isOurs);
  if (source === "ianseo") return computeIanseo(extId, isOurs);
  if (source === "eosa") return computeEosArchive(extId, isOurs);
  if (source === "tfaa") return computeTfaa(extId, isOurs);
  return source === "eos" ? computeEos(extId, isOurs) : computeBe(extId, isOurs);
}

// What the public sees: names, categories, places and scores only (no targets, no roster details).
export function publicRows(rows) {
  return rows.map((r) => ({ name: r.name, cat: r.cat, total: r.total, inner: r.inner, tens: r.tens, arrows: r.arrows, rank: r.rank, of: r.of, ...(r.finish ? { finish: r.finish } : {}), ...(r.rs ? { rs: r.rs } : {}), ...(r.nr ? { nr: r.nr } : {}), ...(r.listedAs ? { listedAs: r.listedAs } : {}) }));
}

/* TFAA: one score per location per season. When an archer shot two (or more) TFAA tournaments at the same location
   in the same season (e.g. "Texas Archery - 1" and "Texas Archery - 2"), only the highest score counts: the lower
   rows are left out everywhere these results are shown (Results page, My Archers, stats, pins, resume). The saved
   results are not changed, so nothing is lost. Same bow only: a different bow at the same location counts on its own. */
const TFAA_BOW = /freestyle|barebow|bowhunter|traditional|longbow|recurve|compound|olympic|crossbow|limited|flatbow/i;
export function tfaaSeasonOf(p) {
  if (p.season) return String(p.season).toLowerCase();
  const y = +String(p.startDate || "").slice(0, 4), mo = +String(p.startDate || "").slice(5, 7);
  return y ? `${mo >= 7 ? y : y - 1}-${mo >= 7 ? y + 1 : y}` : "";
}
export const tfaaLocOf = (p) => norm(p.location || String(p.name || "").replace(/\s*[-–#]\s*\d+\s*$/, ""));
export function tfaaBestOnly(list) {
  if (!Array.isArray(list)) return list;
  const isT = (p) => p && p.source === "tfaa" && Array.isArray(p.sections);
  const rowKey = (p, r) => `${tfaaLocOf(p)}|${tfaaSeasonOf(p)}|${nameKey(r.name, "")}|${((String(r.cat || "").match(TFAA_BOW) || [""])[0]).toLowerCase()}`;
  const best = new Map();
  for (const p of list) if (isT(p)) for (const s of p.sections) if (!s.bracket) for (const r of s.rows || []) {
    const t = +r.total || 0; if (!t) continue;
    const k = rowKey(p, r), b = best.get(k);
    if (!b || t > b.t || (t === b.t && String(p.startDate || "") < b.d)) best.set(k, { t, id: p.id, d: String(p.startDate || "") });
  }
  let changed = false;
  const out = [];
  for (const p of list) {
    if (!isT(p)) { out.push(p); continue; }
    const sections = p.sections.map((s) => {
      const rows = (s.rows || []).filter((r) => { const b = best.get(rowKey(p, r)); const keep = !b || b.id === p.id || !(+r.total); if (!keep) changed = true; return keep; });
      return rows.length === (s.rows || []).length ? s : { ...s, rows };
    }).filter((s) => (s.rows || []).length);
    if (sections.length) out.push(sections === p.sections ? p : { ...p, sections, tfaaHidden: true });
    else changed = true;
  }
  return changed ? out : list;
}
