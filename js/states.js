/* US states (+ DC) for archer profiles: two-letter code, name, and flag picture.
   State flags are public domain. Flags come from flagcdn.com (w80 PNG, sharp at card size); DC is drawn here. */
export const STATES = [["AL", "Alabama"], ["AK", "Alaska"], ["AZ", "Arizona"], ["AR", "Arkansas"], ["CA", "California"], ["CO", "Colorado"], ["CT", "Connecticut"],
  ["DE", "Delaware"], ["DC", "District of Columbia"], ["FL", "Florida"], ["GA", "Georgia"], ["HI", "Hawaii"], ["ID", "Idaho"], ["IL", "Illinois"], ["IN", "Indiana"],
  ["IA", "Iowa"], ["KS", "Kansas"], ["KY", "Kentucky"], ["LA", "Louisiana"], ["ME", "Maine"], ["MD", "Maryland"], ["MA", "Massachusetts"], ["MI", "Michigan"],
  ["MN", "Minnesota"], ["MS", "Mississippi"], ["MO", "Missouri"], ["MT", "Montana"], ["NE", "Nebraska"], ["NV", "Nevada"], ["NH", "New Hampshire"], ["NJ", "New Jersey"],
  ["NM", "New Mexico"], ["NY", "New York"], ["NC", "North Carolina"], ["ND", "North Dakota"], ["OH", "Ohio"], ["OK", "Oklahoma"], ["OR", "Oregon"], ["PA", "Pennsylvania"],
  ["RI", "Rhode Island"], ["SC", "South Carolina"], ["SD", "South Dakota"], ["TN", "Tennessee"], ["TX", "Texas"], ["UT", "Utah"], ["VT", "Vermont"], ["VA", "Virginia"],
  ["WA", "Washington"], ["WV", "West Virginia"], ["WI", "Wisconsin"], ["WY", "Wyoming"]];
const BY_CODE = new Map(STATES), BY_NAME = new Map(STATES.map(([c, n]) => [n.toLowerCase(), c]));
// "TX", "tx", "Texas", " texas " -> "TX". Anything else -> "".
export function stateCode(v) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  if (BY_CODE.has(s.toUpperCase())) return s.toUpperCase();
  return BY_NAME.get(s.toLowerCase().replace(/\s+/g, " ").replace(/\.$/, "")) || "";
}
export const stateName = (c) => BY_CODE.get(stateCode(c)) || "";
const DC_FLAG = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 20"><rect width="30" height="20" fill="#fff"/><rect y="8" width="30" height="3.2" fill="#E91436"/><rect y="13" width="30" height="3.2" fill="#E91436"/><g fill="#E91436">' +
  [8, 15, 22].map((x) => `<polygon points="${x},2 ${x + .7},4.1 ${x + 2.9},4.1 ${x + 1.1},5.4 ${x + 1.8},7.5 ${x},6.2 ${x - 1.8},7.5 ${x - 1.1},5.4 ${x - 2.9},4.1 ${x - .7},4.1"/>`).join("") + "</g></svg>");
export function flagSrc(c) {
  const k = stateCode(c);
  if (!k) return "";
  return k === "DC" ? DC_FLAG : `https://flagcdn.com/w80/us-${k.toLowerCase()}.png`;
}
// <img> for a state's flag; empty when no state is set.
export function flagImg(c, cls = "") {
  const k = stateCode(c), src = flagSrc(k);
  return src ? `<img class="flag ${cls}" src="${src}" alt="${BY_CODE.get(k)} flag" title="${BY_CODE.get(k)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : "";
}
// <option>s for a state <select>, with the current value selected.
export const stateOptions = (cur) => `<option value="">— No state —</option>` + STATES.map(([c, n]) => `<option value="${c}"${stateCode(cur) === c ? " selected" : ""}>${n}</option>`).join("");
