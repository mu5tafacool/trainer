'use strict';
// The interview set ships in its own file (data.json) beside the app, so the code is the same with or without a set.
// Without the file, a device that never had a set gets a short screen (the app's logo, a line, a way to the travel app);
// a device that has the set opens it from storage when the file can't be reached. Runs on a made-up set encrypted with a
// made-up passphrase; no TRAINER_PASS needed.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, dumpStore } = require('./helpers.cjs');
const { DATA_FILE, freshSeed } = require('../lib/seed.cjs');
const PASS = 'made up words';
const SET = { v: 'v1', order: ['v1'], hist: {}, kalip: [],
  answers: { demo: { q: 'How is the garden?', qtr: 'Bahçe nasıl?', code: 'S1', order: 1, day: 1,
    lines: [{ id: 'demo-01', en: 'The garden gate is blue.', tr: 'Bahçe kapısı mavi.', tier: 'ezber', mk: ['garden gate'] }] } } };

test.use({ serviceWorkers: 'block' });

test('the app carries no set of its own: it names the data file it reads', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const tag = (id) => JSON.parse(html.match(new RegExp('<script id="' + id + '" type="application/json">([\\s\\S]*?)</script>'))[1]);
  expect(tag('seed')).toEqual({ src: DATA_FILE });
  expect(tag('audio-meta')).toEqual({ src: DATA_FILE });
});

test('without a set a new device gets the logo, a line and a way to the travel app; no passphrase is asked', async ({ page }) => {
  await page.route('**/' + DATA_FILE, (r) => r.fulfill({ status: 404, body: '' }));
  await page.goto('index.html');
  const empty = page.locator('#empty');
  await expect(empty).toBeVisible();
  await expect(page.locator('#gate')).toBeHidden();
  await expect(empty.locator('img')).toHaveAttribute('src', 'icon-192.png');
  expect(await empty.locator('img').evaluate((i) => i.complete && i.naturalWidth > 0)).toBe(true);
  await expect(empty.locator('p')).toHaveText('Nothing to rehearse here. The answers seem to be stuck in traffic.');
  const link = empty.getByRole('link', { name: 'Practising for a trip? Try Travel →' });
  await expect(link).toHaveAttribute('href', 'travel.html');
  await link.click();
  await expect(page).toHaveURL(/travel\.html$/);
});

test('a device that has the set opens it from storage when the data file cannot be reached, without asking', async ({ page }) => {
  const body = await freshSeed(PASS, SET, SET.v);
  await page.route('**/' + DATA_FILE, (r) => r.fulfill({ status: 200, contentType: 'application/json', body }));
  await page.goto('index.html');
  await page.fill('#gate-pass', PASS);
  await page.locator('#gate-pass').press('Enter');
  await expect(page.locator('#gate')).toHaveCount(0, { timeout: 30000 });
  const before = await dumpStore(page);

  await page.unroute('**/' + DATA_FILE);
  await page.route('**/' + DATA_FILE, (r) => r.abort('internetdisconnected'));
  await page.reload();
  await expect(page.locator('#view')).toContainText('How is the garden?', { timeout: 15000 });
  await expect(page.locator('#gate')).toBeHidden();
  await expect(page.locator('#empty')).toBeHidden();
  const after = await dumpStore(page);
  expect(after.__seed.v).toBe('v1');
  expect(after.__key).toEqual(before.__key);
});
