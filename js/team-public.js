// Team SPIDERx — public "Our team" page.
// Reads the public "site/team" document that coaches publish from the Roster tab. It holds only
// the archers coaches switched on, with their name (as coaches chose to show it), division,
// age class and badge. Photos come from the Elite cards and coach uploads (site/photos).
import { pcardHTML } from "./pcard.js?v=2";
const BASE = "https://firestore.googleapis.com/v1/projects/teamspiderx-e6648/databases/(default)/documents/site/";
const BADGES = ["Elite", "Gold", "Platinum"]; // order for the counts and filter buttons
const RANK = { Platinum: 0, Gold: 1, Elite: 2 }; // order of the cards
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = (v) => String(v ?? "").toLowerCase().normalize("NFD").replace(/[^a-z0-9 ]/g, "");
const getDoc = (id) => fetch(BASE + id).then((r) => (r.ok ? r.json() : null)).catch(() => null);

const lvl = (v) => (Number.isInteger(v) ? v : -1);

async function main() {
  const root = document.getElementById("team-root");
  const [teamDoc, photoDoc, cutDoc] = await Promise.all([getDoc("team"), getDoc("photos"), getDoc("cutouts")]);
  let data = null;
  try { data = JSON.parse(teamDoc.fields.data.stringValue); } catch (e) { /* not published yet */ }
  const showPins = !!(data && data.settings && data.settings.pinsShow && data.settings.pinsTeam !== false);
  // SPIDERx Elite = an Elite/Gold/Platinum badge (badges move up automatically with the Black, Silver and Gold pins).
  const archers = ((data && data.archers) || []).map((a) => {
    const top = showPins ? Math.max(lvl(a.pi), lvl(a.po)) : -1;
    return { ...a, top, elite: BADGES.includes(a.badge) || top >= 7 };
  }).sort((x, y) => (RANK[x.badge] ?? 3) - (RANK[y.badge] ?? 3) || y.top - x.top || x.name.localeCompare(y.name));
  if (!archers.length) {
    root.innerHTML = `<p class="eyebrow">Our team</p><h1 class="h2">Meet Team SPIDERx</h1><p class="muted">The team list is coming soon.</p><a class="team-photo-link" href="photo.html">📷 Parents: send your archer's photo →</a>`;
    return;
  }
  const uploaded = {};
  if (photoDoc && photoDoc.fields) for (const [k, v] of Object.entries(photoDoc.fields)) uploaded[k] = v.stringValue;
  const defaults = window.TEAM_PHOTOS || {};
  // Elite cards print the archer's full name, so they're only used when full names are shown.
  const fullNames = !data.settings || data.settings.nameMode !== "initial";
  // Cut-outs (just the archer, no background or printed name) for the photos coaches have processed.
  let cutMap = {};
  try { cutMap = JSON.parse(cutDoc.fields.data.stringValue) || {}; } catch (e) { /* none yet */ }
  // Photo for a card: a coach upload / approved parent photo first, else the archer's Elite card.
  // A cut-out is used when there is one (it carries no printed name, so it's fine with first-name-only too);
  // otherwise the whole photo (Elite cards only when full names are shown, since they print the full name).
  function photoOf(a) {
    if (a.noPhoto) return {};
    const def = uploaded[a.photoKey] || defaults[a.photoKey] || "";
    // An uploaded photo with no cut-out yet falls back to the archer's built-in card cut-out, so every card matches.
    if (a.photo) return { cut: a.cut || cutMap[a.photo] || (def && cutMap[def]) || "", full: a.photo };
    return { cut: def ? cutMap[def] || "" : "", full: fullNames ? def : "" };
  }

  const nElite = archers.filter((a) => a.elite).length;
  const count = (b) => archers.filter((a) => a.badge === b).length;
  const divisions = [...new Set(archers.map((a) => a.division).filter(Boolean))].sort();
  const stat = (n, label, cls = "") => `<div class="tstat"><span class="${cls}">${n}</span><small>${label}</small></div>`;
  const chip = (k, label, n, on) => `<button type="button" class="chip" data-f="${k}" aria-pressed="${on}">${label} <span class="chip-n">${n}</span></button>`;
  let filter = location.hash === "#elite" && nElite ? "elite" : "all";

  root.innerHTML = `
    <div class="team-head">
      <div><p class="eyebrow">Our team</p><h1 class="h2">Meet Team SPIDERx</h1>
        <p class="muted">Every archer shooting with Team SPIDERx this season${showPins ? ", with their pins" : ""}. SPIDERx Elite archers come first.</p>
        <a class="team-photo-link" href="photo.html">📷 Parents: send your archer's photo →</a></div>
      <div class="tstats">${stat(archers.length, "archers")}${nElite ? stat(nElite, "SPIDERx Elite", "tstat-elite") : ""}</div>
    </div>
    <div class="team-tools">
      <div class="chips" role="group" aria-label="Show">${chip("all", "All", archers.length, filter === "all")}${nElite ? chip("elite", "SPIDERx Elite", nElite, filter === "elite") : ""}${["Platinum", "Gold"].filter(count).map((b) => chip(b, b, count(b), false)).join("")}</div>
      <div class="team-fields">
        ${divisions.length > 1 ? `<label>Division<select id="team-div"><option value="">All divisions</option>${divisions.map((d) => `<option>${esc(d)}</option>`).join("")}</select></label>` : ""}
        <label>Search<input id="team-q" type="search" placeholder="Archer name"></label>
      </div>
    </div>
    <p class="sr-only" id="team-live" aria-live="polite"></p>
    <ul class="team-grid" id="team-grid"></ul>
    <div class="team-key"><span>Card frame = the archer's highest pin${showPins ? ". Indoor and outdoor pins are in the top corner" : ""}.</span><a href="awards.html">How pins and jerseys work →</a></div>`;

  const grid = document.getElementById("team-grid");
  function render() {
    const q = norm(document.getElementById("team-q").value);
    const div = (document.getElementById("team-div") || {}).value || "";
    const list = archers.filter((a) => (filter === "all" || (filter === "elite" && a.elite) || a.badge === filter) && (!div || a.division === div) && (!q || norm(a.name).includes(q)));
    grid.innerHTML = list.length ? list.map((a) => {
      const ph = photoOf(a);
      return pcardHTML({ name: a.name, sub: a.division || a.bow || "", pi: showPins ? lvl(a.pi) : -1, po: showPins ? lvl(a.po) : -1,
        badge: a.badge || (a.top >= 7 ? "Elite" : ""), usa: a.usa, cut: ph.cut, full: ph.full, fit: a.fit });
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
