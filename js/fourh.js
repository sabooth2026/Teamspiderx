// Texas 4-H results: the State Office posts each match as a PDF (texas4-h.tamu.edu). This reads the PDF in the
// coach's browser (pdf.js), finds the rows and works out places within each class (bow class · division · first year),
// since the 4-H PDF lists scores but not places.
import { EOS_RELAY } from "./results-core.js?v=10";

const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.0.379/pdf.min.mjs";
const PDFJS_WORKER = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.0.379/pdf.worker.min.mjs";
let lib = null;
async function pdfjs() {
  if (!lib) {
    lib = await import(PDFJS);
    lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  }
  return lib;
}

// The PDF from a link (through the team relay, which only reads PDFs on tamu.edu) or from an uploaded file.
export async function fourhPdfFromLink(link) {
  const r = await fetch(`${EOS_RELAY}?path=/4h/pdf&url=${encodeURIComponent(link.trim())}`);
  if (!r.ok) {
    let msg = `The relay answered ${r.status}`;
    try { msg = (await r.json()).error || msg; } catch { /* not JSON */ }
    throw new Error(msg);
  }
  return new Uint8Array(await r.arrayBuffer());
}

// Every line of text on every page: cells sorted left to right, each with its x position.
async function pdfLines(bytes) {
  const { getDocument } = await pdfjs();
  const pdf = await getDocument({ data: bytes }).promise;
  const lines = [];
  // When the PDF was made (a good first guess at the match date: the 4-H PDF doesn't print one).
  try {
    const m = /D:(\d{4})(\d{2})(\d{2})/.exec(((await pdf.getMetadata()).info || {}).CreationDate || "");
    if (m) lines.made = `${m[1]}-${m[2]}-${m[3]}`;
  } catch { /* no metadata */ }
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const rows = [];
    for (const it of tc.items) {
      const s = String(it.str || "").replace(/\s+/g, " ").trim();
      if (!s) continue;
      const x = it.transform[4], y = it.transform[5];
      let row = rows.find((r) => Math.abs(r.y - y) < 2.5);
      if (!row) { row = { y, cells: [] }; rows.push(row); }
      row.cells.push({ x, s, w: it.width || 0 });
    }
    rows.sort((a, b) => b.y - a.y);
    for (const r of rows) {
      r.cells.sort((a, b) => a.x - b.x);
      // Join pieces of one word or phrase that the PDF split (gap smaller than a space).
      const merged = [];
      for (const c of r.cells) {
        const last = merged[merged.length - 1];
        if (last && c.x - (last.x + last.w) < 1.5) { last.s += c.s; last.w = c.x + c.w - last.x; }
        else merged.push({ ...c });
      }
      lines.push({ page: p, cells: merged });
    }
  }
  return lines;
}

const BOW_RE = /\b(compound\s*aided|compound\s*unaided|barebow|bare\s*bow|recurve|nasp)\b/i;
const DIV_RE = /\b(junior|intermediate|senior)\b/i;
const niceBow = (s) => {
  const v = String(s || "").toLowerCase().replace(/\s+/g, " ");
  return v.startsWith("compound a") ? "Compound Aided" : v.startsWith("compound u") ? "Compound Unaided" : /bare/.test(v) ? "Barebow" : /recurve/.test(v) ? "Recurve" : /nasp/.test(v) ? "NASP" : "";
};
const cap = (s) => String(s || "").toLowerCase().replace(/(^|[\s'-])([a-z])/g, (m, a, b) => a + b.toUpperCase());

// Rows of the 4-H Indoor Match PDF: First Name, Last Name, County, Program, Youth Division, First Year, Bow class, Score.
// Column positions come from the header line; division, bow class, first year and score are read by their values,
// so the order of those columns doesn't matter.
export async function parseFourhPdf(bytes) {
  const lines = await pdfLines(bytes);
  let cols = null, heading = "";
  const out = [];
  for (const ln of lines) {
    const texts = ln.cells.map((c) => c.s);
    const all = texts.join(" ");
    if (/first\s*name/i.test(all) && /last\s*name/i.test(all)) {
      // Header: where First, Last and County start (other columns are read by value).
      const at = (re) => { const c = ln.cells.find((x) => re.test(x.s)); return c ? c.x : null; };
      cols = { first: at(/first\s*name/i), last: at(/last\s*name/i), county: at(/county/i), next: null };
      const after = ln.cells.filter((c) => cols.county != null && c.x > cols.county + 2).map((c) => c.x);
      cols.next = after.length ? Math.min(...after) : null;
      continue;
    }
    const scoreCell = [...ln.cells].reverse().find((c) => /^\d{1,3}$/.test(c.s));
    const bowM = BOW_RE.exec(all);
    if (!scoreCell || +scoreCell.s > 600) {
      // A heading on its own ("Recurve", "Compound Aided") sets the bow class for rows without one.
      if (bowM && ln.cells.length <= 3 && !/\d/.test(all)) heading = niceBow(bowM[1]);
      continue;
    }
    const divM = DIV_RE.exec(all);
    if (!divM) continue;
    let first = "", last = "", county = "";
    if (cols && cols.first != null && cols.last != null) {
      const inCol = (c, from, to) => c.x >= from - 3 && (to == null || c.x < to - 3);
      first = ln.cells.filter((c) => inCol(c, cols.first, cols.last)).map((c) => c.s).join(" ");
      last = ln.cells.filter((c) => inCol(c, cols.last, cols.county)).map((c) => c.s).join(" ");
      if (cols.county != null) county = ln.cells.filter((c) => inCol(c, cols.county, cols.next)).map((c) => c.s).join(" ");
    }
    if (!first || !last) { first = texts[0] || ""; last = texts[1] || ""; county = county || texts[2] || ""; }
    if (!first || !last || /^\d/.test(first)) continue;
    const fy = ln.cells.some((c) => /^yes$/i.test(c.s)) ? true : false;
    const bow = bowM ? niceBow(bowM[1]) : heading;
    out.push({ first: cap(first), last: cap(last), county: cap(county), division: cap(divM[1]), firstYear: fy, bow, score: +scoreCell.s });
  }
  out.made = lines.made || "";
  return out;
}

// Category text and places within each class. A Junior first-year score of 300 or less was shot at 9m (30 arrows);
// everything else is 18m, two 300 rounds.
export function fourhCat(r) {
  return `${r.bow || "Archery"} · ${r.division}${r.firstYear ? " · First year" : ""}${r.short ? " · 9m" : ""}`;
}
export function fourhRank(rows) {
  for (const r of rows) r.short = r.division === "Junior" && r.firstYear && r.score <= 300;
  const groups = new Map();
  for (const r of rows) {
    const k = fourhCat(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  for (const list of groups.values()) {
    list.sort((a, b) => b.score - a.score);
    list.forEach((r, i) => { r.of = list.length; r.place = i && list[i - 1].score === r.score ? list[i - 1].place : i + 1; });
  }
  return rows;
}
