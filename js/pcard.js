// Team SPIDERx player card (Style B, option 1): a frame in the colour of the archer's highest pin,
// "TEAM SPIDERX" on the photo, Indoor/Outdoor pin chips in the top-right corner, the Team USA star,
// and a nameplate with the bow and jersey. The photo is only the archer, cut out of their background;
// everything else is drawn here, so it stays sharp and updates by itself.
import { PINS, jerseyFor } from "./pins-core.js?v=1";

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const lvl = (v) => (Number.isInteger(v) && v >= 0 && v <= 10 ? v : -1);
// Lighter edge colour for the frame's shine.
function lighten(hex, amt = 0.45) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return "#9CA3AF";
  const n = parseInt(m[1], 16), mix = (c) => Math.round(c + (255 - c) * amt);
  return `#${[mix(n >> 16), mix((n >> 8) & 255), mix(n & 255)].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}
const BADGE_LEVEL = { Elite: 7, Gold: 9, Platinum: 10 }; // frame colour before any pins are recorded
const chip = (label, i) => {
  const c = PINS[i].color, e = lighten(c);
  return `<span class="pchip" style="--cc:${c};--ce:${e}"><span class="pchip-dot" aria-hidden="true"></span><span><small>${label}</small><b>${esc(PINS[i].name)}</b></span></span>`;
};

// Coach's framing for one archer: zoom (0.6–1.8) and move (x, y as % of the photo box).
export function fitStyle(fit) {
  if (!fit) return "";
  const z = Math.min(1.8, Math.max(0.6, +fit.z || 1)), x = Math.min(45, Math.max(-45, +fit.x || 0)), y = Math.min(45, Math.max(-45, +fit.y || 0));
  return z === 1 && !x && !y ? "" : ` style="transform:translate(${x}%,${y}%) scale(${z})"`;
}

/* a: { name, sub (bow/division), pi, po (pin index or -1), badge, usa (bool or {y}), cut (archer cut-out URL), fit ({z,x,y} coach framing),
        full (a whole photo used when there's no cut-out), tag: "li" | "div" } */
export function pcardHTML(a) {
  const pi = lvl(a.pi), po = lvl(a.po), top = Math.max(pi, po);
  const level = top >= 0 ? top : BADGE_LEVEL[a.badge] ?? -1;
  const c = level >= 0 ? PINS[level].color : "#262626", e = level >= 0 ? lighten(PINS[level].color) : "#4B4B4B";
  const jersey = top >= 0 ? `${jerseyFor(top)} jersey` : a.badge === "Elite" ? "SPIDERx Elite" : a.badge ? `${a.badge}` : "";
  const sub = [a.sub, jersey].filter(Boolean).map(esc).join(" · ");
  const chips = [pi >= 0 ? chip("Indoor", pi) : "", po >= 0 ? chip("Outdoor", po) : ""].join("");
  const usaYear = a.usa && a.usa.y ? " " + esc(a.usa.y) : "";
  const pins = [pi >= 0 ? `indoor ${PINS[pi].name}` : "", po >= 0 ? `outdoor ${PINS[po].name}` : ""].filter(Boolean).join(", ");
  const photo = a.cut
    ? `<span class="pcard-title" aria-hidden="true">TEAM SPIDER<b>X</b></span><span class="pcard-cut"${fitStyle(a.fit)}><img src="${esc(a.cut)}" alt="" loading="lazy" draggable="false"></span>`
    : a.full
      ? `<img class="pcard-full" src="${esc(a.full)}" alt="" loading="lazy">`
      : `<span class="pcard-title" aria-hidden="true">TEAM SPIDER<b>X</b></span><span class="pcard-logo" aria-hidden="true"><img src="images/spider-logo.png" alt=""></span>`;
  const tag = a.tag || "li";
  return `<${tag} class="pcard" style="--pc:${c};--pe:${e}">
    <div class="pcard-in">
      <div class="pcard-photo">${photo}${chips ? `<span class="pcard-chips">${chips}</span>` : ""}${a.usa ? `<img class="pcard-star" src="images/team-usa-star.webp" alt="Team USA${usaYear}" title="Team USA${usaYear}">` : ""}</div>
      <div class="pcard-plate"><h2 class="pcard-name">${esc(a.name)}</h2>${sub ? `<p>${sub}</p>` : ""}${pins ? `<span class="sr-only">Pins: ${pins}</span>` : ""}</div>
    </div></${tag}>`;
}
