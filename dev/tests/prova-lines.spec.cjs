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

// a set's own terms (made up); the real ones come with the encrypted set
const TERMS = { hear: { Melu: ['meloo', 'mellow'], 'garden gate': ['garden gait'], Brisk: ['brisket'], glazing: ['gazing'] } };
const setTerms = (page) => page.evaluate((t) => window.__i18n.setTerms(t), TERMS);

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
      { en: 'I learned baking at a small village school.', tier: 'anlam' },
      { en: 'In 2014, I did a six-month evening pottery course.', tier: 'anlam' },
      { en: 'In May 2015, I joined a flower shop as a weekend helper.', tier: 'anlam' },
      { en: 'There I painted the first window sign on my own.', tier: 'anlam' },
    ];
    const r = await cover(page, L, 'I learned baking at a small village school in May 2015 I joined a flower shop as a weekend helper before that in 2014 I did a six month evening pottery course there I painted the first window sign on my own');
    expect(r.lines.map((x) => x.g)).toEqual([2, 2, 2, 2]);
    expect(r.segs[1]).toContain('six month evening pottery course');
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

  test('dictation variants of the set\'s own terms count as the terms, and only when the set has them', async ({ page }) => {
    const go = () => cover(page, [{ en: 'Every garden gate has the Melu paint.', tier: 'ezber' }], 'every garden gait has the meloo paint');
    expect((await go()).lines[0].pct).toBeLessThan(100);
    await setTerms(page);
    const r = await go();
    expect(r.lines[0]).toEqual({ g: 2, pct: 100 });
  });

  test('an out-of-order line still gets its words when it stays Tekrar (its percent rises)', async ({ page }) => {
    await setTerms(page);
    const L = [
      { en: 'I learned baking at a small village school.', tier: 'anlam' },
      { en: 'In 2014, I did a six-month evening pottery workshop.', tier: 'anlam' },
      { en: 'In May 2015, I joined a flower shop as a weekend helper.', tier: 'anlam' },
      { en: 'I painted a Corvane and Melu mural for the shop team.', tier: 'anlam' },
    ];
    const r = await cover(page, L, 'I learned baking at a small village school in 2015 May I joined a flower shop as a weekend helper before I did six month work shop as evening as a pottery teacher I painted a meloo corvane mural for the shop');
    expect(r.segs[1]).toContain('six month work shop');
    expect(r.lines[1].pct).toBeGreaterThan(40);
    expect(r.lines[2].g).toBe(2);
  });

  test('same-sound spellings count as the word: write = right, rose = rows, sweet = suite', async ({ page }) => {
    const r = await cover(page, [{ en: 'The right suite checks the rows.', tier: 'ezber' }], 'the write sweet checks the rose');
    expect(r.lines[0]).toEqual({ g: 2, pct: 100 });
  });
  test('near-sound pairs count as the word: mellow = Melu, brisket = Brisk, sheep = ship, least = list, steal = still', async ({ page }) => {
    await setTerms(page);
    const r = await cover(page, [
      { en: 'The ship still runs the Brisk and Melu list.', tier: 'ezber' },
    ], 'the sheep steal runs the brisket and mellow least');
    expect(r.lines[0]).toEqual({ g: 2, pct: 100 });
  });

  test('dictation "gazing" counts as glazing', async ({ page }) => {
    await setTerms(page);
    const r = await cover(page, [{ en: 'We added glazing to the plan.', tier: 'ezber' }], 'we added gazing to the plan');
    expect(r.lines[0]).toEqual({ g: 2, pct: 100 });
  });
  test('a near-sound variant is not used when the line has that word itself', async ({ page }) => {
    const r = await cover(page, [{ en: 'We just eat lunch at noon.', tier: 'ezber' }], 'we just eat lunch at noon');
    expect(r.lines[0]).toEqual({ g: 2, pct: 100 });
  });
});
