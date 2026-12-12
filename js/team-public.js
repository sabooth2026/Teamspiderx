// Team SPIDERx — public "Our team" page.
// Reads the public "site/team" document that coaches publish from the Roster tab. It holds only
// the archers coaches switched on, with their name (as coaches chose to show it), division,
// age class and badge. Photos come from the Elite cards and coach uploads (site/photos).
import { PINS } from "./pins-core.js?v=1";
const BASE = "https://firestore.googleapis.com/v1/projects/teamspiderx-e6648/databases/(default)/documents/site/";
const BADGES = ["Elite", "Gold", "Platinum"]; // order for the counts and filter buttons
const RANK = { Platinum: 0, Gold: 1, Elite: 2 }; // order of the cards
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = (v) => String(v ?? "").toLowerCase().normalize("NFD").replace(/[^a-z0-9 ]/g, "");
const getDoc = (id) => fetch(BASE + id).then((r) => (r.ok ? r.json() : null)).catch(() => null);

const badgeHtml = (b) => (b ? `<span class="tbadge tbadge-${b.toLowerCase()}">${esc(b)}</span>` : "");
const usaHtml = (u) => (u ? `<span class="tbadge tbadge-usa">★ Team USA${u.y ? " " + esc(u.y) : ""}</span>` : "");
const USA_STAR = "images/team-usa-star.webp";
const lvl = (v) => (Number.isInteger(v) ? v : -1);

async function main() {
  const root = document.getElementById("team-root");
  const [teamDoc, photoDoc] = await Promise.all([getDoc("team"), getDoc("photos")]);
  let data = null;
  try { data = JSON.parse(teamDoc.fields.data.stringValue); } catch (e) { /* not published yet */ }
  const showPins = !!(data && data.settings && data.settings.pinsShow && data.settings.pinsTeam !== false);
  // SPIDERx Elite = an Elite/Gold/Platinum badge (badges move up automatically with the Black, Silver and Gold pins).
  const archers = ((data && data.archers) || []).map((a) => {
    const top = showPins ? Math.max(lvl(a.pi), lvl(a.po)) : -1;
    return { ...a, top, elite: BADGES.includes(a.badge) || top >= 7 };
  }).sort((x, y) => (y.usa ? 1 : 0) - (x.usa ? 1 : 0) || (RANK[x.badge] ?? 3) - (RANK[y.badge] ?? 3) || y.top - x.top || x.name.localeCompare(y.name));
  if (!archers.length) {
    root.innerHTML = `<p class="eyebrow">Our team</p><h1 class="h2">Meet Team SPIDERx</h1><p class="muted">The team list is coming soon.</p><a class="team-photo-link" href="photo.html">📷 Parents: send your archer's photo →</a>`;
    return;
  }
  const uploaded = {};
  if (photoDoc && photoDoc.fields) for (const [k, v] of Object.entries(photoDoc.fields)) uploaded[k] = v.stringValue;
  const defaults = window.TEAM_PHOTOS || {};
  // Elite cards print the archer's full name, so they're only used when full names are shown.
  const fullNames = !data.settings || data.settings.nameMode !== "initial";
  const pinCell = (i, label) => i >= 0
    ? `<span class="tpin"><span class="pin" style="--pin:${PINS[i].color}; --s:24px" aria-hidden="true"></span><span><small>${label}</small>${PINS[i].name}</span></span>`
    : `<span class="tpin tpin-none"><span class="pin-empty" aria-hidden="true"></span><span><small>${label}</small>None yet</span></span>`;
  const pinRow = (a) => a.top >= 0 ? `<div class="tcard-pins">${pinCell(lvl(a.pi), "Indoor")}${pinCell(lvl(a.po), "Outdoor")}</div>` : "";
  // A photo a coach uploaded on the roster comes first; Elite / Team USA card photos next (full names only); else the spider logo.
  const usaKey = (a) => (a.photoKey || "").replace(/^elite-/, "usa-");
  const photoOf = (a) => a.noPhoto ? "" : a.photo || (fullNames ? (a.usa && (uploaded[usaKey(a)] || defaults[usaKey(a)])) || uploaded[a.photoKey] || defaults[a.photoKey] || "" : "");

  const nUsa = archers.filter((a) => a.usa).length, nElite = archers.filter((a) => a.elite).length;
  const count = (b) => archers.filter((a) => a.badge === b).length;
  const usaYear = (archers.find((a) => a.usa && a.usa.y) || { usa: {} }).usa.y || "";
  const divisions = [...new Set(archers.map((a) => a.division).filter(Boolean))].sort();
  const stat = (n, label, cls = "") => `<div class="tstat"><span class="${cls}">${n}</span><small>${label}</small></div>`;
  const chip = (k, label, n, on) => `<button type="button" class="chip" data-f="${k}" aria-pressed="${on}">${label} <span class="chip-n">${n}</span></button>`;
  let filter = { "#usa": "usa", "#team-usa": "usa", "#elite": "elite" }[location.hash] || "all";
  if ((filter === "usa" && !nUsa) || (filter === "elite" && !nElite)) filter = "all"; // nobody marked yet: show everyone

  root.innerHTML = `
    <div class="team-head">
      <div><p class="eyebrow">Our team</p><h1 class="h2">Meet Team SPIDERx</h1>
        <p class="muted">Every archer shooting with Team SPIDERx this season${showPins ? ", with their pins" : ""}. Our USA Archery Team members and SPIDERx Elite archers come first.</p>
        <a class="team-photo-link" href="photo.html">📷 Parents: send your archer's photo →</a></div>
      <div class="tstats">${stat(archers.length, "archers")}${nUsa ? stat(nUsa, "Team USA", "tstat-usa") : ""}${nElite ? stat(nElite, "SPIDERx Elite", "tstat-elite") : ""}</div>
    </div>
    <div class="team-tools">
      <div class="chips" role="group" aria-label="Show">${chip("all", "All", archers.length, filter === "all")}${nUsa ? chip("usa", "★ Team USA", nUsa, filter === "usa") : ""}${nElite ? chip("elite", "SPIDERx Elite", nElite, filter === "elite") : ""}${["Platinum", "Gold"].filter(count).map((b) => chip(b, b, count(b), false)).join("")}</div>
      <div class="team-fields">
        ${divisions.length > 1 ? `<label>Division<select id="team-div"><option value="">All divisions</option>${divisions.map((d) => `<option>${esc(d)}</option>`).join("")}</select></label>` : ""}
        <label>Search<input id="team-q" type="search" placeholder="Archer name"></label>
      </div>
    </div>
    ${nUsa ? `<div class="team-usa-note" id="usa"><strong>★ ${esc(usaYear)} USA Archery Team</strong><span>${nUsa} Team SPIDERx archer${nUsa === 1 ? " was" : "s were"} named to the U.S. team.</span><button type="button" class="link-btn" data-f="usa">Show Team USA</button></div>` : ""}
    <p class="sr-only" id="team-live" aria-live="polite"></p>
    <ul class="team-grid" id="team-grid"></ul>
    <div class="team-key">${nUsa ? `<span><img class="team-key-star" src="${USA_STAR}" alt=""> named to the USA Archery Team</span>` : ""}<span>${badgeHtml("Elite")} Black pin</span><span>${badgeHtml("Gold")} Silver pin · Gold jersey</span><span>${badgeHtml("Platinum")} Gold pin · Platinum jersey</span><a href="awards.html">How pins work →</a></div>`;

  const grid = document.getElementById("team-grid");
  function render() {
    const q = norm(document.getElementById("team-q").value);
    const div = (document.getElementById("team-div") || {}).value || "";
    const list = archers.filter((a) => (filter === "all" || (filter === "usa" && a.usa) || (filter === "elite" && a.elite) || a.badge === filter) && (!div || a.division === div) && (!q || norm(a.name).includes(q)));
    grid.innerHTML = list.length ? list.map((a) => {
      const src = photoOf(a);
      const detail = a.division ? esc(a.division) : "";
      const usaLine = a.usa && a.usa.d ? `<p class="tcard-usaline">★ Team USA · ${esc(a.usa.d)}</p>` : "";
      return `<li class="tcard${a.usa ? " tcard-usa" : ""}">
        <div class="tcard-media">${src ? `<img class="tcard-photo" src="${esc(src)}" alt="" loading="lazy">` : `<div class="tcard-photo tcard-logo" aria-hidden="true"><img src="images/spider-logo.png" alt=""></div>`}${a.usa ? `<img class="tcard-usa-star" src="${USA_STAR}" alt="Team USA${a.usa.y ? " " + esc(a.usa.y) : ""}" title="Team USA${a.usa.y ? " " + esc(a.usa.y) : ""}">` : ""}</div>
        <div class="tcard-body"><h2 class="tcard-name">${esc(a.name)}</h2>${detail ? `<p class="tcard-detail">${detail}</p>` : ""}${usaLine}<div class="tcard-badges">${badgeHtml(a.badge || (a.top >= 7 ? "Elite" : ""))}</div>${pinRow(a)}</div>
      </li>`;
    }).join("") : `<li class="muted team-empty">No archers match.</li>`;
    document.getElementById("team-live").textContent = `${list.length} archer${list.length === 1 ? "" : "s"} shown`;
  }
  root.addEventListener("click", (e) => {
    const c = e.target.closest("[data-f]");
    if (!c) return;
    filter = c.dataset.f;
    root.querySelectorAll(".chips [data-f]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.f === filter));
    render();
    if (c.classList.contains("link-btn")) grid.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  root.addEventListener("input", render);
  render();
}
main();
