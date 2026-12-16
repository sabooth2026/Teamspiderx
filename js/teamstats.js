/* Season stats on Our Team: this calendar year vs last year, counted from the public Results page.
   Updates on its own when results are added or refreshed. Last year's % change compares up to the same date. */
const LIST_URL = "https://firestore.googleapis.com/v1/projects/teamspiderx-e6648/databases/(default)/documents/results?pageSize=300";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const fmt = (n) => Math.round(n).toLocaleString("en-US");

function blank() {
  return { t: 0, starts: 0, arch: new Set(), g: 0, s: 0, b: 0, top5: 0, top10: 0, pts: 0, podT: 0, pctSum: 0, pctN: 0, per: {}, months: Array(12).fill(0) };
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
    top5: o.top5, top10: o.top10, podT: o.podT, most: Math.max(0, ...Object.values(o.per)), beat: o.pctN ? Math.round(o.pctSum / o.pctN * 100) : 0, months: o.months };
}

export async function renderTeamStats(el) {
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
  for (const d of docs) {
    let p; try { p = JSON.parse(d.fields.data.stringValue); } catch { continue; }
    if (!p || !p.sections || !p.sections.some((s) => s.rows.length) || !/^\d{4}-\d{2}/.test(p.startDate || "")) continue;
    p.sections = p.sections.filter((s) => s.rows.length);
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
        <p class="ts-note">Every tournament on our <a href="results.html">Results</a> page, updated as results come in.${yearDone ? "" : ` Changes compare with ${L} up to the same date.`}</p></div>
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
    <a class="ts-more" href="results.html">See every result →</a>`;
}
