'use strict';
// Guests only ever see this page and their own requests, never the family list.
const door = /^#([0-9a-f]{24})$/.exec(location.hash)?.[1];
firebase.initializeApp(window.GUEST_PASS_FIREBASE);
if (window.GUEST_PASS_TEST) window.GUEST_PASS_TEST(firebase);
const db = firebase.database(); let info = null, mine = load('mycars', []);
const say = (t, k) => { $('#notice').textContent = t || ''; $('#notice').hidden = !t; $('#notice').className = k || ''; };
const f = $('#fGuest').elements; f.color.append(...COLORS.map(x => new Option(x || 'Choose', x))); $('#makes').append(...MAKES.map(m => new Option(m))); f.state.append(...STATES.map(s => new Option(s, s)));
function fill(c) { for (const k of ['name', 'plate', 'state']) f[k].value = c[k] || (k === 'state' ? 'Texas' : ''); f.vanity.checked = !!c.vanity; for (const k of ['make', 'model', 'color']) f[k].value = c[k] || ''; $('#carMore').hidden = !c.make; }
function drawMine() {
  $('#mine').hidden = !mine.length;
  $('#myList').replaceChildren(...mine.map(c => { const li = el('li'), b = el('button', 'pick'), t = el('span', 'txt'); t.append(el('span', 'who', c.name), el('span', 'sub', 'Tap to register again')); b.append(plateEl(c), t); b.onclick = () => { fill(c); $('#shot').hidden = true; check(); }; li.append(b); return li; }));
}
function check() {
  const c = read(); if (!c) return;
  $('#askList').replaceChildren((() => { const li = el('li'); li.append(plateEl(c), el('span', 'who', c.name + (c.vanity ? ' (vanity plate)' : ''))); return li; })());
  $('#btnConfirm').onclick = () => { $('#dlgAsk').close(); submit(c); }; $('#dlgAsk').showModal();
}
function read() {
  const plate = cleanPlate(f.plate.value), name = f.name.value.trim(); if (plate.length < 2) { f.plate.focus(); return null; } if (!name) { f.name.focus(); return null; }
  const c = { name, plate, state: f.state.value, vanity: f.vanity.checked };
  if (!$('#carMore').hidden) for (const k of ['make', 'model', 'color']) { const v = f[k].value.trim(); if (!v) { f[k].focus(); return null; } c[k] = v; }
  return c;
}
async function submit(c) {
  mine = [c, ...mine.filter(x => x.plate !== c.plate)].slice(0, 6); store('mycars', mine); drawMine();
  const id = rid(), btn = $('#btnSend'); btn.disabled = true; say('Sending your request. Keep this page open, it takes about a minute.'); scrollTo(0, 0);
  const out = db.ref('out/' + id), end = (t, k) => { clearTimeout(timer); out.off(); btn.disabled = false; say(t, k); scrollTo(0, 0); };
  const timer = setTimeout(() => end(`No answer yet, so you may not be registered. Check with ${info.host} before leaving your car.`, 'bad'), 6 * 6e4);
  try {
    await db.ref(`in/${door}/${id}`).set({ ...c, at: Date.now() });
    out.on('value', s => {
      const v = s.val(); if (!v) return;
      if (v.state === 'approved') end(`You're set. ${c.plate}${v.car ? ' (' + v.car + ')' : ''} is approved until ${when(v.until)}.`, 'good');
      else if (v.state === 'requested') end(`You're set. ${c.plate}${v.car ? ' (' + v.car + ')' : ''} was requested for ${DAYS} days. Ask ${info.host} to check for the approval email.`, 'good');
      else if (v.state === 'needcar') { end('Almost done. Fill in your make, model and color, then tap Register again.', 'bad'); $('#carMore').hidden = false; f.make.focus(); }
      else if (v.state === 'limit') end(`This car has used its guest parking days for the week, so it is not registered. Tell ${info.host} before leaving it.`, 'bad');
      else if (v.state === 'unsure') end(`We can't tell if that went through. Ask ${info.host} to check for the approval email before leaving your car.`, 'bad');
      else if (v.state !== 'working') end(`That did not go through, so you are not registered yet. Tell ${info.host} before leaving your car.`, 'bad');
    });
    await ringBell(info.bell, 'g:' + id);
  } catch (e) { end(`Your request was not sent. ${/robot|requests/.test(e.message) ? e.message : 'Check your connection and try again.'}`, 'bad'); }
}
$('#fGuest').onsubmit = e => { e.preventDefault(); check(); };
photoButton($('#btnPhoto'), $('#photo'), r => { f.plate.value = r.plate; $('#shot').src = r.picture; $('#shot').hidden = false; say('Check the plate against your photo, then tap Register.'); if (!f.name.value) f.name.focus(); }, t => say(t));
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
(async () => {
  try { info = door && (await db.ref('doors/' + door).get()).val(); } catch { /* handled below */ }
  if (!info?.open) return say('This guest link is no longer active. Ask your host for a new one.', 'bad');
  $('#intro').textContent = `Register your car for guest parking at ${info.host}'s, good for up to ${DAYS} days.`; $('#page').hidden = false; drawMine(); if (mine[0]) fill(mine[0]);
})();
