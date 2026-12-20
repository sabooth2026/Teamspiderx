/* Footer "Follow" links on every page. Coaches edit them in Coaches → Our Team page → Social media links
   (site/socials, public read). Read with Firestore's REST API so pages don't need the Firebase SDK. */
(function () {
  var box = document.getElementById("spx-socials"), wrap = document.getElementById("spx-follow");
  if (!box || !wrap) return;
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function show(links) {
    links = (links || []).filter(function (l) { return l && l.name && /^https:\/\//i.test(l.url || ""); });
    box.innerHTML = links.map(function (l) { return '<a href="' + esc(l.url) + '" target="_blank" rel="noopener">' + esc(l.name) + "</a>"; }).join("");
    wrap.hidden = !links.length;
  }
  try { var c = localStorage.getItem("spx-socials"); if (c) show(JSON.parse(c)); } catch (e) { /* */ }
  fetch("https://firestore.googleapis.com/v1/projects/teamspiderx-e6648/databases/(default)/documents/site/socials")
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) {
      var j = d && d.fields && d.fields.json && d.fields.json.stringValue;
      var links = j ? JSON.parse(j) : [];
      show(links);
      try { localStorage.setItem("spx-socials", JSON.stringify(links)); } catch (e) { /* */ }
    }).catch(function () { /* keep cached */ });
})();
