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
  Promise.all([get("photos"), get("photoblock")]).then(function (res) {
    var photos = res[0], block = res[1];
    if (photos && photos.fields) {
      Object.keys(photos.fields).forEach(function (key) {
        var src = photos.fields[key].stringValue;
        if (!src) return;
        document.querySelectorAll('[data-photo="' + key + '"]').forEach(function (el) { setSrc(el, src); });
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
