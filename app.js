'use strict';
const $ = s => document.querySelector(s);
const STATES = 'Texas,Alabama,Alaska,Arizona,Arkansas,California,Colorado,Connecticut,Delaware,Florida,Georgia,Hawaii,Idaho,Illinois,Indiana,Iowa,Kansas,Kentucky,Louisiana,Maine,Maryland,Massachusetts,Michigan,Minnesota,Mississippi,Missouri,Montana,Nebraska,Nevada,New Hampshire,New Jersey,New Mexico,New York,North Carolina,North Dakota,Ohio,Oklahoma,Oregon,Pennsylvania,Rhode Island,South Carolina,South Dakota,Tennessee,Utah,Vermont,Virginia,Washington,West Virginia,Wisconsin,Wyoming'.split(',');
const COLORS = ',Beige,Black,Blue,Brown,Gold,Gray,Green,Maroon,Orange,Pink,Purple,Red,Silver,Tan,White,Yellow,Other'.split(',');
const K = 'guestpass.', DAY = 864e5;
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(K + k)) ?? d; } catch { return d; } };
const store = (k, v) => { try { localStorage.setItem(K + k, JSON.stringify(v)); } catch { notice('This browser is not letting the app save.'); } };
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const cleanPlate = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const uid = () => [...crypto.getRandomValues(new Uint8Array(6))].map(b => b.toString(16).padStart(2, '0')).join('');

// Shared between devices when signed in: {cars:{id:car}, me:{}}. "u" is when a record last changed.
let data = load('data', { cars: {}, me: { u: 0 } });
let robot = load('robot', {}); // token and key: this device only, never synced
let picked = new Set(), editing = null, user = null, ref = null;
const cars = () => Object.values(data.cars).filter(c => !c.del);

function notice(t) { $('#notice').textContent = t || ''; $('#notice').hidden = !t; }
function merge(a, b) {
  const out = { cars: { ...(a.cars || {}) }, me: a.me || { u: 0 } };
  for (const [id, c] of Object.entries(b?.cars || {})) if (!out.cars[id] || (c.u || 0) > (out.cars[id].u || 0)) out.cars[id] = c;
  if ((b?.me?.u || 0) > (out.me.u || 0)) out.me = b.me;
  return out;
}
function save() { store('data', data); draw(); if (ref) ref.set(data).catch(() => notice('Saved here, but syncing failed. It will retry next time.')); }
function touch(id, patch) { if (!data.cars[id]) return; data.cars[id] = { ...data.cars[id], ...patch, u: Date.now() }; save(); }

const when = t => new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
function status(c) {
  const l = c.last;
  if (l) {
    const end = l.at + l.days * DAY;
    if (l.state === 'working') return Date.now() - l.at > 15 * 6e4 ? ['warn', 'No answer. Check your email'] : ['', 'Registering, about a minute'];
    if (l.state === 'requested' && end > Date.now()) return ['ok', 'Requested until ' + when(end)];
    if (l.state === 'unsure') return ['warn', 'Not sure it went through. Check your email'];
    if (l.state === 'blocked') return ['bad', 'The parking site blocked the robot'];
    if (l.state === 'badkey') return ['bad', 'Robot key does not match'];
    if (l.state === 'failed') return ['bad', 'Did not go through. Try again'];
    if (l.state === 'practice') return ['', 'Practice run worked'];
  }
  if (c.note) return ['warn', c.note];
  return ['', [c.color, c.make, c.model].filter(Boolean).join(' ') || 'Ready'];
}
function plateEl(c) { const p = el('span', 'plate'); p.append(el('small', '', c.state || 'Texas'), cleanPlate(c.plate)); return p; }
function draw() {
  const q = $('#search').value.trim().toLowerCase(), ul = $('#list'); ul.textContent = '';
  const rows = cars().filter(c => (c.name + ' ' + c.plate).toLowerCase().includes(q)).sort((a, b) => (b.last?.at || 0) - (a.last?.at || 0) || a.name.localeCompare(b.name));
  for (const c of rows) {
    const li = el('li', picked.has(c.id) ? 'on' : ''), b = el('button', 'pick'), [k, t] = status(c);
    b.setAttribute('aria-pressed', picked.has(c.id));
    b.append(plateEl(c), el('span', 'who', c.name), el('span', 'sub ' + k, t));
    b.onclick = () => { picked.has(c.id) ? picked.delete(c.id) : picked.add(c.id); draw(); };
    const e = el('button', 'edit', 'Edit'); e.setAttribute('aria-label', 'Edit ' + c.name); e.onclick = () => openCar(c);
    li.append(b, e); ul.append(li);
  }
  if (!rows.length) ul.append(el('li', 'empty', q ? 'No one matches that.' : 'No cars yet. Add one, or import your list from Settings.'));
  for (const id of picked) if (!data.cars[id] || data.cars[id].del) picked.delete(id);
  $('#bar').hidden = !picked.size;
  $('#btnGo').textContent = `Register ${picked.size} ${picked.size === 1 ? 'car' : 'cars'}`;
}

function openCar(c) {
  editing = c || null; const f = $('#fCar'); f.reset();
  $('#carTitle').textContent = c ? 'Edit car' : 'Add car'; $('#btnDel').hidden = !c;
  if (c) for (const k of ['name', 'plate', 'state', 'make', 'model', 'color']) f.elements[k].value = c[k] || (k === 'state' ? 'Texas' : '');
  f.elements.vanity.checked = !!c?.vanity; $('#dlgCar').showModal();
}
$('#fCar').onsubmit = e => {
  const f = e.target.elements, plate = cleanPlate(f.plate.value);
  if (!plate) { e.preventDefault(); f.plate.focus(); return; }
  const id = editing?.id || uid(), c = { ...(editing || {}), id, plate, vanity: f.vanity.checked, u: Date.now() };
  for (const k of ['name', 'state', 'make', 'model', 'color']) c[k] = f[k].value.trim();
  delete c.note; data.cars[id] = c; save();
};
$('#btnDel').onclick = () => { data.cars[editing.id] = { id: editing.id, del: true, u: Date.now() }; $('#dlgCar').close(); save(); };

// ---- the robot ----
const toB64 = b => btoa(String.fromCharCode(...new Uint8Array(b)));
const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function seal(obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey('raw', fromB64(robot.key), 'AES-GCM', false, ['encrypt']);
  return toB64(iv) + '.' + toB64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj))));
}
const gh = (path, opt = {}) => fetch(`https://api.github.com/repos/${robot.repo}/actions/${path}`, { cache: 'no-store', ...opt, headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + robot.token } });
function missing() {
  if (!['name', 'phone', 'email', 'unit', 'site'].every(k => data.me[k])) return 'Fill in your details in Settings first.';
  if (!robot.repo || !robot.token || !robot.key) return 'Finish the Robot section in Settings first.';
  return '';
}
async function send(c, days, practice) {
  const id = uid();
  touch(c.id, { last: { at: Date.now(), days, state: 'working', id, practice: !!practice } });
  try {
    const { name, phone, email, unit, site } = data.me;
    const payload = await seal({ ts: Date.now(), practice: !!practice, days, site, me: { name, phone, email, unit }, car: { name: c.name, plate: c.plate, vanity: !!c.vanity, state: c.state, make: c.make, model: c.model, color: c.color } });
    const r = await gh('workflows/register.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: 'main', inputs: { id, payload } }) });
    if (!r.ok) throw new Error(r.status === 401 ? 'GitHub did not accept the token. Make a new one in Settings.' : r.status === 404 || r.status === 403 ? 'The token cannot reach that repo. Check the repo name and token permissions.' : 'GitHub answered with error ' + r.status + '.');
  } catch (e) { touch(c.id, { last: { ...data.cars[c.id].last, state: 'failed' } }); notice(e.message === 'Failed to fetch' ? 'No connection. Nothing was sent.' : e.message); }
  watch();
}
let timer;
async function watch() {
  clearTimeout(timer);
  const wait = cars().filter(c => c.last?.state === 'working' && Date.now() - c.last.at < 15 * 6e4);
  if (!wait.length || !robot.token) return draw();
  try {
    const { workflow_runs: runs = [] } = await (await gh('runs?event=workflow_dispatch&per_page=30')).json();
    for (const c of wait) {
      const run = runs.find(r => r.display_title === 'pass ' + c.last.id);
      if (run?.status !== 'completed') continue;
      const { jobs = [] } = await (await gh(`runs/${run.id}/jobs`)).json();
      const hit = jobs.flatMap(j => j.steps || []).find(s => s.name.startsWith('result:') && s.conclusion === 'success');
      touch(c.id, { last: { ...c.last, state: hit ? hit.name.slice(7) : 'failed' } });
    }
  } catch { /* try again below */ }
  timer = setTimeout(watch, 5000);
}
$('#btnGo').onclick = () => {
  const m = missing(); if (m) { notice(m); scrollTo(0, 0); return; }
  const list = [...picked].map(id => data.cars[id]), days = +$('[name=days]:checked').value;
  $('#askN').textContent = `${list.length === 1 ? '1 car' : list.length + ' cars'} for ${days === 1 ? '1 day' : days + ' days'}`;
  $('#askList').replaceChildren(...list.map(c => { const li = el('li'); li.append(plateEl(c), el('span', 'who', c.name + (c.vanity ? ' (vanity plate)' : ''))); return li; }));
  $('#btnConfirm').onclick = () => { $('#dlgAsk').close(); picked.clear(); notice(''); list.forEach(c => send(c, days)); };
  $('#dlgAsk').showModal();
};

// ---- settings ----
function readSettings() {
  const f = $('#fSet').elements, me = {};
  for (const k of ['name', 'phone', 'email', 'unit', 'site']) me[k] = f[k].value.trim();
  if (Object.keys(me).some(k => me[k] !== (data.me[k] || ''))) data.me = { ...me, u: Date.now() };
  robot.repo = f.repo.value.trim(); robot.token = f.token.value.trim(); store('robot', robot); save();
}
function openSettings() {
  const f = $('#fSet').elements;
  for (const k of ['name', 'phone', 'email', 'unit', 'site']) f[k].value = data.me[k] || '';
  const [owner, , , ] = location.hostname.split('.'), guess = location.hostname.endsWith('.github.io') ? owner + '/' + location.pathname.split('/')[1] : '';
  f.repo.value = robot.repo || guess; f.token.value = robot.token || ''; account(); $('#dlgSet').showModal();
}
$('#fSet').onsubmit = readSettings;
$('#btnKey').onclick = async e => {
  if (!robot.key) { robot.key = toB64(crypto.getRandomValues(new Uint8Array(32))); store('robot', robot); }
  try { await navigator.clipboard.writeText(robot.key); e.target.textContent = 'Copied'; } catch { prompt('Copy this key', robot.key); }
};
$('#btnPractice').onclick = () => {
  readSettings(); $('#dlgSet').close(); const c = cars()[0], m = missing() || (c ? '' : 'Add a car first.');
  if (m) return notice(m); notice(''); send(c, 1, true);
};
$('#btnImport').onclick = () => $('#file').click();
$('#file').onchange = async e => {
  try {
    const j = JSON.parse(await e.target.files[0].text()); if (!Array.isArray(j.cars)) throw 0;
    const have = new Set(cars().map(c => cleanPlate(c.plate))); let n = 0;
    for (const c of j.cars) { const plate = cleanPlate(c.plate); if (!plate || have.has(plate)) continue; have.add(plate); const id = uid(); n++;
      data.cars[id] = { id, plate, name: String(c.name || 'No name yet'), state: c.state || 'Texas', make: c.make || '', model: c.model || '', color: c.color || '', vanity: !!c.vanity, ...(c.note ? { note: String(c.note) } : {}), u: Date.now() }; }
    if (j.me && !data.me.name) data.me = { ...j.me, u: Date.now() };
    save(); $('#dlgSet').close(); notice(`Added ${n} ${n === 1 ? 'car' : 'cars'}.`);
  } catch { $('#dlgSet').close(); notice('That file is not a Guest Pass list.'); }
  e.target.value = '';
};
$('#btnExport').onclick = () => {
  const { u, ...me } = data.me, a = el('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ me, cars: cars().map(({ id, u, last, ...c }) => c) }, null, 1)], { type: 'application/json' }));
  a.download = 'guest-pass-list.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
};

// ---- sign-in and sync ----
function account() {
  const box = $('#acct'); box.replaceChildren(el('h3', '', 'Sync'));
  if (!window.GUEST_PASS_FIREBASE || !window.firebase) return box.append(el('p', 'hint', 'Your list is saved on this device only. Export it now and then as a backup.'));
  const b = el('button', '', user ? 'Sign out' : 'Sign in with Google'); b.type = 'button';
  b.onclick = () => user ? firebase.auth().signOut() : firebase.auth().signInWithPopup(new firebase.auth.GoogleAuthProvider()).catch(() => { $('#dlgSet').close(); notice('Sign-in did not finish.'); });
  box.append(el('p', 'hint', user ? 'Syncing as ' + user.email : 'Sign in to keep your list on every device.'), b);
}
if (window.GUEST_PASS_FIREBASE && window.firebase) {
  firebase.initializeApp(window.GUEST_PASS_FIREBASE);
  firebase.auth().onAuthStateChanged(async u => {
    if (ref) ref.off(); ref = null; user = u; account(); if (!u) return;
    const r = firebase.database().ref('users/' + u.uid);
    try { data = merge(data, (await r.get()).val()); ref = r; save(); r.on('value', s => { data = merge(data, s.val()); store('data', data); draw(); }); }
    catch { notice('Signed in, but the list could not sync.'); }
  });
}

for (const [n, o] of [['state', STATES], ['color', COLORS]]) $('#fCar').elements[n].append(...o.map(x => new Option(x || 'Not set', x)));
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
$('#btnAdd').onclick = () => openCar(); $('#btnSettings').onclick = openSettings; $('#search').oninput = draw;
document.addEventListener('visibilitychange', () => { if (!document.hidden) watch(); });
draw(); watch();
