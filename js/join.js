// Team SPIDERx — online sign-up.
// Step 1: the family fills in archers + parent details and picks monthly or yearly.
// The sign-up is saved to the "signups" collection (anyone can add one; only coaches can read them).
// Step 2: we show the exact OrgMyRange membership to buy and how to pay. A coach then confirms the
// payment in OrgMyRange and adds the archers to the roster from the Coaches page.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, collection, addDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const db = getFirestore(initializeApp(firebaseConfig));
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const ORGMYRANGE = "https://orgmyrange.com/texas_archery/cgi-bin/reservation_login.cgi";
const PRICES = { monthly: [30, 50, 65], yearly: [300, 500, 650] };
const MAX = 3;
const BOWS = ["Compound", "Recurve", "Barebow", "Fixed Pins / Bowhunter", "Not sure yet"];
const thisYear = new Date().getFullYear();

// OrgMyRange membership names, exactly as they appear there.
function membershipName(plan, count) {
  const n = Math.min(Math.max(count, 1), 3);
  return plan === "yearly" ? `New Yearly Team SPIDERx (${n} Archer)` : `New Team SPIDERx (${n} Archer)`;
}

const list = $("#join-archers");
function archerFields(i) {
  return `<fieldset class="join-archer" data-i="${i}">
    <legend>Archer ${i + 1}</legend>
    <div class="join-grid join-grid-archer">
      <label class="jfield"><span>First name</span><input name="first" autocomplete="off" required maxlength="60"></label>
      <label class="jfield"><span>Last name</span><input name="last" autocomplete="off" required maxlength="60"></label>
      <label class="jfield"><span>Birth year</span><input name="birthYear" inputmode="numeric" required pattern="\\d{4}" maxlength="4" placeholder="e.g. 2013"></label>
      <label class="jfield"><span>Bow style</span><select name="bow" required><option value="">Choose…</option>${BOWS.map((b) => `<option>${b}</option>`).join("")}</select></label>
    </div>
    ${i ? `<button type="button" class="link-btn danger join-remove" data-remove="${i}">Remove archer ${i + 1}</button>` : ""}
  </fieldset>`;
}
function archerCount() { return list.querySelectorAll(".join-archer").length; }
function renumber() {
  list.querySelectorAll(".join-archer").forEach((fs, i) => {
    fs.dataset.i = i;
    fs.querySelector("legend").textContent = `Archer ${i + 1}`;
    const rm = fs.querySelector(".join-remove");
    if (rm) { rm.dataset.remove = i; rm.textContent = `Remove archer ${i + 1}`; }
  });
  $("#join-add").hidden = archerCount() >= MAX;
  updatePlan();
}
function addArcher() {
  if (archerCount() >= MAX) return;
  list.insertAdjacentHTML("beforeend", archerFields(archerCount()));
  renumber();
  list.lastElementChild.querySelector("input").focus();
}
list.addEventListener("click", (e) => {
  const rm = e.target.closest("[data-remove]");
  if (!rm) return;
  rm.closest(".join-archer").remove();
  renumber();
  $("#join-add").focus();
});
$("#join-add").addEventListener("click", addArcher);

function currentPlan() { return (document.querySelector('input[name="plan"]:checked') || {}).value || "monthly"; }
function updatePlan() {
  const n = Math.min(archerCount(), 3);
  $("#price-monthly").textContent = `$${PRICES.monthly[n - 1]} a month for 12 months`;
  $("#price-yearly").textContent = `$${PRICES.yearly[n - 1]} paid once for the year`;
  $("#join-membership").textContent = membershipName(currentPlan(), n);
}
document.querySelectorAll('input[name="plan"]').forEach((r) => r.addEventListener("change", updatePlan));

list.innerHTML = archerFields(0);
renumber();

const form = $("#join-form");
const err = $("#join-error");
function fail(msg, el) {
  err.textContent = msg;
  err.hidden = false;
  if (el) el.focus();
}
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  err.hidden = true;
  if ($("#join-website").value) return; // spam trap: real people never see this field
  const archers = [];
  for (const fs of list.querySelectorAll(".join-archer")) {
    const get = (n) => fs.querySelector(`[name="${n}"]`);
    const first = get("first").value.trim(), last = get("last").value.trim();
    const yr = Number(get("birthYear").value.trim());
    if (!first) return fail("Please enter each archer's first name.", get("first"));
    if (!last) return fail("Please enter each archer's last name.", get("last"));
    if (!Number.isInteger(yr) || yr < 1990 || yr > thisYear) return fail("Please enter each archer's birth year, like 2013.", get("birthYear"));
    if (!get("bow").value) return fail("Please choose a bow style for each archer (or \"Not sure yet\").", get("bow"));
    archers.push({ first, last, birthYear: yr, bow: get("bow").value });
  }
  const f = form.elements;
  const parentFirst = f.parentFirst.value.trim(), parentLast = f.parentLast.value.trim();
  const email = f.email.value.trim(), phone = f.phone.value.trim();
  if (!parentFirst || !parentLast) return fail("Please enter the parent or guardian's name.", parentFirst ? f.parentLast : f.parentFirst);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Please enter a valid email address.", f.email);
  if (phone.replace(/\D/g, "").length < 10) return fail("Please enter a mobile phone number.", f.phone);
  if (!f.waiver.checked) return fail("Please read and agree to the registration packet to continue.", f.waiver);

  const plan = currentPlan();
  const membership = membershipName(plan, archers.length);
  const btn = $("#join-submit");
  btn.disabled = true;
  btn.textContent = "Saving…";
  try {
    await addDoc(collection(db, "signups"), {
      archers, parentFirst, parentLast, email, phone, plan, membership,
      waiver: true, photoOk: f.photoOk.checked, textOk: f.textOk.checked,
      status: "pending", source: "website", createdAt: serverTimestamp()
    });
  } catch (ex) {
    btn.disabled = false;
    btn.textContent = "Continue to payment →";
    return fail("Sorry, we couldn't save your sign-up. Please try again, or email IamTeamSPIDERx@gmail.com.", btn);
  }
  showPay({ parentFirst, archers, membership, plan });
});

function showPay({ parentFirst, archers, membership, plan }) {
  const names = archers.map((a) => a.first);
  const who = names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1] : names[0];
  const price = PRICES[plan][Math.min(archers.length, 3) - 1];
  $("#join-step1").hidden = true;
  const pay = $("#join-step2");
  pay.hidden = false;
  $("#pay-title").textContent = `Thanks, ${parentFirst}. Now pay for the membership`;
  $("#pay-lede").textContent = `We've got ${who}'s details. Payment happens in Texas Archery's range system, OrgMyRange.`;
  $("#pay-membership").textContent = membership;
  $("#pay-price").textContent = plan === "yearly" ? `$${price} for the year` : `$${price} a month, 12-month commitment`;
  $("#pay-step4").innerHTML = `Pick <strong>${esc(membership)}</strong> and finish checkout.`;
  document.querySelectorAll(".join-steps li").forEach((li, i) => li.classList.toggle("is-current", i === 1));
  document.querySelector(".join-steps li").classList.add("is-done");
  window.scrollTo({ top: 0 });
  $("#pay-title").focus();
}
$("#pay-print").addEventListener("click", () => window.print());
$("#pay-open").href = ORGMYRANGE;
