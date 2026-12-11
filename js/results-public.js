// Team SPIDERx: public results, on the homepage (#latest-root) and the Results page (#results-page-root).
// Reads the public copies coaches publish from the Coaches page, and refreshes live tournaments every 15 seconds.
import { computeResults, publicRows } from "./results-core.js?v=6";

const LIST_URL = "https://firestore.googleapis.com/v1/projects/teamspiderx-e6648/databases/(default)/documents/results?pageSize=300";
const LIVE_EVERY = 15000;
const TABLE_LIMIT = 10;

const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const SOURCE = { be: "Between Ends", eos: "Eyes on Score", eosa: "Eyes on Score", tfaa: "Texas Field Archery" };

function ordinal(n) {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
function parseDate(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || "");
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}
function monthYear(d) {
  const x = parseDate(d);
  return x ? x.toLocaleDateString("en-US", { month: "long", year: "numeric" }) : "";
}
function statusOf(p) {
  if (p.status === "live" || p.status === "final") return p.status;
  const start = parseDate(p.startDate);
  if (!start) return "final";
  const end = parseDate(p.endDate) || new Date(start.getTime() + 3 * 864e5);
  const now = new Date(); now.setHours(0, 0, 0, 0);
  if (now < start) return "upcoming";
  return now <= end ? "live" : "final";
}
// The section the public sees first: the last one with SPIDERx archers (usually the final class and division placings).
function mainSection(p) {
  return p.sections[p.sections.length - 1];
}
function archerCount(p) {
  return new Set(p.sections.flatMap((s) => s.rows.map((r) => r.name))).size;
}
function sortedRows(rows) {
  return [...rows].sort((a, b) => (a.rank || 1e9) - (b.rank || 1e9) || (a.rank / a.of) - (b.rank / b.of) || b.total - a.total);
}
function bestFinish(p) {
  const br = p.sections.find((s) => s.bracket && s.rows.length);
  const placed = (br ? br.rows : p.sections.flatMap((s) => s.rows)).filter((r) => r.rank);
  if (br) {
    const best = Math.min(...placed.map((r) => r.rank));
    return MEDALS[best] || ordinal(best);
  }
  if (!placed.length) return "";
  return ordinal(Math.min(...placed.map((r) => r.rank)));
}

async function loadAll() {
  const r = await fetch(LIST_URL);
  if (!r.ok) throw new Error("results " + r.status);
  const j = await r.json();
  return (j.documents || [])
    .map((d) => { try { return JSON.parse(d.fields.data.stringValue); } catch { return null; } })
    .filter((p) => p && p.sections && p.sections.some((s) => s.rows.length))
    .map((p) => ({ ...p, state: statusOf(p) }))
    .sort((a, b) => (b.state === "live") - (a.state === "live") || (b.startDate || "").localeCompare(a.startDate || ""));
}

/* ---------- final (eliminations) + qualifying ---------- */
// When a tournament has elimination brackets, the bracket finish is the ranking that counts.
// Each archer's qualifying rank and score are shown beside it.
const MEDALS = { 1: "Gold", 2: "Silver", 3: "Bronze" };
function combined(p) {
  const br = p.sections.find((s) => s.bracket && s.rows.length);
  if (!br) return null;
  const qual = p.sections.find((s) => !s.bracket && s.rows.length);
  const qrows = qual ? qual.rows : [];
  const qmap = new Map(qrows.map((r) => [r.name.toLowerCase(), r]));
  const rows = br.rows.map((r) => {
    const q = qmap.get(r.name.toLowerCase());
    return { name: r.name, cat: r.cat, final: r.rank, finish: r.finish,
      qrank: q ? q.rank : null, qof: q ? q.of : null, qscore: q && q.arrows ? q.total : (r.total || null) };
  });
  const inBracket = new Set(rows.map((r) => r.name.toLowerCase()));
  for (const q of qrows) {
    if (!inBracket.has(q.name.toLowerCase())) rows.push({ name: q.name, cat: q.cat, final: null, finish: "Did not advance", qrank: q.rank, qof: q.of, qscore: q.arrows ? q.total : null });
  }
  rows.sort((a, b) => (a.final || 1e9) - (b.final || 1e9) || (a.qrank || 1e9) - (b.qrank || 1e9));
  return { rows, qualName: qual ? qual.name : "" };
}
const medalOf = (r) => (r.final <= 3 && MEDALS[r.final] && !/^(In |Advancing)/.test(r.finish) ? r.final : 0);
function finalCell(r) {
  const m = medalOf(r);
  return m
    ? `<span class="final-medal medal-${m}"><span class="medal-dot" aria-hidden="true"></span>${MEDALS[m]}</span>`
    : `<span class="finish">${esc(r.finish)}</span>`;
}
function finalCards(c) {
  return c.rows.filter((r) => r.final).slice(0, 3).map((r) => {
    const m = medalOf(r);
    const label = m ? MEDALS[m] : r.final === 4 ? "4th place" : (r.finish.split(" · ")[1] || r.finish);
    return `
    <article class="top-card top-final${m ? " top-medal-" + m : ""}">
      <div class="top-place"><span class="top-num">${r.final}<span>${ordinal(r.final).slice(-2)}</span></span><span class="top-label">${esc(label)}</span></div>
      <div class="top-who"><div class="top-name">${esc(r.name)}</div><div class="top-cat">${esc(r.cat)}</div></div>
      <div class="top-qual">${r.qrank ? `<span class="top-qual-k">Qualified</span><span class="top-qual-v">${ordinal(r.qrank)} <span>of ${r.qof}</span></span>${r.qscore ? `<span class="top-qual-s">${r.qscore}</span>` : ""}` : ""}</div>
    </article>`;
  }).join("");
}
function finalTable(c, limit) {
  const shown = limit ? c.rows.slice(0, limit) : c.rows;
  const body = shown.map((r) => `
        <tr><th scope="row">${esc(r.name)}</th><td>${esc(r.cat)}</td><td>${finalCell(r)}</td>
        <td class="num">${r.qrank ? `${r.qrank} / ${r.qof}` : "—"}</td><td class="num strong">${r.qscore || "—"}</td></tr>`).join("");
  return `
    <div class="rtable-wrap"><table class="rtable rtable-final">
      <thead><tr><th scope="col">Archer</th><th scope="col">Division</th><th scope="col">Final</th><th scope="col" class="num">Qualified</th><th scope="col" class="num">Qual score</th></tr></thead>
      <tbody>${body}</tbody>
    </table></div>
    ${limit && c.rows.length > limit ? `<button class="btn btn-outline show-all" type="button" data-show-all>Show all ${c.rows.length} archers</button>` : ""}`;
}
function finalNote(c, p) {
  return `<strong>Final</strong> is where each archer finished in the elimination brackets. <strong>Qualified</strong> is their rank and score in ${c.qualName ? esc(c.qualName) : "the ranking round"}. Source: ${SOURCE[p.source] || ""}.`;
}

/* ---------- building blocks ---------- */
function pill(p) {
  return p.state === "live"
    ? `<span class="pill pill-live"><span class="live-dot" aria-hidden="true"></span>Live now</span>`
    : `<span class="pill">Final</span>`;
}
function metaLine(p) {
  const n = archerCount(p);
  return [monthYear(p.startDate), p.location, `${n} SPIDERx archer${n === 1 ? "" : "s"}`].filter(Boolean).map(esc).join(" · ");
}
function topCards(p) {
  const rows = sortedRows(mainSection(p).rows).filter((r) => r.rank).slice(0, 3);
  return rows.map((r) => `
    <article class="top-card">
      <div class="top-place"><span class="top-num">${r.rank}<span>${ordinal(r.rank).slice(-2)}</span></span><span class="top-of">${r.finish ? esc(r.finish.split(" · ")[0].replace(/^T-.*/, "Tied")) : `of ${r.of}`}</span></div>
      <div class="top-who"><div class="top-name">${esc(r.name)}</div><div class="top-cat">${esc(r.cat)}</div></div>
      <div class="top-score"><div>${r.total}</div><span>Score</span></div>
    </article>`).join("");
}
function table(rows, limit, bracket) {
  const all = sortedRows(rows);
  const shown = limit ? all.slice(0, limit) : all;
  const body = shown.map((r) => `
        <tr><th scope="row">${esc(r.name)}</th><td>${esc(r.cat)}</td>
        <td class="num">${r.finish ? `<span class="finish${r.rank <= 3 && !/^In /.test(r.finish) ? " medal-" + r.rank : ""}">${esc(r.finish)}</span>` : r.rank ? `${r.rank} / ${r.of}` : "—"}</td><td class="num strong">${r.arrows ? r.total : "—"}</td></tr>`).join("");
  return `
    <div class="rtable-wrap"><table class="rtable">
      <thead><tr><th scope="col">Archer</th><th scope="col">Division</th><th scope="col" class="num">${bracket ? "Finish" : "Place"}</th><th scope="col" class="num">${bracket ? "Qual. score" : "Score"}</th></tr></thead>
      <tbody>${body}</tbody>
    </table></div>
    ${limit && all.length > limit ? `<button class="btn btn-outline show-all" type="button" data-show-all>Show all ${all.length} archers</button>` : ""}`;
}
function recentCard(p) {
  const best = bestFinish(p), n = archerCount(p);
  return `
    <a class="recent-card" href="results.html?t=${encodeURIComponent(p.id)}">
      <span class="recent-when">${esc([monthYear(p.startDate), p.location].filter(Boolean).join(" · "))}</span>
      <span class="recent-name">${esc(p.name)}</span>
      <span class="recent-foot"><span>${n} SPIDERx archer${n === 1 ? "" : "s"}</span>${best ? `<span class="recent-best">Best: ${best}</span>` : ""}</span>
    </a>`;
}

/* ---------- live refresh ---------- */
function startLive(p, redraw) {
  if (p.state !== "live" || !p.keys || !p.keys.length) return;
  const keys = new Set(p.keys);
  setInterval(async () => {
    if (document.hidden) return;
    try {
      const { sections } = await computeResults(p.source, p.extId, (f, l, key) => keys.has(key));
      const withRows = sections.filter((s) => s.rows.length);
      if (!withRows.length) return;
      p.sections = withRows.map((s) => ({ name: s.name, innerLabel: s.innerLabel, bracket: !!s.bracket, rows: publicRows(s.rows) }));
      redraw();
    } catch { /* keep showing the last scores we had */ }
  }, LIVE_EVERY);
}

/* ---------- homepage ---------- */
async function homepage(root) {
  const all = (await loadAll()).filter((p) => p.onHome !== false);
  if (!all.length) return;
  const [p, ...rest] = all;
  let expanded = false;
  const draw = () => {
    const sec = mainSection(p);
    const c = combined(p);
    root.innerHTML = `
      <div class="latest-head">
        <div class="latest-title">
          <div class="latest-tags"><p class="eyebrow">Latest results</p>${pill(p)}</div>
          <h2 class="h2" id="latest-title">${esc(p.name)}</h2>
          <p class="latest-meta">${metaLine(p)}</p>
        </div>
        <div class="latest-links">
          <a class="more" href="results.html?t=${encodeURIComponent(p.id)}">All results →</a>
          ${p.state === "live" ? `<span class="muted-s">Scores update every 15 seconds</span>` : ""}
        </div>
      </div>
      ${c ? `
      <div class="latest-body">
        <div class="latest-top"><p class="latest-label">Top finishes</p>${finalCards(c)}</div>
        <div class="latest-table">
          <div class="latest-table-head"><p class="latest-label">Every SPIDERx archer</p><span class="muted-s">Sorted by final finish</span></div>
          ${finalTable(c, expanded ? 0 : TABLE_LIMIT)}
          <p class="muted-s">${finalNote(c, p)}</p>
        </div>
      </div>` : `
      <div class="latest-body">
        <div class="latest-top"><p class="latest-label">Top finishes</p>${topCards(p)}</div>
        <div class="latest-table"><p class="latest-label">Every SPIDERx archer</p>
          ${table(sec.rows, expanded ? 0 : TABLE_LIMIT, sec.bracket)}
          <p class="muted-s">${esc(sec.name)}. Source: ${SOURCE[p.source] || ""}.</p>
        </div>
      </div>`}
      ${rest.length ? `
      <div class="recent">
        <div class="recent-head"><p class="latest-label">Recent tournaments</p><a class="more" href="results.html">Every tournament →</a></div>
        <div class="recent-grid">${rest.slice(0, 3).map(recentCard).join("")}</div>
      </div>` : ""}`;
  };
  root.addEventListener("click", (e) => { if (e.target.closest("[data-show-all]")) { expanded = true; draw(); } });
  draw();
  root.closest("section").hidden = false;
  startLive(p, draw);
}

/* ---------- results page ---------- */
async function resultsPage(root) {
  const all = await loadAll();
  const id = new URLSearchParams(location.search).get("t");
  const p = id && all.find((x) => x.id === id);
  if (!p) {
    root.innerHTML = all.length ? `
      <p class="eyebrow">Results</p><h1 class="h2">Every tournament</h1>
      <div class="recent-grid recent-grid-page">${all.map(recentCard).join("")}</div>`
      : `<p class="eyebrow">Results</p><h1 class="h2">Results</h1><p class="muted">No tournament results posted yet.</p>`;
    return;
  }
  const draw = () => {
    root.innerHTML = `
      <a class="more back" href="results.html">← Every tournament</a>
      <div class="latest-tags"><p class="eyebrow">${SOURCE[p.source] || "Results"}</p>${pill(p)}</div>
      <h1 class="h2">${esc(p.name)}</h1>
      <p class="latest-meta">${metaLine(p)}${p.state === "live" ? " · Scores update every 15 seconds" : ""}</p>
      ${(() => {
        const c = combined(p);
        if (!c) return p.sections.map((s) => `<h2 class="results-section-name">${esc(s.name)}</h2>${table(s.rows, 0, s.bracket)}`).join("");
        return `<h2 class="results-section-name">Final results</h2>${finalTable(c, 0)}<p class="muted-s">${finalNote(c, p)}</p>` +
          p.sections.filter((s) => !s.bracket).map((s) => `<h2 class="results-section-name">${esc(s.name)}</h2>${table(s.rows, 0)}`).join("");
      })()}`;
  };
  document.title = `${p.name} | Team SPIDERx results`;
  draw();
  startLive(p, draw);
}

const home = $("#latest-root"), page = $("#results-page-root");
if (home) homepage(home).catch(() => {});
if (page) resultsPage(page).catch(() => { page.innerHTML = `<p class="muted">Results couldn't load right now. Please try again shortly.</p>`; });
