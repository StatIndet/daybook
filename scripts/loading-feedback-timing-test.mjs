import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';

// Verify the delay independently of network and page-transition timing.
const { outputFiles } = await build({
  stdin: {
    contents: `
      import { NavigationLoading } from './assets/ts/navigation-loading';
      window.loading = new NavigationLoading();
    `,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: 'iife',
});
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent('<div id="navigation-status"></div><main data-daybook-page></main>');
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  await page.addScriptTag({ content: outputFiles[0].text });
  const state = () => page.evaluate(() => ({
    visible: document.documentElement.dataset.navigationLoading === 'true',
    busy: document.querySelector('[data-daybook-page]').getAttribute('aria-busy'),
    status: document.getElementById('navigation-status').textContent,
  }));
  const start = id => page.evaluate(id => window.loading.start(id), id);
  const finish = id => page.evaluate(id => window.loading.finish(id), id);
  const hidden = { visible: false, busy: null, status: '' };

  await start(1);
  await page.clock.runFor(399);
  assert.deepEqual(await state(), hidden, 'Sub-400ms requests stay quiet');
  await finish(1);
  await page.clock.runFor(500);
  assert.deepEqual(await state(), hidden, 'Finished requests cannot show late feedback');

  await start(2);
  await page.clock.runFor(400);
  const visible = await state();
  assert.equal(visible.visible, true, 'A pending request shows feedback at 400ms');
  assert.equal(visible.busy, 'true');
  assert(visible.status);

  await start(3);
  await finish(2);
  assert.deepEqual(await state(), visible, 'Stale cleanup cannot hide new feedback');
  await finish(3);
  assert.deepEqual(await state(), hidden, 'Feedback clears immediately on completion');

  await start(4);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.clock.runFor(400);
  assert.deepEqual(await state(), hidden, 'Leaving the page cancels pending feedback');
  console.log('Loading feedback timing passed.');
} finally {
  await browser.close();
}
