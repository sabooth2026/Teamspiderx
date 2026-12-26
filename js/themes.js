/* Team SPIDERx themes: seasons all year, and big-event themes with a countdown ribbon (then a live ticker).
   Coaches set them in Coaches → Website → Themes (site/themes, public read; field "json"). Loaded on every page.
   The logo, red buttons and player cards never change: a theme sets an accent color, art behind the top of the page,
   and the ribbon. ?theme=<event id | winter | spring | summer | fall> previews one on this device. */
(function () {
  "use strict";
  var DAY = 864e5;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function dots(list, fill, r) { return list.map(function (p) { return '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + (p[2] || r) + '" fill="' + fill + '"' + (p[3] ? ' opacity="' + p[3] + '"' : "") + "/>"; }).join(""); }
  var SNOW = [[40, 30, 2], [110, 80, 1.5], [170, 20, 2.5], [240, 60, 1.5], [300, 25, 2], [350, 90, 1.5], [60, 130, 1.5], [200, 140, 2], [320, 160, 1.5], [420, 40, 2], [470, 110, 1.5], [520, 30, 1.5], [580, 140, 2], [640, 70, 1.5]];
  function burst(x, y, r, c) {
    var s = "";
    for (var i = 0; i < 12; i++) { var a = i * Math.PI / 6, x2 = x + Math.cos(a) * r, y2 = y + Math.sin(a) * r; s += '<line x1="' + (x + Math.cos(a) * r * .25).toFixed(1) + '" y1="' + (y + Math.sin(a) * r * .25).toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) + '" stroke="' + c + '" stroke-width="2.5" stroke-linecap="round"/><circle cx="' + x2.toFixed(1) + '" cy="' + y2.toFixed(1) + '" r="2.5" fill="' + c + '"/>'; }
    return '<g class="th-burst">' + s + "</g>";
  }
  // Art is drawn for a 680×300 box, anchored to the right of the hero; all original (no event logos).
  var P = {
    winter: { emoji: "❄️", a: "#7DD3FC", c1: "#0f2338", c2: "#08111c", art: '<g opacity=".55">' + dots(SNOW, "#cfe6ff", 2) + '</g><path d="M0 270 Q120 250 240 268 T480 262 L680 270 V300 H0Z" fill="#dbeafe" opacity=".1"/>' },
    spring: { emoji: "🌱", a: "#4ADE80", c1: "#173016", c2: "#0c140b", art: '<g fill="#a7f3a0" opacity=".3"><ellipse cx="560" cy="70" rx="22" ry="10" transform="rotate(30 560 70)"/><ellipse cx="620" cy="130" rx="18" ry="8" transform="rotate(-20 620 130)"/><ellipse cx="500" cy="170" rx="20" ry="9" transform="rotate(50 500 170)"/></g><g fill="#f9a8d4" opacity=".45"><circle cx="590" cy="100" r="6"/><circle cx="530" cy="50" r="5"/><circle cx="640" cy="200" r="4"/></g>' },
    summer: { emoji: "☀️", a: "#FBBF24", c1: "#4a2a08", c2: "#1a1206", art: '<circle cx="570" cy="90" r="56" fill="#fbbf24" opacity=".3"/><circle cx="570" cy="90" r="96" fill="#fbbf24" opacity=".07"/><path d="M0 270 L140 236 L250 258 L380 222 L520 252 L680 226 V300 H0Z" fill="#000" opacity=".3"/>' },
    fall: { emoji: "🍂", a: "#F97316", c1: "#3d1a0c", c2: "#170c07", art: '<g opacity=".5"><path d="M540 50 l16 20 -16 20 -16 -20z" fill="#f97316"/><path d="M610 120 l14 18 -14 18 -14 -18z" fill="#dc2626"/><path d="M490 150 l12 16 -12 16 -12 -16z" fill="#eab308"/><path d="M640 50 l10 14 -10 14 -10 -14z" fill="#ea580c"/><path d="M570 210 l12 16 -12 16 -12 -16z" fill="#f59e0b"/></g>' },
    newyear: { emoji: "🎆", a: "#FDE047", c1: "#1e1b4b", c2: "#05040f", rib: "linear-gradient(90deg,#312e81,#1e1b4b)", font: "'Barlow Condensed'",
      art: burst(560, 90, 60, "#fde047") + burst(450, 60, 34, "#f0abfc") + burst(640, 190, 40, "#67e8f9") + burst(380, 170, 26, "#fca5a5") + '<g fill="#fff" opacity=".7">' + dots([[80, 40], [200, 70], [300, 30], [340, 110], [500, 230], [620, 260]], "#fff", 1.5) + "</g>" },
    vegas: { emoji: "🎰", a: "#F0ABFC", c1: "#3b0764", c2: "#0b0414", rib: "linear-gradient(90deg,#3b0764,#701a75)", font: "Monoton",
      art: (function () { var b = ""; for (var x = 400; x <= 640; x += 30) b += '<circle cx="' + x + '" cy="30" r="5" fill="#fde68a"' + ((x / 30) % 2 ? ' opacity=".45"' : "") + '/><circle cx="' + x + '" cy="230" r="5" fill="#fde68a"' + ((x / 30) % 2 ? "" : ' opacity=".45"') + "/>"; for (var y = 60; y <= 200; y += 30) b += '<circle cx="400" cy="' + y + '" r="5" fill="#fde68a"/><circle cx="640" cy="' + y + '" r="5" fill="#fde68a" opacity=".6"/>'; return b; })() +
        '<g fill="none" stroke-width="5"><circle cx="520" cy="130" r="70" stroke="#f0abfc"/><circle cx="520" cy="130" r="48" stroke="#22d3ee"/><circle cx="520" cy="130" r="26" stroke="#fde047"/></g><circle cx="520" cy="130" r="9" fill="#fde047"/><line x1="600" y1="70" x2="526" y2="126" stroke="#fff" stroke-width="4"/><path d="M600 70 l18 -6 -6 18z" fill="#22d3ee"/>' },
    lancaster: { emoji: "🏹", a: "#C9A227", c1: "#16305e", c2: "#060c18", rib: "#13254a",
      art: '<g transform="translate(580 150)"><circle r="190" fill="#f5f5f4" opacity=".14"/><circle r="152" fill="#111" opacity=".35"/><circle r="114" fill="#1d4ed8" opacity=".45"/><circle r="76" fill="#dc2626" opacity=".55"/><circle r="38" fill="#facc15" opacity=".75"/></g><g stroke="#e5e7eb" stroke-width="3"><line x1="582" y1="146" x2="450" y2="40"/><line x1="576" y1="156" x2="440" y2="220"/></g><g opacity=".5">' + dots(SNOW.slice(0, 9), "#fff", 2) + "</g>" },
    nationals: { emoji: "🇺🇸", a: "#FCA5A5", c1: "#0f2a5c", c2: "#040b18", rib: "linear-gradient(90deg,#b91c1c,#1e3a8a)",
      art: '<g opacity=".8"><path d="M330 40 C430 10 520 70 680 30 V62 C520 102 430 42 330 72Z" fill="#dc2626"/><path d="M330 72 C430 42 520 102 680 62 V94 C520 134 430 74 330 104Z" fill="#f8fafc"/><path d="M330 104 C430 74 520 134 680 94 V126 C520 166 430 106 330 136Z" fill="#dc2626"/><path d="M330 136 C430 106 520 166 680 126 V158 C520 198 430 138 330 168Z" fill="#f8fafc"/><path d="M330 168 C430 138 520 198 680 158 V190 C520 230 430 170 330 200Z" fill="#dc2626"/></g><g fill="#fff" opacity=".7"><path d="M60 40 l4 10 11 0 -9 7 3 11 -9 -7 -9 7 3 -11 -9 -7 11 0z"/><path d="M140 80 l3 8 9 0 -7 5 3 9 -8 -6 -8 6 3 -9 -7 -5 9 0z"/><path d="M230 35 l3 8 9 0 -7 5 3 9 -8 -6 -8 6 3 -9 -7 -5 9 0z"/></g>' },
    state: { emoji: "⭐", a: "#FCA5A5", c1: "#991b1b", c2: "#120303", rib: "#7f1d1d", font: "Rye",
      art: '<path d="M430 28 L490 28 L490 92 L520 100 L560 104 L612 112 L626 150 L618 186 L590 204 L560 226 L540 262 L530 286 L506 278 L486 248 L470 222 L446 204 L424 214 L404 196 L392 168 L370 150 L384 140 L430 140 Z" fill="#fff" opacity=".1" stroke="#fff" stroke-opacity=".5" stroke-width="2"/><path d="M510 118 l13 37 39 0 -32 23 12 37 -32 -23 -32 23 12 -37 -32 -23 39 0z" fill="#fff" opacity=".9"/><path d="M0 268 H680" stroke="#fbbf24" stroke-width="2" stroke-dasharray="10 8" opacity=".5"/>' },
    custom: { emoji: "🏹", a: "#FF4D5E", c1: "#3b0a10", c2: "#0a0203", rib: "#5c0a12", art: '<g fill="none" stroke="#fff" opacity=".25"><circle cx="560" cy="140" r="90"/><circle cx="560" cy="140" r="60"/><circle cx="560" cy="140" r="30"/></g><circle cx="560" cy="140" r="9" fill="#fff" opacity=".5"/>' }
  };
  window.SPX_THEME_PRESETS = Object.keys(P);
  function season(d) { var m = d.getMonth(); return m === 11 || m <= 1 ? "winter" : m <= 4 ? "spring" : m <= 7 ? "summer" : "fall"; }
  function parse(s, endOfDay) { if (!s) return null; var d = new Date(String(s).length <= 10 ? s + (endOfDay ? "T23:59:59" : "T00:00:00") : s); return isNaN(d) ? null : d; }
  function pick(cfg, now, force) {
    var evs = (cfg && Array.isArray(cfg.events) ? cfg.events : []).filter(function (e) { return e && e.start; });
    if (force) {
      var f = evs.filter(function (e) { return e.id === force; })[0];
      if (f) return { ev: f };
      if (P[force] && /^(winter|spring|summer|fall)$/.test(force)) return { season: force };
    }
    var best = null;
    evs.forEach(function (e) {
      if (e.on === false) return;
      var st = parse(e.start), en = parse(e.end || e.start, true); if (!st || !en) return;
      var from = st.getTime() - (Number(e.days) || 14) * DAY, to = en.getTime() + (e.after != null ? Number(e.after) : 3) * DAY;
      if (now >= from && now <= to && (!best || st < parse(best.start))) best = e;
    });
    if (best) return { ev: best };
    return cfg && cfg.seasons === false ? null : { season: season(new Date(now)) };
  }
  function fmtRange(e) {
    var st = parse(e.start), en = parse(e.end || e.start, true), o = { month: "short", day: "numeric" };
    if (!st) return "";
    var a = st.toLocaleDateString("en-US", o);
    return en && en.toDateString() !== st.toDateString() ? a + " – " + (en.getMonth() === st.getMonth() ? en.getDate() : en.toLocaleDateString("en-US", o)) : a;
  }
  function two(n) { return n < 10 ? "0" + n : String(n); }
  var timer = null;
  function apply(cfg) {
    var q = null; try { q = new URLSearchParams(location.search).get("theme"); } catch (e) { /* */ }
    var now = Date.now(), ch = pick(cfg, now, q);
    var root = document.documentElement;
    document.querySelectorAll(".th-ribbon,.th-art,.th-clock").forEach(function (n) { n.remove(); });
    if (timer) { clearInterval(timer); timer = null; }
    if (!ch) { delete root.dataset.theme; return; }
    var e = ch.ev, key = e ? (P[e.preset] ? e.preset : "custom") : ch.season, p = P[key];
    var acc = (e && e.color) || p.a;
    root.dataset.theme = key;
    root.style.setProperty("--th-a", acc); root.style.setProperty("--th-1", (e && e.bg) || p.c1); root.style.setProperty("--th-2", p.c2);
    // Art behind the top of the page (homepage hero, My Archers top, page heads).
    var host = document.querySelector(".hero") || document.querySelector("main .page-head");
    if (host) {
      var art = document.createElement("div"); art.className = "th-art"; art.setAttribute("aria-hidden", "true");
      art.innerHTML = '<svg viewBox="0 0 680 300" preserveAspectRatio="xMaxYMin meet">' + p.art + "</svg>" + (e && e.logo ? '<img class="th-logo" src="' + esc(e.logo) + '" alt="">' : "");
      host.classList.add("th-host");
      var shade = host.querySelector(".hero-shade");
      if (shade) shade.after(art); else host.insertBefore(art, host.firstChild);
    }
    if (!e) return;
    // Ribbon across the top of every page: countdown, then LIVE + ticker, then Final.
    var st = parse(e.start), en = parse(e.end || e.start, true);
    var rib = document.createElement("div"); rib.className = "th-ribbon"; rib.style.background = e.rib || p.rib || p.c1;
    var link = e.link ? esc(e.link) : "";
    var header = document.querySelector(".site-header"); (header && header.parentNode ? header.parentNode : document.body).insertBefore(rib, header || document.body.firstChild);
    var isHome = !!document.querySelector(".hero");
    var clock = null;
    if (isHome && document.querySelector(".hero")) {
      clock = document.createElement("div"); clock.className = "th-clock";
      var inner = document.querySelector(".hero .wrap") || document.querySelector(".hero");
      inner.appendChild(clock);
    }
    var lines = [];
    function tickerLines() {
      var L = [].concat(e.ribbon ? [e.ribbon] : [], Array.isArray(e.ticker) ? e.ticker : []).filter(Boolean);
      return L.concat(lines);
    }
    if (e.tid) fetch("https://firestore.googleapis.com/v1/projects/teamspiderx-e6648/databases/(default)/documents/results/" + encodeURIComponent(e.tid))
      .then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
        var j = d && d.fields && d.fields.data && d.fields.data.stringValue; if (!j) return;
        var R = JSON.parse(j); (R.sections || []).forEach(function (s) { (s.rows || []).forEach(function (r) { if (r.rank && r.rank <= 3) lines.push("🏅 " + r.name + " · " + (r.rank === 1 ? "1st" : r.rank === 2 ? "2nd" : "3rd") + " in " + (r.cat || s.name) + (r.total ? " · " + r.total : "")); }); });
        paint();
      }).catch(function () { /* */ });
    function paint() {
      var t = Date.now(), name = esc(e.name || "Big event");
      if (t < st.getTime()) {
        var ms = st.getTime() - t, d = Math.floor(ms / DAY), h = Math.floor(ms % DAY / 36e5), m = Math.floor(ms % 36e5 / 6e4), s = Math.floor(ms % 6e4 / 1e3);
        // Build once; after that only the numbers change (no redraw of the ribbon, so nothing flickers).
        if (!rib.querySelector(".th-cd")) {
          rib.innerHTML = '<div class="wrap th-rib-in"><span>' + p.emoji + " <b>" + name + "</b> · " + esc(fmtRange(e)) + (e.ribbon ? '<span class="th-rib-note"> · ' + esc(e.ribbon) + "</span>" : "") + '</span><span class="th-cd"><span><b data-n="d"></b><i>D</i></span><span><b data-n="h"></b><i>H</i></span><span><b data-n="m"></b><i>M</i></span><span><b data-n="s"></b><i>S</i></span></span>' + (link ? '<a class="th-go" href="' + link + '">Details ›</a>' : "") + "</div>";
          if (clock) clock.innerHTML = '<p class="th-clock-h">' + esc(e.clockLabel || (e.name + " starts in")) + '</p><div class="th-clock-n"><span><b data-n="d"></b><small>Days</small></span><span><b data-n="h"></b><small>Hours</small></span><span><b data-n="m"></b><small>Min</small></span><span class="is-s"><b data-n="s"></b><small>Sec</small></span></div>';
        }
        var vals = { d: String(d), h: two(h), m: two(m), s: two(s) };
        [rib, clock].forEach(function (box) { if (box) box.querySelectorAll("[data-n]").forEach(function (n) { var v = vals[n.getAttribute("data-n")]; if (n.textContent !== v) n.textContent = v; }); });
        if (clock) clock.querySelector('[data-n="d"]').textContent = two(d);
      } else if (t <= en.getTime()) {
        var L = tickerLines(); if (!L.length) L = [p.emoji + " " + (e.name || "") + " is on now. Go SPIDERx!"];
        var run = L.map(esc).join(' <i class="th-dot">•</i> ');
        if (!rib.querySelector(".th-tick")) rib.innerHTML = '<div class="th-rib-in th-live"><span class="th-badge">● LIVE</span><div class="th-tick"><div class="th-tick-run"><span>' + run + '</span><span aria-hidden="true">' + run + "</span></div></div>" + (link ? '<a class="th-go" href="' + link + '">Details ›</a>' : "") + "</div>";
        else rib.querySelector(".th-tick-run").innerHTML = "<span>" + run + '</span><span aria-hidden="true">' + run + "</span>";
        if (clock) clock.innerHTML = '<p class="th-clock-live">' + esc(e.liveLabel || (e.name + " is live")) + "</p>";
      } else {
        rib.innerHTML = '<div class="wrap th-rib-in"><span>' + p.emoji + " <b>" + name + "</b> · " + esc(e.doneLabel || "That's a wrap. Final results are in") + "</span>" + '<a class="th-go" href="' + (link || "results.html") + '">See results ›</a></div>';
        if (clock) clock.remove(), clock = null;
        if (timer) { clearInterval(timer); timer = null; }
      }
    }
    paint();
    timer = setInterval(function () { if (Date.now() < st.getTime()) paint(); else if (!rib.querySelector(".th-tick") || Date.now() > en.getTime()) paint(); }, 1000);
  }
  var CACHE = "spx-themes";
  function go(cfg) { try { apply(cfg); } catch (e) { /* never break the page */ } }
  var cached = null; try { cached = JSON.parse(localStorage.getItem(CACHE) || "null"); } catch (e) { /* */ }
  function start() {
    go(cached || window.SPX_THEMES_DEFAULT || null);
    fetch("https://firestore.googleapis.com/v1/projects/teamspiderx-e6648/databases/(default)/documents/site/themes")
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (doc) {
        var j = doc && doc.fields && doc.fields.json && doc.fields.json.stringValue; if (!j) return;
        if (j === JSON.stringify(cached)) return;
        var d = JSON.parse(j); cached = d; go(d);
        try { localStorage.setItem(CACHE, j); } catch (e) { /* */ }
      }).catch(function () { /* */ });
  }
  window.SPX_THEME_APPLY = function (cfg) { cached = cfg; go(cfg); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
