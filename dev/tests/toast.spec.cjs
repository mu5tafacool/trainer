'use strict';
// A toast shown while a phone keyboard is up stands above the keyboard, not behind it (the page's layout does not shrink,
// only the visible part: visualViewport). Without a keyboard it keeps its place over the tabs.
const { test, expect } = require('@playwright/test');
const { stubSpeech } = require('./helpers.cjs');

test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

test('a toast under an open keyboard moves above it; without one it stays over the tabs', async ({ page }) => {
  await stubSpeech(page);
  await page.addInitScript(() => {
    localStorage.setItem('mt2:__tgt', 'es');
    // a stand-in visualViewport whose height a test can shrink, as a keyboard does
    const vv = new EventTarget(); vv.height = innerHeight; vv.offsetTop = 0; vv.width = innerWidth;
    Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => vv });
    window.__kb = (px) => { vv.height = innerHeight - px; vv.dispatchEvent(new Event('resize')); };
  });
  await page.route('**/audio*.bin', (r) => r.abort());
  await page.goto('travel.html');
  await expect(page.locator('#gate')).toBeHidden();
  const box = () => page.locator('#toast').evaluate((t) => { const b = t.getBoundingClientRect(); return { top: b.top, bottom: b.bottom }; });
  await page.locator('nav.tabs [data-tab="set"], nav.tabs button').last().tap();
  const say = () => page.locator('[data-act="importProg"]').click(); // empty code: a toast asks for it
  await say();
  const plain = await box(), navTop = await page.locator('nav.tabs').evaluate((n) => n.getBoundingClientRect().top);
  expect(plain.bottom).toBeLessThanOrEqual(navTop);
  await page.evaluate(() => __kb(320));
  await say();
  const up = await box(), vis = await page.evaluate(() => innerHeight - 320);
  expect(up.bottom).toBeLessThanOrEqual(vis);
  expect(up.top).toBeGreaterThan(0);
  await page.evaluate(() => __kb(0));
  expect((await box()).bottom).toBeCloseTo(plain.bottom, 0);
});
