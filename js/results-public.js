// Team SPIDERx: public results, on the homepage (#latest-root) and the Results page (#results-page-root).
// Reads the public copies coaches publish from the Coaches page, and refreshes live tournaments every 15 seconds.
import { renderTeamStats } from "./teamstats.js?v=6";
import { computeResults, publicRows, tfaaBestOnly } from "./results-core.js?v=11";

const LIST_URL = "https://firestore.googleapis.com/v1/projects/teamspiderx-e6648/databases/(default)/documents/results?pageSize=300";
const LIVE_EVERY = 15000;
const TABLE_LIMIT = 10;

const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const SOURCE = { be: "Between Ends", eos: "Eyes on Score", eosa: "Eyes on Score", tfaa: "Texas Field Archery", family: "Entered by family, approved by a coach", asa: "ASA", ianseo: "Ianseo", eosweb: "Eyes on Score", lfaa: "Louisiana Field Archery Association (SYWAB logbook)", s3da: "S3DA (Scholastic 3D Archery)" };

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
  return tfaaBestOnly((j.documents || [])
    .map((d) => { try { return JSON.parse(d.fields.data.stringValue); } catch { return null; } })
    .filter((p) => p && p.sections && p.sections.some((s) => s.rows.length)))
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
  const keys = new Set(p.keys), alias = p.alias || {};
  setInterval(async () => {
    if (document.hidden) return;
    try {
      const { sections } = await computeResults(p.source, p.extId, (f, l, key) => keys.has(key) || alias[key] || false);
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

/* ---------- season groups (Every tournament page) ---------- */
// Tournaments are grouped into seasons so a long league doesn't bury the big events:
//   TFAA shoots           -> "TFAA <season>"            (kind "tfaa")
//   USATS + JOAD Nationals -> "USA Archery <year> season" (kind "usa")
//   anything else          -> "Other events" cards        (kind "other")
// A coach can override the group per tournament on the Coaches page.
const USA_RX = /\bUSATS?\b|USA Archery Target Series|JOAD (Target )?Nationals|JOAD U\.?S\.? Open/i;
const GOLD = "#F5C542", BRONZE = "#E0A46B", SILVER = "#D4D4D8";
function groupOf(p) {
  if (p.groupOverride === "none") return { key: "other", name: "Other events", kind: "other" };
  if (p.groupOverride) return { key: "g:" + p.groupOverride.toLowerCase(), name: p.groupOverride, kind: /tfaa/i.test(p.groupOverride) ? "tfaa" : "usa" };
  const year = (p.startDate || "").slice(0, 4);
  if (p.source === "tfaa") { const y = +year, mo = +(p.startDate || "").slice(5, 7);
    // Older TFAA entries didn't store their season; league seasons run fall to spring, so infer it from the date.
    const n = p.season ? `TFAA ${p.season}` : (y ? `TFAA ${mo >= 7 ? y : y - 1}–${mo >= 7 ? y + 1 : y} season` : "TFAA"); return { key: "g:" + n.toLowerCase(), name: n, kind: "tfaa" }; }
  if (USA_RX.test(p.name || "") && year) { const n = `USA Archery ${year} season`; return { key: "g:" + n.toLowerCase(), name: n, kind: "usa" }; }
  return { key: "other", name: "Other events", kind: "other" };
}
const keyName = (n) => String(n || "").toLowerCase().normalize("NFD").replace(/[^a-z]/g, "");
function shortName(p) {
  const m = /USATS?\s*#\s*(\d+)/i.exec(p.name || "");
  if (m) return `USATS #${m[1]}`;
  if (/JOAD (Target )?Nationals/i.test(p.name || "")) return "Nationals";
  return p.name;
}
function cleanEventName(p) {
  return String(p.name || "").replace(/^USAT\s*#\s*(\d+)\s*\d{4}\s*/i, "USATS #$1 ").replace(/^\d{4}\s+/, "").replace(/\bEaston Foundations |Rebel Gear |WIAWIS /g, "");
}
function shortDate(a, b) {
  const A = parseDate(a), B = parseDate(b) || A;
  if (!A) return "";
  const m = (d) => d.toLocaleDateString("en-US", { month: "short" });
  if (!B || +A === +B) return `${m(A)} ${A.getDate()}`;
  return m(A) === m(B) ? `${m(A)} ${A.getDate()}–${B.getDate()}` : `${m(A)} ${A.getDate()} – ${m(B)} ${B.getDate()}`;
}
function medalDots(g, sv, b) {
  const one = (n, col, label) => n ? `<span class="mdot" style="color:${col}"><span aria-hidden="true" style="background:${col}"></span>${n} ${label}</span>` : "";
  return (g || sv || b) ? `<span class="mdots">${one(g, GOLD, "gold")}${one(sv, SILVER, "silver")}${one(b, BRONZE, "bronze")}</span>` : `<span class="muted-s">—</span>`;
}
function finishStyle(rank, finish) {
  if (rank === 1 && /gold/i.test(finish)) return ` style="color:${GOLD}"`;
  if (rank === 2 && /silver/i.test(finish)) return ` style="color:${SILVER}"`;
  if (rank === 3 && /bronze/i.test(finish)) return ` style="color:${BRONZE}"`;
  return "";
}
// Everything a season card needs, worked out from the tournaments' public results.
function seasonStats(events) {
  const hasBracket = events.some((p) => p.sections.some((s) => s.bracket && s.rows.length));
  const people = new Map();
  const ev = events.map((p) => {
    const br = p.sections.find((s) => s.bracket && s.rows.length);
    const qual = p.sections.find((s) => !s.bracket && s.rows.length);
    const names = new Set(p.sections.flatMap((s) => s.rows.map((r) => keyName(r.name))));
    const settled = (r) => !/^(In |Advancing)/.test(r.finish || "");
    const medal = (n) => br ? br.rows.filter((r) => r.rank === n && settled(r)).length : 0;
    const rowsMain = (qual || p.sections[0]).rows;
    const firsts = rowsMain.filter((r) => r.rank === 1).length;
    const perfect = rowsMain.filter((r) => r.total === 300).length;
    let best = "";
    if (br) {
      const top = Math.min(...br.rows.map((r) => r.rank || 1e9));
      const who = br.rows.filter((r) => r.rank === top);
      best = top < 1e9 ? { rank: top, label: who[0].finish.split(" · ")[0], names: who.map((r) => r.name) } : "";
    }
    for (const sec of p.sections) for (const r of sec.rows) {
      const k = keyName(r.name);
      const x = people.get(k) || { name: r.name, cat: r.cat, events: new Set(), g: 0, s: 0, b: 0, top8: 0, bestRank: 1e9, bestLabel: "", bestAt: [], bestQual: 1e9, scores: [], high: 0, highX: 0, firsts: 0 };
      x.events.add(p.id); x.cat = r.cat;
      if (sec.bracket) {
        if (settled(r) && r.rank === 1) x.g++; if (settled(r) && r.rank === 2) x.s++; if (settled(r) && r.rank === 3) x.b++;
        if (r.rank && r.rank <= 8) x.top8++;
        if (r.rank && r.rank < x.bestRank) { x.bestRank = r.rank; x.bestLabel = r.finish.split(" · ")[0]; x.bestAt = [shortName(p)]; }
        else if (r.rank && r.rank === x.bestRank && !x.bestAt.includes(shortName(p))) x.bestAt.push(shortName(p));
      } else if (sec === qual) {
        if (r.rank && r.rank < x.bestQual) x.bestQual = r.rank;
        if (r.arrows) { x.scores.push(r.total); if (r.total > x.high || (r.total === x.high && r.inner > x.highX)) { x.high = r.total; x.highX = r.inner; } }
        if (r.rank === 1) x.firsts++;
      }
      people.set(k, x);
    }
    return { p, archers: names.size, gold: medal(1), silver: medal(2), bronze: medal(3), firsts, perfect, best };
  });
  const list = [...people.values()];
  return {
    hasBracket, ev, people: list,
    archers: list.length,
    gold: ev.reduce((n, e) => n + e.gold, 0), silver: ev.reduce((n, e) => n + e.silver, 0), bronze: ev.reduce((n, e) => n + e.bronze, 0),
    top8: list.reduce((n, x) => n + x.top8, 0), firsts: ev.reduce((n, e) => n + e.firsts, 0), perfect: ev.reduce((n, e) => n + e.perfect, 0)
  };
}
function seasonCard(g, open) {
  const events = g.events.slice().sort((a, b) => (b.startDate || "").localeCompare(a.startDate || ""));
  const st = seasonStats(events);
  const first = events[events.length - 1], last = events[0];
  const range = `${shortDate(first.startDate)} – ${shortDate(last.endDate || last.startDate)}, ${(last.startDate || "").slice(0, 4)}`;
  const stat = (big, small, col) => `<div class="sstat"><span${col ? ` style="color:${col}"` : ""}>${big}</span><small>${small}</small></div>`;
  const stats = st.hasBracket
    ? stat(events.length, "events") + stat(st.archers, "SPIDERx archers") + (st.gold ? stat(st.gold, "gold", GOLD) : "") + (st.silver ? stat(st.silver, "silver", SILVER) : "") + (st.bronze ? stat(st.bronze, "bronze", BRONZE) : "") + stat(st.top8, "top-8 finishes")
    : stat(events.length, g.kind === "tfaa" ? "shoots" : "events") + stat(st.archers, "SPIDERx archers") + stat(st.firsts, "first places") + (st.perfect ? stat(st.perfect, "perfect 300s") : "");
  const evRows = st.ev.map((e) => {
    const loc = e.p.location ? `<span class="muted-s">${esc(e.p.location)}</span>` : "";
    const name = `<a href="results.html?t=${encodeURIComponent(e.p.id)}">${esc(g.kind === "tfaa" ? e.p.name : cleanEventName(e.p))}</a>`;
    if (st.hasBracket) {
      const best = e.best ? `<strong${finishStyle(e.best.rank, e.best.label)}>${esc(e.best.label)} · ${esc(e.best.names.join(", "))}</strong>` : `<span class="muted-s">—</span>`;
      return `<tr><td class="nowrap muted-s">${shortDate(e.p.startDate, e.p.endDate)}</td><th scope="row"><span class="stack">${name}${loc}</span></th><td class="num">${e.archers}</td><td class="num">${medalDots(e.gold, e.silver, e.bronze)}</td><td>${best}</td></tr>`;
    }
    return `<tr><td class="nowrap muted-s">${shortDate(e.p.startDate, e.p.endDate)}</td><th scope="row"><span class="stack">${name}${loc}</span></th><td class="num">${e.archers}</td><td class="num"><strong${e.firsts ? ` style="color:${GOLD}"` : ""}>${e.firsts}</strong></td></tr>`;
  }).join("");
  const evHead = st.hasBracket
    ? `<th scope="col">Date</th><th scope="col">Event</th><th scope="col" class="num">Archers</th><th scope="col" class="num">Medals</th><th scope="col">Best finish</th>`
    : `<th scope="col">Date</th><th scope="col">${g.kind === "tfaa" ? "Shoot" : "Event"}</th><th scope="col" class="num">Archers</th><th scope="col" class="num">1st places</th>`;
  const people = st.people.slice().sort(st.hasBracket
    ? (a, b) => b.g - a.g || b.s - a.s || b.b - a.b || a.bestRank - b.bestRank || b.events.size - a.events.size || a.bestQual - b.bestQual
    : (a, b) => b.events.size - a.events.size || (avg(b) - avg(a)) || b.high - a.high);
  function avg(x) { return x.scores.length ? x.scores.reduce((n, v) => n + v, 0) / x.scores.length : 0; }
  const who = (x) => `<th scope="row"><span class="stack"><strong>${esc(x.name)}</strong><span class="muted-s">${esc(x.cat)}</span></span></th>`;
  const leadRows = people.map((x, i) => {
    const hide = i >= 10 ? ` class="more-row" hidden` : "";
    if (st.hasBracket) {
      const best = x.bestRank < 1e9 ? `<strong${finishStyle(x.bestRank, x.bestLabel)}>${esc(x.bestLabel)} · ${esc(x.bestAt.join(", "))}</strong>` : `<span class="muted-s">—</span>`;
      return `<tr${hide}>${who(x)}<td class="num">${x.events.size}</td><td class="num">${medalDots(x.g, x.s, x.b)}</td><td>${best}</td><td class="num">${x.bestQual < 1e9 ? ordinal(x.bestQual) : "—"}</td></tr>`;
    }
    const a = avg(x);
    return `<tr${hide}>${who(x)}<td class="num">${x.events.size}</td><td class="num strong">${a ? a.toFixed(1) : "—"}</td><td class="num nowrap">${x.high ? `${x.high} · ${x.highX}X` : "—"}</td><td class="num"><strong${x.firsts ? ` style="color:${GOLD}"` : ""}>${x.firsts}</strong></td></tr>`;
  }).join("");
  const leadHead = st.hasBracket
    ? `<th scope="col">Archer</th><th scope="col" class="num">Events</th><th scope="col" class="num">Medals</th><th scope="col">Best finish</th><th scope="col" class="num">Best qual</th>`
    : `<th scope="col">Archer</th><th scope="col" class="num">Shoots</th><th scope="col" class="num">Avg</th><th scope="col" class="num">High</th><th scope="col" class="num">1st</th>`;
  const id = "sg-" + g.key.replace(/[^a-z0-9]+/g, "-");
  return `
  <section class="season" data-kind="${g.kind}" aria-labelledby="${id}-h">
    <div class="season-head">
      <div class="season-title"><span class="season-kicker">${g.kind === "tfaa" ? "Texas Field Archery league" : g.kind === "usa" ? "USA Archery Target Series + JOAD Nationals" : ""} · ${esc(range)}</span>
        <h2 id="${id}-h">${esc(g.name)}</h2></div>
      <div class="season-stats">${stats}
        <button type="button" class="btn btn-outline btn-sm" data-toggle="${id}" aria-expanded="${open}" aria-controls="${id}">${open ? "Hide" : "Show"} ${g.kind === "tfaa" ? "shoots" : "events"}</button></div>
    </div>
    <div class="season-body" id="${id}"${open ? "" : " hidden"}>
      <div class="season-block"><p class="latest-label">${g.kind === "tfaa" ? "Shoots" : "Events"}</p>
        <div class="rtable-wrap"><table class="rtable season-table"><thead><tr>${evHead}</tr></thead><tbody>${evRows}</tbody></table></div>
        <p class="muted-s">${st.hasBracket ? "Medals and finishes are from the elimination brackets. " : ""}Click ${g.kind === "tfaa" ? "a shoot" : "an event"} for its full results. Newest first.</p></div>
      <div class="season-block"><p class="latest-label">Season leaders</p>
        <div class="rtable-wrap"><table class="rtable season-table"><thead><tr>${leadHead}</tr></thead><tbody>${leadRows}</tbody></table></div>
        ${people.length > 10 ? `<button type="button" class="btn btn-outline btn-sm" data-more="${id}">Show all ${people.length} archers</button>` : ""}</div>
    </div>
  </section>`;
}
function everyTournament(root, all) {
  const groups = new Map(), others = [];
  for (const p of all) {
    const g = groupOf(p);
    if (g.kind === "other") { others.push(p); continue; }
    if (!groups.has(g.key)) groups.set(g.key, { ...g, events: [] });
    groups.get(g.key).events.push(p);
  }
  const latest = (g) => g.events.reduce((m, p) => (p.startDate > m ? p.startDate : m), "");
  const list = [...groups.values()].sort((a, b) => latest(b).localeCompare(latest(a)));
  // Every season starts collapsed; visitors open the ones they want.
  const cards = list.map((g) => seasonCard(g, false)).join("");
  const kinds = [...new Set(list.map((g) => g.kind))];
  const chip = (k, label, on) => `<button type="button" class="chip" data-filter="${k}" aria-pressed="${on}">${label}</button>`;
  const chips = chip("all", "All", true) + (kinds.includes("usa") ? chip("usa", "USA Archery") : "") + (kinds.includes("tfaa") ? chip("tfaa", "TFAA league") : "") + (others.length ? chip("other", "Other") : "");
  root.innerHTML = `
    <p class="eyebrow">Team SPIDERx</p><h1 class="h2">Results</h1>
    <section class="team-stats" id="res-stats" aria-label="Season stats" hidden></section>
    <h2 class="h2 res-every-h" id="every">Every tournament</h2>
    <div class="chips" role="group" aria-label="Show">${chips}</div>
    ${cards}
    ${others.length ? `<section class="season-other" data-kind="other"><p class="latest-label">Other events</p>
      <div class="recent-grid">${others.sort((a, b) => (b.startDate || "").localeCompare(a.startDate || "")).map(recentCard).join("")}</div></section>` : ""}`;
  renderTeamStats(document.getElementById("res-stats"), { onResults: true }).catch(() => {});
  root.addEventListener("click", (e) => {
    const t = e.target.closest("[data-toggle]");
    if (t) { const body = document.getElementById(t.dataset.toggle); const open = body.hidden; body.hidden = !open; t.setAttribute("aria-expanded", open); t.textContent = t.textContent.replace(/^(Hide|Show)/, open ? "Hide" : "Show"); }
    const m = e.target.closest("[data-more]");
    if (m) { document.getElementById(m.dataset.more).querySelectorAll(".more-row").forEach((r) => (r.hidden = false)); m.remove(); }
    const f = e.target.closest("[data-filter]");
    if (f) {
      root.querySelectorAll("[data-filter]").forEach((b) => b.setAttribute("aria-pressed", b === f));
      root.querySelectorAll("[data-kind]").forEach((sec) => (sec.hidden = f.dataset.filter !== "all" && sec.dataset.kind !== f.dataset.filter));
    }
  });
}

/* ---------- results page ---------- */
async function resultsPage(root) {
  const all = await loadAll();
  const id = new URLSearchParams(location.search).get("t");
  const p = id && all.find((x) => x.id === id);
  if (!p) {
    if (!all.length) { root.innerHTML = `<p class="eyebrow">Results</p><h1 class="h2">Results</h1><p class="muted">No tournament results posted yet.</p>`; return; }
    everyTournament(root, all);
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
  // ?a=<archer name> (from My Archers): highlight that archer's rows and scroll to the first one.
  const who = (new URLSearchParams(location.search).get("a") || "").toLowerCase().replace(/[^a-z]/g, "");
  let scrolled = false;
  const mark = () => {
    if (!who) return;
    const rows = [...root.querySelectorAll("tr")].filter((tr) => {
      const td = tr.querySelector("td, th[scope=row]");
      return [...tr.querySelectorAll("td")].some((c) => c.textContent.toLowerCase().replace(/[^a-z]/g, "") === who) || (td && td.textContent.toLowerCase().replace(/[^a-z]/g, "").startsWith(who));
    });
    rows.forEach((tr) => tr.classList.add("row-hi"));
    if (rows[0] && !scrolled) { scrolled = true; rows[0].scrollIntoView({ block: "center" }); }
  };
  const drawHi = () => { draw(); mark(); };
  drawHi();
  startLive(p, drawHi);
}

const home = $("#latest-root"), page = $("#results-page-root");
if (home) homepage(home).catch(() => {});
if (page) resultsPage(page).catch(() => { page.innerHTML = `<p class="muted">Results couldn't load right now. Please try again shortly.</p>`; });
