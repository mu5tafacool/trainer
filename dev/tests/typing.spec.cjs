'use strict';
// The tab bar hides only while a phone keyboard is up (html.typing). A list picker (select) brings no keyboard: after a
// pick it can keep the focus (iPhone does), and a tap on a button does not take it away, so the tabs must stay.
// Leaving the app (screen locked) also ends typing: the keyboard is gone when it comes back.
const { test, expect } = require('@playwright/test');
const { stubSpeech } = require('./helpers.cjs');

test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

test('a list pick keeps the tab bar; a text field hides it; leaving the app brings it back', async ({ page }) => {
  await stubSpeech(page);
  await page.addInitScript(() => localStorage.setItem('mt2:__tgt', 'es'));
  await page.route('**/audio*.bin', (r) => r.abort());
  await page.goto('travel.html');
  await expect(page.locator('#gate')).toBeHidden();
  const tabs = page.locator('nav.tabs');
  await page.locator('nav.tabs [data-tab="track"]').tap();
  await page.locator('#tr-scope').focus();
  await page.locator('#tr-scope').selectOption('all');
  await page.waitForTimeout(100);
  await expect(tabs).toBeVisible();
  // a text field: the keyboard is up, the tabs go
  await page.evaluate(() => { const i = document.createElement('input'); i.id = 'tt'; document.getElementById('view').prepend(i); i.focus(); });
  await expect(tabs).toBeHidden();
  // the screen locks and comes back with the field still focused
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(tabs).toBeVisible();
  // a focused field taken out by a new screen: iPhone sends no focusout then; the next screen still shows the tabs
  await page.evaluate(() => {
    window.addEventListener('focusout', (e) => e.stopImmediatePropagation(), { capture: true, once: true });
    const i = document.createElement('input'); document.getElementById('view').prepend(i); i.focus();
  });
  await expect(tabs).toBeHidden();
  await page.evaluate(() => window.addEventListener('focusout', (e) => e.stopImmediatePropagation(), { capture: true, once: true }));
  await page.locator('#tr-scope').selectOption({ index: 0 });
  await expect(tabs).toBeVisible();
});
