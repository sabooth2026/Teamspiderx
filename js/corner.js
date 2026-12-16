/* Coaches Corner (public): locations and coach profiles from site/corner. Coaches edit them on the Coaches page. */
const URL_ = "https://firestore.googleapis.com/v1/projects/teamspiderx-e6648/databases/(default)/documents/site/corner";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => /^https:\/\//i.test(String(u || "")) ? String(u) : "";
const root = document.getElementById("cc-root"), chips = document.getElementById("cc-chips"), counts = document.getElementById("cc-counts");
let data = null, pick = "all";
const fitStyle = (fit) => { const f = fit || {}, n = (v, d, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(+v) ? +v : d)), z = n(f.z, 1, 1, 3), x = n(f.x, 50, 0, 100), y = n(f.y, 50, 0, 100); return `object-position:${x}% ${y}%;transform:scale(${z});transform-origin:${x}% ${y}%`; };

function coachCard(c) {
  const photo = safeUrl(c.photo);
  return `<article class="cc-card">
    <div class="cc-photo">${photo ? `<img src="${esc(photo)}" alt="${esc(c.name)}" loading="lazy" style="${fitStyle(c.fit)}">` : `<span class="cc-initials" aria-hidden="true">${esc(String(c.name || "?").split(/\s+/).map((w) => w[0] || "").join("").slice(0, 2).toUpperCase())}</span>`}
      ${c.head ? `<span class="cc-head">Head coach</span>` : ""}</div>
    <div class="cc-body">
      <div><h3>${esc(c.name)}</h3>${c.role ? `<p class="cc-role">${esc(c.role)}</p>` : ""}</div>
      ${(c.bows || []).length ? `<div class="cc-bows">${c.bows.map((b) => `<span>${esc(b)}</span>`).join("")}</div>` : ""}
      ${c.cert || c.since ? `<ul class="cc-facts">${c.cert ? `<li>🎯 ${esc(c.cert)}</li>` : ""}${c.since ? `<li>📅 Coaching since ${esc(c.since)}</li>` : ""}</ul>` : ""}
      ${c.bio ? `<p class="cc-bio">${esc(c.bio)}</p>` : ""}
      <a class="cc-ask" href="join.html">Ask about lessons →</a>
    </div></article>`;
}
function render() {
  const locs = data.locations || [];
  const shown = (data.coaches || []).filter((c) => c.show && c.name).sort((a, b) => (b.head ? 1 : 0) - (a.head ? 1 : 0) || (a.order || 99) - (b.order || 99) || String(a.name).localeCompare(b.name));
  const bows = new Set(shown.flatMap((c) => c.bows || []));
  counts.innerHTML = !shown.length ? "" : [[locs.length, locs.length === 1 ? "location" : "locations"], [shown.length, shown.length === 1 ? "coach" : "coaches"], [bows.size, "bow styles"]]
    .map(([n, t]) => `<div class="cc-count"><strong>${n}</strong><span>${t}</span></div>`).join("");
  chips.innerHTML = locs.length > 1 ? [["all", "All locations"], ...locs.map((l) => [l.id, l.name])]
    .map(([id, n]) => `<button type="button" class="chip" data-loc="${esc(id)}" aria-pressed="${pick === id}">${esc(n)}</button>`).join("") : "";
  const list = locs.filter((l) => pick === "all" || l.id === pick);
  root.innerHTML = list.map((l) => {
    const cs = shown.filter((c) => c.loc === l.id), map = safeUrl(l.map);
    return `<section class="cc-loc" id="loc-${esc(l.id)}">
      <div class="cc-loc-head"><div>${l.city ? `<p class="cc-city">📍 ${esc(l.city)}</p>` : ""}<h2>${esc(l.name)}</h2></div>
        <div class="cc-loc-meta">${l.times ? `<span><strong>Practice</strong> · ${esc(l.times)}</span>` : ""}${map ? `<a href="${esc(map)}" target="_blank" rel="noopener">Directions →</a>` : ""}</div></div>
      ${cs.length ? `<div class="cc-grid">${cs.map(coachCard).join("")}</div>` : `<p class="muted">Coach profiles for ${esc(l.name)} are coming soon.</p>`}
    </section>`;
  }).join("") || `<p class="muted">Coach profiles are coming soon.</p>`;
}
chips.addEventListener("click", (e) => {
  const b = e.target.closest("[data-loc]"); if (!b) return;
  pick = b.dataset.loc; render();
});
fetch(URL_).then((r) => r.ok ? r.json() : null).then((d) => {
  try { data = JSON.parse(d.fields.data.stringValue); } catch { data = { locations: [], coaches: [] }; }
  render();
}).catch(() => { root.innerHTML = `<p class="muted">Coach profiles are coming soon.</p>`; });
