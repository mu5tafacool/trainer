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
async function tapFirstWord(page) {
  await expect(page.locator('#player p.en').first()).toBeVisible();
  const pt = await page.evaluate(() => {
    const p = document.querySelector('#player p.en'), w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    let n; while ((n = w.nextNode()) && !/\p{L}/u.test(n.textContent));
    const i = n.textContent.search(/\p{L}/u), r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1);
    const b = r.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  });
  await page.mouse.click(pt.x, pt.y);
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
