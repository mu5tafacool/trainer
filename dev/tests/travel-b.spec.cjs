'use strict';
// Travel B (d26): Tanışma, the 9th topic, built from the speaker's own facts (Ayarlar → Tanışma: name and city as typed,
// job and hobby found in the set's lists by typing, or the speaker's own words for each language inside the line's frame
// when not in them); a line whose fact is missing is left out, with none the topic is gone. Turkish city
// ablative, French de / d', job by gender, öğrenci with its own sentence. Street-form notes (ES/FR): a small grey line
// under the target sentence, never drilled. A new line in Yol tarifi (t4-06).
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { stubSpeech, ROOT } = require('./helpers.cjs');
const ME = JSON.parse(fs.readFileSync(path.join(ROOT, 'dev/travel/set.json'), 'utf8')).me;

async function open(page, lang, me, gender) {
  await stubSpeech(page);
  await page.addInitScript(([l, m, g]) => {
    if (sessionStorage.getItem('set')) return; sessionStorage.setItem('set', '1'); // once: Kaydet and reloads keep what the page saved
    localStorage.setItem('mt2:__tgt', l); if (m) localStorage.setItem('mt2:__me', JSON.stringify(m)); if (g) localStorage.setItem('mt2:__gender', g);
  }, [lang, me || null, gender || '']);
  await page.route('**/audio*.bin', (r) => r.abort());
  await page.goto('travel.html');
  await expect(page.locator('#gate')).toBeHidden();
}
const lines = (page, aid) => page.evaluate((aid) => { const k = 'mt2:' + window.__i18n.profile.tgt + ':answers/' + aid, a = JSON.parse(localStorage.getItem(k) || 'null'); return a && a.lines.map((l) => [l.tr, l[window.__i18n.profile.tgt], l.tu || '']); }, aid);
// a clean browser for each case (the start-up script of an earlier case would run again)
async function fresh(browser, lang, me, gender) { const ctx = await browser.newContext(), page = await ctx.newPage(); await open(page, lang, me, gender); return page; }
const DENIZ = { name: 'Deniz', city: 'İzmir', job: 'engineer', hobby: 'reading' };

test('no facts: no Tanışma topic; job and hobby are found by typing: Türkçe with or without its letters, or the word learned', async ({ page }) => {
  await open(page, 'fr', null, 'f');
  expect(await lines(page, 't9')).toBeNull();
  await page.locator('nav.tabs [data-tab="settings"]').click();
  const P = page.locator('#me-panel'), job = page.locator('#me-job'), list = page.locator('#me-job-l');
  await expect(P.locator('h2')).toHaveText('Tanışma');
  await expect(P.locator('details.howto summary')).toHaveText('Tanışma nasıl çalışır?');
  await expect(P.locator('details.howto li')).toHaveCount(5);
  await expect(list).toBeHidden();
  await job.focus();
  await expect(list.locator('button')).toHaveCount(ME.job.length); // empty field: the whole list
  await expect(job).toHaveAttribute('aria-expanded', 'true');
  await job.fill('muhendis');
  await expect(list.locator('button')).toHaveText(['mühendis ingénieure', 'yazılım mühendisi ingénieure logiciel']); // her form, female speaker
  await job.fill('infirm');
  await expect(list.locator('button')).toHaveText(['hemşire infirmière']);
  await expect(page.locator('#me-job-own')).toBeHidden(); // something in the list still fits: no own-words fields yet
  await job.fill('ÖĞRENCİ');
  await expect(list).toBeHidden(); // the whole name: chosen, nothing more to show
  await expect(page.locator('#me-job-own')).toBeHidden();
  await page.locator('#me-hobby').focus();
  await expect(page.locator('#me-hobby-l button')).toHaveCount(ME.hobby.length);
  await expect(list).toBeHidden();
});

test('Kaydet in Ayarlar builds the four lines in the language learned (FR, female speaker)', async ({ page }) => {
  await open(page, 'fr', null, 'f');
  await page.locator('nav.tabs [data-tab="settings"]').click();
  await page.locator('#me-name').fill('Deniz'); await page.locator('#me-city').fill('İzmir');
  await page.locator('#me-job').fill('mühen'); await page.locator('#me-job-l [data-id="engineer"]').click();
  await expect(page.locator('#me-job')).toHaveValue('mühendis');
  await page.locator('#me-hobby').fill('yürüyüş'); await page.locator('#me-hobby').press('Enter'); // Enter takes the first match
  await expect(page.locator('#me-hobby')).toHaveValue('yürüyüş yapmayı');
  await page.locator('[data-act="meSave"]').click();
  await page.waitForLoadState('load');
  await expect.poll(() => lines(page, 't9')).toEqual([
    ['Benim adım Deniz. Ya sizin?', "Je m'appelle Deniz. Et vous ?", "Je m'appelle Deniz. Et toi ?"],
    ["İzmir'den geliyorum.", "Je viens d'İzmir.", ''],
    ['Mühendis olarak çalışıyorum.', 'Je travaille comme ingénieure.', ''],
    ['Boş zamanlarımda yürüyüş yapmayı seviyorum.', 'Pendant mon temps libre, j\'aime faire de la randonnée.', '']]);
  await page.locator('nav.tabs [data-tab="settings"]').click();
  await expect(page.locator('#me-name')).toHaveValue('Deniz');
  await expect(page.locator('#me-job')).toHaveValue('mühendis');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mt2:__me')))).toEqual({ name: 'Deniz', city: 'İzmir', job: 'engineer', hobby: 'hiking' });
});

test('not in the list: written in Türkçe and the language learned inside the line\'s frame; another language adds its own, the first stays', async ({ page, browser }) => {
  await open(page, 'es');
  await page.locator('nav.tabs [data-tab="settings"]').click();
  const own = page.locator('#me-job-own');
  await page.locator('#me-job').fill('dalgıç');
  await expect(own.locator('label.frame')).toHaveText(['TR olarak çalışıyorum.', 'ESTrabajo como .']);
  await expect(page.locator('#me-job-tr')).toHaveValue('dalgıç'); // follows the search field until changed
  await page.locator('#me-job-es').fill('buzo');
  await page.locator('#me-hobby').fill('yelken yapmayı'); await page.locator('#me-hobby-es').fill('navegar');
  await page.locator('[data-act="meSave"]').click();
  await page.waitForLoadState('load');
  await expect.poll(() => lines(page, 't9')).toEqual([
    ['Dalgıç olarak çalışıyorum.', 'Trabajo como buzo.', ''], ['Boş zamanlarımda yelken yapmayı seviyorum.', 'En mi tiempo libre, me gusta navegar.', '']]);
  const me = await page.evaluate(() => JSON.parse(localStorage.getItem('mt2:__me')));
  expect(me).toEqual({ name: '', city: '', job: { tr: 'dalgıç', es: 'buzo' }, hobby: { tr: 'yelken yapmayı', es: 'navegar' } });
  const fr = await fresh(browser, 'fr', me);
  expect(await lines(fr, 't9')).toBeNull(); // nothing written in French yet
  await fr.locator('nav.tabs [data-tab="settings"]').click();
  await expect(fr.locator('#me-job')).toHaveValue('dalgıç');
  await expect(fr.locator('#me-job-own label.frame')).toHaveText(['TR olarak çalışıyorum.', 'FRJe travaille comme .']);
  await fr.locator('#me-job-fr').fill('plongeur');
  await fr.locator('[data-act="meSave"]').click();
  await fr.waitForLoadState('load');
  await expect.poll(() => lines(fr, 't9')).toEqual([['Dalgıç olarak çalışıyorum.', 'Je travaille comme plongeur.', '']]);
  expect((await fr.evaluate(() => JSON.parse(localStorage.getItem('mt2:__me')))).job).toEqual({ tr: 'dalgıç', es: 'buzo', fr: 'plongeur' });
  await fr.context().close();
});

test('Turkish ablative by the last vowel and a hard final consonant; French de before a consonant', async ({ browser }) => {
  for (const [city, tr, fr] of [['Kars', "Kars'tan", 'de Kars'], ['Ankara', "Ankara'dan", "d'Ankara"], ['Bitlis', "Bitlis'ten", 'de Bitlis'], ['Ordu', "Ordu'dan", "d'Ordu"], ['Rize', "Rize'den", 'de Rize']]) {
    const page = await fresh(browser, 'fr', { city });
    expect(await lines(page, 't9')).toEqual([[tr + ' geliyorum.', 'Je viens ' + fr + '.', '']]);
    await page.context().close();
  }
});

test('öğrenci has its own sentence; ES by gender; EN with a / an', async ({ browser }) => {
  let page = await fresh(browser, 'es', { job: 'student' }, 'f');
  expect(await lines(page, 't9')).toEqual([['Öğrenciyim.', 'Soy estudiante.', '']]);
  page = await fresh(browser, 'fr', { job: 'student' }, 'f');
  expect(await lines(page, 't9')).toEqual([['Öğrenciyim.', 'Je suis étudiante.', '']]);
  page = await fresh(browser, 'es', { job: 'nurse' }, 'f');
  expect(await lines(page, 't9')).toEqual([['Hemşire olarak çalışıyorum.', 'Trabajo como enfermera.', '']]);
  page = await fresh(browser, 'en', { job: 'accountant', hobby: 'music' });
  expect(await lines(page, 't9')).toEqual([['Muhasebeci olarak çalışıyorum.', 'I work as an accountant.', ''], ['Boş zamanlarımda müzik dinlemeyi seviyorum.', 'In my free time, I like listening to music.', '']]);
  page = await fresh(browser, 'en', { job: 'waiter' }, 'f');
  expect(await lines(page, 't9')).toEqual([['Garson olarak çalışıyorum.', 'I work as a waitress.', '']]);
  page = await fresh(browser, 'es', { job: 'retired' }, 'f');
  expect(await lines(page, 't9')).toEqual([['Emekliyim.', 'Estoy jubilada.', '']]);
});

test('clearing every fact takes the topic away again', async ({ page }) => {
  await open(page, 'en', DENIZ);
  expect((await lines(page, 't9')).length).toBe(4);
  await page.locator('nav.tabs [data-tab="settings"]').click();
  for (const id of ['#me-name', '#me-city']) await page.locator(id).fill('');
  for (const id of ['#me-job', '#me-hobby']) await page.locator(id).fill('');
  await page.locator('[data-act="meSave"]').click();
  await page.waitForLoadState('load');
  await expect.poll(() => lines(page, 't9')).toBeNull();
  await page.locator('nav.tabs [data-tab="lines"]').click();
  await expect(page.locator('[data-act="toggleAns"][data-id="t9"]')).toHaveCount(0);
});

test('street form: a grey "Samimi" line under the ES / FR sentence in Cümleler, none in EN; t4-06 is in Yol tarifi', async ({ page, browser }) => {
  await open(page, 'es', DENIZ);
  await page.locator('nav.tabs [data-tab="lines"]').click();
  await page.locator('[data-act="toggleAns"][data-id="t1"]').click();
  const row = page.locator('#view li.line').filter({ hasText: 'Disculpe, tengo una pregunta.' });
  await expect(row.locator('p.tu')).toHaveText('Samimi: Disculpa, tengo una pregunta.');
  await page.locator('[data-act="toggleAns"][data-id="t9"]').click();
  await expect(page.locator('#view li.line p.tu').filter({ hasText: '¿Y tú?' })).toHaveText('Samimi: Me llamo Deniz. ¿Y tú?');
  expect((await lines(page, 't4')).map((l) => l[1])).toContain('Gire a la derecha en la segunda calle.');
  const en = await fresh(browser, 'en');
  await en.locator('nav.tabs [data-tab="lines"]').click();
  await en.locator('[data-act="toggleAns"][data-id="t1"]').click();
  await expect(en.locator('#view li.line p.en').first()).toBeVisible();
  await expect(en.locator('#view li.line p.tu')).toHaveCount(0);
});

test('word box in Tanışma: a word of the frame opens, the speaker\'s own name opens nothing', async ({ page }) => {
  await open(page, 'fr', DENIZ);
  await page.locator('nav.tabs [data-tab="lines"]').click();
  await page.locator('[data-act="toggleAns"][data-id="t9"]').click();
  const at = (word) => page.evaluate((w) => {
    const p = [...document.querySelectorAll('#view li.line p.en')].find((x) => x.textContent.includes(w)); p.scrollIntoView({ block: 'center' });
    const n = p.firstChild, a = n.textContent.indexOf(w), r = document.createRange(); r.setStart(n, a); r.setEnd(n, a + w.length); const b = r.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  }, word);
  let pt = await at('Deniz'); await page.mouse.click(pt.x, pt.y);
  await expect(page.locator('#glbox.open')).toHaveCount(0);
  pt = await at('travaille'); await page.mouse.click(pt.x, pt.y);
  await expect(page.locator('#glbox .mean')).toHaveText('… olarak çalışıyorum');
});

test('on a touch screen every field is at least 16px, so the phone never zooms in on it (Tanışma, import, reset)', async ({ browser }) => {
  const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 393, height: 852 } }), page = await ctx.newPage();
  await open(page, 'es');
  await page.getByRole('button', { name: 'Ayarlar', exact: true }).first().click();
  await page.locator('[data-act="resetAsk"]').click();
  const sizes = await page.evaluate(() => [...document.querySelectorAll('input:not([type=range]):not([type=checkbox]):not([type=radio]), textarea, select')]
    .filter((e) => e.getClientRects().length).map((e) => [e.id, parseFloat(getComputedStyle(e).fontSize)]));
  expect(sizes.map((x) => x[0])).toEqual(expect.arrayContaining(['me-name', 'imp-code', 'reset-ok']));
  expect(sizes.filter((x) => x[1] < 16)).toEqual([]);
  await ctx.close();
});

test('on a touch screen the docked tabs step aside while a field has the keyboard, and come back after', async ({ browser }) => {
  const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 393, height: 852 } }), page = await ctx.newPage();
  await open(page, 'es');
  await page.getByRole('button', { name: 'Ayarlar', exact: true }).first().click();
  const tabs = page.locator('nav.tabs');
  await expect(tabs).toBeVisible();
  await page.locator('#me-name').focus();
  await expect(tabs).toBeHidden();
  await page.locator('#me-city').focus(); // moving to the next field keeps them away
  await expect(tabs).toBeHidden();
  await page.locator('#me-city').blur();
  await expect(tabs).toBeVisible();
  await ctx.close();
});

test('the page itself never scrolls: the text scrolls in its own area and the docked tabs stay at the bottom', async ({ browser }) => {
  const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 393, height: 852 } }), page = await ctx.newPage();
  await open(page, 'es');
  await page.getByRole('button', { name: 'Cümleler', exact: true }).first().click();
  const tabs = page.locator('nav.tabs'), box = () => tabs.evaluate((n) => { const r = n.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; });
  const at = await box();
  expect(at.bottom).toBe(852);
  await page.mouse.move(200, 400);
  await page.mouse.wheel(0, 5000);
  await expect.poll(() => page.evaluate(() => document.getElementById('scroll').scrollTop)).toBeGreaterThan(200);
  const page0 = await page.evaluate(() => ({ y: document.scrollingElement.scrollTop, room: document.scrollingElement.scrollHeight - innerHeight }));
  expect(page0).toEqual({ y: 0, room: 0 });
  expect(await box()).toEqual(at);
  const last = await page.evaluate(() => { const v = document.querySelectorAll('#view > *'); return Math.round(v[v.length - 1].getBoundingClientRect().bottom); });
  expect(last).toBeLessThanOrEqual(at.top); // the end of the list is reachable above the tabs, not under them
  await page.getByRole('button', { name: 'Ayarlar', exact: true }).first().click();
  expect(await page.evaluate(() => document.getElementById('scroll').scrollTop)).toBe(0); // a new tab opens at its top
  await ctx.close();
});

