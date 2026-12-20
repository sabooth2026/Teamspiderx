// Public photo handling for every page that shows archer photos.
// 1. Swaps in photos that coaches uploaded from the Coaches area ("site/photos").
// 2. Photo release: coaches publish scrambled keys ("site/photoblock") for archers whose parents did
//    NOT give a photo release. Any archer photo tagged with a matching data-nk is replaced by the team
//    spider logo. Archer photos stay hidden until this check finishes (at most ~3 seconds).
(function () {
  var BASE = "https://firestore.googleapis.com/v1/projects/teamspiderx-e6648/databases/(default)/documents/site/";
  var KEY = "?key=AIzaSyA2xh4UNGMyX-t5iH0YsP4FegF72rImK04";
  var LOGO = "images/spider-logo.png";
  var root = document.documentElement;
  function done() { root.classList.add("ph-ready"); }
  setTimeout(done, 3000);
  function get(id) { return fetch(BASE + id + KEY).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); }
  function sha256(text) {
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
    });
  }
  function setSrc(el, src) {
    if (el.tagName === "IMG") el.src = src;
    else el.style.backgroundImage = "url('" + src + "')";
  }
  // Show the photo at zoom z (1 = just covers the box) with point x%, y% of the spare room left/top, like background-position.
  function frame(el, x, y, z) {
    var src = el.tagName === "IMG" ? el.src || el.currentSrc : (getComputedStyle(el).backgroundImage.match(/url\(["']?(.*?)["']?\)/) || [])[1];
    if (!src) return;
    if (z <= 1.001) {
      if (el.tagName === "IMG") el.style.objectPosition = x + "% " + y + "%";
      else { el.style.backgroundSize = "cover"; el.style.backgroundPosition = x + "% " + y + "%"; }
      return;
    }
    var im = new Image();
    im.onload = function () {
      if (el.tagName === "IMG") { el.style.backgroundImage = "url('" + src + "')"; el.style.backgroundRepeat = "no-repeat"; el.src = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"; }
      function fit() {
        var W = el.clientWidth, H = el.clientHeight; if (!W || !H) return;
        var sc = Math.max(W / im.naturalWidth, H / im.naturalHeight) * z, dw = im.naturalWidth * sc, dh = im.naturalHeight * sc;
        el.style.backgroundSize = dw + "px " + dh + "px";
        el.style.backgroundPosition = ((W - dw) * x / 100) + "px " + ((H - dh) * y / 100) + "px";
      }
      fit();
      if (window.ResizeObserver) new ResizeObserver(fit).observe(el); else window.addEventListener("resize", fit);
    };
    im.src = src;
  }
  Promise.all([get("photos"), get("photoblock")]).then(function (res) {
    var photos = res[0], block = res[1];
    if (photos && photos.fields) {
      Object.keys(photos.fields).forEach(function (key) {
        var src = photos.fields[key].stringValue;
        if (!src || key.indexOf("__pos") > 0) return;
        document.querySelectorAll('[data-photo="' + key + '"]').forEach(function (el) { setSrc(el, src); });
      });
      // Framing coaches set in Coaches → Website → Photos → Adjust: "x,y,zoom" (x, y 0–100; zoom 1–3).
      Object.keys(photos.fields).forEach(function (k) {
        if (k.slice(-5) !== "__pos") return;
        var p = String(photos.fields[k].stringValue || "").split(",").map(Number);
        if (p.length < 3 || p.some(isNaN)) return;
        document.querySelectorAll('[data-photo="' + k.slice(0, -5) + '"]').forEach(function (el) { frame(el, p[0], p[1], p[2]); });
      });
    }
    var keys = [];
    try { keys = (block.fields.keys.arrayValue.values || []).map(function (v) { return v.stringValue; }); } catch (e) {}
    if (!keys.length || !window.crypto || !crypto.subtle) return done();
    var els = Array.prototype.slice.call(document.querySelectorAll("[data-nk]"));
    return Promise.all(els.map(function (el) {
      return sha256("photo|" + el.getAttribute("data-nk")).then(function (h) {
        if (keys.indexOf(h) === -1) return;
        setSrc(el, LOGO);
        el.classList.add("ph-logo");
        if (el.tagName === "IMG") el.alt = (el.alt || "").replace(/,.*$/, "") + " (no photo)";
      });
    })).then(done, done);
  }).catch(done);
})();
