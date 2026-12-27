'use strict';
let data = load('data', { cars: {}, me: {} }); data.cars ||= {}; data.me ||= {};
let home = load('home', null), user = null, ref = null, picked = new Set(), editing = null;
const joined = /^#family=([0-9a-f]{48})$/.exec(location.hash);
if (joined) { home = joined[1]; store('home', home); history.replaceState(null, '', location.pathname); }

firebase.initializeApp(window.GUEST_PASS_FIREBASE);
if (window.GUEST_PASS_TEST) window.GUEST_PASS_TEST(firebase);
const db = firebase.database(), cars = () => Object.values(data.cars);
function notice(t) { $('#notice').textContent = t || ''; $('#notice').hidden = !t; if (t) scrollTo(0, 0); }
const oops = () => notice('That did not save. Check your connection and try again.');

// Everything the family shares lives under homes/{home}. Knowing that long random id is the key.
function connect() {
  if (ref) ref.off(); ref = db.ref('homes/' + home);
  let first = true;
  ref.on('value', s => {
    const v = s.val() || {}, local = data; data = { me: {}, ...v, cars: v.cars || {} };
    if (first) { // bring along anything added before signing in
      first = false; const have = new Set(cars().map(c => c.plate)), up = {};
      for (const c of Object.values(local.cars)) if (!have.has(c.plate)) up['cars/' + c.id] = data.cars[c.id] = c;
      if (local.me?.name && !data.me.name) up.me = data.me = local.me;
      if (Object.keys(up).length) setTimeout(() => ref.update(up).catch(oops));
    }
    store('data', data); draw(); share(); autoSync();
  }, () => notice('Could not open the shared list. Sign in again from Settings.'));
}
firebase.auth().onAuthStateChanged(async u => {
  user = u; draw(); account(); if (!u) return;
  const mine = db.ref('users/' + u.uid + '/home');
  try {
    const saved = (await mine.get()).val();
    if (joined || !saved) { home ||= rid(24); await mine.set(home); } else home = saved;
    store('home', home);
    const h = db.ref('homes/' + home); if (!(await h.child('made').get()).val()) await h.child('made').set(Date.now());
    connect();
  } catch { oops(); }
});
function put(path, v) {
  const parts = path.split('/'); let o = data; for (const p of parts.slice(0, -1)) o = o[p] ||= {};
  if (v === null) delete o[parts.at(-1)]; else o[parts.at(-1)] = v;
  store('data', data); draw(); return ref ? ref.child(path).set(v).catch(oops) : Promise.resolve();
}

const live = c => c.permit?.until > Date.now(), busy = c => c.last?.state === 'working' && Date.now() - c.last.at < 7 * 6e4;
const PROBLEM = { limit: 'Used its 3 days this week. Try again when the week resets', needcar: 'Needs make, model and color. Tap Edit', nologin: 'Add the PARKING_PASSWORD secret on GitHub', badlogin: 'Parking login failed. Update the PARKING_PASSWORD secret', needcode: 'The parking site wants a texted code. Use the parking app', refused: 'The parking site said no. Use the parking app', unsure: 'No approval yet. Tap Refresh to check again', blocked: 'The parking site blocked the robot', failed: 'Did not go through. Try again' };
function status(c) {
  const l = c.last;
  if (busy(c)) return ['', l.kind === 'lookup' ? 'Looking up the car' : l.kind === 'practice' ? 'Practicing, about a minute' : 'Registering, about a minute'];
  if (l?.state === 'practice' && Date.now() - l.at < 6e5) return ['ok', 'Practice run worked'];
  if (live(c)) return ['ok', 'Approved until ' + when(c.permit.until)];
  if (l && Date.now() - l.at < DAY && l.at > (c.permit?.until || 0) - DAYS * DAY) {
    if (l.state === 'working') return ['warn', 'No answer from the robot. Tap Refresh to check'];
    if (l.state === 'practice') return ['ok', 'Practice run worked'];
    if (l.state === 'requested') return ['warn', 'Requested. Waiting to see the approval'];
    if (l.state === 'unsure' && data.sync?.state === 'ok' && data.sync.at > l.at) return ['bad', 'Did not go through. Not on the permit list'];
    if (l.state === 'refused' && l.says) return ['bad', 'Parking site: ' + l.says];
    if (PROBLEM[l.state]) return [l.state === 'unsure' ? 'warn' : 'bad', PROBLEM[l.state]];
  }
  return c.permit ? ['', 'Ended ' + when(c.permit.until)] : null;
}
const title = c => c.name || carDesc(c) || 'No name yet';
const lacksCar = c => c.last?.state === 'needcar' && !(c.make && c.model && c.color);
let older = false; const REPO = 'vmannusa/guest-pass';
function row(c) {
  const on = live(c), li = el('li', picked.has(c.id) ? 'on' : ''), b = el('button', 'pick'), s = status(c), txt = el('span', 'txt'), act = el('span', 'act');
  txt.append(el('span', 'who', title(c)));
  const sub = c.name ? carDesc(c) : c.by ? 'Added by ' + c.by : 'No name yet'; if (sub && sub !== title(c)) txt.append(el('span', 'sub', sub));
  if (s) txt.append(el('span', 'sub ' + s[0], s[1]));
  b.append(plateEl(c), txt);
  if (on || busy(c)) b.disabled = true; // one permit per car at a time
  else { b.setAttribute('aria-pressed', picked.has(c.id)); b.onclick = () => { picked.has(c.id) ? picked.delete(c.id) : picked.add(c.id); draw(); }; }
  if (c.permit && !on && !busy(c)) {
    const r = el('button', 'go renew', 'Renew'); r.setAttribute('aria-label', `Renew ${title(c)} ${c.plate} for ${DAYS} days`);
    r.onclick = () => { const m = setupGap(); if (m) return notice(m); picked.delete(c.id); notice(''); lacksCar(c) ? openCar(c) : send(c, 'register'); }; act.append(r);
  }
  const e = el('button', 'edit', 'Edit'); e.setAttribute('aria-label', 'Edit ' + title(c) + ' ' + c.plate); e.onclick = () => openCar(c); act.append(e);
  li.append(b, act); return li;
}
function draw() {
  const q = $('#search').value.trim(), ul = $('#list'), all = cars(), scroll = scrollY; ul.textContent = '';
  for (const id of picked) if (!data.cars[id] || live(data.cars[id])) picked.delete(id);
  const byName = (a, b) => title(a).localeCompare(title(b)), group = (name, list) => { if (list.length) ul.append(el('li', 'head', name), ...list.map(row)); };
  if (q) {
    const rows = all.map(c => [matchScore(c, q), c]).filter(r => r[0] < Infinity).sort((a, b) => a[0] - b[0] || (b[1].permit?.until || 0) - (a[1].permit?.until || 0) || byName(a[1], b[1]));
    ul.append(...rows.map(r => row(r[1])));
    const p = cleanPlate(q), isPlate = p.length >= 5 && p.length <= 8 && /\d/.test(p) && !q.includes(' ') && !(rows[0]?.[0] <= 4);
    if (isPlate) { const li = el('li'), b = el('button', 'new', 'Add ' + p + ' as a new car'); b.onclick = () => openCar(null, { plate: p }); li.append(b); ul.append(li); }
    else if (!rows.length) ul.append(el('li', 'empty', 'No match. Type a full plate or take a photo to add it.'));
  } else {
    const past = all.filter(c => c.permit && !live(c)).sort((a, b) => b.permit.until - a.permit.until), recent = past.filter(c => busy(c) || Date.now() - c.permit.until < 14 * DAY), rest = past.length - recent.length;
    group('Active permits', all.filter(live).sort((a, b) => a.permit.until - b.permit.until));
    group('Expired', older ? past : recent);
    if (rest) { const li = el('li', 'plain'), b = el('button', 'quiet', older ? 'Show fewer' : `Show ${rest} older`); b.onclick = () => { older = !older; draw(); }; li.append(b); ul.append(li); }
    group(past.length || all.some(live) ? 'Not registered yet' : 'Cars', all.filter(c => !c.permit).sort(byName));
    if (!all.length) ul.append(el('li', 'empty', 'No cars yet. Take a photo of a plate, or import your list from Settings.'));
  }
  $('#signin').hidden = !!(user || home);
  $('#bar').hidden = !picked.size; $('#btnGo').textContent = `Register ${picked.size} ${picked.size === 1 ? 'car' : 'cars'} for ${DAYS} days`;
  const y = data.sync, going = syncing(); $('#syncbar').hidden = !!setupGap();
  $('#btnSync').disabled = going; $('#btnSync').textContent = going ? 'Checking' : 'Refresh';
  $('#syncText').textContent = going ? 'Checking the parking site, about a minute' : y?.state === 'ok' ? 'Permits checked ' + when(y.at) : y && y.state !== 'asked' ? PROBLEM[y.state] || 'Could not check permits' : y ? 'The last check did not finish' : 'Permits not checked yet';
  const stuck = !setupGap() && !going && ['nologin', 'badlogin'].includes(y?.state); $('#fix').hidden = !stuck;
  if (stuck) { $('#fixText').textContent = y.state === 'nologin' ? 'The robot cannot submit or check permits until your parking password is saved.' : 'The parking site did not accept the saved password. Save it again.'; $('#fixLink').href = `https://github.com/${REPO}/settings/secrets/actions/${y.state === 'nologin' ? 'new' : 'PARKING_PASSWORD'}`; }
  scrollTo(0, scroll);
}

// ---- keeping permits in step with the parking site ----
const syncing = () => data.sync?.state === 'asked' && Date.now() - data.sync.at < 4 * 6e4;
async function syncNow() {
  if (setupGap() || syncing()) return; const job = rid(), was = data.sync || null;
  put('sync', { state: 'asked', at: Date.now() });
  try { await ref.child('jobs/' + job).set({ kind: 'sync', at: Date.now() }); await ringBell(data.bell, 'h:' + job); } catch (e) { put('sync', was); notice(e.message); }
}
// Opening the app after a while checks by itself. A login problem waits for a tap, so it does not keep trying.
function autoSync() { if (ref && !document.hidden && !setupGap() && !['nologin', 'badlogin', 'needcode', 'blocked'].includes(data.sync?.state) && Date.now() - (data.sync?.at || 0) > 30 * 6e4) syncNow(); }

function openCar(c, start = {}, picture) {
  editing = c || null; const f = $('#fCar'); f.reset(); const v = c || start;
  $('#carTitle').textContent = c ? 'Edit car' : 'Add car'; $('#btnDel').hidden = !c;
  $('#shot').hidden = !picture; if (picture) $('#shot').src = picture; $('#shotHint').hidden = !picture;
  for (const k of ['name', 'plate', 'state', 'make', 'model', 'color']) f.elements[k].value = v[k] || (k === 'state' ? 'Texas' : '');
  f.elements.vanity.checked = !!v.vanity; $('#needHint').hidden = !(c && lacksCar(c)); $('#fCar details').open = !!(c && lacksCar(c)); $('#dlgCar').showModal();
}
$('#fCar').onsubmit = e => {
  e.preventDefault(); const f = e.target.elements, plate = cleanPlate(f.plate.value); if (plate.length < 2) return f.plate.focus();
  const twin = !editing && cars().find(c => c.plate === plate), base = editing || twin || {}, id = base.id || rid(6);
  const c = { ...base, id, plate, vanity: f.vanity.checked };
  for (const k of ['name', 'state', 'make', 'model', 'color']) c[k] = f[k].value.trim() || (twin ? base[k] || '' : '');
  $('#dlgCar').close(); $('#search').value = ''; put('cars/' + id, c);
  if (data.hidden?.[plate]) put('hidden/' + plate, null);
  const fromPhoto = !$('#shot').hidden; // the plate was just checked beside its photo, so do not ask twice
  if (e.submitter?.value === 'go' && fromPhoto && !setupGap()) { notice(''); send(c, 'register'); }
  else if (e.submitter?.value === 'go') ask([c]); else if (!c.make && !setupGap()) send(c, 'lookup');
};
$('#btnDel').onclick = () => { $('#dlgCar').close(); put('hidden/' + editing.plate, true); put('cars/' + editing.id, null); }; // hidden: do not bring it back from permit history
photoButton($('#btnPhoto'), $('#photo'), r => {
  const same = cars().find(c => c.plate === r.plate), near = same || cars().find(c => alike(c.plate) === alike(r.plate));
  if (same && live(same)) return notice(`${title(same)} (${same.plate}) is already approved until ${when(same.permit.until)}.`);
  const m = setupGap();
  if (same && !m && !busy(same)) { notice(`Registering ${title(same)} (${same.plate}) for ${DAYS} days.`); send(same, 'register'); } // an exact match with a saved plate goes straight in
  else if (near && !live(near)) ask([near], r.picture); // one look-alike character off: check it first
  else openCar(null, { plate: r.plate }, r.picture);
}, notice);

// ---- asking the robot ----
function setupGap() {
  if (!home) return 'Sign in with Google first.';
  if (!['name', 'phone', 'email', 'unit', 'site'].every(k => data.me[k])) return 'Fill in your details in Settings first.';
  return data.bell ? '' : 'Finish the Robot section in Settings first.';
}
async function send(c, kind) {
  const job = rid(), last = { at: Date.now(), kind, state: 'working' };
  put('cars/' + c.id + '/last', last);
  try { await ref.child('jobs/' + job).set({ car: c.id, kind, at: Date.now() }); await ringBell(data.bell, 'h:' + job); }
  catch (e) { if (kind !== 'lookup') put('cars/' + c.id + '/last', { ...last, state: 'failed' }); else if (data.cars[c.id]?.last?.state === 'working') put('cars/' + c.id + '/last', null); notice(e.message); }
}
function ask(list, picture) {
  const m = setupGap(); if (m) return notice(m);
  $('#askN').textContent = `${list.length === 1 ? '1 car' : list.length + ' cars'} for ${DAYS} days`;
  $('#askShot').hidden = !picture; if (picture) $('#askShot').src = picture;
  $('#askList').replaceChildren(...list.map(c => { const li = el('li'); li.append(plateEl(c), el('span', 'who', title(c) + (c.vanity ? ' (vanity plate)' : ''))); return li; }));
  $('#btnConfirm').onclick = () => { $('#dlgAsk').close(); picked.clear(); notice(''); list.forEach(c => send(c, 'register')); };
  $('#dlgAsk').showModal();
}
$('#btnGo').onclick = () => ask([...picked].map(id => data.cars[id]));

// ---- settings ----
function readSettings() {
  const f = $('#fSet').elements, me = {}; for (const k of ['name', 'phone', 'email', 'unit', 'site']) me[k] = f[k].value.trim();
  if (JSON.stringify(me) !== JSON.stringify(Object.fromEntries(Object.keys(me).map(k => [k, data.me[k] || ''])))) put('me', me);
  const bell = f.bell.value.trim(); if (bell !== (data.bell || '')) { if (bell && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(bell) && !window.GUEST_PASS_TEST) notice('The doorbell address should start with https://script.google.com/macros/s/ and end with /exec.'); else put('bell', bell || null); }
  share();
}
function openSettings() {
  const f = $('#fSet').elements; for (const k of ['name', 'phone', 'email', 'unit', 'site']) f[k].value = data.me[k] || '';
  f.bell.value = data.bell || ''; account(); $('#dlgSet').showModal();
}
$('#fSet').onsubmit = readSettings;
async function copy(btn, text) {
  const was = btn.dataset.was ||= btn.textContent;
  try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; setTimeout(() => btn.textContent = was, 2500); } catch { prompt('Copy this', text); }
}
const needHome = () => { if (home) return false; $('#dlgSet').close(); notice('Sign in with Google first.'); return true; };
$('#btnKey').onclick = e => needHome() || copy(e.target, home);
$('#btnFamily').onclick = e => needHome() || copy(e.target, location.origin + location.pathname + '#family=' + home);
$('#btnGuest').onclick = async e => {
  if (needHome()) return; const b = e.target; readSettings();
  if (!data.bell) { $('#dlgSet').close(); return notice('Finish the Robot section first, so guests can reach the robot.'); }
  if (!data.door) { if (!user) { $('#dlgSet').close(); return notice('Sign in with Google to make the guest link.'); } await makeDoor(); }
  if (data.door) copy(b, new URL('guest.html#' + data.door, location.href.split('#')[0]).href);
};
const doorInfo = () => ({ owner: user.uid, host: (data.me.name || 'your host').split(' ')[0], bell: data.bell, open: true });
async function makeDoor() { const g = rid(12); try { await db.ref('doors/' + g).set(doorInfo()); await put('door', g); } catch { oops(); } }
// Keep the guest page in step when the doorbell or name changes.
function share() { if (user && ref && data.door && data.bell) { const now = doorInfo(), key = JSON.stringify(now); if (share.was !== key) { share.was = key; db.ref('doors/' + data.door).set(now).catch(() => {}); } } }
$('#btnNewLink').onclick = async () => {
  if (!data.door || !user) return; const old = data.door; await makeDoor(); if (data.door !== old) { db.ref('doors/' + old).remove().catch(() => {}); $('#btnNewLink').textContent = 'Old link is off'; }
};
$('#btnPractice').onclick = () => { readSettings(); $('#dlgSet').close(); const m = setupGap() || (cars().length ? '' : 'Add a car first.'); if (m) return notice(m); notice(''); send(cars().find(c => !live(c)) || cars()[0], 'practice'); };
$('#btnImport').onclick = () => $('#file').click();
$('#file').onchange = async e => {
  try {
    const j = JSON.parse(await e.target.files[0].text()); if (!Array.isArray(j.cars)) throw 0; let n = 0; const up = {};
    for (const p of j.remove || []) for (const c of cars()) if (c.plate === cleanPlate(p)) { up['cars/' + c.id] = null; delete data.cars[c.id]; }
    for (const x of j.cars) {
      const plate = cleanPlate(x.plate); if (plate.length < 2) continue; const old = cars().find(c => c.plate === plate), id = old?.id || rid(6), c = { ...(old || {}), id, plate, vanity: !!x.vanity };
      for (const k of ['name', 'state', 'make', 'model', 'color']) c[k] = old?.[k] || String(x[k] || (k === 'state' ? 'Texas' : '')); up['cars/' + id] = data.cars[id] = c; n++;
    }
    if (j.me && !data.me.name) up.me = data.me = j.me;
    store('data', data); draw(); if (ref) await ref.update(up);
    $('#dlgSet').close(); notice(`${n} ${n === 1 ? 'car' : 'cars'} in your list.`);
  } catch { $('#dlgSet').close(); notice('That file is not a Guest Pass list.'); }
  e.target.value = '';
};
$('#btnExport').onclick = () => {
  const a = el('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ me: data.me, cars: cars().map(({ id, last, permit, ...c }) => c) }, null, 1)], { type: 'application/json' }));
  a.download = 'guest-pass-list.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
};
const signIn = () => firebase.auth().signInWithPopup(new firebase.auth.GoogleAuthProvider()).catch(() => { $('#dlgSet').close(); notice('Sign-in did not finish. Try again.'); });
function account() {
  $('#acctText').textContent = user ? 'Signed in as ' + user.email : home ? 'Using a family link on this device.' : 'Not signed in.';
  $('#btnAcct').textContent = user ? 'Sign out' : 'Sign in with Google';
}
$('#btnAcct').onclick = () => { if (!user) return signIn(); firebase.auth().signOut().then(() => { if (ref) ref.off(); ref = null; home = null; data = { cars: {}, me: {} }; store('home', null); store('data', null); $('#dlgSet').close(); draw(); }); };
$('#btnSign').onclick = signIn;

for (const [n, o] of [['state', STATES], ['color', COLORS]]) $('#fCar').elements[n].append(...o.map(x => new Option(x || 'Not set', x)));
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
$('#makes').append(...MAKES.map(m => new Option(m)));
$('#btnSettings').onclick = openSettings; $('#search').oninput = () => { notice(''); draw(); }; setInterval(() => { if (!document.hidden && !document.querySelector('dialog[open]')) draw(); }, 30000);
$('#btnSync').onclick = () => { notice(''); syncNow(); }; document.addEventListener('visibilitychange', autoSync);
draw(); if (home) connect();
