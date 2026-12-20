/* Titles for the player card: 1st places at World, National and HLSR tournaments, from the public results.
   - World: "World" or "Pan Am" in the tournament name. National: "National" or "Nationals" as a whole word
     (not "International"). HLSR: Houston Livestock Show and Rodeo (Target and 3D).
   - The place is the final place when there are elimination brackets, otherwise the qualifying place.
   - 1st, 2nd and 3rd places count (2nd / 3rd show after every title). A place with nobody behind it doesn't
     count (1st of 1, 2nd of 2, 3rd of 3).
   - The same title won more than once becomes one line: "2× National Champion · S3DA".
   - State titles (TSAA Texas State Indoor/Outdoor, 4-H State) only show for archers with no world or national title.
   - Aggie Invitational titles come last, so they only show when there's a spot left.
   Returns lines in order: world, national, HLSR, state, Aggie; newest first within each. */
const nk = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[^a-z]/g, "");
const TIER_ORDER = { world: 0, national: 1, hlsr: 2, state: 3, aggie: 4 };
// "State" as a word, but not "United States". A state match wins over "Nationals" in the name (4-H State - FITA Nationals).
export const isStateEvent = (name) => /(?<!united )\bstate\b/i.test(String(name || ""));

function tierOf(name) {
  if (/\bworld\b|\bpan ?am(erican)?\b/i.test(name)) return "world";
  if (isStateEvent(name)) return "state";
  if (/\bnationals?\b/i.test(name)) return "national";
  if (/\bhlsr\b|houston livestock/i.test(name)) return "hlsr";
  if (/\baggie invitational\b|\baggie invite\b/i.test(name)) return "aggie"; // last: fills a spot only when there's room
  return "";
}
function labelOf(p, tier) {
  const n = String(p.name || "");
  if (tier === "hlsr") return /3-?d/i.test(n) ? "HLSR 3D" : "HLSR";
  if (tier === "aggie") return "Aggie Invitational";
  if (tier === "state") return /\b4-?h\b/i.test(n) ? "4-H" : `${/louisiana|\blfaa\b/i.test(n) ? "Louisiana" : "Texas"}${/outdoor/i.test(n) ? " Outdoor" : /indoor/i.test(n) ? " Indoor" : ""}`;
  if (p.source === "s3da" || /\bs3da\b/i.test(n)) return "S3DA";
  if (/\bjoad\b/i.test(n)) return /indoor/i.test(n) ? "JOAD Indoor" : "JOAD Target";
  if (/\bnfaa\b/i.test(n)) return /indoor/i.test(n) ? "NFAA Indoor" : "NFAA";
  if (/indoor nationals/i.test(n)) return "USA Archery Indoor";
  if (/target nationals/i.test(n)) return "USA Archery Target";
  const short = n.replace(/\b(19|20)\d\d\b|\d+(st|nd|rd|th)\b|-\s*combined results/gi, "").replace(/\s+/g, " ").trim();
  return short.length > 24 ? short.slice(0, 23).trim() + "…" : short;
}
const yearOf = (p) => ((String(p.name || "").match(/\b(20\d\d)\b/) || [])[1]) || String(p.startDate || "").slice(0, 4);

// Every title, by archer (name key = first + last, letters only).
export function titleIndex(pubs) {
  const won = new Map(); // key -> Map(tier|label -> {tier, label, n, years, last})
  for (const p of pubs || []) {
    if (!p || !Array.isArray(p.sections) || p.state === "live" || p.status === "live") continue;
    const tier = tierOf(p.name || "");
    if (!tier) continue;
    const best = new Map(); // archer key -> {pl, of, br}
    for (const s of p.sections) for (const r of s.rows || []) {
      const pl = +(r.finish || r.rank) || 0;
      if (!pl) continue;
      const k = nk(r.name), b = best.get(k), br = !!s.bracket;
      // A bracket (final) place wins over a qualifying place.
      if (!b || (br && !b.br) || (br === b.br && pl < b.pl)) best.set(k, { pl, of: +r.of || 0, br });
    }
    for (const [k, b] of best) {
      // 1st, 2nd or 3rd, and at least one archer behind them (no 1st of 1, 2nd of 2, 3rd of 3).
      if (b.pl > 3 || (b.of && b.pl >= b.of)) continue;
      const label = labelOf(p, tier), id = b.pl === 1 ? tier + "|" + label : `${tier}|${label}|${b.pl}`;
      const m = won.get(k) || new Map();
      const t = m.get(id) || { tier, label, pl: b.pl, id, n: 0, years: [], last: "" };
      t.n++; t.years.push(yearOf(p));
      if (String(p.startDate || "") > t.last) t.last = String(p.startDate || "");
      m.set(id, t); won.set(k, m);
    }
  }
  const ORD = { 2: "2nd", 3: "3rd" };
  // Event name for a 2nd / 3rd line: "S3DA Nationals", "HLSR 3D", "Texas Indoor State", "Aggie Invitational".
  const evName = (t) => t.tier === "national" ? `${t.label} Nationals` : t.tier === "state" ? (t.label === "4-H" ? "4-H State" : `${t.label} State`) : t.label;
  const out = new Map();
  for (const [k, m] of won) {
    // Titles first (by level), then 2nd / 3rd places (by level, then place); newest first.
    const lines = [...m.values()].sort((x, y) => (x.pl === 1 ? 0 : 1) - (y.pl === 1 ? 0 : 1) || TIER_ORDER[x.tier] - TIER_ORDER[y.tier] || x.pl - y.pl || y.last.localeCompare(x.last)).map((t) => {
      const yr = t.years.filter(Boolean).sort().reverse()[0] || "";
      let text;
      if (t.pl === 1) {
        const champ = t.tier === "hlsr" || t.tier === "aggie" ? `${t.label} Champion` : t.tier === "world" ? "World Champion" : t.tier === "state" ? "State Champion" : "National Champion";
        const own = t.tier === "hlsr" || t.tier === "aggie"; // the event is already in "… Champion"
        text = t.n > 1 ? (own ? `${t.n}× ${champ}` : `${t.n}× ${champ} · ${t.label}`) : (own ? `${champ} · ${yr}` : `${champ} · ${t.label}${yr ? " " + yr : ""}`);
      } else {
        text = t.n > 1 ? `${t.n}× ${ORD[t.pl]} · ${evName(t)}` : `${ORD[t.pl]} · ${evName(t)}${yr ? " " + yr : ""}`;
      }
      return { k: t.tier, t: text.trim(), id: t.id, p: t.pl };
    });
    // State results only for archers without a world or national title.
    out.set(k, lines.some((l) => (l.k === "world" || l.k === "national") && l.p === 1) ? lines.filter((l) => l.k !== "state") : lines);
  }
  return out;
}
export const titleKey = (first, last) => nk(`${first ?? ""}${last ?? ""}`);

// The family's changes, once a coach approves them (roster tiHide: [id], tiEdit: {id: text}): hide a title or reword it.
export function applyTitleTweaks(lines, hide, edit) {
  const h = new Set(Array.isArray(hide) ? hide : []), e = edit && typeof edit === "object" ? edit : {};
  return (lines || []).filter((l) => !h.has(l.id)).map((l) => (e[l.id] ? { ...l, t: String(e[l.id]).slice(0, 44), edited: true } : l));
}

/* Best scores for the open spots on the player card (after records, titles and the family's own lines).
   One line per organization, strongest first (a perfect score, then the closest to perfect). Only rounds we
   know exactly count: a single-round result, or round scores listed by the results. */
const ORG_NAME = { nfaa: "NFAA", tfaa: "TFAA", sywab: "SYWAB", usa: "USA Archery", tsaa: "TSAA", vegas: "Vegas", s3da: "S3DA", ringer: "Texas Ringer", lancaster: "Lancaster", hlsr: "HLSR", hlsr3d: "HLSR 3D", asa: "ASA", "4h": "4-H" };
function orgOfPub(p) {
  const n = String(p.name || "");
  if (/\bhlsr\b|houston livestock|rodeo/i.test(n)) return /3-?d/i.test(n) ? "hlsr3d" : "hlsr";
  if (/\b4-?h\b/i.test(n) || p.org === "4h") return "4h";
  if (p.source === "asa" || /\basa\b/i.test(n)) return "asa";
  if (p.org === "s3da" || p.source === "s3da" || /\bs3da\b|scholastic 3-?d/i.test(n)) return "s3da";
  if (/vegas/i.test(n)) return "vegas";
  if (/lancaster/i.test(n)) return "lancaster";
  if (/ringer/i.test(n)) return "ringer";
  if (p.org === "sywab" || /\bsywab\b|across the bayou/i.test(n)) return "sywab";
  if (p.org && ORG_NAME[p.org]) return p.org;
  if (p.source === "tfaa" || /\btfaa\b|texas field/i.test(n)) return "tfaa";
  if (/\bnfaa\b|sectional|shooter'?s? school/i.test(n)) return "nfaa";
  if (p.org === "tsaa" || /\btsaa\b|texas state archery|texas state (indoor|outdoor) championship/i.test(n)) return "tsaa";
  if (p.source === "be" || /usa archery|joad|usat|nationals|aggie|jod/i.test(n)) return "usa";
  return "";
}
export function bowTag(cat) {
  const s = String(cat || "").toLowerCase();
  if (/bare|\bbbr\b|\bbb\b/.test(s)) return "Barebow";
  if (/fixed|pins|hunter|\bbhfs\b|\bmbh\b|\bbh\b|\bmbfs\b/.test(s)) return "Bowhunter";
  if (/recurve|olympic/.test(s)) return "Recurve";
  if (/compound|freestyle|\bfs\b|\bopen\b/.test(s)) return "Compound";
  return "";
}
const ROUND_MAX = { lancaster: 330, ringer: 420, asa: 240, hlsr3d: 240 };
const ARROWS = { ringer: 60, nfaa: 60, sywab: 60 };
// name key -> [{ org, bow, score, xs, pct, out, prog }] (the best per organization, bow and indoor/outdoor)
export function bestIndex(pubs) {
  const out = new Map();
  for (const p of pubs || []) {
    if (!p || !Array.isArray(p.sections) || p.status === "live") continue;
    const org = orgOfPub(p);
    if (!org) continue;
    for (const s of p.sections) {
      if (s.bracket) continue;
      for (const r of s.rows || []) {
        if (!r || !r.total) continue;
        const outdoorName = /outdoor|target|usat|720|field/i.test(`${p.name} ${s.name}`) && !/indoor/i.test(`${p.name} ${s.name}`);
        let max = ROUND_MAX[org] || 300, score = null, xs = null, prog = "indoor";
        if (Array.isArray(r.rs) && r.rs.length) {
          const top = r.rs.reduce((m, x) => ((+x[0] || 0) > (+m[0] || 0) ? x : m), r.rs[0]);
          score = +top[0] || 0; xs = r.rs.length === 1 ? (+r.inner || null) : (+top[1] || null);
          if (org === "usa" && (score > 300 || outdoorName)) { max = 360; prog = "outdoor"; }
        } else {
          const per = ARROWS[org] || 30;
          const rounds = org === "asa" || org === "hlsr3d" ? 1 : r.arrows > 1 ? Math.max(1, Math.round(r.arrows / (outdoorName ? 36 : per))) : null;
          if (org === "usa" && outdoorName) { max = 360; prog = "outdoor"; }
          if (rounds !== 1 && !(rounds == null && r.total <= max)) continue; // a total for several rounds: no exact round
          score = +r.total; xs = +r.inner || null;
        }
        if (!score || score > max) continue;
        const bow = bowTag(r.cat) || bowTag(s.name), k = nk(r.name);
        const list = out.get(k) || [];
        const id = `${org}|${bow}|${prog}`, pct = score / max;
        const cur = list.find((x) => x.id === id);
        const c = { id, org, bow, prog, score, xs, pct, out: max };
        if (!cur) list.push(c);
        else if (pct > cur.pct || (pct === cur.pct && (xs || 0) > (cur.xs || 0))) Object.assign(cur, c);
        out.set(k, list);
      }
    }
  }
  return out;
}
// The best-score lines for one archer: one per organization, strongest first. bow: the bow on the card
// (an archer who shoots two bows only gets lines for that bow; scores with no bow listed count for any bow).
export function bestLines(cands, bow, n = 3) {
  let list = (cands || []).filter((c) => !bow || !c.bow || c.bow === bow);
  list = list.slice().sort((x, y) => y.pct - x.pct || (y.xs || 0) - (x.xs || 0));
  const seen = new Set(), lines = [];
  for (const c of list) {
    if (seen.has(c.org)) continue;
    seen.add(c.org);
    const xl = c.xs ? ` · ${c.xs}${c.org === "asa" || c.org === "hlsr3d" ? " 12s" : "X"}` : "";
    const what = c.org === "ringer" ? "Best Texas Ringer" : c.org === "usa" ? `Best USA Archery ${c.prog === "outdoor" ? "outdoor" : "indoor"}` : `Best ${ORG_NAME[c.org]} score`;
    lines.push({ k: "best", t: `${c.score}${xl} · ${what}`, id: `best|${c.org}`, p: 0 });
    if (lines.length >= n) break;
  }
  return lines;
}
