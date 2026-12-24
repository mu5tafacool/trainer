'use strict';
// The passphrase screen works with the phone's password list: the phone can save the passphrase and fill it back
// after Face ID. Runs on a made-up set encrypted with a made-up passphrase; no TRAINER_PASS needed.
const { test, expect } = require('@playwright/test');
const { ROOT, dumpStore } = require('./helpers.cjs');
const { encryptSeed, readFile } = require('../lib/seed.cjs');
const PASS = 'made up words';
const HTML = readFile(ROOT + '/index.html');
const SET = { v: 'v1', order: ['v1'], hist: {}, kalip: [],
  answers: { demo: { q: 'How is the garden?', qtr: 'Bahçe nasıl?', code: 'S1', order: 1, day: 1,
    lines: [{ id: 'demo-01', en: 'The garden gate is blue.', tr: 'Bahçe kapısı mavi.', tier: 'ezber', mk: ['garden gate'] }] } } };

test.use({ serviceWorkers: 'block' });
test.beforeEach(async ({ page }) => {
  const body = await encryptSeed(HTML, PASS, SET, SET.v);
  await page.route('**/index.html', (r) => r.fulfill({ status: 200, contentType: 'text/html', body }));
  await page.goto('index.html');
  await expect(page.locator('#gate')).toBeVisible();
});

test('the passphrase form is one the password list can save and fill: a name for the entry, the passphrase as the current password', async ({ page }) => {
  const form = page.locator('#gate-form'), pass = page.locator('#gate-pass'), name = form.locator('input[autocomplete="username"]');
  expect(await form.getAttribute('autocomplete')).toBeNull(); // "off" would keep the list away
  await expect(pass).toHaveAttribute('type', 'password');
  await expect(pass).toHaveAttribute('autocomplete', 'current-password');
  // the list saves no passphrase without a name, so the form carries one: fixed, before the passphrase, in the form
  await expect(name).toHaveCount(1);
  await expect(name).toHaveAttribute('type', 'text');
  await expect(name).toHaveValue('Mülakat Trainer');
  expect(await name.evaluate((n) => !!(n.compareDocumentPosition(document.getElementById('gate-pass')) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  // hidden from the eye, from Tab and from screen readers, yet still laid out: the list skips a field with display: none
  const look = await name.evaluate((n) => { const s = getComputedStyle(n);
    return { laidOut: s.display !== 'none' && s.visibility === 'visible', opacity: s.opacity, touch: s.pointerEvents, flow: s.position, tab: n.tabIndex, aria: n.getAttribute('aria-hidden') }; });
  expect(look).toEqual({ laidOut: true, opacity: '0', touch: 'none', flow: 'absolute', tab: -1, aria: 'true' });
  await expect(pass).toBeFocused(); // the screen opens on the passphrase, where the phone offers the saved one
  await page.keyboard.press('Shift+Tab');
  await expect(name).not.toBeFocused();
});

test('a filled form opens like a typed one; a wrong passphrase keeps the screen, the right one takes it off the page; the name is never kept', async ({ page }) => {
  const name = page.locator('#gate-form input[autocomplete="username"]');
  await name.fill('Mülakat Trainer'); // what the list writes back with the passphrase
  await page.fill('#gate-pass', 'wrong words');
  await page.locator('#gate-pass').press('Enter');
  await expect(page.locator('#gate-err')).toBeVisible({ timeout: 30000 });
  await expect(page.locator('#gate')).toBeVisible();
  await page.fill('#gate-pass', PASS);
  await page.locator('#gate-pass').press('Enter');
  await expect(page.locator('#gate')).toHaveCount(0, { timeout: 30000 }); // gone from the page: the phone then offers to save
  const kept = JSON.stringify(await dumpStore(page));
  expect(kept).not.toContain('Mülakat Trainer');
  expect(kept).not.toContain(PASS);
});

test.describe('on a touch screen', () => {
  test.use({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });
  test('the passphrase and Aç sit in the top half, clear of the keyboard that rises over the lower half', async ({ page }) => {
    const btn = await page.locator('#gate-form button[type=submit]').boundingBox();
    expect(btn.y + btn.height).toBeLessThan(852 / 2);
  });
});
