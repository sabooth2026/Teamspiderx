// "Upcoming events" (homepage: next few, hidden when none; events.html: all): reads the events coaches post in the Coaches area (site/events).
// Shows events switched on whose last day hasn't passed, soonest first.
(function () {
  var list = document.getElementById("events-list");
  if (!list) return;
  var URL = "https://firestore.googleapis.com/v1/projects/teamspiderx-e6648/databases/(default)/documents/site/events?key=AIzaSyA2xh4UNGMyX-t5iH0YsP4FegF72rImK04";
  var MAX = +list.getAttribute("data-max") || 8;
  var section = document.getElementById("events");
  var hideEmpty = list.hasAttribute("data-hide-empty");
  var allLink = document.getElementById("events-all");
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function parse(v) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ""); return m ? { y: +m[1], m: +m[2] - 1, d: +m[3] } : null; }
  function today() { var t = new Date(); return t.getFullYear() + "-" + ("0" + (t.getMonth() + 1)).slice(-2) + "-" + ("0" + t.getDate()).slice(-2); }
  function dateHtml(e) {
    var a = parse(e.start), b = parse(e.end);
    if (!a) return "";
    var txt = MON[a.m] + " " + a.d;
    if (b && e.end !== e.start) txt += b.m === a.m && b.y === a.y ? "–" + b.d : " – " + MON[b.m] + " " + b.d;
    var year = a.y !== new Date().getFullYear() ? '<span class="event-year">' + a.y + "</span>" : "";
    return txt + year;
  }
  function show() { if (section && hideEmpty) section.hidden = false; }
  function empty() {
    if (hideEmpty) { if (section) section.hidden = true; return; }
    list.innerHTML = '<li class="events-empty">New tournaments are coming soon. Check back, or follow us for updates.</li>';
  }
  fetch(URL).then(function (r) { return r.ok ? r.json() : null; }).then(function (doc) {
    var raw = doc && doc.fields && doc.fields.json && doc.fields.json.stringValue;
    var all = [];
    try { all = JSON.parse(raw || "[]"); } catch (e) { all = []; }
    var t = today();
    var items = all.filter(function (e) { return e.show !== false && e.start && (e.end || e.start) >= t; })
      .sort(function (x, y) { return x.start < y.start ? -1 : x.start > y.start ? 1 : 0; });
    // Homepage: the next few, and "Show all upcoming" opens the rest right here.
    var extra = allLink && allLink.tagName === "BUTTON" ? items.length - MAX : 0;
    if (allLink) allLink.hidden = items.length <= MAX;
    if (!extra) items = items.slice(0, MAX);
    if (!items.length) return empty();
    show();
    // Families signed in to My Archers on this browser get "+ My tournaments" (adds it to their trip list).
    var fam = false;
    try { fam = localStorage.getItem("spx-fam") === "1"; } catch (x) { fam = false; }
    list.innerHTML = items.map(function (e, i) {
      var ok = function (u) { return /^https?:\/\//i.test(u || "") ? u : ""; };
      var safeLink = ok(e.link), safeLink2 = ok(e.link2);
      var btn = function (u, label, dflt) { return '<a class="more" href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(label || dflt) + ' →</a>'; };
      return '<li class="event' + (i >= MAX ? ' event-more" hidden' : '"') + '><div class="event-date">' + dateHtml(e) + '</div><div class="event-info"><div class="event-name">' + esc(e.name) + "</div>" +
        (e.place ? '<div class="event-place">' + esc(e.place) + "</div>" : "") +
        (e.notes ? '<div class="event-notes">' + esc(e.notes) + "</div>" : "") + "</div>" +
        (e.org ? '<span class="tag">' + esc(e.org) + "</span>" : "") +
        (safeLink && safeLink2 ? '<span class="event-regs">' + btn(safeLink, e.linkLabel, "Register") + btn(safeLink2, e.link2Label, "Second registration") + "</span>"
          : safeLink || safeLink2 ? btn(safeLink || safeLink2, safeLink ? e.linkLabel : e.link2Label, "Register") : "") +
        (fam && e.id ? '<a class="more event-mine" href="myarchers.html?trip=' + encodeURIComponent(e.id) + '">+ My tournaments</a>' : "") + "</li>";
    }).join("");
    if (extra > 0) {
      allLink.textContent = "Show all " + items.length + " upcoming ↓";
      allLink.onclick = function () {
        var open = allLink.getAttribute("aria-expanded") !== "true";
        list.querySelectorAll(".event-more").forEach(function (li) { li.hidden = !open; });
        allLink.setAttribute("aria-expanded", open);
        allLink.textContent = open ? "Show fewer ↑" : "Show all " + items.length + " upcoming ↓";
      };
    }
  }).catch(empty);
})();
