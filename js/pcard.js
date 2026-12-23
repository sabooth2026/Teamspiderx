// Team SPIDERx player card (Style B, option 1): a frame in the colour of the archer's highest pin,
// "TEAM SPIDERX" on the photo, Indoor/Outdoor pin chips in the top-right corner, the Team USA star,
// and a nameplate with the bow and jersey. The photo is only the archer, cut out of their background;
// everything else is drawn here, so it stays sharp and updates by itself.
import { PINS, jerseyFor } from "./pins-core.js?v=2";
import { flagImg } from "./states.js?v=1";

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const lvl = (v) => (Number.isInteger(v) && v >= 0 && v <= 10 ? v : -1);
// Lighter edge colour for the frame's shine.
function lighten(hex, amt = 0.45) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return "#9CA3AF";
  const n = parseInt(m[1], 16), mix = (c) => Math.round(c + (255 - c) * amt);
  return `#${[mix(n >> 16), mix((n >> 8) & 255), mix(n & 255)].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}
const BADGE_LEVEL = { Elite: 7, Gold: 9, Platinum: 10 }; // level before any pins are recorded

// Four team levels: Maroon (everyone starts here), Elite Team (Black jersey), Gold Team (Silver pin), Platinum Team (Gold pin).
// Each has its own frame, smoke colours behind the archer, and band across the bottom of the photo.
const TEAMS = {
  maroon:   { name: "", frame: "#7A1430", edge: "#C4466A", base: "#0e0407", s1: "#5e0d22", s2: "#8f1b3c", cut2: -1.45 },
  // Black, with a thin white line around the card (see .pcard-t-elite), like the Elite black jersey.
  elite:    { name: "Elite Team", frame: "#0a0a0a", edge: "#FFFFFF", base: "#040404", s1: "#3a3a3a", s2: "#7a7a7a", cut2: -1.75, band: "rgba(0,0,0,.92)" },
  gold:     { name: "Gold Team", frame: "#B8902F", edge: "#F0D58A", base: "#0c0802", s1: "#8a6a1f", s2: "#e9c770", cut2: -1.45, band: "rgba(176,135,40,.95)" },
  platinum: { name: "Platinum Team", frame: "#9AA3AD", edge: "#F2F4F7", base: "#0b0d10", s1: "#7d8794", s2: "#e8ecf1", cut2: -1.45, band: "rgba(120,130,142,.95)" },
};
export function teamFor(level) {
  return level >= 10 ? "platinum" : level >= 9 ? "gold" : level >= 7 ? "elite" : "maroon";
}
const rgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255].map((v) => v.toFixed(3)); };
let smokeN = 0;
function hash(str) { let h = 7; for (const ch of String(str)) h = (h * 31 + ch.charCodeAt(0)) % 997; return h; }
// Smoke behind the archer: two layers of soft noise in the team's colours, fading out toward the edges.
function smokeSVG(t, seedText) {
  const T = TEAMS[t], id = "sm" + (++smokeN), seed = 1 + hash(seedText);
  const layer = (col, freq, oct, sd, o, op) => {
    const [r, g, b] = rgb(col);
    return `<filter id="${id}f${sd}" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="${oct}" seed="${sd}"/>` +
      `<feColorMatrix type="matrix" values="0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  ${o[0]} 0 0 0 ${o[1]}"/></filter>` +
      `<rect width="100%" height="100%" filter="url(#${id}f${sd})" mask="url(#${id}m)" opacity="${op}"/>`;
  };
  return `<svg class="pcard-smoke" viewBox="0 0 300 300" preserveAspectRatio="none" aria-hidden="true">` +
    `<defs><radialGradient id="${id}g" cx="50%" cy="58%" r="62%"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#fff" stop-opacity=".8"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>` +
    `<mask id="${id}m"><rect width="100%" height="100%" fill="url(#${id}g)"/></mask></defs>` +
    `<rect width="100%" height="100%" fill="${T.base}"/>` +
    layer(T.s1, "0.010 0.016", 4, seed, [2.6, -1.0], 1) + layer(T.s2, "0.016 0.024", 5, seed + 7, [3.0, T.cut2], 0.95) + `</svg>`;
}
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
        full (a whole photo used when there's no cut-out), tag: "li" | "div",
        rec ([{lv: "world" | "national", t: "18m Round · Recurve U18 · 596", y: "2025"}] records the archer holds),
        acc (up to 3 short accomplishment lines; hidden when the archer has records),
        ti (titles from results, see titles.js: when present, records + titles + acc share the 3 lines) } */
// Record lines under the name: world records first.
function recHTML(rec) {
  const list = (Array.isArray(rec) ? rec : []).filter((r) => r && r.t).sort((x, y) => (x.lv === "world" ? 0 : 1) - (y.lv === "world" ? 0 : 1));
  if (!list.length) return "";
  const w = list.filter((r) => r.lv === "world").length, n = list.length - w;
  const tags = [w ? `<span class="pcard-rtag pcard-rtag-w">🌎 World record${w > 1 ? ` ×${w}` : ""}</span>` : "", n ? `<span class="pcard-rtag pcard-rtag-n">★ National record${n > 1 ? ` ×${n}` : ""}</span>` : ""].join("");
  return `<div class="pcard-recs">${tags}<ul>${list.map((r) => `<li><b>${r.lv === "world" ? "World" : "USA"}</b> ${esc(r.t)}${r.y ? ` <i>${esc(r.y)}</i>` : ""}</li>`).join("")}</ul></div>`;
}
// Titles (ti: [{k: "world" | "national" | "hlsr", t}]) from results. When an archer has any, the 3 lines under the
// name are the most important things, in order: world records, world titles, national records, national titles,
// HLSR titles, state titles (only when there is no national title), then the lines a coach typed. Never more than 3.
function topLines(a) {
  const ti = (Array.isArray(a.ti) ? a.ti : []).filter((x) => x && x.t);
  if (!ti.length) return "";
  const rec = (Array.isArray(a.rec) ? a.rec : []).filter((r) => r && r.t);
  const recLine = (r) => ({ ic: r.lv === "world" ? "🌎" : "★", b: r.lv === "world" ? "World Record" : "National Record", t: `${r.t.length > 34 ? r.t.slice(0, 33).trim() + "…" : r.t}${r.y ? " · " + r.y : ""}` });
  const tiLine = (x) => { const i = x.t.indexOf(" · "); return { ic: x.k === "best" ? "🎯" : x.k === "world" && (x.p || 1) === 1 ? "🌎" : x.p === 2 ? "🥈" : x.p === 3 ? "🥉" : "🥇", b: i > 0 ? x.t.slice(0, i) : x.t, t: i > 0 ? x.t.slice(i + 3) : "" }; };
  const acc = (Array.isArray(a.acc) ? a.acc : []).map((t) => String(t || "").trim()).filter(Boolean);
  const wt = (x) => x.k === "world" && (x.p || 1) === 1;
  const lines = [
    ...rec.filter((r) => r.lv === "world").map(recLine), ...ti.filter(wt).map(tiLine),
    ...rec.filter((r) => r.lv !== "world").map(recLine), ...ti.filter((x) => !wt(x) && x.k !== "best").map(tiLine), ...acc.map((t) => ({ ic: "◆", b: "", t })),
    // Best scores only fill the spots that are left (after records, titles and the family's own lines).
    ...ti.filter((x) => x.k === "best").map(tiLine)
  ].slice(0, 3);
  return `<ul class="pcard-acc pcard-titles">${lines.map((l) => `<li><span class="pcard-ic${l.ic === "◆" ? " pcard-dia" : ""}" aria-hidden="true">${l.ic}</span><span>${l.b ? `<b>${esc(l.b)}</b>${l.t ? " · " : ""}` : ""}${esc(l.t.slice(0, 60))}</span></li>`).join("")}</ul>`;
}
// Up to 3 short accomplishment lines under the name. Record holders show their records here instead.
function accHTML(acc) {
  const list = (Array.isArray(acc) ? acc : []).map((t) => String(t || "").trim()).filter(Boolean).slice(0, 3);
  return list.length ? `<ul class="pcard-acc">${list.map((t) => `<li>${esc(t.slice(0, 40))}</li>`).join("")}</ul>` : "";
}
// Tightens the edge of every cut-out: trims the thin light fringe left from the photo's background.
let tightAdded = false;
function addTightFilter() {
  if (tightAdded || typeof document === "undefined") return;
  tightAdded = true;
  const go = () => document.body.insertAdjacentHTML("beforeend",
    '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><filter id="pc-tight" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%">' +
    '<feMorphology in="SourceAlpha" operator="erode" radius="2" result="e"/><feGaussianBlur in="e" stdDeviation="0.6" result="b"/>' +
    '<feComponentTransfer in="b" result="m"><feFuncA type="linear" slope="1.6" intercept="-0.3"/></feComponentTransfer>' +
    '<feComposite in="SourceGraphic" in2="m" operator="in"/></filter></svg>');
  if (document.body) go(); else document.addEventListener("DOMContentLoaded", go);
}
export function pcardHTML(a) {

  const pi = lvl(a.pi), po = lvl(a.po), top = Math.max(pi, po);
  const level = top >= 0 ? top : BADGE_LEVEL[a.badge] ?? -1;
  const team = teamFor(level), T = TEAMS[team];
  const c = T.frame, e = T.edge;
  const sub = [a.sub, T.name].filter(Boolean).map(esc).join(" · ");
  const band = T.name ? `<span class="pcard-team" style="--tb:${T.band}">${esc(T.name)}</span>` : "";
  const chips = [pi >= 0 ? chip("Indoor", pi) : "", po >= 0 ? chip("Outdoor", po) : ""].join("");
  const usaYear = a.usa && a.usa.y ? " " + esc(a.usa.y) : "";
  const pins = [pi >= 0 ? `indoor ${PINS[pi].name}` : "", po >= 0 ? `outdoor ${PINS[po].name}` : ""].filter(Boolean).join(", ");
  const photo = a.cut
    ? `<span class="pcard-title" aria-hidden="true">TEAM SPIDER<b>X</b></span><span class="pcard-cut"${fitStyle(a.fit)}><img src="${esc(a.cut)}" alt="" loading="lazy" draggable="false"></span>`
    : a.full
      ? `<img class="pcard-full" src="${esc(a.full)}" alt="" loading="lazy">`
      : `<span class="pcard-title" aria-hidden="true">TEAM SPIDER<b>X</b></span><span class="pcard-logo" aria-hidden="true"><img src="images/spider-logo.png" alt=""></span>`;
  const tag = a.tag || "li";
  return `<${tag} class="pcard pcard-t-${team}" style="--pc:${c};--pe:${e}">
    <div class="pcard-in">
      <div class="pcard-photo pcard-${team}">${smokeSVG(team, a.name)}${photo}${band}${chips ? `<span class="pcard-chips">${chips}</span>` : ""}${a.usa ? `<img class="pcard-star" src="images/team-usa-star.webp" alt="Team USA${usaYear}" title="Team USA${usaYear}">` : ""}${a.st ? flagImg(a.st, "pcard-flag") : ""}</div>
      <div class="pcard-plate"><h2 class="pcard-name">${esc(a.name)}${a.st ? flagImg(a.st, "pcard-flag-sm") : ""}</h2>${sub ? `<p>${sub}</p>` : ""}${topLines(a) || recHTML(a.rec) || accHTML(a.acc)}${pins ? `<span class="sr-only">Pins: ${pins}</span>` : ""}</div>
    </div></${tag}>`;
}
