// Fills in the public visitor form the way a person would, one car per run.
// This repo's logs are public: never print names, plates, addresses or page text.
import { chromium } from 'playwright-core';
import { appendFileSync } from 'node:fs';
import { webcrypto as wc } from 'node:crypto';

const TEST = process.env.GUEST_PASS_TEST_ORIGIN; // local tests only
const finish = (result, code = 0) => {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `result=${result}\n`);
  console.log('Result:', result);
  process.exit(code);
};
const b64 = s => Buffer.from(s, 'base64');

let job;
try {
  const [iv, data] = process.env.PAYLOAD.split('.').map(b64);
  const key = await wc.subtle.importKey('raw', b64(process.env.ROBOT_KEY.trim()), 'AES-GCM', false, ['decrypt']);
  job = JSON.parse(Buffer.from(await wc.subtle.decrypt({ name: 'AES-GCM', iv }, key, data)).toString());
} catch { finish('badkey', 1); }

const url = new URL(job.site);
if (url.origin !== (TEST || 'https://www.smart-parking.app')) { console.log('Unexpected site'); process.exit(1); }
if (Date.now() - job.ts > 30 * 60e3) { console.log('Request is too old, not submitting'); process.exit(1); }

const { car, me, days } = job;
const plate = car.plate.toUpperCase().replace(/[^A-Z0-9]/g, '');
let step = 'opening the site', sent = false;
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, locale: 'en-US', timezoneId: 'America/Chicago' });
  page.setDefaultTimeout(15000);
  // Each label sits beside its one control inside a shared wrapper.
  const box = label => page.locator('label').filter({ hasText: label }).locator('xpath=..').locator('input,[role=combobox]').first();
  const captcha = async () => (await page.locator('iframe[src*="captcha"],iframe[src*="challenges.cloudflare"],iframe[title*="challenge" i]').filter({ visible: true }).count()) > 0;
  const pick = async (label, want) => {
    if (!want) return;
    const c = box(label);
    const cur = ((await c.textContent()) || '').trim();
    if (cur.toLowerCase() === want.toLowerCase()) return;
    await c.click();
    const list = page.getByRole('listbox').last();
    await list.waitFor();
    const opt = list.getByRole('option').filter({ hasText: new RegExp('^\\s*' + want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$', 'i') }).first();
    if (!(await opt.isVisible().catch(() => false))) { await page.keyboard.type(want); await page.waitForTimeout(600); }
    await opt.click({ timeout: 5000 });
  };
  const optional = async (label, want) => { try { await pick(label, want); } catch { await page.keyboard.press('Escape'); console.log(`Skipped optional ${label.source}`); } };

  const res = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 45000 });
  if (res && [401, 403, 429].includes(res.status())) finish('blocked', 1);
  if (await captcha()) finish('blocked', 1);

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
  const p = box(/^License Plate/);
  await p.click();
  await p.pressSequentially(plate, { delay: 60 });
  // The site offers known cars; choosing one fills make, model and color.
  const known = page.getByRole('option').filter({ hasText: plate }).first();
  await known.click({ timeout: 5000 }).catch(() => page.keyboard.press('Tab'));
  await page.waitForTimeout(800);
  await pick(/^State$/, car.state || 'Texas');
  await optional(/^Make$/, car.make);
  await optional(/^Model$/, car.model);
  await optional(/^Color$/, car.color);
  await box(/^Nickname/).fill(car.name || '');

  step = 'choosing the days';
  if (days > 1) {
    await page.getByRole('button', { name: 'Change' }).last().click();
    const dd = page.getByRole('combobox').filter({ hasText: /^\s*1 Day\s*$/ });
    await dd.click();
    await page.getByRole('option', { name: `${days} Days` }).click();
  }
  await page.getByText(new RegExp(`Permit valid for\\s*${days} Day`)).waitFor();

  step = 'filling in the resident details';
  await box(/^Name/).fill(me.name);
  await box(/^Phone/).click();
  await box(/^Phone/).pressSequentially(me.phone.replace(/\D/g, ''), { delay: 30 });
  await box(/^Email/).fill(me.email);
  await box(/^Apt/).fill(me.unit);

  step = 'double-checking the form';
  if ((await p.inputValue()).trim().toUpperCase() !== plate) throw new Error('plate mismatch');
  if ((await box(/^Phone/).inputValue()).replace(/\D/g, '').slice(-10) !== me.phone.replace(/\D/g, '').slice(-10)) throw new Error('phone mismatch');
  if (await captcha()) finish('blocked', 1);
  if (job.practice) finish('practice');

  step = 'submitting';
  const done = page.getByText(/request is processing|permit (request )?(has been |was )?(submitted|issued|approved|created|requested)|success/i).first();
  const confirm = page.getByRole('dialog').getByRole('button', { name: /^confirm/i }).or(page.getByRole('alertdialog').getByRole('button', { name: /^confirm/i })).first();
  sent = true; // from here on an error means "check", never "nothing happened"
  await page.getByRole('button', { name: 'Request Parking' }).click();
  await confirm.or(done).first().waitFor();
  if (await confirm.isVisible()) {
    // The confirmation repeats the plate; stop if it is not ours.
    const dlg = page.locator('[role=dialog],[role=alertdialog]').last();
    const inputs = await dlg.locator('input:not([type=checkbox])').evaluateAll(els => els.map(e => e.value));
    const shown = (inputs.join(' ') + ' ' + (await dlg.innerText())).toUpperCase();
    if (!shown.includes(plate)) { sent = false; throw new Error('confirmation shows another plate'); }
    await confirm.click();
  }
  await done.waitFor({ timeout: 25000 });
  finish('requested');
} catch (e) {
  console.log('Stopped while', step); // no error text: it can contain what was typed
  if (sent) finish('unsure', 1);
  process.exit(1);
} finally { await browser.close(); }
