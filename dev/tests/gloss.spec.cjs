'use strict';
// d69 word box (travel): a tap on a word of a target sentence on screen opens one bottom sheet with the word or phrase,
// okunuş, Türkçe karşılık, a note, a phrase's words and two speaker buttons; the word is spoken at once (Ayarlar can turn
// that off; the buttons still speak). Nothing is marked
// in the sentence. Lookup: a line's own entry, then the longest phrase, then the word (FR "carte": harita, menü, kart).
// The sheet closes the same way everywhere: the grip, a tap outside, Esc. The interview app has no dictionary.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { stubSpeech, ROOT } = require('./helpers.cjs');
const { check, lookup } = require('../tools/gloss.cjs');

const SET = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'dev/travel/set.json'), 'utf8'));
const box = (page) => page.locator('#glbox');

async function open(page, lang) {
  await stubSpeech(page);
  await page.addInitScript((l) => localStorage.setItem('mt2:__tgt', l), lang);
  await page.route('**/audio*.bin', (r) => r.abort());
  await page.goto('travel.html');
  await expect(page.locator('#gate')).toBeHidden();
  await page.locator('nav.tabs [data-tab="lines"]').click();
}
// the answer of a line open in Cümleler, the word at its n-th place clicked where it is drawn
async function tapWord(page, lid, word, nth = 0) {
  const aid = lid.split('-')[0];
  const head = page.locator(`[data-act="toggleAns"][data-id="${aid}"]`);
  if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
  const text = SET().answers[aid].lines.find((l) => l.id === lid)[await page.evaluate(() => window.__i18n.profile.tgt)];
  const pt = await page.evaluate(({ text, word, nth }) => {
    const p = [...document.querySelectorAll('#view li.line p.en')].find((x) => x.textContent === text);
    const node = p.firstChild, re = new RegExp('(^|[^\\p{L}])(' + word + ')(?![\\p{L}])', 'giu'); let m, i = -1;
    while ((m = re.exec(node.textContent)) && ++i < nth);
    const a = m.index + m[1].length, r = document.createRange(); r.setStart(node, a); r.setEnd(node, a + word.length);
    p.scrollIntoView({ block: 'center' }); const b = r.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  }, { text, word, nth });
  await page.mouse.click(pt.x, pt.y);
}

test('the check: every word of every sentence has an entry, and a missing one stops the build', () => {
  const r = check(SET());
  expect(r.errors).toEqual([]);
  for (const l of ['en', 'es', 'fr']) expect(r.count[l].k).toBeGreaterThan(100);
  const broken = SET(); delete broken.gloss.tr.fr.k.carte;
  expect(check(broken).errors.join('\n')).toMatch(/no entry for "carte"/);
  const half = SET(); delete half.me.hobby.find((x) => x.id === 'chess').es; // a new language: the build lists what Tanışma still lacks
  expect(check(half).errors).toContain('tr→es Tanışma list: "chess" has no es');
});

test('lookup: the line wins, then the longest phrase, then the word; French elisions are words of their own', () => {
  const { glossUnits, glossToks } = lookup(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'));
  const G = { k: { a: ['a', 'bir'], b: ['b', 'iki'], c: ['c', 'üç'], "l'": ['l', '(the)'], x: ['x', 'genel'] },
    p: { 'a b': ['ab', 'birlikte'], 'a b c': ['abc', 'üçü birlikte'] }, s: { L1: { x: 'bu satırda' } } };
  expect(glossUnits('a b c b', 'en', G, 'L0').map((u) => [u.key, u.kind])).toEqual([['a b c', 'p'], ['b', 'k']]);
  expect(glossUnits('a b x', 'en', G, 'L0').map((u) => u.mean)).toEqual(['birlikte', 'genel']);
  expect(glossUnits('a b x', 'en', G, 'L1').map((u) => u.mean)).toEqual(['birlikte', 'bu satırda']);
  expect(glossToks("l'x", 'fr').map((t) => t.w)).toEqual(["l'", 'x']);
  expect(glossToks("l'x", 'en').map((t) => t.w)).toEqual(["l'x"]);
});

test('a tapped word: the sheet with word, okunuş, karşılık; spoken at once; the sentence has no marks', async ({ page }) => {
  await open(page, 'fr');
  const G = SET().gloss.tr.fr;
  await tapWord(page, 't7-04', 'payer');
  await expect(box(page)).toHaveClass(/open/);
  await expect(box(page).locator('.gt')).toHaveText('payer');
  await expect(box(page).locator('.ok')).toHaveText(G.k.payer[0]);
  await expect(box(page).locator('.mean')).toHaveText(G.k.payer[1]);
  await expect.poll(() => page.evaluate(() => window.__spoken.slice(-1)[0])).toBe('payer');
  expect(await page.locator('#view li.line p.en').first().evaluate((p) => p.children.length)).toBe(0);
  await box(page).locator('[data-i="src"]').click();
  await expect.poll(() => page.evaluate(() => window.__spoken.slice(-1)[0])).toBe(G.k.payer[1]);
});

test('Ayarlar "Kelimeyi sesli oku" off: the sheet opens silent, its speaker button still speaks; on again speaks at once', async ({ page }) => {
  await open(page, 'fr');
  const said = () => page.evaluate(() => window.__spoken.filter((t) => t === 'payer').length);
  await page.locator('nav.tabs [data-tab="settings"]').click();
  const sw = page.locator('#set-glsay');
  await expect(sw).toBeChecked();
  await page.locator('label[for="set-glsay"]').click();
  await expect(sw).not.toBeChecked();
  await page.locator('nav.tabs [data-tab="lines"]').click();
  await tapWord(page, 't7-04', 'payer');
  await expect(box(page)).toHaveClass(/open/);
  await page.waitForTimeout(400);
  expect(await said()).toBe(0);
  await box(page).locator('[data-i="tgt"]').click();
  await expect.poll(said).toBe(1);
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.locator('#gate')).toBeHidden();
  await page.locator('nav.tabs [data-tab="settings"]').click();
  await expect(page.locator('#set-glsay')).not.toBeChecked(); // kept
  await page.locator('label[for="set-glsay"]').click();
  await page.locator('nav.tabs [data-tab="lines"]').click();
  await tapWord(page, 't7-04', 'payer');
  await expect.poll(said).toBe(1); // __spoken starts again after the reload
});

test('one word, three lines: carte is harita, menü and kart where it stands', async ({ page }) => {
  await open(page, 'fr');
  const own = SET().gloss.tr.fr.s;
  for (const lid of ['t4-03', 't6-02', 't7-04']) {
    await page.keyboard.press('Escape');
    await tapWord(page, lid, 'carte');
    await expect(box(page).locator('.mean')).toHaveText(own[lid].carte);
  }
});

test('a phrase: any of its words opens the whole phrase with its words below', async ({ page }) => {
  await open(page, 'en');
  const G = SET().gloss.tr.en, line = Object.values(SET().answers).flatMap((a) => a.lines).find((l) => /good morning/i.test(l.en));
  await tapWord(page, line.id, 'morning');
  await expect(box(page).locator('.gt')).toHaveText(/good morning/i);
  await expect(box(page).locator('.mean')).toHaveText(G.p['good morning'][1]);
  await expect(box(page).locator('.parts li')).toHaveText([`good ${G.k.good[1]}`, `morning ${G.k.morning[1]}`]);
});

test('the sheet closes the same three ways: the grip, a tap outside, Esc', async ({ page }) => {
  await open(page, 'es');
  const line = SET().answers.t7.lines[0], w = line.es.match(/\p{L}+/u)[0];
  for (const shut of [() => box(page).locator('.grip').click(), () => page.mouse.click(5, 5), () => page.keyboard.press('Escape')]) {
    await tapWord(page, line.id, w);
    await expect(box(page)).toHaveClass(/open/);
    await shut();
    await expect(box(page)).not.toHaveClass(/open/);
  }
});

test('a masked sentence (the answer is still hidden) opens nothing', async ({ page }) => {
  await open(page, 'fr');
  await page.locator('[data-act="toggleAns"][data-id="t7"]').click();
  await page.locator('#view li.line p.en').first().evaluate((p) => p.classList.add('masked'));
  const b = await page.locator('#view li.line p.en').first().boundingBox();
  await page.mouse.click(b.x + 8, b.y + b.height / 2);
  await expect(box(page)).toHaveCount(0);
});

test('the interview app has no dictionary: a tap on a sentence opens nothing', async ({ page }) => {
  await page.route('**/audio*.bin', (r) => r.abort());
  await page.goto('index.html');
  expect(await page.evaluate(() => [window.__glossAll, document.documentElement.classList.contains('gl')])).toEqual([null, false]);
});
