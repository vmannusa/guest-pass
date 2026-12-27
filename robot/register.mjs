// Fills in the public visitor form the way a person would, one car per run.
// This repo's logs are public: never print names, plates, addresses, ids or page text.
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';

const TEST = process.env.GUEST_PASS_TEST_ORIGIN, DAYS = 3, DAY = 864e5; // TEST: local tests only
const HOME = (process.env.ROBOT_KEY || '').trim();
const DB = process.env.GUEST_PASS_TEST_DB || /databaseURL:\s*"(https:[^"]+)"/.exec(readFileSync(new URL('../config.js', import.meta.url), 'utf8'))[1];
const stop = why => { console.log(why); process.exit(1); };
if (!/^[0-9a-f]{48}$/.test(HOME)) stop('The ROBOT_KEY secret is missing or not a robot key');
const what = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')).inputs?.what || '';
const [, from, id] = /^(h|g):([0-9a-f]{32})$/.exec(what) || stop('Not a request');

async function api(method, path, body) {
  const ns = process.env.GUEST_PASS_TEST_NS ? '?ns=' + process.env.GUEST_PASS_TEST_NS : '';
  const r = await fetch(`${DB}/${path}.json${ns}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error('database ' + r.status);
  return r.json();
}
const home = await api('GET', 'homes/' + HOME).catch(() => null);
if (!home) stop('The robot key does not open a list');
const cars = Object.values(home.cars || {}), clean = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

let car, kind = 'register';
if (from === 'h') {
  const job = await api('GET', `homes/${HOME}/jobs/${id}`); if (!job) stop('Request not found');
  await api('DELETE', `homes/${HOME}/jobs/${id}`); // each request is used once
  if (Date.now() - job.at > 30 * 60e3) stop('Request is too old');
  kind = ['register', 'lookup', 'practice', 'sync'].includes(job.kind) ? job.kind : stop('Unknown request');
  if (kind !== 'sync') car = cars.find(c => c.id === job.car) || stop('Car not found');
} else {
  const req = home.door && await api('GET', `in/${home.door}/${id}`); if (!req) stop('Request not found');
  await api('DELETE', `in/${home.door}/${id}`);
  if (Date.now() - req.at > 30 * 60e3) stop('Request is too old');
  const plate = clean(req.plate); if (plate.length < 2) stop('No plate');
  // Save the guest first, so they are on the list next time whatever happens now.
  car = cars.find(c => c.plate === plate) || { id: id.slice(0, 12), plate, name: '', state: String(req.state || 'Texas').slice(0, 20), make: '', model: '', color: '', vanity: !!req.vanity, guest: true };
  if (!car.name) car.name = String(req.name || '').slice(0, 40);
  for (const k of ['make', 'model', 'color']) if (req[k]) car[k] = String(req[k]).slice(0, 40);
  await api('PUT', `homes/${HOME}/cars/${car.id}`, car);
}
const { me } = home, plate = clean(car?.plate), at = Date.now();
let says = ''; // the site's own message, saved to the private list and never logged
const mark = (state, until) => api('PUT', `homes/${HOME}/cars/${car.id}/last`, { state, kind, at, ...(until ? { until } : {}), ...(says && state !== 'approved' ? { says } : {}) });
if (kind === 'register' || kind === 'practice') await mark('working');

const found = {};
// Every handled outcome is shown in the app, so the run itself counts as fine and GitHub sends no failure email.
async function finish(state, until) {
  if (kind === 'sync') { await api('PUT', `homes/${HOME}/sync`, { state, at: Date.now() }); console.log('Result:', state); process.exit(0); }
  if (Object.keys(found).length) await api('PATCH', `homes/${HOME}/cars/${car.id}`, found);
  if (kind === 'lookup') { if (car.last?.state === 'working') await api('DELETE', `homes/${HOME}/cars/${car.id}/last`); }
  else await mark(state, until);
  const desc = ['color', 'make', 'model'].map(k => found[k] || car[k]).filter(Boolean).join(' ').slice(0, 90);
  if (from === 'g') await api('PUT', 'out/' + id, { state, ...(desc ? { car: desc } : {}), ...(until ? { until } : {}) });
  console.log('Result:', state); process.exit(0);
}

let step = 'opening the site', sent = false, browser;
try {
  const url = new URL(me.site); if (url.origin !== (TEST || 'https://www.smart-parking.app')) throw new Error('unexpected site');
  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, locale: 'en-US', timezoneId: 'America/Chicago' });
  page.setDefaultTimeout(15000);
  // Each label sits beside its one control inside a shared wrapper.
  const box = label => page.locator('label').filter({ hasText: label }).locator('xpath=..').locator('input,[role=combobox]').first();
  const captcha = async () => (await page.locator('iframe[src*="captcha"],iframe[src*="challenges.cloudflare"],iframe[title*="challenge" i]').filter({ visible: true }).count()) > 0;
  const value = async label => ((await box(label).textContent()) || '').replace(/\u00a0/g, ' ').trim();
  const pick = async (label, want) => {
    if (!want || (await value(label)).toLowerCase() === want.toLowerCase()) return;
    await box(label).click();
    const list = page.getByRole('listbox').last(); await list.waitFor();
    const opt = list.getByRole('option').filter({ hasText: new RegExp('^\\s*' + want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$', 'i') }).first();
    if (!(await opt.isVisible().catch(() => false))) { await page.keyboard.type(want); await page.waitForTimeout(600); }
    // Exact name first, then the first one that starts the same way ("Silverado" for "Silverado 1500").
    if (await opt.isVisible().catch(() => false)) return opt.click({ timeout: 5000 });
    await list.getByRole('option').filter({ hasText: new RegExp('^\\s*' + want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }).first().click({ timeout: 5000 });
  };
  // Some boxes reformat themselves just after they get focus and drop early keystrokes: pause, type, read back, retry.
  const clean2 = v => v.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const typeChecked = async (label, text) => {
    for (let i = 0; i < 4; i++) {
      const b = box(label);
      await b.click(); await page.waitForTimeout(400 + i * 400);
      if (clean2(await b.inputValue())) { await b.press('ControlOrMeta+a'); await b.press('Delete'); await page.waitForTimeout(200); }
      await b.press('Home');
      await b.pressSequentially(text, { delay: 70 + i * 40 }); await page.waitForTimeout(300);
      if (clean2(await b.inputValue()) === text) return;
    }
  };
  const optional = async (label, want) => { try { await pick(label, want); } catch { await page.keyboard.press('Escape'); console.log('Skipped an optional field'); } };

  // Guests without a login are asked for a texted code, so sign in with the resident's own account first.
  const signIn = async () => {
    const password = process.env.PARKING_PASSWORD; if (!password) await finish('nologin');
    await page.goto(url.origin + '/login', { waitUntil: 'domcontentloaded', timeout: 45000 });
    const pw = page.locator('input[type=password]').first(), tel = page.locator('xpath=(//input[@type="password"]/preceding::input[not(@type="hidden") and not(@type="checkbox")])[last()]');
    await pw.waitFor({ timeout: 30000 }); await page.waitForTimeout(1500);
    const digits = me.phone.replace(/\D/g, '').slice(-10);
    for (let i = 0; i < 4 && clean2(await tel.inputValue()).slice(-10) !== digits; i++) {
      await tel.click(); await page.waitForTimeout(400 + i * 400);
      await tel.press('ControlOrMeta+a'); await tel.press('Delete'); await tel.press('Home');
      await tel.pressSequentially(digits, { delay: 70 + i * 40 }); await page.waitForTimeout(300);
    }
    await pw.fill(password); await pw.press('Enter');
    const gone = () => page.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 12000 }).then(() => true, () => false);
    const settle = async () => { await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {}); await page.waitForTimeout(TEST ? 200 : 2500); };
    if (await gone()) return settle();
    if (await captcha()) await finish('blocked');
    if (await page.getByText(/verification code|6-digit|verify your/i).first().isVisible().catch(() => false)) await finish('needcode');
    await page.getByRole('button', { name: /^log ?in$/i }).last().click().catch(() => {});
    if (!(await gone())) await finish('badlogin');
    await settle();
  };
  // The resident's own list of visitor permits is the final word on whether a car is registered.
  const readList = async tab => {
    const ready = page.getByText(/PLATE\s*#|No records? found/i).filter({ visible: true }).first();
    const seen = ms => ready.waitFor({ timeout: ms }).then(() => true, () => false);
    for (let i = 0; ; i++) {
      await page.goto(`${url.origin}/visitors?tab=${tab}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
      if (await seen(15000)) break;
      // Clues for the public log: page name and yes/no facts only.
      const path = new URL(page.url()).pathname, has = async l => (await l.filter({ visible: true }).count()) > 0;
      console.log('Permit list not ready, try', i + 1, '| page', /^\/(login|visitors|myPermits|profile)?$/.test(path) ? path : 'other', '| login form', await has(page.locator('input[type=password]')), '| heading', await has(page.getByText('Visitors Permit')), '| pop-up', await has(page.locator('[role=dialog],[role=alertdialog]')), '| tabs', await has(page.getByText('Pending Approval')));
      if (i >= 2) throw new Error();
      if (path.startsWith('/login')) { await signIn(); continue; }
      await page.getByText('Visitors Permit').filter({ visible: true }).last().click({ timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(2500);
      if (tab === 'expired') await page.getByText('Expired', { exact: true }).filter({ visible: true }).first().click({ timeout: 4000 }).catch(() => {});
      if (await seen(8000)) break;
    }
    await page.waitForTimeout(1000);
    const text = (await page.locator('body').innerText()).replace(/\s+/g, ' '), out = [];
    for (const block of text.split(/Visitor Parking/).slice(1)) {
      const p = clean((/PLATE # (\S+)/i.exec(block) || [])[1]);
      const d = /EXPIRE[SD]\b[^(]*\((\d+)\/(\d+)\/(\d+) (\d+):(\d+) (AM|PM) C([SD])T\)/i.exec(block); if (!p || !d) continue;
      const until = Date.UTC(+d[3], d[1] - 1, +d[2], (+d[4] % 12) + (d[6].toUpperCase() === 'PM' ? 12 : 0) + (d[7].toUpperCase() === 'S' ? 6 : 5), +d[5]);
      if ((until > Date.now()) !== (tab === 'active')) continue;
      out.push({ plate: p, until, nick: ((/^ ?\(([^)]*)\)/.exec(block) || [])[1] || '').trim(), by: ((/NAME (.+?) \(?\d{3}\)? ?\d/i.exec(block) || [])[1] || '').trim() });
    }
    return out;
  };
  // Copy what the site says onto the saved cars. Only plates, names and end times are kept, never phone numbers.
  const saveActive = async active => {
    const up = {};
    for (const c of cars) {
      const now = active.find(a => a.plate === clean(c.plate));
      if (now) up[`cars/${c.id}/permit`] = { until: now.until };
      else if (c.permit?.until > Date.now()) up[`cars/${c.id}/permit`] = { until: Date.now() }; // canceled early
    }
    if (Object.keys(up).length) await api('PATCH', 'homes/' + HOME, up);
  };
  const activeUntil = async () => { const a = await readList('active'); await saveActive(a); return a.find(x => x.plate === plate)?.until || 0; };
  const syncAll = async () => {
    const active = await readList('active'), all = [...active, ...await readList('expired')], up = {}, plates = {}, byWho = {};
    for (const x of all) { (plates[x.plate] ||= []).push(x); (byWho[x.by] ||= new Set()).add(x.plate); }
    const host = x => x.by === me.name || byWho[x.by].size > 2; // someone who registers many cars is a host, not the driver
    await saveActive(active);
    for (const [pl, list] of Object.entries(plates)) {
      list.sort((a, b) => b.until - a.until);
      const c = cars.find(c => clean(c.plate) === pl), own = list.find(x => !host(x)), real = n => n && !/^my car/i.test(n) ? n : '';
      if (c) { if (list[0].until <= Date.now()) up[`cars/${c.id}/permit`] = { until: list[0].until }; if (c.name) continue; }
      else if (home.hidden?.[pl]) continue; // deleted in the app on purpose
      const nick = real(own ? own.nick : list.map(x => x.nick).find(real)), name = (own ? own.by + (nick ? ` (${nick})` : '') : nick || '').slice(0, 40);
      if (c) { if (name) up[`cars/${c.id}/name`] = name; }
      else { const cid = 'p' + pl.toLowerCase(); up['cars/' + cid] = { id: cid, plate: pl, name, state: 'Texas', make: '', model: '', color: '', vanity: false, permit: { until: list[0].until }, ...(name || !list[0].by ? {} : { by: list[0].by.slice(0, 40) }) }; }
    }
    if (Object.keys(up).length) await api('PATCH', 'homes/' + HOME, up);
  };
  if (kind !== 'lookup') {
    step = 'signing in'; await signIn();
    step = 'checking current permits';
    if (kind === 'sync') { await syncAll(); await finish('ok'); }
    if (kind === 'register') { const until = await activeUntil(); if (until) await finish('approved', until); } // one permit per car at a time
  }

  // Each car gets a few days a week. Ask for the full stay, and if the site says fewer are left, ask again for exactly those.
  let outcome;
  for (let days = DAYS; ;) {
  says = ''; sent = false;
  step = 'opening the site';
  const res = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 45000 });
  if (res && [401, 403, 429].includes(res.status())) await finish('blocked');
  if (await captcha()) await finish('blocked');

  step = 'opening the visitor form';
  // "Visitor" is listed next to "Temporary"; take the button nearest to the Visitor heading.
  const start = page.getByText('Visitor', { exact: true }).first()
    .locator('xpath=ancestor::*[.//button[contains(normalize-space(.),"Register Vehicle")]][1]')
    .getByRole('button', { name: 'Register Vehicle' }).first();
  await start.waitFor({ timeout: 45000 });
  for (let i = 0; ; i++) { // the first click can land before the page is ready
    await start.click().catch(() => {});
    try { await box(/^License Plate/).waitFor({ timeout: 6000 }); break; } catch (e) { if (i >= 3) throw e; }
  }

  step = 'filling in the car';
  if (car.vanity) await page.getByLabel('Vanity Plate').first().check({ force: true });
  const p = box(/^License Plate/); await typeChecked(/^License Plate/, plate);
  // The site often knows the car from its plate; choosing it fills in make, model and color.
  const known = page.getByRole('option').filter({ hasText: plate }).first();
  const hit = await known.click({ timeout: 6000 }).then(() => true, () => false);
  if (!hit) await page.keyboard.press('Tab');
  await page.waitForTimeout(1200);
  if (hit) for (const [k, l] of [['make', /^Make$/], ['model', /^Model$/], ['color', /^Color$/]]) { const v = await value(l); if (v && !l.test(v) && !car[k]) found[k] = v.slice(0, 40); }
  if (kind === 'lookup') await finish('done');
  await pick(/^State$/, car.state || 'Texas');
  // If the site already filled these in, its own values are the safest.
  if (!hit) { await optional(/^Make$/, car.make); await optional(/^Model$/, car.model); await optional(/^Color$/, car.color); }
  // The site refuses a permit without these, so ask for them instead of failing.
  for (const l of [/^Make$/, /^Model$/, /^Color$/]) { const v = await value(l); if (!v || l.test(v)) await finish('needcar'); }
  await box(/^Nickname/).fill(car.name || '');

  step = 'choosing the days';
  if (days > 1) {
    await page.getByRole('button', { name: 'Change' }).last().click();
    await page.getByRole('combobox').filter({ hasText: /^\s*1 Day\s*$/ }).click();
    await page.getByRole('option', { name: `${days} Days` }).click();
  }
  await page.getByText(new RegExp(`Permit valid for\\s*${days} Day`)).waitFor();

  step = 'filling in the resident details';
  const phone = me.phone.replace(/\D/g, '').slice(-10);
  // Signed in, these are already filled and partly locked; only fill what is empty or different.
  for (const [l, v] of [[/^Name/, me.name], [/^Email/, me.email], [/^Apt/, me.unit]]) if ((await box(l).inputValue()).trim() !== v && await box(l).isEnabled()) await box(l).fill(v);
  if (clean2(await box(/^Phone/).inputValue()) !== phone && await box(/^Phone/).isEnabled()) await typeChecked(/^Phone/, phone);
  // Spots are not numbered here, so the house number stands in whenever the site insists on one.
  const space = box(/^Parking Space/);
  if (await page.locator('label').filter({ hasText: /^Parking Space.*\*/ }).count()) await space.fill(me.unit);

  step = 'double-checking the form';
  if (clean2(await p.inputValue()) !== plate) { step = 'checking the plate box'; throw new Error(); }
  if (clean2(await box(/^Phone/).inputValue()) !== phone) { step = 'checking the phone box'; throw new Error(); }
  for (const [l, v] of [[/^Apt/, me.unit]]) if ((await box(l).inputValue()).trim() !== v) { step = 'checking the resident details'; throw new Error(); }
  if (await captcha()) await finish('blocked');

  step = 'submitting';
  const done = page.getByText(/request is processing|permit (request )?(has been |was )?(submitted|issued|approved|created|requested)|success/i).first();
  const confirm = page.locator('[role=dialog],[role=alertdialog]').getByRole('button', { name: /^confirm/i }).first();
  const needSpace = page.getByText(/parking space.*(required|enter|select)|(required|enter|select).*parking space/i).first();
  const go = page.getByRole('button', { name: 'Request Parking' });
  const refused = page.getByText(/^\s*(Error|Warning|Alert|Sorry)\s*!?\s*$/i).or(page.locator('[role=dialog],[role=alertdialog],.p-toast-message').filter({ hasText: /\berror\b|already|not allowed|exceed|unable|failed|cannot|can't/i })).filter({ visible: true }).first();
  const listen = async () => { if (await refused.isVisible().catch(() => false)) says = ((await page.locator('body').innerText()).replace(/\s+/g, ' ').split(/\b(?:Error|Warning|Alert|Sorry)\b!?/).pop() || '').replace(/ ?OK ?$/, '').trim().slice(0, 300); };
  sent = kind !== 'practice'; // from here on an error means "check", never "nothing happened"
  await go.click();
  await confirm.or(done).or(needSpace).or(refused).first().waitFor();
  if (await needSpace.isVisible() && !(await confirm.isVisible()) && !(await space.inputValue())) { await space.fill(me.unit); await go.click(); await confirm.or(done).first().waitFor(); }
  if (await confirm.isVisible()) {
    // The confirmation repeats the plate; stop if it is not ours.
    const dlg = page.locator('[role=dialog],[role=alertdialog]').last();
    const inputs = await dlg.locator('input:not([type=checkbox])').evaluateAll(els => els.map(e => e.value));
    if (!(inputs.join(' ') + ' ' + (await dlg.innerText())).toUpperCase().includes(plate)) { sent = false; throw new Error('confirmation shows another plate'); }
    if (kind === 'practice') { await dlg.getByRole('button', { name: /^cancel/i }).click(); await finish('practice'); }
    await confirm.click();
  }
  else await listen();
  if (kind === 'practice') { if (says) await finish('refused'); throw new Error(); }
  outcome = await done.or(refused).first().waitFor({ timeout: 25000 }).then(async () => (await refused.isVisible()) ? 'refused' : 'requested', () => 'unsure');
  await listen();
  const left = outcome === 'refused' && /permit limit/i.test(says) ? Number((/(\d+) days? remaining/i.exec(says) || [0, 0])[1]) : -1;
  if (left > 0 && left < days) { console.log('Weekly limit: asking for the days left'); days = left; continue; }
  if (left === 0) await finish('limit');
  break;
  }

  step = 'confirming on the permit list';
  // Approvals usually land within a minute or two, so keep looking for about two and a half minutes before giving up.
  for (let i = 0; i < (outcome === 'refused' ? 2 : 12); i++) { const until = await activeUntil().catch(() => 0); if (until) await finish('approved', until); await page.waitForTimeout(TEST ? 500 : i < 3 ? 4000 : 12000); }
  await finish(outcome);
} catch {
  console.log('Stopped while', step); // no error text: it can contain what was typed
  await finish(sent ? 'unsure' : 'failed').catch(() => process.exit(1));
}
