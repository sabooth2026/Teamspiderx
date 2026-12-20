/* Team SPIDERx prices on Membership & prices, About and Join. Coaches edit them in Coaches → Website → Prices
   (site/pricing, public read; field "json"). Read with Firestore's REST API; the page's built-in copy shows until then. */
(function () {
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function money(n) { n = Number(n); return "$" + (n % 1 ? n.toFixed(2) : String(n)); }
  function apply(d) {
    if (!d || !Array.isArray(d.monthly)) return;
    document.querySelectorAll("[data-price]").forEach(function (el) {
      var k = el.getAttribute("data-price"), arr = k[0] === "m" ? d.monthly : d.yearly, v = arr[+k.slice(1)];
      if (v != null && v !== "") el.textContent = money(v);
    });
    document.querySelectorAll('[data-pr^="t"]').forEach(function (el) { var t = (d.tiers || [])[+el.getAttribute("data-pr").slice(1)]; if (t) el.textContent = t; });
    var root = document.getElementById("pricing-root");
    if (!root) return;
    var list = function (id, items) { var u = document.getElementById(id); if (u && Array.isArray(items)) u.innerHTML = items.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join(""); };
    list("pr-team", d.team); list("pr-local", d.local);
    var tiers = document.getElementById("pr-tiers");
    if (tiers) tiers.innerHTML = (d.tiers || []).map(function (t, i) {
      var m = d.monthly[i], y = d.yearly[i], save = (Number(m) || 0) * 12 - (Number(y) || 0);
      return '<article class="pr-tier"><h3>' + esc(t) + "</h3>" +
        (m !== "" && m != null ? '<div class="pr-row"><span>Monthly</span><strong>' + money(m) + "<small>/mo</small></strong></div>" : "") +
        (y !== "" && y != null ? '<div class="pr-row pr-year"><span>Yearly</span><strong>' + money(y) + "<small>/yr</small></strong></div>" : "") +
        '<p class="pr-save">' + (m && y && save > 0 ? "Pay yearly and save " + money(save) : "") + "</p></article>";
    }).join("");
    var note = document.getElementById("pr-note"); if (note) note.textContent = d.note || "";
  }
  try { var c = localStorage.getItem("spx-pricing"); if (c) apply(JSON.parse(c)); } catch (e) { /* */ }
  fetch("https://firestore.googleapis.com/v1/projects/teamspiderx-e6648/databases/(default)/documents/site/pricing")
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (doc) {
      var j = doc && doc.fields && doc.fields.json && doc.fields.json.stringValue;
      if (!j) return;
      var d = JSON.parse(j); apply(d);
      try { localStorage.setItem("spx-pricing", j); } catch (e) { /* */ }
    }).catch(function () { /* keep built-in */ });
})();
