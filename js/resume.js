// Team SPIDERx: the college archery resume (one page). Used by My Archers (preview + PDF) and by resume.html (share link).
// cvHTML(d) draws the page from the compiled resume data; CV_CSS styles it (light paper, prints on one letter page).
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (n) => (n == null || n === "" ? "" : Number(n).toLocaleString("en-US"));
const medal = (r) => (r === 1 ? "🥇 1st" : r === 2 ? "🥈 2nd" : r === 3 ? "🥉 3rd" : "");
const safeUrl = (u) => (/^https:\/\//i.test(String(u || "")) ? String(u) : "");

export const CV_CSS = `
.cvp{width:8.5in;min-height:11in;box-sizing:border-box;margin:0 auto;background:#fff;color:#151515;font:11px/1.4 Inter,system-ui,-apple-system,"Segoe UI",Arial,sans-serif;padding:.45in .5in;display:flex;flex-direction:column;gap:13px}
.cvp *{box-sizing:border-box}
.cvp-h{display:flex;gap:16px;align-items:center;border-bottom:3px solid #C8102E;padding-bottom:12px}
.cvp-pic{width:86px;height:86px;border-radius:50%;flex:none;background:#e9ebef center/cover no-repeat;display:grid;place-items:center;font:800 30px/1 "Barlow Condensed",Arial Narrow,sans-serif;color:#8d96a3;overflow:hidden}
.cvp-pic img{width:100%;height:100%;object-fit:cover;object-position:top}
.cvp-name{margin:0;font:800 32px/1 "Barlow Condensed",Arial Narrow,sans-serif;text-transform:uppercase;letter-spacing:.02em}
.cvp-sub{font-size:12px;color:#444;margin-top:3px}
.cvp-chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}
.cvp-chip{background:#f1f1f1;border-radius:4px;padding:2px 7px;font-size:10px;font-weight:600}
.cvp-ct{text-align:right;font-size:10px;color:#555;line-height:1.5}
.cvp-sec h3{font:800 13px/1 "Barlow Condensed",Arial Narrow,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#C8102E;margin:0 0 6px}
.cvp table{border-collapse:collapse;width:100%;font-size:10.3px}
.cvp th{text-align:left;color:#666;font-weight:600;border-bottom:1px solid #ddd;padding:3px 4px}
.cvp td{padding:3px 4px;border-bottom:1px solid #f0f0f0;vertical-align:top}
.cvp .n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.cvp-pb{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.cvp-pb div{border:1px solid #e5e5e5;border-radius:6px;padding:6px 8px}
.cvp-pb b{display:block;font:800 21px/1 "Barlow Condensed",Arial Narrow,sans-serif}
.cvp-pb span{font-size:9.5px;color:#666}
.cvp-two{display:grid;grid-template-columns:1fr 1fr;gap:18px}
.cvp-kv{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;font-size:10.5px}
.cvp-kv b{color:#555;font-weight:600}
.cvp-kv a{color:#1d4ed8;word-break:break-all}
.cvp-note{font-size:10.8px;line-height:1.5;border-left:3px solid #C8102E;padding:2px 0 2px 9px;margin:0 0 4px}
.cvp-ok{color:#15803d;font-weight:700}
.cvp-empty{color:#888;font-size:10.5px;margin:0}
.cvp-hon{background:#fff7f8;border:1px solid #f3c6cd;border-radius:8px;padding:10px 12px}
.cvp-hon ul{margin:0;padding:0;list-style:none;display:grid;grid-template-columns:1fr 1fr;gap:4px 16px}
.cvp-hon li{display:flex;gap:7px;align-items:baseline;font-size:11.5px}
.cvp-hon li b{font-weight:700}.cvp-hon-world b{color:#C8102E}
.cvp-hi{width:16px;flex:none;text-align:center}
.cvp-foot{margin-top:auto;display:flex;justify-content:space-between;font-size:9px;color:#888;border-top:1px solid #eee;padding-top:6px}
@media print{@page{size:letter;margin:0}body{margin:0;background:#fff}.cvp{margin:0;width:8.5in;min-height:11in}.cv-noprint{display:none!important}}
`;

function chartSVG(c) {
  const pts = (c && c.pts) || [];
  if (pts.length < 2) return "";
  const W = 300, H = 106, ys = pts.map((p) => p[1]), lo = Math.min(...ys), hi = Math.max(...ys), span = Math.max(1, hi - lo);
  const x = (i) => 16 + (i * (W - 32)) / (pts.length - 1), y = (v) => 66 - ((v - lo) / span) * 52;
  const line = pts.map((p, i) => `${x(i).toFixed(1)},${y(p[1]).toFixed(1)}`).join(" ");
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="${esc(c.label)}: best score each year, with distance">
    <polyline fill="none" stroke="#C8102E" stroke-width="2.5" points="${line}"/>
    ${pts.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p[1]).toFixed(1)}" r="3" fill="#C8102E"/><text x="${x(i).toFixed(1)}" y="${(y(p[1]) - 6).toFixed(1)}" font-size="8.5" text-anchor="middle" fill="#333">${num(p[1])}</text><text x="${x(i).toFixed(1)}" y="${H - 16}" font-size="8.5" text-anchor="middle" fill="#777">${p[0]}</text>${p[2] ? `<text x="${x(i).toFixed(1)}" y="${H - 5}" font-size="8.5" font-weight="700" text-anchor="middle" fill="#C8102E">${esc(p[2])}</text>` : ""}`).join("")}
  </svg>`;
}

export function cvHTML(d) {
  const s = d.show || {};
  const initials = `${(d.first || d.name || "?")[0] || ""}${(String(d.name || "").split(" ").pop() || "")[0] || ""}`.toUpperCase();
  const sub = [d.bow, d.grad ? `High school class of ${d.grad}` : "", d.home].filter(Boolean).join(" · ");
  const chips = [d.div, s.usanum && d.usa ? `USA Archery #${d.usa}` : "", d.team].filter(Boolean);
  const sec = (title, inner) => `<section class="cvp-sec"><h3>${title}</h3>${inner}</section>`;
    // Sections with nothing in them are left off, so college coaches only see real results.
  const tbl = (head, rows) => `<table><tr>${head.map(([t, n]) => `<th${n ? ' class="n"' : ""}>${t}</th>`).join("")}</tr>${rows.join("")}</table>`;
  const td = (v, n, nw) => `<td${n ? ' class="n"' : nw ? ' style="white-space:nowrap"' : ""}>${v}</td>`;
  const indoor = s.indoor && d.indoor && d.indoor.length ? sec("USA Archery Indoor Nationals", tbl([["Year"], ["Event"], ["Division"], ["Score", 1], ["Place"]],
    d.indoor.map((r) => `<tr>${td(esc(r.y))}${td(esc(r.ev))}${td(esc(r.div))}${td(`${num(r.score)}${r.outOf ? ` <span style="color:#888">/ ${num(r.outOf)}</span>` : ""}`, 1)}${td(esc(r.place))}</tr>`))) : "";
  const outdoor = s.outdoor && d.outdoor && d.outdoor.length ? sec("USA Archery outdoor", tbl([["Date"], ["Event"], ["Division"], ["Distance"], ["Round"], ["Score", 1], ["Place"]],
    d.outdoor.map((r) => `<tr>${td(esc(r.d), 0, 1)}${td(esc(r.ev))}${td(esc(r.div))}${td(`<b>${esc(r.dist || "—")}</b>`, 0, 1)}${td(esc(r.round), 0, 1)}${td(num(r.score), 1)}${td(esc(r.place))}</tr>`))) : "";
  const pod = (title, list) => list && list.length ? sec(title, tbl([["Year"], ["Event"], ["Division"], ["Place"], ["Score", 1]],
    list.map((r) => `<tr>${td(esc(r.y))}${td(esc(r.ev))}${td(esc(r.div))}${td(medal(r.rank), 0, 1)}${td(num(r.score), 1)}</tr>`))) : "";
  const natpod = s.natpod ? pod("National top-3 finishes", d.natpod) : "";
  const state = s.state ? pod("State top-3 finishes", d.state) : "";
  const list = (title, rows) => rows && rows.length ? sec(title, tbl([["Date"], ["Event"], ["Division"], ["Score", 1], ["Place"]],
    rows.map((r) => `<tr>${td(esc(r.d), 0, 1)}${td(esc(r.ev))}${td(esc(r.div))}${td(num(r.score), 1)}${td(esc(r.place))}</tr>`))) : "";
  const s3da = s.s3da ? list("S3DA", d.s3da) : "", nfaa = s.nfaa ? list("NFAA (including the Vegas Shoot)", d.nfaa) : "";
  const other = s.other ? list("Other major events", d.other) : "";
  const honors = s.honors && d.honors && d.honors.length ? `<section class="cvp-sec cvp-hon"><h3>Titles &amp; records</h3><ul>${d.honors.map((h) =>
    `<li class="cvp-hon-${h.lv}"><span class="cvp-hi" aria-hidden="true">${h.kind === "record" ? (h.lv === "world" ? "🌎" : "★") : h.lv === "world" ? "🌎" : "🥇"}</span><span><b>${esc(h.b)}</b>${h.t ? ` · ${esc(h.t)}` : ""}</span></li>`).join("")}</ul></section>` : "";
  const pbs = s.pbs && d.pbs && d.pbs.length ? sec("Personal bests", `<div class="cvp-pb">${d.pbs.slice(0, 4).map((p) => `<div><b>${num(p.v)}</b><span>${esc(p.l)} · ${esc(p.d)}</span></div>`).join("")}</div>`) : "";
  const chart = s.chart && d.chart && d.chart.pts && d.chart.pts.length > 1 ? `<section class="cvp-sec"><h3>Outdoor score progress · ${esc(d.chart.label)}</h3>${chartSVG(d.chart)}</section>` : "";
  const vids = (d.videos || []).map(safeUrl).filter(Boolean);
  const coach = (s.coach && d.coachNote) || (s.videos && vids.length) ? `<section class="cvp-sec"><h3>${s.coach && d.coachNote ? "Coach reference" : "Video"}</h3>
    ${s.coach && d.coachNote ? `<p class="cvp-note">“${esc(d.coachNote)}”</p><div class="cvp-kv"><b>Coach</b><span>${esc(d.coachName || "Team SPIDERx coach")}, ${esc(d.team || "Team SPIDERx")} <span class="cvp-ok">✓ Verified by coach</span></span></div>` : ""}
    ${s.videos && vids.length ? `<div class="cvp-kv" style="margin-top:4px">${vids.map((u, i) => `<b>Video ${vids.length > 1 ? i + 1 : ""}</b><a href="${esc(u)}" target="_blank" rel="noopener">${esc(u.replace(/^https:\/\/(www\.)?/, ""))}</a>`).join("")}</div>` : ""}</section>` : "";
  const lower = [state, chart || coach ? `<div>${chart}${chart && coach ? '<div style="height:10px"></div>' : ""}${coach}</div>` : ""].filter(Boolean);
  return `<article class="cvp">
    <header class="cvp-h">
      <div class="cvp-pic">${s.photo && safeUrl(d.photo) ? `<img src="${esc(d.photo)}" alt="">` : esc(initials)}</div>
      <div style="flex:1;min-width:0"><h2 class="cvp-name">${esc(d.name)}</h2><div class="cvp-sub">${esc(sub)}</div>
        <div class="cvp-chips">${chips.map((c) => `<span class="cvp-chip">${esc(c)}</span>`).join("")}</div></div>
      <div class="cvp-ct">${s.contact && d.email ? `${esc(d.email)}<br>` : ""}${esc(d.team || "Team SPIDERx")}<br>teamspiderx.com</div>
    </header>
    ${honors}${pbs}${natpod}${indoor}${outdoor}
    ${lower.length === 2 ? `<div class="cvp-two">${lower[0]}${lower[1]}</div>` : lower.join("")}
    ${s3da}${nfaa}${other}
    <footer class="cvp-foot"><span>Scores from official tournament results · teamspiderx.com</span><span>Updated ${esc(d.updated || "")}</span></footer>
  </article>`;
}

// The share-link page (resume.html?t=…): anyone with the link can read it; it isn't listed anywhere.
if (document.body && document.body.dataset.cvpage) {
  (async () => {
    const box = document.getElementById("cv-root");
    const t = new URLSearchParams(location.search).get("t") || "";
    if (!/^[A-Za-z0-9]{12,40}$/.test(t)) { box.innerHTML = `<p class="cv-msg">This resume link isn't complete. Ask the family to send it again.</p>`; return; }
    try {
      const { initializeApp } = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js");
      const { getFirestore, doc, getDoc } = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js");
      const { firebaseConfig } = await import("./firebase-config.js");
      const db = getFirestore(initializeApp(firebaseConfig));
      const snap = await getDoc(doc(db, "cv", t));
      if (!snap.exists()) { box.innerHTML = `<p class="cv-msg">This resume link has been turned off by the family.</p>`; return; }
      const d = JSON.parse(snap.data().json || "{}");
      document.title = `${d.name || "Archer"} · Archery resume`;
      const st = document.createElement("style"); st.textContent = CV_CSS; document.head.appendChild(st);
      box.innerHTML = cvHTML(d);
      document.getElementById("cv-print").hidden = false;
    } catch { box.innerHTML = `<p class="cv-msg">Couldn't load this resume. Check your connection and try again.</p>`; }
  })();
  document.addEventListener("click", (e) => { if (e.target.closest("#cv-print")) window.print(); });
}
