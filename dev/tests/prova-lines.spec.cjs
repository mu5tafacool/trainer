'use strict';
// Prova 🎤 (d71): the spoken text is split into lines and each line is checked like the card's "Kontrol et"
// (window.__dict.cover = dictCover). Made-up lines only; no seed needed.
const { test, expect } = require('@playwright/test');
const { PAGE } = require('./helpers.cjs');

const LINES = [
  { en: 'We run the regression suite every night before the release.', tier: 'ezber' },
  { en: 'The dashboard shows which checks failed and who owns them.', tier: 'anlam' },
  { en: 'The fix took about four hours of debugging.', tier: 'anlam' },
];

async function cover(page, lines, said) {
  return page.evaluate(([l, s]) => window.__dict.cover(l, s), [lines, said]);
}

test.describe('Prova per-line check', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(PAGE);
    await page.waitForFunction(() => window.__dict && typeof window.__dict.cover === 'function');
  });

  test('words go to their own lines, in order', async ({ page }) => {
    const r = await cover(page, LINES, 'we run the regression suite every night before the release the dashboard shows which checks failed and who owns them the fix took about four hours of debugging');
    expect(r.segs[0]).toBe('we run the regression suite every night before the release');
    expect(r.segs[1]).toBe('the dashboard shows which checks failed and who owns them');
    expect(r.segs[2]).toBe('the fix took about four hours of debugging');
    expect(r.lines.map((x) => x.g)).toEqual([2, 2, 2]);
    expect(r.score).toBe(100);
  });

  test('an anlam line said in other words is İyi', async ({ page }) => {
    const r = await cover(page, [LINES[1]], 'which checks failed and who owns them is shown on the dashboard');
    expect(r.lines[0].g).toBe(2);
  });

  test('an ezber line with a wrong word is not İyi', async ({ page }) => {
    const r = await cover(page, [LINES[0]], 'we run the regression suite every week before the release');
    expect(r.lines[0].g).toBeLessThan(2);
  });

  test('a different number makes the line Tekrar', async ({ page }) => {
    const r = await cover(page, [LINES[2]], 'the fix took about fourteen hours of debugging');
    expect(r.lines[0].g).toBe(0);
  });

  test('a line not said is Tekrar with 0, and the score counts İyi lines (Zor half)', async ({ page }) => {
    const r = await cover(page, LINES, 'we run the regression suite every night before the release');
    expect(r.lines[0].g).toBe(2);
    expect(r.lines[1]).toEqual({ g: 0, pct: 0 });
    expect(r.lines[2]).toEqual({ g: 0, pct: 0 });
    expect(r.score).toBe(33);
    const z = await cover(page, LINES.slice(0, 2), 'we run the regression suite every night before the release the dashboard shows checks');
    expect(z.lines[1].g).toBe(1);
    expect(z.score).toBe(75);
  });

  test('words between lines go to the nearest anlam line, not to an ezber line; nothing said gives 0', async ({ page }) => {
    const r = await cover(page, LINES.slice(0, 2), 'um so we run the regression suite every night before the release and then you know the dashboard shows which checks failed and who owns them');
    expect(r.segs[0]).toBe('we run the regression suite every night before the release');
    expect(r.segs[1]).toBe('and then you know the dashboard shows which checks failed and who owns them');
    expect(r.lines.map((x) => x.g)).toEqual([2, 2]);
    expect((await cover(page, LINES, '')).score).toBe(0);
  });

  test('a line said after a later line is still found (second pass)', async ({ page }) => {
    const L = [
      { en: 'I studied physics at a small university.', tier: 'anlam' },
      { en: 'In 2021, I did a six-month evening coding course.', tier: 'anlam' },
      { en: 'In May 2022, I joined a logistics startup as a junior tester.', tier: 'anlam' },
      { en: 'There I built the first regression suite on my own.', tier: 'anlam' },
    ];
    const r = await cover(page, L, 'I studied physics at a small university in May 2022 I joined a logistics startup as a junior tester before that in 2021 I did a six month evening coding course there I built the first regression suite on my own');
    expect(r.lines.map((x) => x.g)).toEqual([2, 2, 2, 2]);
    expect(r.segs[1]).toContain('six month evening coding course');
    expect(r.score).toBe(100);
  });

  test('the second pass does not take words from a line that is already İyi', async ({ page }) => {
    const L = [
      { en: 'We run the regression suite every night before the release.', tier: 'ezber' },
      { en: 'We run the smoke suite before every release.', tier: 'anlam' },
    ];
    const r = await cover(page, L, 'we run the regression suite every night before the release');
    expect(r.lines[0].g).toBe(2);
    expect(r.segs[0]).toBe('we run the regression suite every night before the release');
  });

  test('safe dictation variants: pool request and Jawa count as the terms', async ({ page }) => {
    const r = await cover(page, [{ en: 'Every pull request runs the Java unit tests.', tier: 'ezber' }], 'every pool request runs the jawa unit tests');
    expect(r.lines[0]).toEqual({ g: 2, pct: 100 });
  });

  test('an out-of-order line still gets its words when it stays Tekrar (its percent rises)', async ({ page }) => {
    const L = [
      { en: 'I studied physics at a small university.', tier: 'anlam' },
      { en: 'In 2021, I did a six-month evening coding bootcamp.', tier: 'anlam' },
      { en: 'In May 2022, I joined a logistics startup as a junior tester.', tier: 'anlam' },
      { en: 'I built a Selenium and Java suite for the shop team.', tier: 'anlam' },
    ];
    const r = await cover(page, L, 'I studied physics at a small university in 2022 May I joined a logistics startup as a junior tester before I did six month boot camp as evening as a coding engineer I built a jawa selenium suite for the shop');
    expect(r.segs[1]).toContain('six month boot camp');
    expect(r.lines[1].pct).toBeGreaterThan(40);
    expect(r.lines[2].g).toBe(2);
  });

  test('same-sound spellings count as the word: write = right, rose = rows, sweet = suite', async ({ page }) => {
    const r = await cover(page, [{ en: 'The right suite checks the rows.', tier: 'ezber' }], 'the write sweet checks the rose');
    expect(r.lines[0]).toEqual({ g: 2, pct: 100 });
  });
  test('near-sound pairs count as the word: just = Jest, jabba = Java, sheep = ship, least = list, steal = still', async ({ page }) => {
    const r = await cover(page, [
      { en: 'The ship still runs the Jest and Java list.', tier: 'ezber' },
    ], 'the sheep steal runs the just and jabba least');
    expect(r.lines[0]).toEqual({ g: 2, pct: 100 });
  });

  test('dictation "charting" counts as sharding', async ({ page }) => {
    const r = await cover(page, [{ en: 'We added sharding to the plan.', tier: 'ezber' }], 'we added charting to the plan');
    expect(r.lines[0]).toEqual({ g: 2, pct: 100 });
  });
  test('a near-sound variant is not used when the line has that word itself', async ({ page }) => {
    const r = await cover(page, [{ en: 'We just eat lunch at noon.', tier: 'ezber' }], 'we just eat lunch at noon');
    expect(r.lines[0]).toEqual({ g: 2, pct: 100 });
  });
});
