import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const serverUrl = process.env.DAYBOOK_TEST_URL || 'http://localhost:1313';

// A swapped DOM can appear before its View Transition finishes. Wait before
// starting the next navigation so this smoke test does not cancel animations.
async function settled(page) {
  await page.waitForFunction(() => !document.documentElement.classList.contains('is-transitioning'));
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
    if (homeRequests.some(url => /settings-paper|maple-mono|\/api\/github/.test(url))) {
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
    await narrow.locator('.mobile-drawer-nav a[href="/en_US/notes/"]').click();
    await narrow.waitForURL('**/en_US/notes/');
    await settled(narrow);

    console.log('Checking mobile outline jumps below the sticky logo bar...');
    await narrow.setViewportSize({ width: 390, height: 844 });
    await narrow.emulateMedia({ reducedMotion: 'reduce' });
    await narrow.goto(`${serverUrl}/notes/smoke-test/`);
    await narrow.locator('[data-mobile-toc-fab]').click();
    const outlineLink = narrow.locator('.mobile-toc-nav a').nth(1);
    const fragment = await outlineLink.getAttribute('href');
    await outlineLink.click();
    await narrow.waitForFunction(hash => location.hash === hash, fragment);
    const headingPosition = await narrow.evaluate(hash => ({
      headingTop: document.getElementById(decodeURIComponent(hash.slice(1))).getBoundingClientRect().top,
      navBottom: document.querySelector('#mobile-top-bar').getBoundingClientRect().bottom,
    }), fragment);
    assert.ok(headingPosition.headingTop >= headingPosition.navBottom, 'The sticky navigation must leave the heading visible');
    await narrow.goto(`${serverUrl}/about/`);
    const mobileAbout = await narrow.locator('.about-content h1').boundingBox();
    assert.equal(mobileAbout.x, 20, 'About keeps its original mobile inset');
    assert.equal(mobileAbout.y, 164, 'About keeps its original mobile top offset');
    await narrow.close();

    console.log('Opening settings lazily...');
    await page.locator('.persistent-logo').click();
    await page.waitForSelector('#settings-overlay.is-open');
    await page.waitForFunction(() => performance.getEntriesByType('resource').some(entry => entry.name.includes('settings-paper')));
    assert.equal(await page.locator('.settings-checkbox-input:checked').count(), 0, 'All preferences start unchecked');
    assert.equal(await page.locator('html.has-custom-cursor').count(), 0, 'System cursor is the default');
    assert.equal(await page.locator('#setting-clock-cursor').isDisabled(), true);
    await page.locator('#setting-custom-cursor').check();
    assert.equal(await page.locator('html.has-custom-cursor').count(), 1, 'Checking enables the custom cursor');
    assert.equal(await page.locator('#setting-clock-cursor').isDisabled(), false);
    assert.equal(await page.locator('#setting-clock-cursor').isChecked(), false);
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await page.locator('html.has-custom-cursor').count(), 1, 'Custom cursor choice survives reload');
    await page.locator('.persistent-logo').click();
    await page.waitForSelector('#settings-overlay.is-open');
    assert.equal(await page.locator('#setting-custom-cursor').isChecked(), true);
    await page.locator('#setting-custom-cursor').uncheck();
    assert.equal(await page.locator('html.has-custom-cursor').count(), 0, 'Unchecking restores the system cursor');
    assert.equal(await page.locator('#setting-clock-cursor').isDisabled(), true);
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await page.locator('html.has-custom-cursor').count(), 0, 'Opting out survives reload');
    await page.locator('.persistent-logo').click();
    await page.waitForSelector('#settings-overlay.is-open');
    assert.equal(await page.locator('#setting-custom-cursor').isChecked(), false);
    await page.locator('#setting-custom-cursor').check();
    await page.keyboard.press('Escape');
    await page.waitForSelector('#settings-overlay.is-open', { state: 'hidden' });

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
    
    console.log('Testing custom cursor regression...');
    await page.evaluate(() => {
      const enterEvent = new MouseEvent('mouseenter', { bubbles: true });
      document.dispatchEvent(enterEvent);
      
      const leaveEvent = new MouseEvent('mouseleave', { bubbles: true });
      document.dispatchEvent(leaveEvent);
    });
    
    if (errors.length > 0) throw new Error(errors.join('\n'));
    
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
    await page.evaluate(() => window.daybookNavigateTo('/'));
    await page.waitForSelector('.home-page', { state: 'attached', timeout: 5000 });
    if (errors.length > 0) throw new Error(errors.join('\n'));
    
    console.log('Checking reduced-motion About decoration across navigation and reload...');
    await settled(page);
    await page.evaluate(() => window.daybookNavigateTo('/about/'));
    await page.waitForSelector('.golden-spiral');
    await settled(page);
    const desktopAbout = await page.locator('.about-content h1').boundingBox();
    assert.equal(desktopAbout.x, 304, 'About keeps its original desktop inset');
    assert.equal(desktopAbout.y, 200, 'About keeps its original desktop top offset');
    await page.locator('.persistent-logo').click();
    await page.locator('#setting-reduced-motion').check();
    await page.keyboard.press('Escape');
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
    assert.equal(await page.locator('.golden-spiral').isVisible(), false, 'Reduced motion persists through reload');
    assert.equal(await page.locator('html.has-custom-cursor').count(), 0);
    await page.locator('.persistent-logo').click();
    assert.equal(await page.locator('#setting-reduced-motion').isChecked(), true);
    await page.locator('#setting-reduced-motion').uncheck();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.golden-spiral').isVisible(), true);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await page.locator('.golden-spiral').isVisible(), false, 'System reduced motion also hides the decoration');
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
