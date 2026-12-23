'use strict';
// Travel voices (d17): open packs, one per language, no passphrase. A phone downloads Turkish and the language it plays;
// another language comes when it is chosen, and the ones already here stay (switching back downloads nothing). When
// unused clips are pruned, the set's other languages and the other gender's forms stay; a clip no text uses goes. The
// travel app keeps its own clip store, so it never touches the interview app's. The locked screen leaves out a card
// without a clip, and says how many and which. Making a clip on the device is offered only for a language with a voice
// for it. (Made-up clips: MP3 frames with no sound.)
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { stubSpeech, ROOT } = require('./helpers.cjs');
const { setClipsOf } = require('../lib/appfn.cjs');
const { packBytes } = require('../lib/packs.cjs');

const SET = JSON.parse(fs.readFileSync(path.join(ROOT, 'dev/travel/set.json'), 'utf8'));
const CLIPS = Object.entries(setClipsOf(SET, 'travel')).map(([t, k]) => ({ k, lang: k.split('.').pop(), text: t.slice(t.indexOf('|') + 1) }));
const GONE = { k: 'gone-01.es', lang: 'es', text: 'Una frase que ya no está en el set.' }; // a clip no text uses any more
// 24 kHz mono 48 kb/s frames (144 bytes) after an ID3 tag, like the shipped clips
const mp3 = () => { const u = new Uint8Array(15 + 144 * 3); u.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 5]); for (let i = 0; i < 3; i++) u.set([0xff, 0xf3, 0x64, 0xc4], 15 + 144 * i); return Buffer.from(u); };
function packs(skip) {
  return ['tr', 'en', 'es', 'fr'].map((lang) => {
    const items = CLIPS.concat([GONE]).filter((c) => c.lang === lang && !(skip || []).includes(c.k)).map((c) => ({ k: c.k, text: c.text, buf: mp3() }));
    return Object.assign(packBytes(items, 'test'), { lang, n: items.length });
  });
}

// the travel page with these packs in its list; returns the languages of the packs downloaded, in order
async function open(page, { lang, gender, skip }) {
  const P = packs(skip), got = [];
  const meta = { v: 'a-test', plain: true, packs: P.map((p) => ({ file: p.file, v: p.v, n: p.n, lang: p.lang })), n: P.reduce((n, p) => n + p.n, 0) };
  await stubSpeech(page);
  await page.route('**/travel.html', async (r) => {
    const res = await r.fetch(), body = (await res.text()).replace(/(<script id="audio-meta" type="application\/json">)[\s\S]*?(<\/script>)/, (_, a, b) => a + JSON.stringify(meta) + b);
    await r.fulfill({ response: res, body });
  });
  await page.route('**/audio-*.bin', (r) => {
    const p = P.find((x) => r.request().url().endsWith('/' + x.file));
    if (!p) return r.abort();
    got.push(p.lang); return r.fulfill({ body: p.plain, contentType: 'application/octet-stream' });
  });
  await page.addInitScript(([l, g]) => {
    if (sessionStorage.getItem('set')) return; sessionStorage.setItem('set', '1');
    localStorage.setItem('mt2:__tgt', l); localStorage.setItem('mt2:__gender', g);
  }, [lang, gender || 'm']);
  await page.goto('travel.html');
  await ready(page, lang);
  return got;
}
const ready = (page, lang) => page.waitForFunction((l) => Object.keys(window.__LOCAL_AUDIO || {}).some((k) => k.indexOf(l + '|') === 0) && Object.keys(window.__LOCAL_AUDIO).some((k) => k.indexOf('tr|') === 0), lang, { timeout: 30000 });
async function switchTo(page, lang) {
  await Promise.all([page.waitForEvent('load'), page.evaluate((l) => window.__i18n.setTgt(l), lang)]);
  await ready(page, lang);
}
// the keys in each store of an IndexedDB database, or null when the page never made it
const stores = (page, name) => page.evaluate(async (name) => {
  if (!(await indexedDB.databases()).some((d) => d.name === name)) return null;
  return new Promise((res, rej) => {
    const r = indexedDB.open(name);
    r.onsuccess = () => {
      const d = r.result, out = {}, names = [...d.objectStoreNames];
      if (!names.length) { d.close(); res(out); return; }
      const tx = d.transaction(names);
      names.forEach((s) => { const q = tx.objectStore(s).getAllKeys(); q.onsuccess = () => { out[s] = q.result; }; });
      tx.oncomplete = () => { d.close(); res(out); };
    };
    r.onerror = () => rej(r.error);
  });
}, name);

test('open packs, no passphrase: Turkish and the chosen language come; another language when chosen; switching back downloads nothing', async ({ page }) => {
  const got = await open(page, { lang: 'es' });
  expect(got).toEqual(['tr', 'es']);
  expect(await page.locator('#gate').isHidden()).toBe(true);
  expect((await stores(page, 'mt2-audio')).clips.filter((k) => k.endsWith('.es')).length).toBeGreaterThan(100);

  got.length = 0;
  await switchTo(page, 'fr');
  expect(got).toEqual(['fr']);
  const keys = (await stores(page, 'mt2-audio')).clips;
  expect(keys.some((k) => k.endsWith('.es')) && keys.some((k) => k.endsWith('.fr'))).toBe(true); // Spanish stays

  got.length = 0;
  await switchTo(page, 'es');
  expect(got).toEqual([]);
});

test('pruning keeps the other languages and the other gender\'s forms; a clip no text uses goes', async ({ page }) => {
  await open(page, { lang: 'es', gender: 'm' });
  await switchTo(page, 'fr'); // a male speaker on French, with Spanish already here
  await expect.poll(async () => { await page.evaluate(() => window.__pruneAudio()); return (await stores(page, 'mt2-audio')).clips.includes(GONE.k); }, { timeout: 15000 }).toBe(false);
  const keys = (await stores(page, 'mt2-audio')).clips;
  expect(keys).toContain('t1-04~f.fr'); // the female form, never shown to this speaker
  expect(keys.filter((k) => k.endsWith('.es')).length).toBe(CLIPS.filter((c) => c.lang === 'es').length); // every Spanish clip
  expect(keys.filter((k) => /^t9-03-.+\.fr$/.test(k)).length).toBeGreaterThan(40); // Tanışma: every job, though none is set
});

test('the travel app never touches the interview app\'s clip store', async ({ page }) => {
  await open(page, { lang: 'es' });
  expect(await stores(page, 'mt-audio')).toBeNull();
  await page.evaluate(() => new Promise((res, rej) => { // the interview app's store on the same site: a shipped and a device clip
    const r = indexedDB.open('mt-audio', 2);
    r.onupgradeneeded = () => { r.result.createObjectStore('clips'); r.result.createObjectStore('gen'); };
    r.onsuccess = () => {
      const tx = r.result.transaction(['clips', 'gen'], 'readwrite');
      tx.objectStore('clips').put({ text: 'A line of the other app.', buf: new ArrayBuffer(8) }, 'x-01.en');
      tx.objectStore('gen').put({ text: 'Another line.', buf: new ArrayBuffer(8) }, 'en|Another line.');
      tx.oncomplete = () => { r.result.close(); res(); }; tx.onerror = () => rej(tx.error);
    };
  }));
  await page.reload();
  await ready(page, 'es');
  await page.evaluate(() => window.__pruneAudio());
  expect(await stores(page, 'mt-audio')).toEqual({ clips: ['x-01.en'], gen: ['en|Another line.'] });
});

test('Dinle: the locked screen leaves out a card without a clip, says how many and lists which', async ({ page }) => {
  const line = SET.answers.t1.lines.find((l) => l.id === 't1-05');
  await open(page, { lang: 'es', skip: ['t1-05.es'] });
  await page.getByRole('button', { name: 'Dinle', exact: true }).first().click();
  await expect(page.locator('.hero .sub')).toContainText('Ekran kilitliyken de çalar.');
  const box = page.locator('details.lockskip');
  await expect(box.locator('summary')).toHaveText('1 kart kilitte atlanır');
  await box.locator('summary').click();
  await expect(box.locator('li')).toHaveText([line.es]);

  const pos = page.locator('#player .ctx .mono').first();
  await page.locator('[data-act="trackPlay"]').click();
  const locked = Number((await pos.textContent()).split('/')[1]);
  await page.locator('[data-act="trackStop"]').click();
  await page.locator('label.tchip', { has: page.locator('#tr-lock') }).click(); // Kilitte çal off: every card, screen on
  await expect(box).toHaveCount(0);
  await page.locator('[data-act="trackPlay"]').click();
  expect(Number((await pos.textContent()).split('/')[1])).toBe(locked + 1);
});

test('the on-device voice is offered only for a target language that has one: none for Spanish, its own for English', async ({ page }) => {
  await open(page, { lang: 'es' });
  expect(await page.evaluate(() => !!window.__localTTS)).toBe(false);
  await page.getByRole('button', { name: 'Ayarlar', exact: true }).first().click();
  await expect(page.locator('#rate-en')).toBeVisible();
  await expect(page.locator('[data-act="ttsEnable"]')).toHaveCount(0);

  await switchTo(page, 'en');
  expect(await page.evaluate(() => !!window.__localTTS)).toBe(true);
  await page.getByRole('button', { name: 'Ayarlar', exact: true }).first().click();
  await expect(page.locator('[data-act="ttsEnable"]')).toHaveCount(1);
  await expect(page.locator('section.panel', { has: page.locator('[data-act="ttsEnable"]') })).toContainText('İngilizce satırları bu cihazda Fenrir sesiyle');
});

test('progress reset in travel: only this language\'s progress goes; sounds, the other languages, Tanışma and the interview app stay; Dinle plays; undo brings it back', async ({ page }) => {
  const got = await open(page, { lang: 'es' });
  expect(got).toEqual(['tr', 'es']);
  const ids = SET.answers.t1.lines.slice(0, 2).map((l) => l.id);
  const srs = { c: Object.fromEntries(ids.map((id) => [id, { p: { ivl: 1, ease: 2.5, due: '2026-01-02', reps: 1, lapses: 0 } }])) };
  const keep = { // keys a reset in Spanish must leave as they are
    'mt2:fr:data/users/local/srs_t1': JSON.stringify(srs),
    'mt2:__me': JSON.stringify({ name: 'Ada' }),
    'mt1:data/users/local/srs_x1': JSON.stringify(srs),
  };
  await page.evaluate(([s, keep]) => {
    localStorage.setItem('mt2:es:data/users/local/srs_t1', s);
    localStorage.setItem('mt2:es:data/users/local/progress', JSON.stringify({ intro: { t1: '2026-01-01' }, reh: {}, first: '2026-01-01' }));
    Object.entries(keep).forEach(([k, v]) => localStorage.setItem(k, v));
  }, [JSON.stringify(srs), keep]);
  await page.reload();
  await ready(page, 'es');
  const clips = (await stores(page, 'mt2-audio')).clips.length;
  const esSrs = () => page.evaluate(() => JSON.parse(localStorage.getItem('mt2:es:data/users/local/srs_t1') || 'null'));
  got.length = 0;

  await page.getByRole('button', { name: 'Ayarlar', exact: true }).first().click();
  await page.locator('[data-act="resetAsk"]').click();
  await page.fill('#reset-ok', 'sıfırla');
  await page.locator('#reset-do').click();
  await expect(page.getByText('İlerleme sıfırlandı')).toBeVisible();
  await expect.poll(async () => Object.keys((await esSrs()).c).length).toBe(0);
  expect(await page.evaluate((ks) => ks.map((k) => localStorage.getItem(k)), Object.keys(keep))).toEqual(Object.values(keep));
  expect((await stores(page, 'mt2-audio')).clips.length).toBe(clips);

  await page.reload();
  await ready(page, 'es');
  expect(got).toEqual([]); // nothing downloaded again
  await page.getByRole('button', { name: 'Dinle', exact: true }).first().click();
  await page.locator('[data-act="trackPlay"]').click();
  expect(Number((await page.locator('#player .ctx .mono').first().textContent()).split('/')[1])).toBeGreaterThan(0);
  await page.locator('[data-act="trackStop"]').click();

  await page.getByRole('button', { name: 'Ayarlar', exact: true }).first().click();
  await page.locator('[data-act="resetUndo"]').click();
  await expect(page.getByText('Sıfırlama geri alındı')).toBeVisible();
  await expect.poll(async () => Object.keys((await esSrs()).c)).toEqual(ids);
});

test('Settings counts only the lines the app reads (no topic questions) and Dinle says the files play', async ({ page }) => {
  await open(page, { lang: 'es', skip: ['t1-05.es'] });
  await page.getByRole('button', { name: 'Ayarlar', exact: true }).first().click();
  const m = /Kaliteli İspanyolca ses: (\d+)\/(\d+) · Türkçe: (\d+)\/(\d+)/.exec(await page.locator('#view').innerText());
  expect(m).not.toBeNull();
  expect([+m[2] - +m[1], +m[2]]).toEqual([1, +m[4]]); // one Spanish clip left out; as many lines as Turkish ones
  await page.getByRole('button', { name: 'Dinle', exact: true }).first().click();
  await expect(page.locator('#player .hint').first()).toContainText('Ses hazır dosyalardan (dosyası olmayan satır:');
});
