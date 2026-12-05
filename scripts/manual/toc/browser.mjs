import assert from 'node:assert/strict';
import { chromium } from 'playwright';

// Optional checks against a built article with at least two headings and enough
// content to scroll. The caller supplies the full article URL.
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 2560, height: 1440 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(process.env.DAYBOOK_TOC_ARTICLE_URL, { waitUntil: 'networkidle' });
  await page.waitForSelector('.post-content');
  await page.evaluate(() => document.fonts.ready);
  console.log('Checking TOC Rail...');
  const waveSelector = '[data-reading-toc-rail-svg] > [data-reading-toc-rail-base]';
  const wave = page.locator(waveSelector);

  const initialPath = await wave.getAttribute('d');
  await page.evaluate(() => window.scrollBy(0, 500));
  await page.waitForFunction(({ selector, path }) => document.querySelector(selector).getAttribute('d') !== path,
    { selector: waveSelector, path: initialPath });

  console.log('Checking the outline in immersive reading mode...');
  const stage = page.locator('[data-note-toc-stage]');
  await stage.hover();
  await page.locator('[data-reader-toggle]').first().click();
  await page.mouse.move(10, 10);
  await page.evaluate(() => window.scrollTo(0, 500));
  const rail = page.locator('[data-reading-toc-rail]');
  await page.waitForFunction(() => {
    const rail = document.querySelector('body[data-reader-mode="immersive"] [data-reading-toc-rail][aria-hidden="false"]');
    return rail && getComputedStyle(rail).opacity === '1';
  }, undefined, { timeout: 5000 });
  assert.ok(await wave.evaluate(path => path.getBBox().width > 0), 'Immersive mode keeps the visible wave');
  const immersivePath = await wave.getAttribute('d');
  await page.evaluate(() => window.scrollBy(0, -200));
  await page.waitForFunction(({ selector, path }) => document.querySelector(selector).getAttribute('d') !== path,
    { selector: waveSelector, path: immersivePath });

  for (const width of [2560, 1200]) {
    await page.setViewportSize({ width, height: 1440 });
    await page.locator('[data-reading-toc-rail][aria-hidden="false"]').waitFor();
    const mainBox = await page.locator('.page-main').boundingBox();
    const bodyBox = await page.locator('.post-content').boundingBox();
    const railBox = await rail.boundingBox();
    assert.ok(Math.abs((bodyBox.x + bodyBox.width / 2) - (mainBox.x + mainBox.width / 2)) < 1,
      `The article is centered independently of the TOC at ${width}px`);
    assert.ok(railBox.x >= bodyBox.x + bodyBox.width && railBox.x + railBox.width <= width,
      `The immersive rail stays beside the article and inside the viewport at ${width}px`);
  }
  await stage.hover();
  const outline = page.locator('[data-note-toc]');
  await outline.locator('a[href^="#"]').nth(1).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('[data-mobile-toc-fab]').click();
  await page.waitForSelector('.mobile-toc-sheet.is-open');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.mobile-toc-sheet.is-open'));
  if (await page.locator('body').getAttribute('data-reader-mode') !== 'immersive') throw new Error('Closing the outline also exited reader mode');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 2560, height: 1440 });
  await page.waitForFunction(() => !document.body.dataset.readerMode);

  assert.deepEqual(errors, []);
  console.log('TOC article checks passed (rail, immersive outline and mobile sheet).');
} finally {
  await browser.close();
}
