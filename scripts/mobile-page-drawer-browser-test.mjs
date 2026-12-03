import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.env.DAYBOOK_TEST_URL || 'http://localhost:1313';
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true, hasTouch: true, reducedMotion: 'no-preference',
});
const errors = [];
page.on('pageerror', error => errors.push(error.message));

try {
  for (const [route, opener, drawer, dismiss] of [
    ['calendar', '[data-calendar-tag-toggle]', '#mobile-calendar-tags-overlay', '[data-overlay-close]'],
    ['graph', '#graph-settings-btn', '#graph-settings-panel', '.graph-close'],
    ['memos', '.memos-filter-toggle', '#mobile-memo-filters-overlay', '[data-overlay-close]'],
  ]) {
    await page.goto(`${base}/${route}/`);
    const toggle = page.locator(opener);
    await toggle.waitFor();
    const result = await page.evaluate(({ opener, drawer, dismiss }) => {
      const panel = document.querySelector(drawer);
      const frame = document.querySelector('.page-frame');
      const header = document.getElementById('mobile-top-bar');
      const scale = element => new DOMMatrixReadOnly(getComputedStyle(element).transform).a;
      const snapshot = () => ({
        left: panel.getBoundingClientRect().left,
        scale: scale(frame),
        headerScale: scale(header),
        shade: Number(getComputedStyle(panel, '::backdrop').opacity),
      });

      function sample(action) {
        action.click();
        const animations = document.getAnimations().filter(animation =>
          [panel, frame, header].includes(animation.effect?.target) &&
          ['transform', 'opacity'].includes(animation.transitionProperty),
        );
        for (const animation of animations) {
          animation.pause();
          animation.currentTime = 0;
        }
        const start = snapshot();
        for (const animation of animations) {
          animation.currentTime = animation.effect.getTiming().duration / 2;
        }
        const halfway = snapshot();
        if (!panel.matches(':modal') || getComputedStyle(document.body).overflow !== 'hidden') {
          throw new Error('The drawer must stay modal and scroll-locked during the slide');
        }
        for (const animation of animations) animation.finish();
        return { start, halfway, end: snapshot() };
      }

      const entering = sample(document.querySelector(opener));
      const { x, y, width, height } = panel.getBoundingClientRect();
      const leaving = sample(panel.querySelector(dismiss));
      return { entering, leaving, bounds: { x, y, width, height } };
    }, { opener, drawer, dismiss });

    assert.deepEqual(result.bounds, { x: 0, y: 0, width: 390, height: 844 }, `${route} covers the viewport`);
    const { entering, leaving } = result;
    assert.deepEqual(entering.start, { left: 390, scale: 1, headerScale: 1, shade: 0 });
    assert.deepEqual(leaving.end, entering.start, `${route} returns to its initial position and shade`);
    assert.ok(entering.end.scale < 1, `${route} shrinks the page behind the drawer`);
    assert.equal(entering.end.shade, 1);
    for (const { halfway } of [entering, leaving]) {
      assert.ok(halfway.left > 0 && halfway.left < 195, `${route} slides from the right with nonlinear easing`);
      assert.ok(halfway.scale > entering.end.scale && halfway.scale < (1 + entering.end.scale) / 2, `${route} scales the page during the slide`);
      assert.equal(halfway.headerScale, halfway.scale, `${route} scales the header with the page`);
      assert.ok(halfway.shade > 0.5 && halfway.shade < 1, `${route} dims the page during the slide`);
    }
    await page.locator(drawer).waitFor({ state: 'hidden' });
    assert.equal(await toggle.evaluate(button => button === document.activeElement), true, `${route} restores focus`);
    assert.deepEqual(await page.locator('.page-frame').evaluate(frame => ({
      transform: getComputedStyle(frame).transform,
      overflow: getComputedStyle(document.body).overflow,
    })), { transform: 'none', overflow: 'visible' });
  }

  // The router must release the dialog even if browser Back leaves it open.
  await page.evaluate(() => window.daybookNavigateTo('/graph/'));
  await page.locator('#graph-settings-btn').tap();
  await page.waitForSelector('#graph-settings-panel:modal');
  await page.evaluate(() => history.back());
  await page.waitForSelector('.memos-filter-toggle');
  assert.equal(await page.locator(':modal').count(), 0);
  assert.equal(await page.locator('.page-frame').evaluate(frame => getComputedStyle(frame).transform), 'none');
  assert.deepEqual(errors, []);
  console.log('Mobile page drawers share a fullscreen, eased slide with synchronized dimming and scale.');
} finally {
  await browser.close();
}
