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

async function main() {
  const root = document.getElementById("team-root");
  const [teamDoc, photoDoc] = await Promise.all([getDoc("team"), getDoc("photos")]);
  let data = null;
  try { data = JSON.parse(teamDoc.fields.data.stringValue); } catch (e) { /* not published yet */ }
  const archers = ((data && data.archers) || []).slice().sort((x, y) => (RANK[x.badge] ?? 3) - (RANK[y.badge] ?? 3) || x.name.localeCompare(y.name));
  if (!archers.length) {
    root.innerHTML = `<p class="eyebrow">Our team</p><h1 class="h2">Meet Team SPIDERx</h1><p class="muted">The team list is coming soon.</p>`;
    return;
  }
  const uploaded = {};
  if (photoDoc && photoDoc.fields) for (const [k, v] of Object.entries(photoDoc.fields)) uploaded[k] = v.stringValue;
  const defaults = window.TEAM_PHOTOS || {};
  // Elite cards print the archer's full name, so they're only used when full names are shown.
  const fullNames = !data.settings || data.settings.nameMode !== "initial";
  const showPins = !!(data.settings && data.settings.pinsShow && data.settings.pinsTeam !== false);
  const pinCell = (i, label) => Number.isInteger(i)
    ? `<span class="tpin"><span class="pin" style="--pin:${PINS[i].color}; --s:24px" aria-hidden="true"></span><span><small>${label}</small>${PINS[i].name}</span></span>`
    : `<span class="tpin tpin-none"><span class="pin-empty" aria-hidden="true"></span><span><small>${label}</small>None yet</span></span>`;
  const pinRow = (a) => showPins && (Number.isInteger(a.pi) || Number.isInteger(a.po)) ? `<div class="tcard-pins">${pinCell(a.pi, "Indoor")}${pinCell(a.po, "Outdoor")}</div>` : "";
  // A photo a coach uploaded on the roster comes first; Elite cards next (full names only); else the spider logo.
  const photoOf = (a) => a.photo || (fullNames ? uploaded[a.photoKey] || defaults[a.photoKey] || "" : "");

  const count = (b) => archers.filter((a) => a.badge === b).length;
  const divisions = [...new Set(archers.map((a) => a.division).filter(Boolean))].sort();
  const stat = (n, label, cls = "") => `<div class="tstat"><span class="${cls}">${n}</span><small>${label}</small></div>`;
  const chip = (k, label, n, on) => `<button type="button" class="chip" data-f="${k}" aria-pressed="${on}">${label} <span class="chip-n">${n}</span></button>`;

  root.innerHTML = `
    <div class="team-head">
      <div><p class="eyebrow">Our team</p><h1 class="h2">Meet Team SPIDERx</h1>
        <p class="muted">The archers shooting with Team SPIDERx this season.</p></div>
      <div class="tstats">${stat(archers.length, "archers")}${BADGES.map((b) => (count(b) ? stat(count(b), b, "tstat-" + b.toLowerCase()) : "")).join("")}</div>
    </div>
    <div class="team-tools">
      <div class="chips" role="group" aria-label="Show">${chip("all", "All", archers.length, true)}${BADGES.filter(count).map((b) => chip(b, b, count(b), false)).join("")}</div>
      <div class="team-fields">
        ${divisions.length > 1 ? `<label>Division<select id="team-div"><option value="">All divisions</option>${divisions.map((d) => `<option>${esc(d)}</option>`).join("")}</select></label>` : ""}
        <label>Search<input id="team-q" type="search" placeholder="Archer name"></label>
      </div>
    </div>
    <p class="sr-only" id="team-live" aria-live="polite"></p>
    <ul class="team-grid" id="team-grid"></ul>`;

  let filter = "all";
  const grid = document.getElementById("team-grid");
  function render() {
    const q = norm(document.getElementById("team-q").value);
    const div = (document.getElementById("team-div") || {}).value || "";
    const list = archers.filter((a) => (filter === "all" || a.badge === filter) && (!div || a.division === div) && (!q || norm(a.name).includes(q)));
    grid.innerHTML = list.length ? list.map((a) => {
      const src = photoOf(a);
      const detail = [a.division, a.ageClass].filter(Boolean).map(esc).join(" · ");
      return `<li class="tcard">
        ${src ? `<img class="tcard-photo" src="${esc(src)}" alt="" loading="lazy">` : `<div class="tcard-photo tcard-logo" aria-hidden="true"><img src="images/spider-logo.png" alt=""></div>`}
        <div class="tcard-body"><h2 class="tcard-name">${esc(a.name)}</h2>${detail ? `<p class="tcard-detail">${detail}</p>` : ""}<div class="tcard-badges">${badgeHtml(a.badge)}</div>${pinRow(a)}</div>
      </li>`;
    }).join("") : `<li class="muted team-empty">No archers match.</li>`;
    document.getElementById("team-live").textContent = `${list.length} archer${list.length === 1 ? "" : "s"} shown`;
  }
  root.addEventListener("click", (e) => {
    const c = e.target.closest("[data-f]");
    if (!c) return;
    filter = c.dataset.f;
    root.querySelectorAll("[data-f]").forEach((b) => b.setAttribute("aria-pressed", b === c));
    render();
  });
  root.addEventListener("input", render);
  render();
}
main();
