import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const serverUrl = process.env.DAYBOOK_TEST_URL || 'http://localhost:1313';

// A swapped DOM can appear before its View Transition finishes. Wait before
// starting the next navigation so this smoke test does not cancel animations.
async function settled(page) {
  await page.waitForFunction(() => !document.documentElement.classList.contains('is-transitioning'));
}

async function checkMobileDrawerThemes(browser) {
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    colorScheme: 'light', reducedMotion: 'reduce',
  });
  try {
    await phone.goto(`${serverUrl}/en_US/`);
    const drawerToggle = phone.locator('#mobile-menu-toggle');
    await drawerToggle.tap();
    const palette = phone.getByRole('switch', { name: 'Warm theme' });
    assert.equal(await palette.getAttribute('aria-checked'), 'false');
    assert.equal(await palette.locator('.switch-thumb').evaluate(thumb => getComputedStyle(thumb, '::after').opacity), '0');
    await palette.tap();
    await phone.waitForFunction(() => {
      const thumb = document.querySelector('.drawer-palette-toggle .switch-thumb');
      return getComputedStyle(thumb, '::after').opacity === '1';
    });
    assert.equal(await palette.getAttribute('aria-checked'), 'true');

    const theme = phone.getByRole('slider', { name: 'Theme', exact: true });
    assert.equal(await theme.getAttribute('aria-valuetext'), 'System');
    await theme.scrollIntoViewIfNeeded();
    const bounds = await theme.boundingBox();
    const x = bounds.x + bounds.width / 2;
    const y = bounds.y + bounds.height / 2;
    const touch = await phone.context().newCDPSession(phone);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + bounds.width / 3, y }] });
    assert.equal(await theme.getAttribute('aria-valuetext'), 'System', 'Theme selection waits for touch release');
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await phone.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    assert.equal(await theme.getAttribute('aria-valuetext'), 'Dark');

    await phone.locator('#mobile-drawer .lang-toggle').press('Enter');
    await phone.waitForURL(`${serverUrl}/`);
    await settled(phone);
    await drawerToggle.press('Enter');
    const localizedTheme = phone.getByRole('slider', { name: '切换主题' });
    assert.equal(await localizedTheme.getAttribute('aria-valuetext'), '深色');
    assert.equal(await phone.getByRole('switch', { name: '暖色主题' }).getAttribute('aria-checked'), 'true');
    await localizedTheme.press('ArrowLeft');
    assert.equal(await localizedTheme.getAttribute('aria-valuetext'), '跟随系统');
    assert.equal(await phone.locator('html').getAttribute('data-theme'), 'light');
    await phone.setViewportSize({ width: 320, height: 844 });
    const lines = await phone.locator('#mobile-theme-label').evaluate(label => {
      const text = document.createRange();
      text.selectNodeContents(label);
      return text.getClientRects().length;
    });
    assert.equal(lines, 1, 'The narrow drawer keeps the theme label on one line');
  } finally {
    await phone.close();
  }
}

async function run() {
  console.log('Starting Playwright smoke test...');
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 2560, height: 1440 }
  });
  
  const page = await context.newPage();
  const errors = [];
  const requests = [];
  page.on('request', request => requests.push(request.url()));
  
  page.on('pageerror', err => {
    errors.push(`PageError: ${err.message}`);
  });
  
  page.on('console', msg => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (!text.includes('favicon')) {
        errors.push(`ConsoleError: ${text}`);
      }
    }
  });

  await page.addInitScript(() => {
    window.__daybookViewTransitionCount = 0;
    if (document.startViewTransition) {
      const original = document.startViewTransition;
      document.startViewTransition = function(cb) {
        window.__daybookViewTransitionCount++;
        return original.call(this, cb);
      };
    }
  });

  try {
    console.log('Checking homepage lazy resources...');
    await page.goto(`${serverUrl}/`, { waitUntil: 'networkidle' });
    const homeRequests = [...requests];
    if (homeRequests.some(url => /paper-texture|maple-mono|\/api\/github/.test(url))) {
      throw new Error('Homepage loaded an unused texture, code font or legacy API.');
    }
    if (await page.locator('link[rel="stylesheet"][href*="/css/bundles/home."]').count() !== 1) {
      throw new Error('Homepage CSS bundle is missing.');
    }

    console.log('Checking homepage title and summary typography...');
    assert.equal(await page.locator('.home-page h1').evaluate(title => getComputedStyle(title).fontStyle), 'italic');
    assert.ok(await page.locator('.home-summary').evaluate(summary => {
      const paragraph = getComputedStyle(summary);
      const initial = getComputedStyle(summary, '::first-letter');
      return initial.fontStyle === 'italic' && Number(initial.fontWeight) >= 700 &&
        parseFloat(initial.fontSize) > parseFloat(paragraph.fontSize) && initial.color !== paragraph.color;
    }), 'The summary initial must be larger, italic, bold and highlighted');

    console.log('Checking the top navigation at the desktop breakpoint...');
    const narrow = await context.newPage();
    await narrow.setViewportSize({ width: 961, height: 800 });
    await narrow.goto(`${serverUrl}/en_US/`);
    await narrow.evaluate(() => document.fonts.ready);
    const navEnd = await narrow.locator('.site-nav .nav-link').last().boundingBox();
    const toolsStart = await narrow.locator('.site-tools .notes-action-button').first().boundingBox();
    assert.ok(navEnd.x + navEnd.width < toolsStart.x, 'English navigation must fit beside the site tools');

    console.log('Checking mobile navigation in the drawer at the breakpoint...');
    await narrow.setViewportSize({ width: 960, height: 800 });
    assert.ok(await narrow.locator('.site-nav').isHidden());
    await narrow.locator('#mobile-menu-toggle').click();
    await narrow.locator('.mobile-drawer-nav').waitFor({ state: 'visible' });
    assert.equal(await narrow.locator('.mobile-drawer-nav a:visible').count(), 6);
    const drawerEdge = await narrow.locator('#mobile-drawer').evaluate(drawer => {
      const edge = getComputedStyle(drawer, '::before');
      return [getComputedStyle(drawer).borderLeftWidth, edge.maskImage, edge.backdropFilter];
    });
    assert.equal(drawerEdge[0], '0px');
    assert.match(drawerEdge[1], /linear-gradient/);
    assert.match(drawerEdge[2], /blur/);
    await narrow.locator('.mobile-drawer-nav a[href="/en_US/notes/"]').click();
    await narrow.waitForURL('**/en_US/notes/');
    await settled(narrow);
    await narrow.locator('.persistent-logo').click();
    await narrow.waitForURL(`${serverUrl}/en_US/`);
    await settled(narrow);

    console.log('Checking mobile drawer theme controls...');
    await checkMobileDrawerThemes(browser);

    console.log('Checking mobile outline jumps below the sticky logo bar...');
    await narrow.setViewportSize({ width: 390, height: 844 });
    await narrow.emulateMedia({ reducedMotion: 'reduce' });
    await narrow.goto(`${serverUrl}/notes/smoke-test/`);
    const tocButton = narrow.locator('body > [data-mobile-toc-fab]');
    const idleToc = await tocButton.boundingBox();
    await tocButton.click();
    const outlineLink = narrow.locator('.mobile-toc-nav a').nth(1);
    const fragment = await outlineLink.getAttribute('href');
    await outlineLink.click();
    await narrow.waitForFunction(hash => location.hash === hash, fragment);
    const headingPosition = await narrow.evaluate(hash => ({
      headingTop: document.getElementById(decodeURIComponent(hash.slice(1))).getBoundingClientRect().top,
      navBottom: document.querySelector('#mobile-top-bar').getBoundingClientRect().bottom,
    }), fragment);
    assert.ok(headingPosition.headingTop >= headingPosition.navBottom, 'The sticky navigation must leave the heading visible');

    console.log('Checking the mobile bottom progress and separate jump controls...');
    const progress = narrow.locator('.mobile-reading-progress');
    const jumps = narrow.locator('.mobile-reading-jumps');
    const topJump = narrow.locator('.mobile-top-btn');
    const bottomJump = narrow.locator('.mobile-bottom-btn');
    const fillStyle = () => progress.evaluate(bar => {
      const fill = getComputedStyle(bar, '::before');
      return { color: fill.backgroundColor, opacity: fill.opacity };
    });
    const moveTo = ratio => narrow.evaluate(ratio => {
      const root = document.documentElement;
      scrollTo({ top: (root.scrollHeight - root.clientHeight) * ratio, behavior: 'instant' });
    }, ratio);
    await moveTo(0);
    await narrow.waitForFunction(() => document.querySelector('.mobile-reading-jumps').inert);
    assert.equal((await progress.boundingBox()).height, 2);
    assert.equal(await progress.getAttribute('role'), 'progressbar');
    await moveTo(0.65);
    await narrow.waitForFunction(() => document.querySelector('.mobile-reading-progress').getAttribute('aria-valuenow') === '65');
    assert.equal((await progress.boundingBox()).height, 2, 'Scrolling toward the end keeps the bar collapsed');
    const collapsedFill = await fillStyle();
    await moveTo(0.35);
    await narrow.waitForFunction(() => document.querySelector('.mobile-reading-progress').getAttribute('aria-valuenow') === '35');
    await narrow.waitForFunction(() => document.querySelector('.mobile-reading-progress').offsetHeight === 28);
    const percentage = progress.locator('[data-mobile-progress-text]');
    assert.equal(await percentage.textContent(), '35%');
    const bar = await progress.boundingBox();
    const percentCenter = await percentage.evaluate(label => {
      const text = document.createRange();
      text.selectNodeContents(label);
      const box = text.getBoundingClientRect();
      return box.x + box.width / 2;
    });
    const top = await topJump.boundingBox();
    const bottom = await bottomJump.boundingBox();
    const toc = await tocButton.boundingBox();
    assert.equal(bar.y + bar.height, 844, 'The progress bar hugs the viewport bottom');
    assert.ok(Math.abs(percentCenter - (bar.x + bar.width / 2)) < 1, 'The percentage is centered');
    assert.deepEqual(await fillStyle(), collapsedFill, 'Expanding the bar preserves its accent color and opacity');
    assert.equal(top.x, bottom.x, 'The jump buttons share a column');
    assert.ok(top.y + top.height < bottom.y && bottom.y + bottom.height < bar.y, 'The top and bottom buttons stack above the bar');
    assert.equal(toc.y, idleToc.y, 'The outline button stays at the same height when the jump buttons appear');
    assert.ok(top.y - (toc.y + toc.height) >= 24, 'The outline button clears the stack by at least 24 pixels');
    await narrow.locator('#mobile-menu-toggle').click();
    await progress.waitFor({ state: 'hidden' });
    await narrow.locator('#mobile-menu-toggle').click();
    await bottomJump.click();
    await narrow.waitForFunction(() => document.querySelector('.mobile-reading-progress').getAttribute('aria-valuenow') === '100');
    await narrow.waitForFunction(() => document.querySelector('.mobile-reading-progress').offsetHeight === 2);
    assert.equal(await jumps.evaluate(element => element.inert), true);
    await moveTo(0.65);
    await topJump.click();
    await narrow.waitForFunction(() => window.scrollY === 0 && document.querySelector('.mobile-reading-jumps').inert);

    await narrow.goto(`${serverUrl}/about/`);
    const mobileAbout = await narrow.locator('.about-content h1').boundingBox();
    assert.equal(mobileAbout.x, 20, 'About keeps its original mobile inset');
    assert.equal(mobileAbout.y, 164, 'About keeps its original mobile top offset');
    await narrow.close();

    console.log('Checking that old preferences no longer affect the site...');
    await page.evaluate(() => {
      localStorage.setItem('daybook:user-settings', JSON.stringify({ disableComments: true, reducedMotion: true }));
    });
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await page.locator('#settings-overlay').count(), 0);
    assert.equal(await page.locator('html[data-comments-disabled], html[data-reduced-motion]').count(), 0);
    assert.equal(requests.filter(url => url.includes('settings-overlay')).length, 0);

    console.log('Navigating home → notes...');
    await page.evaluate(() => {
      window.__header = document.querySelector('.site-header');
    });
    const before = await page.locator('.site-nav').boundingBox();
    await page.locator('.site-nav a[href="/notes/"]').click();
    await page.waitForSelector('.notes-list', { state: 'attached', timeout: 5000 });
    if (await page.locator('link[rel="stylesheet"][href*="/css/bundles/pages."]').count() !== 1) {
      throw new Error('SPA navigation did not install the pages CSS bundle.');
    }
    
    if (errors.length > 0) throw new Error(errors.join('\n'));

    await settled(page);
    assert.ok(await page.locator('.site-header').evaluate(header => header === window.__header), 'Navigation must survive the SPA swap');
    assert.deepEqual(await page.locator('.site-nav').boundingBox(), before, 'Navigation must stay in the same position');
    assert.equal(await page.locator('.site-nav [aria-current="page"]').getAttribute('href'), '/notes/');
    console.log('Navigating to article...');
    const articleLink = page.locator('h1.notes-item-title a').first();
    await articleLink.click();
    
    await page.waitForSelector('div.post-content', { state: 'attached', timeout: 5000 });
    
    const vtCount = await page.evaluate(() => window.__daybookViewTransitionCount);
    if (vtCount === 0) {
      throw new Error('View Transition API was not called during SPA navigation.');
    }
    
    console.log('Checking KaTeX render...');
    await page.waitForSelector('.katex', { state: 'attached', timeout: 5000 });
    const katexCount = await page.locator('.katex').count();
    if (katexCount === 0) {
      throw new Error('KaTeX DOM (.katex) was not generated.');
    }
    if (requests.some(url => new URL(url).pathname === '/vendor/katex/katex.min.css')) {
      throw new Error('KaTeX duplicated the existing hashed stylesheet.');
    }

    console.log('Checking share panel...');
    await page.locator('[data-share-open]').first().click();
    await page.waitForSelector('#share-overlay.is-open');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#share-overlay.is-open', { state: 'hidden' });
    
    console.log('Testing browser back...');
    await page.goBack();
    await page.waitForSelector('.notes-list', { state: 'attached', timeout: 5000 });
    
    if (errors.length > 0) throw new Error(errors.join('\n'));

    await settled(page);
    console.log('Testing browser forward...');
    await page.goForward();
    await page.waitForSelector('div.post-content', { state: 'attached', timeout: 5000 });
    await page.waitForSelector('.katex', { state: 'attached', timeout: 5000 });

    await settled(page);
    console.log('Testing graph navigation...');
    await page.locator('.site-nav a[href="/graph/"]').click();
    await page.waitForSelector('#graph-container svg', { state: 'attached', timeout: 10000 });

    await settled(page);
    console.log('Testing homepage return...');
    await page.locator('.persistent-logo').click();
    await page.waitForURL(`${serverUrl}/`);
    await page.waitForSelector('.home-page', { state: 'attached', timeout: 5000 });
    assert.equal(await page.locator('#settings-overlay').count(), 0);
    if (errors.length > 0) throw new Error(errors.join('\n'));
    
    console.log('Checking default animation and system reduced motion across navigation and reload...');
    await settled(page);
    await page.evaluate(() => window.daybookNavigateTo('/about/'));
    await page.waitForSelector('.golden-spiral');
    await settled(page);
    const desktopAbout = await page.locator('.about-content h1').boundingBox();
    assert.equal(desktopAbout.x, 304, 'About keeps its original desktop inset');
    assert.equal(desktopAbout.y, 200, 'About keeps its original desktop top offset');
    assert.equal(await page.locator('.golden-spiral').isVisible(), true, 'Saved site settings do not suppress animation');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await page.locator('.golden-spiral').isVisible(), false);
    assert.equal(await page.locator('.golden-spiral').evaluate(el => el.getAnimations({ subtree: true }).length), 0);
    await page.evaluate(() => window.daybookNavigateTo('/notes/'));
    await page.waitForSelector('.notes-list');
    await settled(page);
    await page.evaluate(() => window.daybookNavigateTo('/about/'));
    await page.waitForSelector('.golden-spiral', { state: 'attached' });
    await settled(page);
    assert.equal(await page.locator('.golden-spiral').isVisible(), false);
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await page.locator('.golden-spiral').isVisible(), false, 'System reduced motion persists through reload');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    assert.equal(await page.locator('.golden-spiral').isVisible(), true);
    if (errors.length > 0) throw new Error(errors.join('\n'));

    console.log('Browser tests passed successfully.');
  } finally {
    await browser.close();
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
