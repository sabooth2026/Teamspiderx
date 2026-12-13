// Team SPIDERx — archer card maker.
// Turns a parent's waist-up photo into a card like the Elite cards: the archer cut out of their background
// (on-device, with Google's MediaPipe selfie segmentation), placed on a smoky black background, with
// "TEAM SPIDERX" across the top and the archer's name beside their head. Everything runs in the browser.
const MP = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
const MODEL = "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite";
export const CARD = 1080;
let segP = null;

function segmenter() {
  if (!segP) {
    segP = (async () => {
      const v = await import(`${MP}/vision_bundle.mjs`);
      const files = await v.FilesetResolver.forVisionTasks(`${MP}/wasm`);
      return v.ImageSegmenter.createFromOptions(files, {
        baseOptions: { modelAssetPath: MODEL, delegate: "CPU" },
        runningMode: "IMAGE", outputConfidenceMasks: true, outputCategoryMask: false
      });
    })();
    segP.catch(() => { segP = null; });
  }
  return segP;
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("That photo couldn't be opened. Try a JPG or PNG."));
    img.src = typeof src === "string" ? src : URL.createObjectURL(src);
  });
}

// Image drawn onto a canvas no bigger than max (keeps the work fast on phones).
export function toCanvas(img, max = 1600) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  const k = Math.min(1, max / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

// Repeatable "random" numbers so every card's smoke looks the same.
function rng(seed) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }

function drawSmoke(g) {
  g.fillStyle = "#050505";
  g.fillRect(0, 0, CARD, CARD);
  const glow = g.createRadialGradient(CARD / 2, CARD * 0.52, 40, CARD / 2, CARD * 0.52, CARD * 0.5);
  glow.addColorStop(0, "rgba(185,185,185,0.85)");
  glow.addColorStop(0.55, "rgba(110,110,110,0.45)");
  glow.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = glow;
  g.fillRect(0, 0, CARD, CARD);
  const r = rng(7);
  g.save();
  g.filter = "blur(38px)";
  for (let i = 0; i < 46; i++) {
    const a = r() * Math.PI * 2, d = 120 + r() * 360;
    const x = CARD / 2 + Math.cos(a) * d, y = CARD * 0.52 + Math.sin(a) * d * 0.9, rad = 50 + r() * 120;
    g.fillStyle = r() > 0.45 ? `rgba(215,215,215,${0.06 + r() * 0.12})` : `rgba(0,0,0,${0.15 + r() * 0.2})`;
    g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
  }
  g.restore();
  const vig = g.createRadialGradient(CARD / 2, CARD / 2, CARD * 0.38, CARD / 2, CARD / 2, CARD * 0.75);
  vig.addColorStop(0, "rgba(0,0,0,0)");
  vig.addColorStop(1, "rgba(0,0,0,0.92)");
  g.fillStyle = vig;
  g.fillRect(0, 0, CARD, CARD);
}

function spacedText(g, text, x, y, spacing, align) {
  const chars = [...text];
  const widths = chars.map((ch) => g.measureText(ch).width);
  const total = widths.reduce((s, w) => s + w, 0) + spacing * (chars.length - 1);
  let cx = align === "right" ? x - total : align === "center" ? x - total / 2 : x;
  chars.forEach((ch, i) => { g.fillText(ch, cx, y); cx += widths[i] + spacing; });
  return total;
}

async function drawText(g, name, side) {
  try { await Promise.all([document.fonts.load('italic 800 120px "Barlow Condensed"'), document.fonts.load('600 40px "Barlow Condensed"')]); } catch { /* use fallback font */ }
  g.save();
  g.fillStyle = "#FFFFFF";
  g.textBaseline = "alphabetic";
  g.font = 'italic 800 128px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
  g.shadowColor = "rgba(0,0,0,0.5)"; g.shadowBlur = 12;
  const title = "TEAM SPIDERX";
  const tw = g.measureText(title).width;
  g.textAlign = "left";
  g.fillText(title, (CARD - tw) / 2, 150);
  if (name) {
    const n = String(name).toUpperCase();
    let size = 46, gap = 15;
    g.font = `600 ${size}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
    // Long names: shrink until the name fits under the title.
    while (size > 28 && g.measureText(n).width + gap * (n.length - 1) > tw) { size -= 2; gap = Math.max(8, gap - 0.5); g.font = `600 ${size}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`; }
    if (side === "left") spacedText(g, n, (CARD - tw) / 2 + 4, 212, gap, "left");
    else spacedText(g, n, (CARD + tw) / 2 - 4, 212, gap, "right");
  }
  g.restore();
}

// Person mask from the photo: returns {mask canvas (alpha = archer), box, headX}
async function personMask(src) {
  const seg = await segmenter();
  const res = seg.segment(src);
  const m = res.confidenceMasks[0]; // background confidence
  const w = m.width, h = m.height, bg = m.getAsFloat32Array();
  const mc = document.createElement("canvas");
  mc.width = w; mc.height = h;
  const id = mc.getContext("2d").createImageData(w, h);
  let top = h, bottom = 0, left = w, right = 0, count = 0;
  for (let i = 0; i < w * h; i++) {
    const p = Math.max(0, Math.min(1, ((1 - bg[i]) - 0.25) / 0.5));
    id.data[i * 4 + 3] = Math.round(p * 255);
    if (p > 0.5) {
      const x = i % w, y = (i / w) | 0;
      count++;
      if (y < top) top = y; if (y > bottom) bottom = y;
      if (x < left) left = x; if (x > right) right = x;
    }
  }
  res.confidenceMasks.forEach((c) => c.close());
  mc.getContext("2d").putImageData(id, 0, 0);
  // Head centre: average x of the archer in the top 12% of their height.
  let sx = 0, n = 0;
  const band = top + Math.max(4, Math.round((bottom - top) * 0.12));
  for (let y = top; y <= band; y++) for (let x = left; x <= right; x++) if (id.data[(y * w + x) * 4 + 3] > 128) { sx += x; n++; }
  return { mask: mc, w, h, box: { top, bottom, left, right }, coverage: count / (w * h), headX: n ? sx / n : (left + right) / 2 };
}

// Main entry. img: an <img> or canvas. Returns { canvas, cutout, warnings[] }.
export async function makeCard(img, name, { side = "right" } = {}) {
  const src = img instanceof HTMLCanvasElement ? img : toCanvas(img, 1600);
  const out = document.createElement("canvas");
  out.width = out.height = CARD;
  const g = out.getContext("2d");
  drawSmoke(g);
  await drawText(g, name, side);
  const warnings = [];
  let pm = null;
  try { pm = await personMask(src); } catch (e) { warnings.push("The background couldn't be removed on this device, so the photo is used as is."); }
  if (pm && pm.coverage > 0.04) {
    // Archer cut-out at full photo size.
    const k = src.width / pm.w;
    const person = document.createElement("canvas");
    person.width = src.width; person.height = src.height;
    const pg = person.getContext("2d");
    pg.drawImage(src, 0, 0);
    pg.globalCompositeOperation = "destination-in";
    pg.filter = "blur(1.5px)";
    pg.drawImage(pm.mask, 0, 0, src.width, src.height);
    // Fit: top of head at 22% down the card (just under the name), photo bottom (waist) at the card bottom or lower.
    const HEAD = 0.22;
    const top = pm.box.top * k, headX = pm.headX * k;
    let s = (CARD - CARD * HEAD) / (src.height - top);
    const personW = (pm.box.right - pm.box.left) * k * s;
    if (personW > CARD * 0.92) s *= (CARD * 0.92) / personW;
    const dx = CARD / 2 - headX * s, dy = CARD * HEAD - top * s;
    g.drawImage(person, dx, dy, src.width * s, src.height * s);
    if (pm.box.bottom < pm.h * 0.8) warnings.push("The archer looks small in the photo. A closer, waist-up photo will look better.");
    if (pm.box.top < pm.h * 0.02) warnings.push("The top of the head may be cut off. Leave a little space above the head.");
    return { canvas: out, cutout: true, warnings };
  }
  if (pm) warnings.push("We couldn't find the archer in the photo, so it's used as is.");
  // Fallback: the photo itself, centred, under the title area.
  const s = Math.max(CARD / src.width, (CARD * 0.8) / src.height);
  g.drawImage(src, (CARD - src.width * s) / 2, CARD - src.height * s, src.width * s, src.height * s);
  await drawText(g, name, side);
  return { canvas: out, cutout: false, warnings };
}

export function canvasToJpeg(canvas, maxChars = 850000) {
  let q = 0.9, url = canvas.toDataURL("image/jpeg", q);
  while (url.length > maxChars && q > 0.45) { q -= 0.1; url = canvas.toDataURL("image/jpeg", q); }
  return url;
}
export const canvasToBlob = (canvas, q = 0.88) => new Promise((ok, bad) => canvas.toBlob((b) => (b ? ok(b) : bad(new Error("Couldn't save the card"))), "image/jpeg", q));

// Just the archer, cut out of the background (transparent), cropped from the top of the head down to the
// bottom of the photo and centred on the head. Returns { canvas, warnings } or null when no archer is found.
export async function cutout(img, maxH = 1000) {
  const src = img instanceof HTMLCanvasElement ? img : toCanvas(img, 1600);
  const pm = await personMask(src);
  if (!pm || pm.coverage < 0.04) return null;
  const k = src.width / pm.w;
  const person = document.createElement("canvas");
  person.width = src.width; person.height = src.height;
  const pg = person.getContext("2d");
  pg.drawImage(src, 0, 0);
  pg.globalCompositeOperation = "destination-in";
  pg.filter = "blur(1.5px)";
  pg.drawImage(pm.mask, 0, 0, src.width, src.height);
  const pad = Math.round(src.height * 0.02);
  const top = Math.max(0, pm.box.top * k - pad), headX = pm.headX * k;
  const half = Math.max(headX - pm.box.left * k, pm.box.right * k - headX) + pad;
  const w = Math.round(half * 2), h = Math.round(src.height - top);
  const s = Math.min(1, maxH / h);
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(w * s)); out.height = Math.max(1, Math.round(h * s));
  out.getContext("2d").drawImage(person, headX - half, top, w, h, 0, 0, out.width, out.height);
  tightenEdges(out);
  const warnings = [];
  if (pm.box.bottom < pm.h * 0.8) warnings.push("The archer looks small in the photo. A closer, waist-up photo will look better.");
  if (pm.box.top < pm.h * 0.02) warnings.push("The top of the head may be cut off. Leave a little space above the head.");
  return { canvas: out, warnings };
}
// Pull the cut-out's edge in a little and firm it up, so no light fringe from the old background shows.
function tightenEdges(cv) {
  const w = cv.width, h = cv.height, ctx = cv.getContext("2d");
  const img = ctx.getImageData(0, 0, w, h), d = img.data, r = Math.max(1, Math.round(w / 350));
  let a = new Uint8ClampedArray(w * h);
  for (let i = 0; i < w * h; i++) a[i] = d[i * 4 + 3];
  const tmp = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { // erode across
    let m = 255; for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < w) { const v = a[y * w + xx]; if (v < m) m = v; } else m = 0; }
    tmp[y * w + x] = m;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { // erode down
    let m = 255; for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < h) { const v = tmp[yy * w + x]; if (v < m) m = v; } else if (yy < 0) m = 0; }
    a[y * w + x] = m;
  }
  for (let i = 0; i < w * h; i++) d[i * 4 + 3] = Math.max(0, Math.min(255, (a[i] - 64) * 1.45));
  ctx.putImageData(img, 0, 0);
}
// Transparent image file: WebP where the browser can make one, else PNG.
export function cutoutBlob(canvas) {
  return new Promise((ok, bad) => canvas.toBlob((b) => {
    if (b && b.type === "image/webp") return ok(b);
    canvas.toBlob((p) => (p ? ok(p) : bad(new Error("Couldn't save the cut-out"))), "image/png");
  }, "image/webp", 0.88));
}
