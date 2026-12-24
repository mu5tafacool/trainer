'use strict';
// A new passphrase (d33): each seed names its own passphrase rule. The old rule counts only letters and digits, case
// ignored; a new key takes the passphrase exactly as typed (Unicode NFC) and at least 25 characters. A device unlocked
// under the old passphrase asks once for the new one, keeps its progress and fetches its voice packs again, sealed with
// the new key under new names. Runs the real seed and pack libraries on a made-up set with made-up passphrases (in a
// temporary copy of the repo's root files); no TRAINER_PASS needed. (Made-up clips: MP3 frames with no sound.)
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ROOT, dumpStore, writeStore } = require('./helpers.cjs');
const { encryptSeed, rekeySeed, nextVersion, passProblem, readSeedMeta, readFile } = require('../lib/seed.cjs');

const OLD = 'made up words';
const NEW = 'Uydurma Şifre: mavi kapı, 2026 yazı!'; // capitals, Turkish letters, spaces and signs all count now
const SET = { v: 'v1', order: ['v1'], hist: {}, kalip: [],
  answers: { demo: { q: 'How is the garden?', qtr: 'Bahçe nasıl?', code: 'S1', order: 1, day: 1,
    lines: [{ id: 'demo-01', en: 'The garden gate is blue.', tr: 'Bahçe kapısı mavi.', tier: 'ezber', mk: ['garden gate'] }] } } };
const CLIP = { k: 'demo-01.en', text: 'The garden gate is blue.' };
const mp3 = () => { const u = new Uint8Array(15 + 144 * 3); u.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 5]); for (let i = 0; i < 3; i++) u.set([0xff, 0xf3, 0x64, 0xc4], 15 + 144 * i); return Buffer.from(u); };

test.use({ serviceWorkers: 'block' });

// index.html with a seed from before the rules had names (no p), whatever rule the shipped seed has now
function legacyHtml() {
  const html = readFile(path.join(ROOT, 'index.html')), { n, s } = readSeedMeta(html);
  return html.replace(/<script id="seed" type="application\/json">[\s\S]*?<\/script>/, () => '<script id="seed" type="application/json">' + JSON.stringify({ v: 'v0', n, s, i: '', c: '' }) + '</script>');
}

// a temporary repo root: index.html and the seed and pack libraries, so the tools write there and nowhere else
function tempRoot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rekey-'));
  fs.mkdirSync(path.join(dir, 'dev', 'lib'), { recursive: true });
  ['seed.cjs', 'packs.cjs'].forEach((f) => fs.copyFileSync(path.join(ROOT, 'dev', 'lib', f), path.join(dir, 'dev', 'lib', f)));
  return dir;
}
// serves index.html and the voice packs from dir as they are when asked; records which pack files were fetched
async function serve(page, dir, got) {
  await page.route('**/index.html', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: readFile(path.join(dir, 'index.html')) }));
  await page.route('**/audio-*.bin', (r) => {
    const f = path.join(dir, path.basename(new URL(r.request().url()).pathname));
    if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
    got.push(path.basename(f)); return r.fulfill({ body: fs.readFileSync(f), contentType: 'application/octet-stream' });
  });
}
async function tryPass(page, pass) {
  await page.fill('#gate-pass', pass);
  await page.locator('#gate-pass').press('Enter');
}
const hasClip = (page) => page.waitForFunction((t) => !!(window.__LOCAL_AUDIO || {})['en|' + t], CLIP.text, { timeout: 30000 });

test('a new passphrase is taken exactly and needs 25 characters; the length is said, the passphrase never', () => {
  expect(passProblem(NEW)).toBeNull();
  expect(passProblem('Short but Sweet!')).toBe('16 characters; at least 25 are needed');
  expect(passProblem(' ' + NEW)).toMatch(/space at the start or end/);
  expect(passProblem('kısa')).not.toContain('kısa');
  // the next version keeps the ids of the one it replaces
  const next = nextVersion(SET);
  expect([next.v, next.order, next.hist]).toEqual(['v2', ['v1', 'v2'], { v1: ['demo-01'] }]);
});

test('each seed names its rule: the old one ignores case, spaces and signs; a new key opens only with the passphrase exactly as typed', async ({ page }) => {
  // the old rule: a seed without p opens with any case and spacing of the same letters and digits
  const old = await encryptSeed(legacyHtml(), OLD, SET, 'v1');
  expect(readSeedMeta(old).p).toBeUndefined();
  await page.route('**/index.html', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: old }));
  await page.goto('index.html');
  await tryPass(page, 'MADE-UP  Words');
  await expect(page.locator('#gate')).toHaveCount(0, { timeout: 30000 });

  // the new rule: p 2, a fresh salt; only the passphrase as typed opens it, also when its letters come decomposed
  const fresh = await rekeySeed(old, NEW, nextVersion(SET), 'v2');
  expect(readSeedMeta(fresh)).toMatchObject({ v: 'v2', p: 2, n: readSeedMeta(old).n });
  expect(readSeedMeta(fresh).s).not.toBe(readSeedMeta(old).s);
  const ctx = await page.context().browser().newContext({ serviceWorkers: 'block' }), p2 = await ctx.newPage();
  await p2.route('**/index.html', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: fresh }));
  await p2.goto(new URL('index.html', page.url()).href);
  for (const wrong of [NEW.toLowerCase(), NEW.replace(/[^0-9a-zA-Z]/g, ''), NEW + ' ']) {
    await tryPass(p2, wrong);
    await expect(p2.locator('#gate-err')).toBeVisible({ timeout: 30000 });
    await expect(p2.locator('#gate')).toBeVisible();
  }
  await tryPass(p2, NEW.normalize('NFD'));
  await expect(p2.locator('#gate')).toHaveCount(0, { timeout: 30000 });
  await ctx.close();
});

test('after a new passphrase a device asks once, opens only with the new one, keeps its progress and fetches its sounds again under the new key', async ({ page }) => {
  const dir = tempRoot(), got = [];
  // the set as it was: the old passphrase and rule, one voice pack sealed with the old key
  fs.writeFileSync(path.join(dir, 'index.html'), await encryptSeed(legacyHtml(), OLD, SET, 'v1'));
  const packs = require(path.join(dir, 'dev', 'lib', 'packs.cjs'));
  packs.list('interview').write({ v: 'none', packs: [], n: 0 }); // only the made-up pack, none of the shipped ones
  const oldKey = await packs.seedKey(OLD);
  const { added: first } = await packs.addPack('interview', { items: [Object.assign({ buf: mp3() }, CLIP)], voice: 'test' }, oldKey);

  // the device: unlocked with the old passphrase, the clip in its store, some progress
  await serve(page, dir, got);
  await page.goto('index.html');
  await tryPass(page, OLD);
  await expect(page.locator('#gate')).toHaveCount(0, { timeout: 30000 });
  await hasClip(page);
  expect(got).toEqual([first.file]);
  const progress = { c: { 'demo-01': { p: { ivl: 3, ease: 2.5, due: '2026-01-04', reps: 2, lapses: 0 } } } };
  await writeStore(page, { 'data/users/local/srs_demo': progress });

  // the new passphrase: the same answers as v2 under a new salt, the pack sealed again under a new name
  const html = readFile(path.join(dir, 'index.html'));
  fs.writeFileSync(path.join(dir, 'index.html'), await rekeySeed(html, NEW, nextVersion(SET), 'v2'));
  const meta = await packs.rekeyPacks(oldKey, await packs.seedKey(NEW));
  const next = meta.packs[0], salt = readSeedMeta(readFile(path.join(dir, 'index.html'))).s;
  expect(next.file).not.toBe(first.file);
  expect(fs.existsSync(path.join(dir, first.file))).toBe(false);

  // the next opening: the stored key no longer fits, so the screen asks once (it may be skipped)
  got.length = 0;
  await page.reload();
  await expect(page.locator('#gate')).toBeVisible();
  await expect(page.locator('#gate-skip')).toBeVisible();
  for (const wrong of [OLD, NEW.toLowerCase()]) {
    await tryPass(page, wrong);
    await expect(page.locator('#gate-err')).toBeVisible({ timeout: 30000 });
  }
  await tryPass(page, NEW);
  await expect(page.locator('#gate')).toHaveCount(0, { timeout: 30000 });
  await hasClip(page);
  const store = await dumpStore(page);
  expect(store.__key.s).toBe(salt);
  expect(store.__seed.v).toBe('v2');
  expect(store['data/users/local/srs_demo']).toEqual(progress);
  expect(store.__audio.packs).toEqual([next.v]);
  expect(got).toEqual([next.file]);
  fs.rmSync(dir, { recursive: true, force: true });
});
