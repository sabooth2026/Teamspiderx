// Team SPIDERx: a count on the "Coaches" menu link, on every page, when a coach is signed in on this device.
// Loaded only after the Coaches page has marked this browser as a coach's (localStorage "spx-coach").
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, collection, query, where, getCountFromServer } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app), db = getFirestore(app);
const count = (coll, field, op, val) => getCountFromServer(query(collection(db, coll), where(field, op, val)))
  .then((s) => s.data().count).catch(() => 0);

onAuthStateChanged(auth, async (user) => {
  if (!user) { try { localStorage.removeItem("spx-coach"); } catch { /* */ } return; }
  const parts = await Promise.all([
    count("accessreqs", "status", "==", "pending"),
    count("signups", "status", "in", ["pending", "paid", "verify"]),
    count("pinclaims", "status", "==", "pending"),
    count("photosubs", "status", "==", "pending"),
    count("eventreqs", "status", "==", "pending"),
    count("tourreqs", "status", "==", "pending")
  ]);
  const n = parts.reduce((t, x) => t + x, 0);
  document.querySelectorAll(".nav-coaches").forEach((a) => {
    a.querySelector(".nav-dot")?.remove();
    if (!n) return;
    const dot = document.createElement("span");
    dot.className = "nav-dot";
    dot.textContent = n > 99 ? "99+" : String(n);
    dot.setAttribute("aria-label", `${n} waiting for a coach`);
    a.appendChild(dot);
  });
});
