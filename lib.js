'use strict';
// Shared by the family app (index.html) and the guest page (guest.html).
const $ = s => document.querySelector(s);
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const DAYS = 3, DAY = 864e5;
const STATES = 'Texas,Alabama,Alaska,Arizona,Arkansas,California,Colorado,Connecticut,Delaware,Florida,Georgia,Hawaii,Idaho,Illinois,Indiana,Iowa,Kansas,Kentucky,Louisiana,Maine,Maryland,Massachusetts,Michigan,Minnesota,Mississippi,Missouri,Montana,Nebraska,Nevada,New Hampshire,New Jersey,New Mexico,New York,North Carolina,North Dakota,Ohio,Oklahoma,Oregon,Pennsylvania,Rhode Island,South Carolina,South Dakota,Tennessee,Utah,Vermont,Virginia,Washington,West Virginia,Wisconsin,Wyoming'.split(',');
const MAKES = 'Acura,Audi,BMW,Buick,Cadillac,Chevrolet,Chrysler,Dodge,Ford,Genesis,GMC,Honda,Hyundai,Infiniti,Jaguar,Jeep,Kia,Land Rover,Lexus,Lincoln,Mazda,Mercedes-Benz,Mini,Mitsubishi,Nissan,Porsche,Ram,Subaru,Tesla,Toyota,Volkswagen,Volvo'.split(',');
const COLORS = ',Beige,Black,Blue,Brown,Gold,Gray,Green,Maroon,Orange,Pink,Purple,Red,Silver,Tan,White,Yellow,Other'.split(',');
const load = (k, d) => { try { return JSON.parse(localStorage.getItem('guestpass.' + k)) ?? d; } catch { return d; } };
const store = (k, v) => { try { v == null ? localStorage.removeItem('guestpass.' + k) : localStorage.setItem('guestpass.' + k, JSON.stringify(v)); } catch { /* private mode */ } };
const cleanPlate = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
const rid = (n = 16) => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const when = t => new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const carDesc = c => [c.color, c.make, c.model].filter(Boolean).join(' ');
function plateEl(c) { const p = el('span', 'plate'); p.append(el('small', '', c.state || 'Texas'), cleanPlate(c.plate)); return p; }
async function ringBell(url, what) {
  let t; try { t = await (await fetch(url, { method: 'POST', body: what })).text(); } catch { throw new Error('Could not reach the robot. Check your connection and try again.'); }
  if (t === 'ok') return;
  throw new Error(t === 'busy' ? 'Too many requests this hour. Try again later.' : /^github 40[134]/.test(t) ? 'The robot’s GitHub token needs replacing.' : 'The robot did not start.');
}

// ---- reading a plate from a photo, entirely on this device ----
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
let reader;
function loadReader() {
  return reader ||= (async () => {
    await new Promise((ok, no) => { const s = el('script'); s.src = ORT + 'ort.wasm.min.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
    ort.env.wasm.wasmPaths = ORT; ort.env.wasm.numThreads = 1;
    const [find, read] = await Promise.all([['find', 3], ['read', 2]].map(async ([m, n]) => {
      const parts = await Promise.all(Array.from({ length: n }, async (_, i) => { const r = await fetch(`models/plate-${m}.${i + 1}.bin`); if (!r.ok) throw new Error('model'); return r.arrayBuffer(); }));
      return ort.InferenceSession.create(new Uint8Array(await new Blob(parts).arrayBuffer()));
    }));
    return { find, read };
  })().catch(e => { reader = null; throw e; });
}
function canvas(w, h) { const c = el('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; return [c, x]; }
async function readPlate(file) {
  const [m, img] = await Promise.all([loadReader(), createImageBitmap(file, { imageOrientation: 'from-image' })]);
  const k = Math.min(1, 2000 / Math.max(img.width, img.height)), W = Math.round(img.width * k), H = Math.round(img.height * k);
  const [src, sx] = canvas(W, H); sx.drawImage(img, 0, 0, W, H); img.close();
  const S = 384, r = Math.min(S / W, S / H), w = Math.round(W * r), h = Math.round(H * r), dx = (S - w) / 2, dy = (S - h) / 2;
  const [, bx] = canvas(S, S); bx.fillStyle = 'rgb(114,114,114)'; bx.fillRect(0, 0, S, S); bx.drawImage(src, dx, dy, w, h);
  const px = bx.getImageData(0, 0, S, S).data, t = new Float32Array(3 * S * S);
  for (let i = 0; i < S * S; i++) for (let c = 0; c < 3; c++) t[c * S * S + i] = px[i * 4 + c] / 255;
  const boxes = (await m.find.run({ images: new ort.Tensor('float32', t, [1, 3, S, S]) }))[m.find.outputNames[0]];
  let best = null;
  for (let i = 0; i < boxes.dims[0]; i++) {
    const [, x1, y1, x2, y2, , score] = boxes.data.slice(i * 7, i * 7 + 7);
    if (score >= .4 && (!best || (x2 - x1) * score > best.v)) best = { v: (x2 - x1) * score, x: (x1 - dx) / r, y: (y1 - dy) / r, w: (x2 - x1) / r, h: (y2 - y1) / r };
  }
  if (!best) return null;
  const x = Math.max(0, best.x), y = Math.max(0, best.y), cw = Math.min(W - x, best.w), ch = Math.min(H - y, best.h);
  const [, px2] = canvas(128, 64); px2.drawImage(src, x, y, cw, ch, 0, 0, 128, 64);
  const d = px2.getImageData(0, 0, 128, 64).data, u = new Uint8Array(128 * 64 * 3);
  for (let i = 0; i < 128 * 64; i++) for (let c = 0; c < 3; c++) u[i * 3 + c] = d[i * 4 + c];
  const out = (await m.read.run({ input: new ort.Tensor('uint8', u, [1, 64, 128, 3]) })).plate.data, A = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_';
  let text = ''; for (let s = 0; s < 10; s++) { const row = out.slice(s * 37, s * 37 + 37); text += A[row.indexOf(Math.max(...row))]; }
  const [crop, cx] = canvas(Math.min(480, Math.round(cw * 1.2)), Math.min(480, Math.round(cw * 1.2)) * (ch * 1.3) / (cw * 1.2) | 0);
  cx.drawImage(src, x - cw * .1, y - ch * .15, cw * 1.2, ch * 1.3, 0, 0, crop.width, crop.height);
  return { plate: cleanPlate(text), picture: crop.toDataURL('image/jpeg', .85) };
}
// One button that offers both the camera and the photo library (the phone shows the choice).
function photoButton(btn, input, done, fail) {
  btn.onclick = () => input.click();
  input.onchange = async () => {
    const f = input.files[0]; input.value = ''; if (!f) return;
    const label = btn.textContent; btn.disabled = true; btn.textContent = 'Reading plate';
    try { const r = await readPlate(f); r && r.plate.length > 1 ? done(r) : fail('No plate found in that photo. Try closer and straight on, or type it in.'); }
    catch { fail('That photo could not be read. Try another, or type the plate in.'); }
    btn.disabled = false; btn.textContent = label;
  };
}

// ---- live search: closest matches first, forgiving look-alikes such as O/0 and I/1 ----
const alike = s => s.replace(/[OQD]/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2').replace(/G/g, '6');
function gap(q, s) { // fewest typos needed to find q somewhere inside s
  let row = new Array(s.length + 1).fill(0);
  for (let i = 1; i <= q.length; i++) { const next = [i]; for (let j = 1; j <= s.length; j++) next[j] = Math.min(row[j - 1] + (q[i - 1] !== s[j - 1]), row[j] + 1, next[j - 1] + 1); row = next; }
  return Math.min(...row);
}
function matchScore(c, query) {
  const q = query.trim().toLowerCase(), qp = cleanPlate(q), plate = cleanPlate(c.plate), words = (c.name + ' ' + carDesc(c)).toLowerCase();
  if (qp && plate.startsWith(qp)) return 0;
  if (words.startsWith(q) || words.includes(' ' + q)) return 1;
  if (qp && plate.includes(qp)) return 2;
  if (words.includes(q)) return 3;
  if (qp && alike(plate).includes(alike(qp))) return 4;
  if (q.length < 3) return Infinity;
  const allowed = Math.floor(q.length / 3), g = Math.min(qp ? gap(alike(qp), alike(plate)) : 9, gap(q, words));
  return g <= allowed ? 5 + g : Infinity;
}
