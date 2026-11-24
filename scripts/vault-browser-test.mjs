import { checkStickyRail, runVaultTocChecks } from './manual/toc/vault-checks.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

// Optional integration checks against an actual external vault. check.sh keeps
// using its own portable fixture and never depends on this user's notes.
const baseURL = process.env.DAYBOOK_TEST_BASE_URL || process.argv[2] || 'http://127.0.0.1:1415';
const outputDir = process.env.DAYBOOK_TEST_OUTPUT_DIR || '/tmp/daybook-vault-browser';
const testFilter = process.env.DAYBOOK_TEST_FILTER && new RegExp(process.env.DAYBOOK_TEST_FILTER);
const fixtureTitles = {
  toc: process.env.DAYBOOK_TEST_TOC_TITLE || 'Markdown、Obsidian 与 Daybook 语法',
  zh: process.env.DAYBOOK_TEST_ZH_TITLE || '静夜思',
  en: process.env.DAYBOOK_TEST_EN_TITLE || 'Thoughts in a Quiet Night',
};
await mkdir(outputDir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const results = [];
const failures = [];

async function createPage(viewport, mobile = false) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile });
  await context.addInitScript(() => localStorage.setItem('daybook:privacy:v1', JSON.stringify({ analytics: false })));
  await context.route('**/api/privacy', route => route.fulfill({ json: { version: 1, analytics: false } }));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/hit', route => {
    const data = route.request().postDataJSON();
    return route.fulfill({ json: { path: data.path, pageViews: 1, totalViews: 1, visitors: 1 } });
  });
  await page.routeWebSocket('**/api/presence*', socket => {
    const sendPresence = pathname => socket.send(JSON.stringify({ type: 'presence', path: pathname, pageViewers: 1, siteViewers: 1 }));
    sendPresence(new URL(socket.url()).searchParams.get('path') || '/');
    socket.onMessage(message => { try { sendPresence(JSON.parse(String(message)).path || '/'); } catch {} });
  });
  await page.addInitScript(() => {
    window.__daybookTransitions = [];
    const navigation = () => {
      const element = document.querySelector('.site-nav');
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return { name: getComputedStyle(element).viewTransitionName, x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    };
    if (document.startViewTransition) {
      const original = document.startViewTransition.bind(document);
      document.startViewTransition = update => {
        const record = { oldURL: location.href, oldNavigation: navigation() };
        window.__daybookTransitions.push(record);
        return original(async () => {
          await update();
          record.newURL = location.href;
          record.newNavigation = navigation();
        });
      };
    }
    const NativeDate = Date;
    let offset = 0;
    window.Date = class extends NativeDate {
      constructor(...arguments_) { super(...(arguments_.length ? arguments_ : [NativeDate.now() + offset])); }
      static now() { return NativeDate.now() + offset; }
    };
    window.__daybookAdvanceDay = () => { offset += 86400000; };
  });
  return { page, context, errors };
}

async function settled(page, pageKind) {
  if (pageKind) await page.waitForFunction(kind => document.body.dataset.pageKind === kind, pageKind);
  // Traversal updates the URL before the router fetches and swaps the page.
  // Wait for the recorded swap too, even when both pages have the same kind.
  await page.waitForFunction(() => {
    const latest = window.__daybookTransitions.at(-1);
    return !latest || latest.newURL === location.href;
  });
  await page.waitForFunction(() => !document.documentElement.classList.contains('is-transitioning'));
  await page.evaluate(() => document.fonts.ready);
}

async function navigate(page, pathname, kind) {
  await page.evaluate(route => window.daybookNavigateTo(route), pathname);
  await page.waitForFunction(route => location.pathname === route, pathname);
  await settled(page, kind);
}

async function noteLinks(page) {
  return page.locator('.notes-item-title a').evaluateAll(links => links.map(link => ({
    title: link.textContent.replace(/\s+/g, ' ').trim(),
    path: new URL(link.href).pathname,
  })));
}

async function saveHomeScreenshots(page, mobile = false) {
  const device = mobile ? 'mobile' : 'desktop';
  await page.screenshot({ path: path.join(outputDir, `home-${device}-full.png`), fullPage: true });
  await page.screenshot({ path: `/tmp/daybook-home-${device}.png` });
}

async function run(name, callback) {
  if (testFilter && !name.startsWith('discover ') && !testFilter.test(name)) return;
  try { results.push({ name, ...(await callback()), passed: true }); console.log(`PASS ${name}`); }
  catch (error) { failures.push({ name, error: error.stack }); console.error(`FAIL ${name}: ${error.message}`); }
}

let fixtures;
await run('discover canonical bilingual fixtures', async () => {
  const { page, context, errors } = await createPage({ width: 1440, height: 1000 });
  try {
    await page.goto(`${baseURL}/notes/`, { waitUntil: 'networkidle' });
    const links = await noteLinks(page);
    fixtures = Object.fromEntries(Object.entries(fixtureTitles).map(([key, title]) => {
      const link = links.find(link => link.title === title);
      assert.ok(link, `Missing fixture '${title}'; override DAYBOOK_TEST_${key.toUpperCase()}_TITLE for another vault`);
      return [key, link.path];
    }));
    assert.ok(fixtures.zh.startsWith('/notes/'));
    assert.ok(fixtures.en.startsWith('/en_US/notes/'));
    await navigate(page, '/en_US/notes/', 'notes');
    const englishLinks = await noteLinks(page);
    assert.deepEqual(englishLinks.map(link => link.path).sort(), links.map(link => link.path).sort(), 'UI locale must show the same set of article versions');
    assert.deepEqual(errors, []);
    return { fixtures, listedVersions: links.length };
  } finally { await context.close(); }
});

if (fixtures) {
  await runVaultTocChecks({ run, createPage, baseURL, fixtures, settled, navigate, outputDir, saveHomeScreenshots });
  await run('desktop: shared top-right tools and centered footer across SPA routes', async () => {
    const { page, context, errors } = await createPage({ width: 1440, height: 1000 });
    try {
      await page.goto(`${baseURL}/`, { waitUntil: 'networkidle' });
      for (const [route, kind] of [['/', 'home'], ['/notes/', 'notes'], ['/archive/', 'archive'], ['/graph/', 'graph'], ['/about/', 'about'], [fixtures.toc, 'note']]) {
        await navigate(page, route, kind);
        assert.equal(await page.locator('.site-tools .notes-action-button').count(), 5);
        const tools = await page.locator('.site-tools').boundingBox();
        assert.ok(tools.y < 40 && tools.x > 1440 - 280);
        assert.equal(await page.locator('.notes-footer-links, .drawer-footer-row').count(), 0);
        assert.equal(await page.locator('.home-footer').count(), 1);
        const footer = await page.locator('.home-footer').boundingBox();
        assert.ok(Math.abs(footer.x + footer.width / 2 - 720) < 8);
        await page.locator('.site-tools [data-notes-tool="search"]').click();
        await page.locator('[data-notes-search]').fill('Markdown');
        if (kind === 'notes') await page.waitForSelector('.notes-search-results .notes-item');
        else await page.waitForSelector('[data-desktop-search-results] .notes-item');
        await page.keyboard.press('Escape');
        const searchStyle = await page.locator('.site-tools .notes-tools').evaluate(el => {
          const style = getComputedStyle(el);
          return { shadow: style.boxShadow, background: style.backgroundColor };
        });
        assert.equal(searchStyle.shadow, 'none');
        assert.equal(searchStyle.background, 'rgba(0, 0, 0, 0)');
        const scrollBefore = await page.evaluate(() => scrollY);
        await page.locator('.site-tools [data-mobile-overlay-target="tags"]').click();
        await page.waitForFunction(() => document.body.classList.contains('is-tags-overlay-open'));
        assert.ok(await page.locator('#mobile-tags-overlay .notes-tag-link').count() > 0);
        const tags = await page.locator('#mobile-tags-overlay .mobile-overlay-content').boundingBox();
        const center = await page.evaluate(() => document.body.getBoundingClientRect().width / 2);
        assert.ok(Math.abs(tags.x + tags.width / 2 - center) <= 1, 'Desktop tags must be centered in the viewport');
        assert.equal(await page.locator('.page-frame main').first().evaluate(el => el.inert), true);
        assert.equal(await page.locator('.page-frame main').first().evaluate(el => getComputedStyle(el).visibility), 'hidden');
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('.page-frame main').first().evaluate(el => el.inert), false);
        assert.equal(await page.evaluate(() => scrollY), scrollBefore);
        assert.notEqual(await page.evaluate(() => document.body.style.overflow), 'hidden');
        if (kind === 'about') {
          const original = await page.locator('.about-page').boundingBox();
          assert.equal(Math.round(original.x), 304, 'About must retain its original left alignment');
        }
      }
      await page.goBack();
      await settled(page, 'about');
      await page.goForward();
      await settled(page, 'note');
      await page.evaluate(() => scrollTo(0, 1800));
      await page.waitForFunction(() => scrollY >= 1790);
      const readingScroll = await page.evaluate(() => scrollY);
      await page.locator('.site-tools [data-mobile-overlay-target="tags"]').click();
      await page.locator('#mobile-tags-overlay [data-overlay-close]').click();
      assert.equal(await page.evaluate(() => scrollY), readingScroll, 'Closing tags must preserve reading position');
      await checkStickyRail(page);
      await page.locator('.site-tools [data-mobile-overlay-target="tags"]').click();
      const tag = page.locator('#mobile-tags-overlay [data-mobile-tag]').first();
      const tagRoute = new URL(await tag.getAttribute('href'), baseURL).pathname;
      await tag.click();
      await page.waitForFunction(route => location.pathname === route, tagRoute);
      await settled(page, 'tag');
      assert.equal(await page.locator('.page-frame main').first().evaluate(el => el.inert), false);
      assert.notEqual(await page.evaluate(() => document.body.style.overflow), 'hidden');
      await page.goBack();
      await settled(page, 'note');
      assert.equal(await page.locator('.site-tools [data-mobile-overlay-target="tags"]').getAttribute('aria-expanded'), 'false');
      assert.deepEqual(errors, []);
      return {};
    } finally { await context.close(); }
  });

  await run('graph: settings and query use opaque theme surfaces', async () => {
    const { page, context, errors } = await createPage({ width: 1440, height: 1000 });
    try {
      await page.goto(`${baseURL}/graph/`, { waitUntil: 'networkidle' });
      await page.locator('#graph-settings-btn').click();
      await page.waitForFunction(() => !document.querySelector('.graph-panel').hidden);
      const backgrounds = await page.evaluate(() => {
        const originalTheme = document.documentElement.dataset.theme;
        const probe = document.createElement('div');
        probe.hidden = true;
        document.body.append(probe);
        const colors = ['light', 'dark'].map(theme => {
          document.documentElement.dataset.theme = theme;
          probe.style.backgroundColor = 'var(--color-paper)';
          const paper = getComputedStyle(probe).backgroundColor;
          probe.style.backgroundColor = 'var(--color-page)';
          return { theme, paper, page: getComputedStyle(probe).backgroundColor,
            panel: getComputedStyle(document.querySelector('.graph-panel')).backgroundColor,
            query: getComputedStyle(document.querySelector('#graph-search-input')).backgroundColor };
        });
        probe.remove();
        if (originalTheme === undefined) delete document.documentElement.dataset.theme;
        else document.documentElement.dataset.theme = originalTheme;
        return colors;
      });
      for (const colors of backgrounds) {
        assert.equal(colors.panel, colors.paper, `${colors.theme}: settings use the paper surface`);
        assert.equal(colors.query, colors.page, `${colors.theme}: query uses the page surface`);
        assert.notEqual(colors.panel, 'rgba(0, 0, 0, 0)');
        assert.notEqual(colors.query, 'rgba(0, 0, 0, 0)');
      }
      await page.locator('#graph-search-btn').click();
      await page.locator('#graph-search-input').fill('Markdown');
      assert.ok(await page.locator('#graph-search-input').isVisible());
      assert.deepEqual(errors, []);
      return { backgrounds };
    } finally { await context.close(); }
  });

  await run('home mobile 390: bounded layout and scrollable contribution calendar', async () => {
    const { page, context, errors } = await createPage({ width: 390, height: 844 }, true);
    try {
      await page.goto(`${baseURL}/`, { waitUntil: 'networkidle' });
      await settled(page, 'home');
      await saveHomeScreenshots(page, true);
      const dimensions = await page.evaluate(() => {
        const links = [...document.querySelectorAll('.site-nav a')].map(link => link.getBoundingClientRect());
        const calendar = document.querySelector('.github-calendar-scroll');
        return {
          documentWidth: document.documentElement.scrollWidth,
          viewportWidth: innerWidth,
          allLinksVisible: links.length === 6 && links.every(link => link.left >= 0 && link.right <= innerWidth),
          calendarScrolls: calendar.scrollWidth > calendar.clientWidth,
        };
      });
      assert.ok(dimensions.documentWidth <= dimensions.viewportWidth + 1, `Mobile homepage overflows: ${JSON.stringify(dimensions)}`);
      assert.ok(dimensions.allLinksVisible, 'All six links fit in the top navigation');
      assert.ok(dimensions.calendarScrolls, 'The calendar scrolls within its panel');
      const scrolling = await page.locator('.github-calendar-scroll').evaluate(calendar => {
        const style = getComputedStyle(calendar);
        const wheel = () => new WheelEvent('wheel', { deltaY: 80, cancelable: true });
        const mid = wheel();
        calendar.dispatchEvent(mid);
        const moved = calendar.scrollLeft > 0;
        calendar.scrollLeft = calendar.scrollWidth;
        const end = wheel();
        calendar.dispatchEvent(end);
        return {
          moved,
          horizontal: style.overflowX,
          vertical: style.overflowY,
          verticalOverflow: calendar.scrollHeight - calendar.clientHeight,
          scrollbar: style.scrollbarWidth,
          interceptsWheel: mid.defaultPrevented,
          releasesWheel: !end.defaultPrevented,
        };
      });
      assert.deepEqual(scrolling, {
        moved: true,
        horizontal: 'auto',
        vertical: 'hidden',
        verticalOverflow: 0,
        scrollbar: 'none',
        interceptsWheel: true,
        releasesWheel: true,
      });
      assert.deepEqual(errors, []);
      return dimensions;
    } finally { await context.close(); }
  });

  await run('home: contribution tooltips across SPA navigation', async () => {
    const { page, context, errors } = await createPage({ width: 1440, height: 1000 });
    try {
      await page.goto(`${baseURL}/`, { waitUntil: 'networkidle' });
      const day = page.locator('.github-calendar-day').last();
      await day.hover();
      await page.waitForFunction(() => getComputedStyle(document.querySelector('#contribution-tooltip')).opacity === '1');
      const hint = page.locator('#contribution-tooltip');
      assert.equal(await hint.textContent(), await day.getAttribute('data-tooltip'));
      const tooltip = await hint.boundingBox();
      assert.ok(tooltip.x >= 8 && tooltip.x + tooltip.width <= 1440 - 8);
      assert.ok(tooltip.y >= 8 && tooltip.y + tooltip.height <= 1000 - 8);
      await page.screenshot({ path: path.join(outputDir, 'home-tooltip.png') });
      await navigate(page, '/notes/', 'notes');
      assert.equal(await page.locator('#contribution-tooltip.is-visible').count(), 0);
      await page.goBack();
      await settled(page, 'home');
      await page.locator('.github-calendar-day').first().hover();
      assert.equal(await page.locator('#contribution-tooltip.is-visible').count(), 1);
      assert.equal(await hint.count(), 1);
      assert.deepEqual(errors, []);
      return { tooltip };
    } finally { await context.close(); }
  });

  await run('desktop UI language, counterpart and stable navigation', async () => {
    const { page, context, errors } = await createPage({ width: 1440, height: 1000 });
    try {
      await page.goto(`${baseURL}/`, { waitUntil: 'networkidle' });
      await saveHomeScreenshots(page);
      assert.equal(await page.locator('.site-tools .lang-toggle').getAttribute('href'), '/en_US/');
      await page.locator('.site-tools .lang-toggle').click();
      await page.waitForFunction(() => location.pathname === '/en_US/');
      await settled(page, 'home');
      const notes = page.locator('.site-nav a[href="/en_US/notes/"]');
      assert.equal(await notes.count(), 1, 'English Home must link /en_US/notes/');
      await notes.click();
      await page.waitForFunction(() => location.pathname === '/en_US/notes/');
      await settled(page, 'notes');
      assert.equal(new URL(page.url()).pathname, '/en_US/notes/');
      await navigate(page, fixtures.zh, 'note');
      const before = { title: await page.locator('.note-title').textContent(), text: await page.locator('.post-content').textContent(), path: new URL(page.url()).pathname };
      const oldLocale = await page.locator('html').getAttribute('lang');
      await page.locator('.notes-footer-actions .lang-toggle').click();
      await page.waitForFunction(old => document.documentElement.lang !== old, oldLocale);
      assert.equal(await page.locator('.note-title').textContent(), before.title);
      assert.equal(await page.locator('.post-content').textContent(), before.text, 'UI switch changed article content');
      assert.equal(new URL(page.url()).pathname, before.path, 'UI switch changed article route');
      assert.ok(new URL(page.url()).searchParams.has('ui'));
      const counterpart = page.locator('.bilingual-toggle-btn');
      assert.equal(await counterpart.getAttribute('href'), fixtures.en);
      assert.equal(await counterpart.locator('.material-symbol').textContent(), 'translate');
      await counterpart.click();
      await page.waitForFunction(expected => location.pathname === expected, fixtures.en);
      await settled(page, 'note');
      assert.equal(new URL(page.url()).pathname, fixtures.en);
      assert.notEqual(await page.locator('.post-content').textContent(), before.text, 'Counterpart did not change article text');
      await page.goBack();
      await page.waitForFunction(expected => location.pathname === expected, fixtures.zh);
      await settled(page, 'note');
      assert.equal(await page.locator('.post-content').textContent(), before.text);
      await page.goForward();
      await page.waitForFunction(expected => location.pathname === expected, fixtures.en);
      await settled(page, 'note');
      const transitions = await page.evaluate(() => window.__daybookTransitions);
      assert.ok(transitions.length >= 4, 'SPA transitions were not invoked');
      const homeToNotes = transitions.find(transition => new URL(transition.oldURL).pathname === '/en_US/' && new URL(transition.newURL).pathname === '/en_US/notes/');
      assert.ok(homeToNotes?.oldNavigation && homeToNotes?.newNavigation, 'Navigation must appear in both snapshots');
      assert.equal(homeToNotes.oldNavigation.name, 'site-navigation');
      assert.deepEqual(homeToNotes.oldNavigation, homeToNotes.newNavigation);
      assert.deepEqual(errors, []);
      return { transitions: transitions.length, navigation: homeToNotes };
    } finally { await context.close(); }
  });

  await run('mobile 390: tags sheet stays usable and releases scroll', async () => {
    const { page, context, errors } = await createPage({ width: 390, height: 844 }, true);
    try {
      await page.goto(`${baseURL}/notes/`, { waitUntil: 'networkidle' });
      await page.locator('#mobile-menu-toggle').tap();
      await page.locator('#drawer-tags-btn').tap();
      await page.waitForFunction(() => document.body.classList.contains('is-tags-overlay-open'));
      await page.locator('#mobile-tags-overlay [data-overlay-close]').tap();
      await page.waitForFunction(() => !document.body.classList.contains('is-mobile-scroll-locked'));
      assert.notEqual(await page.evaluate(() => document.body.style.overflow), 'hidden');
      assert.deepEqual(errors, []);
      return {};
    } finally { await context.close(); }
  });

  await run('archive uptime advances after one day without rebuilding', async () => {
    const { page, context, errors } = await createPage({ width: 1440, height: 1000 });
    try {
      await page.goto(`${baseURL}/archive/`, { waitUntil: 'networkidle' });
      const counter = page.locator('.archive-stat-num[data-started-at]');
      const initial = Number(await counter.getAttribute('data-target'));
      assert.ok(initial > 3, `Archive uptime remained stale: ${initial}`);
      await page.waitForFunction(expected => Number(document.querySelector('.archive-stat-num[data-started-at]').textContent.replaceAll(',', '')) === expected, initial);
      await page.evaluate(() => window.__daybookAdvanceDay());
      await navigate(page, '/notes/', 'notes');
      await navigate(page, '/archive/', 'archive');
      await page.waitForFunction(expected => Number(document.querySelector('.archive-stat-num[data-started-at]').textContent.replaceAll(',', '')) === expected, initial + 1);
      assert.equal(Number(await counter.getAttribute('data-target')), initial + 1);
      assert.deepEqual(errors, []);
      return { initialDays: initial, followingDay: initial + 1 };
    } finally { await context.close(); }
  });
}

await browser.close();
await writeFile(path.join(outputDir, 'results.json'), JSON.stringify({ baseURL, results, failures }, null, 2) + '\n');
if (failures.length) process.exitCode = 1;
