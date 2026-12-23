'use strict';
// Automatic pattern (autoMk) for a line with no pattern marked: the language's own phrase list and frames, picked by one
// shared method. A pattern never holds a number, a name or a {slot}, is 1–2 chunks of 2+ words in sentence order, and
// covers at most 60% of a line longer than 7 words. Every line of the open set has its own pattern, so autoMk never
// changes what a set shows. Runs on the open travel page: no passphrase. Made-up sentences only.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { stubSpeech, ROOT } = require('./helpers.cjs');
const SET = JSON.parse(fs.readFileSync(path.join(ROOT, 'dev/travel/set.json'), 'utf8'));

async function open(page, lang) {
  await stubSpeech(page);
  await page.addInitScript((l) => localStorage.setItem('mt2:__tgt', l), lang);
  await page.route('**/audio*.bin', (r) => r.abort());
  await page.goto('travel.html');
  await expect(page.locator('#gate')).toBeHidden();
}
const auto = (page, list) => page.evaluate((list) => list.map((e) => window.__kp.auto(e)), list);
const words = (t) => t.split(/\s+/).filter((w) => /[a-z]/i.test(w));

// rules every automatic pattern keeps, for any sentence
function rules(en, mk) {
  expect(mk.length, en).toBeLessThanOrEqual(2);
  let at = 0, n = 0;
  mk.forEach((c) => {
    const k = en.indexOf(c, at);
    expect(k, `"${c}" in order in "${en}"`).toBeGreaterThanOrEqual(at); at = k + c.length;
    expect(words(c).length, c).toBeGreaterThanOrEqual(2);
    expect(c, 'no number or slot').not.toMatch(/\d|[{}]/);
    expect(c, 'no trailing comma or space').not.toMatch(/[\s,;:]$/);
    n += words(c).length;
  });
  const all = words(en).length;
  if (all > 7) expect(n, `coverage of "${en}"`).toBeLessThanOrEqual(Math.floor(all * 0.6));
}

const MADE_UP = [
  'On the other hand, the night run was slower than the morning one.',
  'In my experience, the root cause is usually missing test data.',
  'If the build fails twice, I take it to the lead with the facts.',
  'Since 2019, Marta Lopez has reviewed 40 changes for Brightlane.',
  'I would start by reading the logs, and then I explain the plan to everyone.',
  'Could you show me the way to the old bridge?',
  'We kept the scope small so that the review stayed short and calm.',
  'Thank you very much.',
  'Nothing here repeats.'
];

test('autoMk: phrases from the list and frames are found; the rules hold for made-up and open-set sentences', async ({ page }) => {
  await open(page, 'en');
  const r = await auto(page, MADE_UP);
  MADE_UP.forEach((en, i) => rules(en, r[i]));
  expect(r[0]).toContain('On the other hand');
  expect(r[1]).toEqual(expect.arrayContaining(['In my experience']));
  expect(r[3].join(' '), 'no year, count or name').not.toMatch(/2019|40|Marta|Lopez|Brightlane/);
  expect(r[7], 'a short line may be whole').toEqual(['Thank you very much']);
  const set = Object.values(SET.answers).flatMap((a) => a.lines.map((l) => l.en));
  const o = await auto(page, set);
  set.forEach((en, i) => rules(en, o[i]));
});

test('autoMk: the shared picker keeps order, the 2-chunk limit, no overlap and the 60% cap', async ({ page }) => {
  await open(page, 'en');
  const r = await page.evaluate(() => {
    const en = 'Then we read the logs and the alerts after we merge the next build tonight.';
    const P = window.__kpPick;
    return {
      order: P(en, [{ a: en.indexOf('after we merge'), c: 'after we merge' }, { a: 0, c: 'Then we read' }]),
      limit: P(en, [{ a: 0, c: 'Then we read' }, { a: en.indexOf('the logs'), c: 'the logs' }, { a: en.indexOf('the alerts'), c: 'the alerts' }]),
      overlap: P(en, [{ a: 0, c: 'Then we read' }, { a: 5, c: 'we read the logs' }]),
      cap: P(en, [{ a: 0, c: 'Then we read the logs and the alerts after we' }]),
      one: P(en, [{ a: 0, c: 'Then' }])
    };
  });
  expect(r.order).toEqual(['Then we read', 'after we merge']);
  expect(r.limit).toEqual(['Then we read', 'the logs']);
  expect(r.overlap).toEqual(['Then we read']);
  expect(r.cap).toEqual([]);
  expect(r.one).toEqual([]);
});

test('autoMk: a language without phrase data gets no automatic pattern; a marked or [] line never uses it', async ({ page }) => {
  await open(page, 'fr');
  expect(await auto(page, ['Pourriez-vous parler plus lentement, s\'il vous plaît ?'])).toEqual([[]]);
  const n = await page.evaluate(() => (window.__kp.hl({ fr: 'Pourriez-vous parler plus lentement ?' }).match(/class="kp"/g) || []).length);
  expect(n).toBe(0);
});

test('every open-set line has its own English pattern (the only language with phrase data), so autoMk never changes what the set shows', () => {
  Object.values(SET.answers).forEach((a) => a.lines.forEach((l) => {
    expect(((l.mks || {}).en || []).length, l.en).toBeGreaterThan(0);
  }));
});

test('phrase list data: lower case, 2+ words, no digits, no repeats', async ({ page }) => {
  await open(page, 'en');
  const list = await page.evaluate(() => window.__kpData());
  expect(list.length).toBeGreaterThan(100);
  expect(new Set(list).size).toBe(list.length);
  list.forEach((p) => { expect(p).toBe(p.toLowerCase()); expect(p.split(' ').length, p).toBeGreaterThanOrEqual(2); expect(p).not.toMatch(/\d/); });
});
