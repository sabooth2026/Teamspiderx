/* Season stats on Our Team: this calendar year vs last year, counted from the public Results page.
   Updates on its own when results are added or refreshed. Last year's % change compares up to the same date. */
const LIST_URL = "https://firestore.googleapis.com/v1/projects/teamspiderx-e6648/databases/(default)/documents/results?pageSize=300";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const fmt = (n) => Math.round(n).toLocaleString("en-US");

function blank() {
  return { t: 0, starts: 0, arch: new Set(), g: 0, s: 0, b: 0, top5: 0, top10: 0, pts: 0, podT: 0, pctSum: 0, pctN: 0, per: {}, med: {}, months: Array(12).fill(0) };
}
function add(o, p) {
  o.t++;
  o.months[+p.startDate.slice(5, 7) - 1]++;
  const br = p.sections.find((s) => s.bracket && s.rows.length), main = p.sections[p.sections.length - 1];
  const allRows = p.sections.flatMap((s) => s.rows);
  let pod = false;
  for (const n of new Set(allRows.map((r) => r.name))) {
    o.starts++; o.arch.add(n); o.per[n] = (o.per[n] || 0) + 1;
    const bro = br && br.rows.find((r) => r.name === n);
    const mr = main.rows.find((r) => r.name === n) || allRows.find((r) => r.name === n);
    const rk = (bro && bro.rank) || (mr && mr.rank) || null, of = mr && mr.of;
    if (rk === 1) o.g++; else if (rk === 2) o.s++; else if (rk === 3) o.b++;
    // Per archer, for the Top 10 archers table.
    const m = o.med[n] || (o.med[n] = { name: n, g: 0, s: 0, b: 0, t10: 0, t: 0 });
    m.t++;
    if (rk === 1) m.g++; else if (rk === 2) m.s++; else if (rk === 3) m.b++;
    if (rk && rk <= 10) m.t10++;
    if (rk && rk <= 3) pod = true;
    if (rk && rk <= 5) o.top5++;
    if (rk && rk <= 10) o.top10++;
    if (rk && of > 1) { o.pctSum += 1 - (rk - 1) / (of - 1); o.pctN++; }
    const sc = p.sections.filter((s) => !s.bracket).flatMap((s) => s.rows).filter((r) => r.name === n && r.arrows && r.total);
    if (sc.length) o.pts += Math.max(...sc.map((r) => r.total));
  }
  if (pod) o.podT++;
}
function summary(o) {
  return { tournaments: o.t, points: o.pts, archers: o.arch.size, starts: o.starts, gold: o.g, silver: o.s, bronze: o.b, podiums: o.g + o.s + o.b,
    top5: o.top5, top10: o.top10, podT: o.podT, most: Math.max(0, ...Object.values(o.per)), beat: o.pctN ? Math.round(o.pctSum / o.pctN * 100) : 0, months: o.months,
    // Most golds, then silvers, then bronzes, then top-10 finishes (like an Olympic medal table).
    leaders: Object.values(o.med).filter((m) => m.g + m.s + m.b + m.t10 > 0)
      .sort((x, y) => y.g - x.g || y.s - x.s || y.b - x.b || y.t10 - x.t10 || y.t - x.t || x.name.localeCompare(y.name)) };
}


/* National finishes, all time: any tournament with "National" in its name, 1st-10th in the division
   (the final place when there are brackets, otherwise the qualifying place), one per archer per tournament. */
const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function nationalFinishes(pubs) {
  const list = [];
  for (const p of pubs) {
    if (!/\bnationals?\b/i.test(p.name || "") || /(?<!united )\bstate\b/i.test(p.name || "")) continue; // whole word: not "International"; a state match ("4H State - FITA Nationals") isn't a national
    const best = new Map();
    for (const s of p.sections) for (const r of s.rows) {
      const pl = +(r.finish || r.rank) || 0;
      if (!pl || pl > 10) continue;
      const b = best.get(r.name);
      if (!b || pl < b.pl) best.set(r.name, { name: r.name, pl, of: +r.of || 0, cat: r.cat || "", ev: p.name, id: p.id, date: p.startDate || "" });
    }
    list.push(...best.values());
  }
  return list;
}
function nationalBlock(list) {
  if (!list.length) return "";
  const by = new Map();
  for (const f of list) {
    const a = by.get(f.name) || { name: f.name, n: 0, pod: 0, gold: 0 };
    a.n++; if (f.pl <= 3) a.pod++; if (f.pl === 1) a.gold++;
    by.set(f.name, a);
  }
  const people = [...by.values()].sort((a, b) => b.n - a.n || b.gold - a.gold || b.pod - a.pod || a.name.localeCompare(b.name));
  const gold = list.filter((f) => f.pl === 1).length, pod = list.filter((f) => f.pl <= 3).length;
  const row = (a, i) => `<div class="nf-lb"><span class="nf-i">${i + 1}</span><span>${esc(a.name)}</span><b>${a.n}</b><b>${a.pod}</b><b class="nf-gold">${a.gold}</b></div>`;
  const latest = list.filter((f) => f.pl === 1).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4);
  const titles = latest.map((f) => `<a class="nf-title" href="results.html?t=${encodeURIComponent(f.id)}"><span class="ts-disc ts-gold nf-disc">1</span>
      <span><b>${esc(f.name)}</b><small>${esc(f.ev)}${f.of ? ` · 1st of ${f.of}` : ""}${f.cat ? ` · ${esc(f.cat)}` : ""}</small></span></a>`).join("");
  const tile = (n, label, cls = "") => `<div class="ts-tile"><span class="ts-big${cls}">${fmt(n)}</span><span class="ts-label">${label}</span></div>`;
  return `<div class="nf">
    <div><h3 class="ts-h3">National finishes · all time</h3>
      <p class="ts-note nf-note">Every top-10 finish at a tournament with "National" in its name: USA Archery and JOAD Nationals, NFAA Indoor Nationals, S3DA Vegas Nationals and more.</p></div>
    <div class="ts-tiles">${tile(list.length, "Top-10 national finishes")}${tile(gold, "National titles (1st)", " nf-gold")}${tile(pod, "National podiums (top 3)")}${tile(people.length, "Archers with a top 10")}</div>
    <div class="ts-two">
      <div class="ts-card"><h3 class="ts-h3">Most national top 10s</h3>
        <div class="nf-lb nf-hd"><span>#</span><span>Archer</span><span>Top 10</span><span>Podium</span><span>Titles</span></div>
        ${people.slice(0, 10).map(row).join("")}
        ${people.length > 10 ? `<details class="nf-all"><summary>See all ${people.length}</summary>${people.slice(10).map((a, i) => row(a, i + 10)).join("")}</details>` : ""}</div>
      <div class="ts-card"><h3 class="ts-h3">Latest national titles</h3>${titles || `<p class="ts-vs">No national titles yet.</p>`}</div>
    </div></div>`;
}

function topTenBlock(list, Y) {
  if (!list.length) return "";
  const row = (m, i) => `<div class="tt-row"><span class="nf-i">${i + 1}</span><span class="tt-name">${esc(m.name)}</span><b class="tt-g">${m.g}</b><b>${m.s}</b><b>${m.b}</b><b>${m.t10}</b><b class="tt-ev">${m.t}</b></div>`;
  return `<div class="ts-card tt"><div class="ts-card-head"><h3 class="ts-h3">Top 10 archers · ${Y}</h3><span class="ts-vs">Most golds, then silvers, then bronzes</span></div>
    <div class="tt-row tt-hd"><span>#</span><span>Archer</span><span>🥇</span><span>🥈</span><span>🥉</span><span>Top 10</span><span class="tt-ev">Events</span></div>
    ${list.slice(0, 10).map(row).join("")}</div>`;
}
export async function renderTeamStats(el, opts = {}) {
  if (!el) return;
  let docs;
  try {
    const r = await fetch(LIST_URL);
    if (!r.ok) throw 0;
    docs = (await r.json()).documents || [];
  } catch { el.hidden = true; return; }
  const now = new Date(), Y = now.getFullYear(), L = Y - 1;
  const today = `${Y}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const sameDateLast = `${L}${today.slice(4)}`;
  const cur = blank(), last = blank(), lastYtd = blank();
  const pubs = [];
  for (const d of docs) {
    let p; try { p = JSON.parse(d.fields.data.stringValue); } catch { continue; }
    if (!p || !p.sections || !p.sections.some((s) => s.rows.length) || !/^\d{4}-\d{2}/.test(p.startDate || "")) continue;
    p.sections = p.sections.filter((s) => s.rows.length);
    pubs.push(p);
    const y = +p.startDate.slice(0, 4);
    if (y === Y && p.startDate.slice(0, 10) <= today) add(cur, p);
    else if (y === L) { add(last, p); if (p.startDate.slice(0, 10) <= sameDateLast) add(lastYtd, p); }
  }
  const c = summary(cur), l = summary(last), ly = summary(lastYtd);
  if (!c.tournaments && !l.tournaments) { el.hidden = true; return; }
  const yearDone = today.slice(5) >= "12-31";
  const dateLabel = now.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const cmpLabel = yearDone ? `in ${L}` : `by ${dateLabel}, ${L}`;
  const delta = (a, b) => {
    if (!b) return a ? `<span class="ts-up">New</span>` : "";
    const pct = Math.round((a - b) / b * 100);
    return `<span class="${pct >= 0 ? "ts-up" : "ts-down"}">${pct >= 0 ? "▲" : "▼"} ${Math.abs(pct)}%</span>`;
  };
  const vs = (k) => `${delta(c[k], ly[k])}${delta(c[k], ly[k]) ? " · " : ""}${fmt(ly[k])} ${cmpLabel}`;
  const tile = (label, k, red) => `<div class="ts-tile"><span class="ts-label">${label}</span><span class="ts-big${red ? " ts-red" : ""}">${fmt(c[k])}</span><span class="ts-vs">${vs(k)}</span></div>`;
  const medal = (cls, place, k) => `<div class="ts-medal"><span class="ts-disc ${cls}">${place}</span><div><span class="ts-big">${fmt(c[k])}</span><span class="ts-vs">${vs(k)}</span></div></div>`;
  const maxM = Math.max(1, ...c.months, ...l.months);
  const bars = MONTHS.map((m, i) => `<div class="ts-mcol"><div class="ts-mbars">
      <div class="ts-mbar ts-mbar-last" style="height:${l.months[i] / maxM * 100}%" title="${L}: ${l.months[i]}"></div>
      <div class="ts-mbar" style="height:${c.months[i] / maxM * 100}%" title="${Y}: ${c.months[i]}">${c.months[i] ? `<span>${c.months[i]}</span>` : ""}</div></div>
      <span class="ts-mname">${m}</span></div>`).join("");
  const comp = (label, k) => {
    const mx = Math.max(1, c[k], ly[k]);
    return `<div class="ts-comp"><span>${label}</span><div>
      <div class="ts-crow"><div class="ts-cbar" style="width:${c[k] / mx * 82}%"></div><b>${fmt(c[k])}</b></div>
      <div class="ts-crow"><div class="ts-cbar ts-cbar-last" style="width:${ly[k] / mx * 82}%"></div><em>${fmt(ly[k])}</em></div></div></div>`;
  };
  const busiest = c.months.indexOf(Math.max(...c.months));
  const podRate = c.starts ? Math.round(c.podiums / c.starts * 100) : 0;
  el.hidden = false;
  el.innerHTML = `
    <div class="ts-head">
      <div><p class="eyebrow">Season stats</p><h2 class="ts-title">${Y} by the numbers</h2>
        <p class="ts-note">${opts.onResults ? "Every tournament on this page" : `Every tournament on our <a href="results.html">Results</a> page`}, updated as results come in.${yearDone ? "" : ` Changes compare with ${L} up to the same date.`}</p></div>
      <div class="ts-pill" aria-label="${Y} compared with ${L}"><span class="on">${Y}</span><span>vs</span><span class="last">${L}</span></div>
    </div>
    <div class="ts-tiles">${tile("Tournaments", "tournaments", true)}${tile("Points scored", "points")}${tile("Archers competed", "archers")}${tile("Times on the line", "starts")}</div>
    <div><h3 class="ts-h3">Podium finishes</h3>
      <div class="ts-medals">${medal("ts-gold", "1st", "gold")}${medal("ts-silver", "2nd", "silver")}${medal("ts-bronze", "3rd", "bronze")}
        <div class="ts-medal ts-total"><span class="ts-label">Total podiums</span><span class="ts-big">${fmt(c.podiums)}</span><span class="ts-vs">${vs("podiums")}</span></div></div></div>
    <div class="ts-two">
      <div class="ts-card"><div class="ts-card-head"><h3 class="ts-h3">Tournaments by month</h3>
        <span class="ts-key"><i></i> ${Y} <i class="last"></i> ${L}</span></div>
        <div class="ts-months">${bars}</div></div>
      <div class="ts-card"><h3 class="ts-h3">${Y} vs ${L}${yearDone ? "" : ` <small>(to ${dateLabel})</small>`}</h3>
        ${comp("Top 5 finishes", "top5")}${comp("Top 10 finishes", "top10")}${comp("Tournaments with a podium", "podT")}${comp("Most tournaments by one archer", "most")}</div>
    </div>
    <div class="ts-facts">
      <div class="ts-card"><span class="ts-mid">${podRate}%</span><div class="ts-vs">of starts ended on the podium</div></div>
      <div class="ts-card"><span class="ts-mid">${c.beat}%</span><div class="ts-vs">of their division, beaten on average</div></div>
      <div class="ts-card"><span class="ts-mid">${c.tournaments ? MONTH_FULL[busiest] : "—"}</span><div class="ts-vs">${c.tournaments ? `busiest month: ${c.months[busiest]} tournament${c.months[busiest] === 1 ? "" : "s"}` : "no tournaments yet this year"}</div></div>
    </div>
    ${topTenBlock(c.leaders, Y)}
    ${nationalBlock(nationalFinishes(pubs))}
    <a class="ts-more" href="${opts.onResults ? "#every" : "results.html"}">See every result ${opts.onResults ? "↓" : "→"}</a>`;
}
