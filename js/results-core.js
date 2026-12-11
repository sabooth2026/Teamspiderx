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

// Between Ends: one section per event. Each row's key is "<eventId>:<archerId>".
export async function computeBe(extId, isOurs) {
  const tour = await fetch(`${BE_API}/tournaments/${extId}`).then((r) => r.json());
  const sections = [];
  for (const ev of tour.events || []) {
    const [e, sc] = await Promise.all([
      fetch(`${BE_API}/events/${ev.id}`).then((r) => r.json()),
      fetch(`${BE_API}/events/${ev.id}/scores`).then((r) => r.json()).catch(() => ({}))
    ]);
    // Head-to-head match rounds (eliminations) and team events don't carry per-archer arrow scores.
    if (e.etp === "MatchEvent" || !(e.cgs || []).length) continue;
    const scores = (sc && sc.ars) || {};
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
        rows.push({ name: `${x.r.fnm} ${x.r.lnm}`, cat: cg.nm, target: (x.r.tgt || []).join(", "), ...x.s, rank, of: field.length, key });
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
export async function computeEos(extId, isOurs) {
  const sb = await eosGet(`/tournaments/${extId}/scoreboard`);
  const t = sb.tournament || {};
  const innerLabel = ((t.scoring && t.scoring.keys) || []).includes("X") ? "Xs" : "Top";
  const rows = [];
  for (const g of sb.standings || []) {
    const cat = [g.division && g.division.name, g.bowClass && g.bowClass.name, g.gender].filter(Boolean).join(" · ");
    (g.archers || []).forEach((a, i) => {
      const key = nameKey(a.firstName, a.lastName);
      if (!isOurs(a.firstName, a.lastName, key)) return;
      const arrows = (a.ends || []).reduce((n, e) => n + (e.arrows || []).length, 0);
      rows.push({ name: `${a.firstName} ${a.lastName}`, cat, target: a.bale || "", total: a.totalScore || 0, inner: a.xCount || 0, tens: a.tenCount || 0, arrows, rank: arrows ? i + 1 : null, of: g.archers.length, key });
    });
  }
  return {
    meta: { name: t.tournamentName || "", location: t.venue || "", startDate: (t.startDate || "").slice(0, 10), endDate: "" },
    sections: [{ name: t.tournamentName || "Qualification", rows, innerLabel }]
  };
}

export function computeResults(source, extId, isOurs) {
  return source === "eos" ? computeEos(extId, isOurs) : computeBe(extId, isOurs);
}

// What the public sees: names, categories, places and scores only (no targets, no roster details).
export function publicRows(rows) {
  return rows.map((r) => ({ name: r.name, cat: r.cat, total: r.total, inner: r.inner, tens: r.tens, arrows: r.arrows, rank: r.rank, of: r.of }));
}
