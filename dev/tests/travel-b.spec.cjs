'use strict';
// Travel B (d26): Tanışma, the 9th topic, built from the speaker's own facts (Ayarlar → Tanışma: name and city as typed,
// job and hobby from lists); a line whose fact is missing is left out, with none the topic is gone. Turkish city
// ablative, French de / d', job by gender, öğrenci with its own sentence. Street-form notes (ES/FR): a small grey line
// under the target sentence, never drilled. A new line in Yol tarifi (t4-06).
const { test, expect } = require('@playwright/test');
const { stubSpeech } = require('./helpers.cjs');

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

test('no facts: no Tanışma topic; Ayarlar has the panel with the two lists', async ({ page }) => {
  await open(page, 'en');
  expect(await lines(page, 't9')).toBeNull();
  await page.locator('nav.tabs [data-tab="settings"]').click();
  const P = page.locator('#me-panel');
  await expect(P.locator('h2')).toHaveText('Tanışma');
  await expect(P.locator('#me-job option')).toHaveCount(11); // Seç + 10
  await expect(P.locator('#me-hobby option')).toHaveCount(11);
  await expect(P.locator('#me-job option[value="student"]')).toHaveText('öğrenci');
});

test('Kaydet in Ayarlar builds the four lines in the language learned (FR, female speaker)', async ({ page }) => {
  await open(page, 'fr', null, 'f');
  await page.locator('nav.tabs [data-tab="settings"]').click();
  await page.locator('#me-name').fill('Deniz'); await page.locator('#me-city').fill('İzmir');
  await page.locator('#me-job').selectOption('engineer'); await page.locator('#me-hobby').selectOption('hiking');
  await page.locator('[data-act="meSave"]').click();
  await page.waitForLoadState('load');
  await expect.poll(() => lines(page, 't9')).toEqual([
    ['Benim adım Deniz. Ya sizin?', "Je m'appelle Deniz. Et vous ?", "Je m'appelle Deniz. Et toi ?"],
    ["İzmir'den geliyorum.", "Je viens d'İzmir.", ''],
    ['Mühendis olarak çalışıyorum.', 'Je travaille comme ingénieure.', ''],
    ['Boş zamanlarımda yürüyüş yapmayı seviyorum.', 'Pendant mon temps libre, j\'aime faire de la randonnée.', '']]);
  await page.locator('nav.tabs [data-tab="settings"]').click();
  await expect(page.locator('#me-name')).toHaveValue('Deniz');
  await expect(page.locator('#me-job')).toHaveValue('engineer');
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
});

test('clearing every fact takes the topic away again', async ({ page }) => {
  await open(page, 'en', DENIZ);
  expect((await lines(page, 't9')).length).toBe(4);
  await page.locator('nav.tabs [data-tab="settings"]').click();
  for (const id of ['#me-name', '#me-city']) await page.locator(id).fill('');
  await page.locator('#me-job').selectOption(''); await page.locator('#me-hobby').selectOption('');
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
