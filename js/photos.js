// Swaps in photos that coaches uploaded from the Coaches area.
// Reads the public "site/photos" document through Firestore's REST API (no login needed).
(function () {
  var url = "https://firestore.googleapis.com/v1/projects/teamspiderx-e6648/databases/(default)/documents/site/photos?key=AIzaSyA2xh4UNGMyX-t5iH0YsP4FegF72rImK04";
  fetch(url).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    if (!d || !d.fields) return;
    Object.keys(d.fields).forEach(function (key) {
      var src = d.fields[key].stringValue;
      if (!src) return;
      document.querySelectorAll('[data-photo="' + key + '"]').forEach(function (el) {
        if (el.tagName === "IMG") el.src = src;
        else el.style.backgroundImage = "url('" + src + "')";
      });
    });
  }).catch(function () {});
})();
