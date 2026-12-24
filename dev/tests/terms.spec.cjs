'use strict';
// A set's own terms (data.terms in the seed: { hear, say, plan }) reach the app with the set, so the public code names none.
// Runs on a made-up set encrypted with a made-up passphrase; no TRAINER_PASS needed.
const { test, expect } = require('@playwright/test');
const { ROOT, dumpStore } = require('./helpers.cjs');
const { encryptSeed, freshSeed, readFile } = require('../lib/seed.cjs');
const PASS = 'made up words';
const HTML = readFile(ROOT + '/index.html');
const line = (id, en, tr) => ({ id, en, tr, tier: 'ezber', mk: ['garden gate'] });
const LINES = [line('demo-01', 'The garden gate has Melu paint.', 'Bahçe kapısı Melu boyalı.'), line('demo-02', 'A garden gate needs two hinges.', 'Bahçe kapısına iki menteşe gerekir.')];
const set = (v, order, extra) => ({ v, order, hist: order.length > 1 ? { v1: ['demo-01', 'demo-02'] } : {}, kalip: [],
  answers: { demo: { q: 'How is the garden?', qtr: 'Bahçe nasıl?', code: 'S1', order: 1, day: 1, lines: LINES } }, ...extra });
const TERMS = { hear: { Melu: ['meloo'] }, say: [['Melu', 'may loo']], plan: 'https://example.com/plan' };
const OLD = set('v1', ['v1']), NEW = set('v2', ['v1', 'v2'], { terms: TERMS });

// Serves the given set as the app's data file; a second call is the app's next release on the same device (same salt).
let BASE;
async function serve(page, data) {
  BASE = BASE || await freshSeed(PASS, OLD, OLD.v);
  const body = await encryptSeed(BASE, PASS, data, data.v);
  await page.unroute('**/data.json'); await page.route('**/data.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body }));
}
async function open(page) {
  await page.goto('index.html');
  await page.fill('#gate-pass', PASS); await page.locator('#gate-form button[type=submit]').click();
  await expect(page.locator('#gate')).toBeHidden({ timeout: 30000 });
}
const score = (page) => page.evaluate((l) => window.__dict.check(l, 'the garden gate has meloo paint').grade, LINES[0]);
const progress = { intro: { demo: '2026-01-01' }, reh: {}, first: '2026-01-01' };
const srs = { c: { 'demo-01': { p: { ivl: 3, ease: 2.5, due: '2026-12-01', reps: 2, lapses: 0 } } } };
const U = 'data/users/local/';

test.use({ serviceWorkers: 'block' });

test('a device on the set without terms gets them with the next set; progress and edits stay, no passphrase asked', async ({ page }) => {
  await serve(page, OLD); await open(page);
  expect((await dumpStore(page)).__terms).toBeUndefined();
  expect(await score(page)).toBeLessThan(2);
  await page.evaluate(([p, s, U]) => {
    const put = (k, v) => localStorage.setItem('mt1:' + k, JSON.stringify(v)), a = JSON.parse(localStorage.getItem('mt1:answers/demo'));
    a.lines[1].en = 'A garden gate needs three hinges.'; a.lines[1].edited = true;
    put('answers/demo', a); put(U + 'progress', p); put(U + 'srs_demo', s);
  }, [progress, srs, U]);

  await serve(page, NEW); await page.goto('index.html');
  await expect.poll(async () => (await dumpStore(page)).__seed.v).toBe('v2');
  await expect(page.locator('#gate')).toBeHidden();
  const d = await dumpStore(page);
  expect(d.__terms).toEqual(TERMS);
  expect(d[U + 'progress']).toEqual(progress); expect(d[U + 'srs_demo']).toEqual(srs);
  expect(d['answers/demo'].lines[1].en).toBe('A garden gate needs three hinges.');
  expect(await score(page)).toBe(2); // at once, without a reload
  expect(await page.evaluate(() => window.__i18n.say('Melu 3 × 4 A/B', 'en'))).toBe('may loo 3 by 4 A B');
  await page.reload();
  expect(await score(page)).toBe(2); // and from the device's own copy
});

test('a progress code made before the terms imports: progress, edits and the terms are all there', async ({ page }) => {
  await serve(page, NEW); await open(page);
  const old = { v: 1, at: '2026-01-02', U: { settings: {}, progress, log: { days: {} }, tests: { list: [] }, srs: { demo: srs } },
    answers: [{ _id: 'demo', ...OLD.answers.demo, lines: [LINES[0], { ...LINES[1], en: 'A garden gate needs four hinges.', edited: true }] }] };
  const code = 'MT1:' + Buffer.from(JSON.stringify(old), 'utf8').toString('base64');
  await page.locator('[data-tab="settings"]').first().click();
  await page.fill('#imp-code', code);
  const imp = page.locator('[data-act="importProg"]'); await imp.click(); await imp.click(); // the second tap confirms
  await expect.poll(async () => ((await dumpStore(page))['answers/demo'].lines[1] || {}).en).toBe('A garden gate needs four hinges.');
  await expect.poll(async () => (await dumpStore(page))[U + 'srs_demo']).toEqual(srs);
  expect((await dumpStore(page)).__terms).toEqual(TERMS);
  expect(await score(page)).toBe(2);
});

test('the plan link is shown only when the set has one; a language reads by its own rules', async ({ page }) => {
  await serve(page, NEW); await open(page);
  await page.locator('[data-tab="settings"]').first().click();
  await expect(page.locator('a[href="' + TERMS.plan + '"]')).toHaveCount(1);
  await page.evaluate(() => window.__i18n.setTerms(null));
  expect(await page.evaluate(() => [window.__i18n.terms().plan, window.__i18n.say('Melu 3 × 4', 'tr')])).toEqual([undefined, 'Melu 3 × 4']);
  expect(HTML).not.toContain('claude.ai/artifact');
});
