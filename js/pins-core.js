// Team SPIDERx pin program: shared chart data and score checks (Awards page + Coaches page).
// Coaches can edit the chart; it's stored as JSON in site/pinchart and this file holds the starting values.

export const PINS = [
  { name: "Purple", color: "#6B2D8F" }, { name: "Yellow", color: "#F5D90A" }, { name: "Pink", color: "#E5279B" },
  { name: "Orange", color: "#FF5A12" }, { name: "Red", color: "#D3122F" }, { name: "White", color: "#F2F2F2" },
  { name: "Blue", color: "#0D1F8C" }, { name: "Black", color: "#111111", elite: true }, { name: "Bronze", color: "#C98A6B", elite: true },
  { name: "Silver", color: "#BFBFBF", elite: true }, { name: "Gold", color: "#D4B062", elite: true }
];
export const BLACK = 7, SILVER = 9, GOLD = 10;

// Jersey an archer can order, from their highest pin (indoor or outdoor, whichever is higher).
export function jerseyFor(level) {
  if (level >= GOLD) return "Platinum";
  if (level >= SILVER) return "Gold";
  if (level >= BLACK) return "Black";
  return "Maroon · Navy · Pink";
}
// Team page badge that goes with that level (Black and Bronze pins = SPIDERx Elite).
export function badgeFor(level) {
  if (level >= GOLD) return "Platinum";
  if (level >= SILVER) return "Gold";
  if (level >= BLACK) return "Elite";
  return "";
}

// Indoor cells: a number, or "300 48X" (score plus X count needed).
// Outdoor cells: a list of [distance, score] — shoot any one listed distance.
export const DEFAULT_CHART = {
  indoorCompound: {
    title: "Indoor · Compound & Bowhunter",
    cols: [
      { id: "cfita", bow: "Compound", round: "FITA 40cm", label: "Compound · FITA (inner X)" },
      { id: "cnfaa", bow: "Compound", round: "NFAA", label: "Compound · NFAA" },
      { id: "hfita", bow: "Bowhunter", round: "FITA 40cm", label: "Bowhunter · FITA (outer X)" },
      { id: "hnfaa", bow: "Bowhunter", round: "NFAA", label: "Bowhunter · NFAA" }
    ],
    rows: [[50, 50, 50, 50], [100, 100, 100, 100], [150, 150, 150, 150], [180, 200, 180, 200], [200, 250, 200, 250],
      [225, 275, 225, 270], [260, 290, 260, 285], [275, 300, 280, 300], [285, "300 48X", 290, "300 45X"],
      [290, "300 55X", 295, "300 50X"], [295, "300 58X", 300, "300 55X"]]
  },
  indoorRecurve: {
    title: "Indoor · Recurve & Barebow",
    cols: [
      { id: "rfita", bow: "Recurve", round: "FITA 40cm", label: "Recurve · FITA 40cm" },
      { id: "rnfaa", bow: "Recurve", round: "NFAA", label: "Recurve · NFAA" },
      { id: "bfita", bow: "Barebow", round: "FITA 40cm", label: "Barebow · FITA 40cm" },
      { id: "bnfaa", bow: "Barebow", round: "NFAA", label: "Barebow · NFAA" }
    ],
    rows: [[50, 50, 40, 40], [100, 100, 50, 50], [120, 120, 75, 75], [140, 140, 100, 100], [150, 150, 140, 140],
      [190, 200, 160, 160], [240, 250, 175, 175], [260, 270, 220, 220], [280, 285, 240, 240], [285, 290, 250, 250],
      [290, 295, 260, 260]]
  },
  outdoor: {
    title: "Outdoor",
    cols: [
      { id: "obb", bow: "Barebow", label: "Barebow · 122cm target" },
      { id: "orc", bow: "Recurve", label: "Recurve · 122cm target" },
      { id: "ocp", bow: "Compound", label: "Compound & Bowhunter · 80cm target" }
    ],
    rows: [
      [[["15m", 130]], [["15m", 155]], [["15m", 180]]],
      [[["20m", 155]], [["20m", 180]], [["20m", 205]]],
      [[["25m", 180]], [["25m", 205]], [["25m", 230]]],
      [[["30m", 205]], [["30m", 230]], [["30m", 245]]],
      [[["30m", 225], ["40m", 215]], [["30m", 245], ["40m", 240]], [["30m", 265], ["40m", 250]]],
      [[["30m", 245], ["50m", 225]], [["30m", 275], ["40m", 250], ["60m", 240], ["70m", 240]], [["30m", 285], ["40m", 270], ["50m", 235]]],
      [[["30m", 260], ["50m", 240]], [["30m", 300], ["40m", 275], ["60m", 275], ["70m", 260]], [["30m", 305], ["40m", 295], ["50m", 265]]],
      [[["30m", 275], ["50m", 250]], [["30m", 315], ["40m", 300], ["60m", 290], ["70m", 280]], [["30m", 320], ["40m", 310], ["50m", 300]]],
      [[["30m", 290], ["50m", 270]], [["30m", 335], ["40m", 315], ["60m", 310], ["70m", 300]], [["30m", 345], ["40m", 335], ["50m", 330]]],
      [[["30m", 300], ["50m", 280]], [["30m", 340], ["40m", 325], ["60m", 325], ["70m", 310]], [["30m", 350], ["40m", 345], ["50m", 340]]],
      [[["30m", 310], ["50m", 290]], [["30m", 345], ["40m", 335], ["60m", 335], ["70m", 320]], [["30m", 355], ["40m", 350], ["50m", 345]]]
    ]
  }
};
export const CHART_KEYS = ["indoorCompound", "indoorRecurve", "outdoor"];

// "300 48X" → {s:300, x:48}; 285 → {s:285, x:0}
export function parseReq(v) {
  const m = /^\s*(\d+)\s*(?:[·\-–,/]?\s*(\d+)\s*x)?\s*$/i.exec(String(v ?? ""));
  return m ? { s: +m[1], x: m[2] ? +m[2] : 0 } : null;
}
export const fmtReq = (v) => { const r = parseReq(v); return !r ? String(v ?? "") : r.x ? `${r.s} · ${r.x}X` : String(r.s); };
const meets = (score, x, req) => !!req && (score > req.s || (score === req.s && (x || 0) >= req.x));

// Which chart and column a bow/round uses.
export function columnFor(chart, program, bow, round) {
  if (program === "outdoor") {
    const b = bow === "Bowhunter" ? "Compound" : bow;
    const i = chart.outdoor.cols.findIndex((c) => c.bow === b);
    return i < 0 ? null : { key: "outdoor", col: i };
  }
  // A 60cm face (Recurve and Barebow U15 and younger at USA Archery, Vegas youth and young adult recurve) reads the
  // FITA 40cm column, but only Purple through Red (Recurve) or through Blue (Barebow) can be earned on it.
  const face60 = isSixtyRound(round);
  for (const key of ["indoorCompound", "indoorRecurve"]) {
    const i = chart[key].cols.findIndex((c) => c.bow === bow && c.round === (face60 ? "FITA 40cm" : round));
    if (i >= 0) return face60 ? { key, col: i, face60: true, max60: sixtyMax(bow) } : { key, col: i };
  }
  return null;
}
export const SIXTY_ROUND = "FITA 60cm";
export const SIXTY_MAX = 4; // Red (Recurve)
export const SIXTY_MAX_BAREBOW = 6; // Blue
export const sixtyMax = (bow) => bow === "Barebow" ? SIXTY_MAX_BAREBOW : SIXTY_MAX;
export const isSixtyRound = (round) => /60\s*cm/i.test(String(round || ""));
export const sixtyBow = (bow) => bow === "Recurve" || bow === "Barebow";
// Indoor distance. Purple through Red (the first 5 pins) can be earned at 10 yards; White and up need 20 yards (or 18m).
export const INDOOR_DISTANCES = [["20 yd", "20 yards (or 18m)"], ["10 yd", "10 yards"]];
export const TEN_YARD_MAX = 4; // Red
export const isTenYards = (sel, distance) => !!sel && sel.key !== "outdoor" && /^10\s*y/i.test(String(distance || ""));
export const indoorDistLabel = (d) => (INDOOR_DISTANCES.find(([v]) => v === d) || [null, ""])[1];
// Distances listed anywhere in an outdoor column.
export function distancesFor(chart, col) {
  const s = new Set();
  chart.outdoor.rows.forEach((r) => (r[col] || []).forEach(([d]) => s.add(d)));
  return [...s].sort((a, b) => parseInt(a) - parseInt(b));
}
// Highest pin index (0–10) this score earns, or -1.
export function highestPin(chart, sel, score, x, distance) {
  if (!sel || !Number.isFinite(score)) return -1;
  let best = -1;
  chart[sel.key].rows.forEach((row, i) => {
    const cell = row[sel.col];
    if (sel.key === "outdoor") {
      const hit = (cell || []).find(([d]) => d === distance);
      if (hit && score >= +hit[1]) best = i;
    } else if (meets(score, x, parseReq(cell))) best = i;
  });
  if (sel.face60) best = Math.min(best, sel.max60);
  return isTenYards(sel, distance) ? Math.min(best, TEN_YARD_MAX) : best;
}
// What's needed for a given pin in this column, as text.
export function needText(chart, sel, i, distance) {
  if (!sel || i < 0 || i > 10) return "";
  const cell = chart[sel.key].rows[i][sel.col];
  if (sel.key === "outdoor") {
    const hit = (cell || []).find(([d]) => d === distance);
    return hit ? `${hit[1]} at ${distance}` : (cell || []).map(([d, s]) => `${s} at ${d}`).join(" or ");
  }
  if (sel.face60 && i > sel.max60) return `${fmtReq(cell)} on a 40cm face`;
  return isTenYards(sel, distance) && i > TEN_YARD_MAX ? `${fmtReq(cell)} at 20 yards` : fmtReq(cell);
}
// Merge a stored chart over the defaults (keeps the shape if a coach saved an older version).
export function mergeChart(stored) {
  const out = JSON.parse(JSON.stringify(DEFAULT_CHART));
  if (!stored) return out;
  for (const k of CHART_KEYS) if (stored[k] && Array.isArray(stored[k].rows) && stored[k].rows.length === 11) out[k].rows = stored[k].rows;
  return out;
}
