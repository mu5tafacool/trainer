'use strict';
// The word box is a look aside, not a step: opened while a flow runs (Dinle, Gölgele, Akış), the flow stands where it is
// (no time counts, the card stays) and goes on when the box closes; the sentence that was being said is said again.
// A tap outside only closes the box (the button under it does nothing); a drag down closes it and the page does not scroll.
const { test, expect } = require('@playwright/test');
const { stubSpeech } = require('./helpers.cjs');

const box = (page) => page.locator('#glbox');
const pos = (page) => page.locator('#player .ctx .mono').first();

async function dinle(page, mode = 'C') {
  await stubSpeech(page);
  await page.clock.install();
  await page.addInitScript(() => localStorage.setItem('mt2:__tgt', 'es'));
  await page.route('**/audio*.bin', (r) => r.abort());
  await page.goto('travel.html');
  await expect(page.locator('#gate')).toBeHidden();
  await page.locator('nav.tabs [data-tab="track"]').click();
  await page.locator(`[data-act="trackMode"][data-m="${mode}"]`).click();
  await page.locator('#tr-scope').selectOption('all');
  await page.locator('[data-act="trackPlay"]').click();
  await expect(pos(page)).toHaveText(/^1\//);
}
// the first word of the sentence on the player, clicked where it is drawn
async function tapFirstWord(page, whileDown) {
  await expect(page.locator('#view p.en').first()).toBeVisible();
  const pt = await page.evaluate(() => {
    const p = document.querySelector('#view p.en'), w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    let n; while ((n = w.nextNode()) && !/\p{L}/u.test(n.textContent));
    const i = n.textContent.search(/\p{L}/u), r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1);
    const b = r.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  });
  await page.mouse.move(pt.x, pt.y); await page.mouse.down();
  if (whileDown) await whileDown();
  await page.mouse.up();
  await expect(box(page)).toHaveClass(/open/);
}

for (const mode of ['A', 'C']) test(`Dinle ${mode}: the word box holds the card; closed, the sentence is said again and the flow goes on`, async ({ page }) => {
  await dinle(page, mode);
  const said = () => page.evaluate(() => window.__spoken.slice());
  await expect.poll(async () => (await said()).slice(-1)[0].trim()).not.toBe('');
  const sentence = (await said()).slice(-1)[0];
  await tapFirstWord(page);
  const word = await box(page).locator('.gt').textContent();
  expect((await said()).slice(-1)[0]).toBe(word);
  await page.clock.fastForward(60000); // held: no time counts
  await expect(pos(page)).toHaveText(/^1\//);
  await expect(page.locator('[data-act="trackToggle"]')).toContainText('Duraklat'); // not stopped, not ended
  await page.keyboard.press('Escape');
  await expect(box(page)).not.toHaveClass(/open/);
  await expect.poll(async () => (await said()).slice(-1)[0]).toBe(sentence); // said again from its start
  for (let k = 0; k < 40 && /^1\//.test(await pos(page).textContent()); k++) { await page.evaluate(() => window.__speechEnd()); await page.clock.fastForward(1500); }
  await expect(pos(page)).toHaveText(/^2\//); // and it goes on by itself
});

test('a tap outside only closes the box: the button under it does nothing, the next tap works', async ({ page }) => {
  await dinle(page);
  await tapFirstWord(page);
  await page.locator('[data-act="trackNext"]').click();
  await expect(box(page)).not.toHaveClass(/open/);
  await expect(pos(page)).toHaveText(/^1\//);
  await page.locator('[data-act="trackNext"]').click();
  await expect(pos(page)).toHaveText(/^2\//);
});

test('a drag down on the box closes it and does not scroll the page; the sheet takes the finger', async ({ page }) => {
  await dinle(page);
  await tapFirstWord(page);
  const r = await box(page).evaluate((el) => {
    const t = (y) => new Touch({ identifier: 1, target: el, clientX: 100, clientY: y });
    const fire = (type, y) => { const e = new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t(y)], changedTouches: [t(y)] }); el.dispatchEvent(e); return e.defaultPrevented; };
    fire('touchstart', 500); const held = fire('touchmove', 540); fire('touchend', 600);
    return { held, touch: getComputedStyle(el).touchAction };
  });
  expect(r).toEqual({ held: true, touch: 'none' });
  await expect(box(page)).not.toHaveClass(/open/);
});

// The flow moves on by itself while the finger is down: the sentence stays the same element, so the tap still counts.
const status = (page) => page.evaluate(() => (document.querySelector('#view .sayline, #view .count') || {}).textContent || '');
async function flowUntil(page, ok) {
  for (let k = 0; k < 80 && !ok(await status(page)); k++) { await page.evaluate(() => window.__speechEnd()); await page.clock.runFor(250); }
  expect(ok(await status(page))).toBe(true);
}
async function tapWhileItMovesOn(page) {
  const before = await status(page);
  await tapFirstWord(page, () => flowUntil(page, (s) => s !== before));
  await page.keyboard.press('Escape');
  await expect(box(page)).not.toHaveClass(/open/);
}

test('Dinle: the status moves on under the finger and the word still opens', async ({ page }) => {
  await dinle(page, 'A');
  await flowUntil(page, (s) => /1\/\d/.test(s));
  await tapWhileItMovesOn(page);
});

test('Yeni: Gölgele and the İmge countdown move on under the finger and the word still opens', async ({ page }) => {
  await dinle(page);
  await page.locator('nav.tabs [data-tab="today"]').click();
  await page.locator('[data-act="startIntro"]').first().click();
  const shadow = page.locator('[data-act="shadow"]:not([disabled])');
  for (let k = 0; k < 20 && !(await shadow.count()); k++) { await page.evaluate(() => window.__speechEnd()); await page.clock.runFor(250); }
  await shadow.click();
  await flowUntil(page, (s) => /1\/\d/.test(s));
  await tapWhileItMovesOn(page);
  await flowUntil(page, (s) => s === '5');
  await tapWhileItMovesOn(page);
});

// On a phone an app on the Home Screen sends no click for a press over 0.12 s, so the lifted finger opens the word. A drag does
// not, and a press of half a second or more belongs to the system (text selection and its menu).
async function touchPage(browser, baseURL) {
  const c = await browser.newContext({ baseURL, hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await c.newPage();
  await page.addInitScript(() => localStorage.setItem('mt-inst-until', String(Date.now() + 9e12)));
  await dinle(page, 'A');
  await expect(page.locator('#view p.en')).toBeVisible();
  return page;
}

test('touch: a short press opens the word without a click, a drag or a long press does not, a plain tap opens it once', async ({ browser, baseURL }) => {
  const page = await touchPage(browser, baseURL);
  expect(await page.locator('#view p.en').evaluate((e) => getComputedStyle(e).userSelect)).not.toBe('none');
  const press = (dy, scroll, ms, beside) => page.evaluate(([dy, scroll, ms, beside]) => {
    const p = document.querySelector('#view p.en'), r = document.createRange(); r.setStart(document.createTreeWalker(p, 4).nextNode(), 0); r.collapse(true);
    const b = r.getBoundingClientRect(), x = beside ? p.getBoundingClientRect().right - 4 : b.left + 6, y = b.top + b.height / 2;
    const fire = (type, y2, at) => { const t = new Touch({ identifier: 1, target: p, clientX: x, clientY: y2 }), e = new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t], changedTouches: [t] }); Object.defineProperty(e, 'timeStamp', { value: at }); p.dispatchEvent(e); return e.defaultPrevented; };
    fire('touchstart', y, 1000); document.getElementById('scroll').scrollTop += scroll || 0; return fire('touchend', y + dy, 1000 + (ms || 100));
  }, [dy, scroll, ms, beside]);
  expect(await press(40)).toBe(false);
  expect(await press(0, 0, 500)).toBe(false);
  expect(await press(0, 0, 100, true)).toBe(false); // beside the words: the system's, so it can let go of selected text
  expect(await page.evaluate(() => window.__sheet.isOpen())).toBe(false);
  for (const [scroll, ms] of [[0, 100], [0, 490], [30, 100]]) { // 30: the flow scrolled the page under the finger; the word first touched counts
    await page.evaluate(() => { document.getElementById('scroll').scrollTop = 0; });
    expect(await press(0, scroll, ms)).toBe(true); // the browser's click is called off, so it cannot come twice
    await expect(box(page)).toHaveClass(/open/);
    await expect(box(page).locator('.gt')).toHaveText('Hola');
    await page.keyboard.press('Escape');
    await expect(box(page)).not.toHaveClass(/open/);
  }
  await page.locator('[data-act="trackToggle"]').tap(); // paused: the page stands still for a real tap
  await expect(page.locator('[data-act="trackToggle"]')).toContainText('Devam');
  await page.evaluate(() => { window.__clicks = 0; document.addEventListener('click', () => { window.__clicks++; }); });
  await page.locator('#view p.en').tap({ position: { x: 8, y: 14 } });
  await expect(box(page)).toHaveClass(/open/);
  expect(await page.evaluate(() => window.__clicks)).toBe(1);
  await page.context().close();
});
