/* Titles for the player card: 1st places at World, National and HLSR tournaments, from the public results.
   - World: "World" or "Pan Am" in the tournament name. National: "National" or "Nationals" as a whole word
     (not "International"). HLSR: Houston Livestock Show and Rodeo (Target and 3D).
   - The place is the final place when there are elimination brackets, otherwise the qualifying place.
   - A 1st of 1 (the only archer in the division) doesn't count.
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
      if (b.pl !== 1 || b.of === 1) continue;
      const label = labelOf(p, tier), id = tier + "|" + label;
      const m = won.get(k) || new Map();
      const t = m.get(id) || { tier, label, n: 0, years: [], last: "" };
      t.n++; t.years.push(yearOf(p));
      if (String(p.startDate || "") > t.last) t.last = String(p.startDate || "");
      m.set(id, t); won.set(k, m);
    }
  }
  const out = new Map();
  for (const [k, m] of won) {
    const lines = [...m.values()].sort((x, y) => TIER_ORDER[x.tier] - TIER_ORDER[y.tier] || y.last.localeCompare(x.last)).map((t) => {
      const champ = t.tier === "hlsr" || t.tier === "aggie" ? `${t.label} Champion` : t.tier === "world" ? "World Champion" : t.tier === "state" ? "State Champion" : "National Champion";
      const yr = t.years.filter(Boolean).sort().reverse()[0] || "";
      const own = t.tier === "hlsr" || t.tier === "aggie"; // the event is already in "… Champion"
      const text = t.n > 1 ? (own ? `${t.n}× ${champ}` : `${t.n}× ${champ} · ${t.label}`)
        : (own ? `${champ} · ${yr}` : `${champ} · ${t.label}${yr ? " " + yr : ""}`);
      return { k: t.tier, t: text.trim(), id: `${t.tier}|${t.label}` };
    });
    // State titles only for archers without a world or national title.
    out.set(k, lines.some((l) => l.k === "world" || l.k === "national") ? lines.filter((l) => l.k !== "state") : lines);
  }
  return out;
}
export const titleKey = (first, last) => nk(`${first ?? ""}${last ?? ""}`);

// The family's changes, once a coach approves them (roster tiHide: [id], tiEdit: {id: text}): hide a title or reword it.
export function applyTitleTweaks(lines, hide, edit) {
  const h = new Set(Array.isArray(hide) ? hide : []), e = edit && typeof edit === "object" ? edit : {};
  return (lines || []).filter((l) => !h.has(l.id)).map((l) => (e[l.id] ? { ...l, t: String(e[l.id]).slice(0, 44), edited: true } : l));
}
