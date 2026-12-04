import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixture = await mkdtemp(path.join(tmpdir(), 'daybook-memos-browser-'));
const publicDir = path.join(fixture, 'public');
const exec = promisify(execFile);
let server;
let browser;

async function write(relative, text) {
  const filename = path.join(fixture, relative);
  await mkdir(path.dirname(filename), { recursive: true });
  await writeFile(filename, text);
}

const contentTypes = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.png': 'image/png', '.ico': 'image/x-icon', '.webp': 'image/webp',
};

async function settled(page, kind) {
  await page.waitForFunction(kind => document.body.dataset.pageKind === kind, kind);
  await page.waitForFunction(() => !document.documentElement.classList.contains('is-transitioning'));
}

async function visibleCards(page, expected) {
  await page.waitForFunction(expected => {
    const actual = [...document.querySelectorAll('[data-memo-card]')]
      .filter(card => !card.hidden)
      .map(card => card.dataset.memoUrl).sort();
    return JSON.stringify(actual) === JSON.stringify([...expected].sort());
  }, expected);
}

async function searchResults(page, selector, expected) {
  await page.waitForFunction(({ selector, expected }) => {
    const actual = [...document.querySelectorAll(`${selector} .notes-item-title a`)].map(link => link.getAttribute('href')).sort();
    return JSON.stringify(actual) === JSON.stringify([...expected].sort());
  }, { selector, expected });
}

async function checkDesktopToolDrawer(panel) {
  await panel.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)));
  assert(await panel.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    const container = element.parentElement.getBoundingClientRect();
    const header = document.querySelector('.site-header').getBoundingClientRect();
    const style = getComputedStyle(element);
    const surface = getComputedStyle(element, '::before');
    const motion = matchMedia('(prefers-reduced-motion: reduce)').matches
      ? style.transitionProperty === 'none'
      : style.transitionProperty.startsWith('transform') && style.transitionDuration.startsWith('0.42s');
    return Math.abs(bounds.right - container.right) < 1 && bounds.left > container.left + container.width / 2 &&
      bounds.top >= header.bottom && style.borderLeftWidth === '0px' && motion &&
      surface.backdropFilter === 'blur(12px)' && surface.maskImage.startsWith('linear-gradient');
  }), 'The desktop tool uses a soft-edged right drawer below the header');
  const mask = await panel.page().locator('#mobile-overlay-mask').evaluate(element => {
    const style = getComputedStyle(element);
    return [style.backgroundColor, style.backdropFilter];
  });
  assert.deepEqual(mask, ['rgba(0, 0, 0, 0)', 'none'], 'The desktop mask leaves the page clear');
}

const alpha = '/memos/alpha-record/';
const beta = '/memos/beta-record/';
const gamma = '/memos/gamma-record/';
const reference = '/notes/reference/';

try {
  await write('daybook.yaml', 'site:\n  url: https://example.com\ngithub:\n  username: ""\nprofile:\n  author:\n    logoText: Memos Test\nstats:\n  enabled: true\ncomment:\n  enabled: true\n  provider: giscus\n  giscus:\n    repo: Test/comments\n    repoId: R_test\n    category: Announcements\n    categoryId: DIC_test\n');
  await write('vault/pages/about.md', '---\ntitle: About\n---\nMemos browser fixture.\n');
  await write('vault/notes/reference.md', '---\ndate: 2026-10-01\ntags: [notebook, shared]\n---\nA reference note linking to [[memos/alpha-record]].\n\nThe sharedsignal appears in the article body.\n');
  await write('vault/memos/alpha-record.md', `---
date: 2026-10-02T18:30:00+08:00
updated: 2026-10-03T10:15:00+08:00
tags: [reading, shared]
location: Riverside
---
A **boldword** and *gentleword* with [anchorword](/notes/reference/).[^1]

This entry contains the sharedsignal.

${Array.from({ length: 6 }, (_, index) => `![Photo ${index + 1}](/attachments/picture/${index + 1}.svg)`).join('\n\n')}

[^1]: Alpha footnote text.
`);
  await write('vault/memos/beta-record.md', `---
date: 2026-10-02T09:00:00+08:00
tags: [walking, shared]
location: Garden
pinned: true
---
Morning steps and another footnote.[^1]

Another occurrence of the sharedsignal.

:::gallery
![Garden one](/attachments/picture/1.svg)
![Garden two](/attachments/picture/2.svg)
:::

The next photos link to other sections.

[![Linked one](/attachments/picture/3.svg)](/notes/) [![Linked two](/attachments/picture/4.svg)](/archive/)

[^1]: Beta footnote text.
`);
  await write('vault/memos/gamma-record.md', `---
date: 2026-09-30
tags: [reading]
---
Last month's library visit.

![A single landscape](/attachments/picture/1.svg)

A portrait between paragraphs.

![A single portrait](/attachments/picture/portrait.svg)
`);
  await write('vault/attachments/picture/portrait.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="600"><rect width="100" height="600" fill="gray"/></svg>');
  for (let i = 1; i <= 6; i++) {
    await write(`vault/attachments/picture/${i}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="hsl(${i * 40} 40% 50%)"/><text x="40" y="80" font-size="40">Photo ${i}</text></svg>`);
  }

  const binary = process.env.DAYBOOK_TEST_BINARY || path.join(fixture, process.platform === 'win32' ? 'daybook.exe' : 'daybook');
  if (!process.env.DAYBOOK_TEST_BINARY) await exec('go', ['build', '-o', binary, './cmd/daybook'], { cwd: root, timeout: 120000 });
  await exec(binary, ['build'], { cwd: fixture, timeout: 120000 });
  server = createServer(async (request, response) => {
    try {
      let filename = path.resolve(publicDir, '.' + decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
      if (!filename.startsWith(publicDir + path.sep) && filename !== publicDir) {
        response.writeHead(403).end();
        return;
      }
      if ((await stat(filename)).isDirectory()) filename = path.join(filename, 'index.html');
      response.setHeader('Content-Type', contentTypes[path.extname(filename)] || 'application/octet-stream');
      response.end(await readFile(filename));
    } catch {
      response.writeHead(404).end('Not found');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, hasTouch: true, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [];
  const hits = [];
  const commentRequests = [];
  await context.route('**/api/hit', async route => {
    const { path } = route.request().postDataJSON();
    hits.push(path);
    await route.fulfill({ json: { path, pageViews: 43, totalViews: 100 } });
  });
  await context.route('**/api/stats?*', async route => {
    await route.fulfill({ json: { path: new URL(route.request().url()).searchParams.get('path'), pageViews: 42 } });
  });
  await context.route('**/api/likes?*', async route => {
    const paths = new URL(route.request().url()).searchParams.getAll('path');
    await route.fulfill({ json: { identity: 'github', items: paths.map(path => ({ path, count: 7, liked: false })) } });
  });
  await context.route('https://giscus.app/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/discussions') {
      commentRequests.push(url.searchParams.get('term'));
      assert.equal(url.searchParams.get('strict'), 'true');
      assert.equal(url.searchParams.get('session'), null, 'Public counts never forward login credentials');
      if (url.searchParams.get('term') === beta) await route.fulfill({ status: 404, json: { error: 'Discussion not found' } });
      else if (url.searchParams.get('term') === gamma) await route.fulfill({ status: 503, json: { error: 'Unavailable' } });
      else await route.fulfill({ json: { discussion: { totalCommentCount: 2, totalReplyCount: 3 } } });
    } else {
      await route.fulfill({ contentType: 'text/html', body: `<script>parent.postMessage({giscus:{resizeHeight:320}},'*')</script>Mock comments` });
    }
  });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${base}/notes/reference/`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.querySelector('.note-header [data-comment-count]')?.textContent === '5');
  assert(commentRequests.includes('/notes/reference/'), 'Article counts use the same strict path mapping as the widget');
  const historyBeforeCommentJump = await page.evaluate(() => history.length);
  await page.locator('.note-header [data-comment-path]').click();
  await page.waitForFunction(() => location.hash === '#comments' && document.activeElement?.id === 'comments');
  assert.equal(await page.evaluate(() => history.length), historyBeforeCommentJump, 'Article comment jumps preserve router history');
  const articleFrame = page.locator('#giscus iframe');
  await articleFrame.waitFor();
  assert.equal(new URL(await articleFrame.getAttribute('src')).searchParams.get('emitMetadata'), '1');
  await articleFrame.contentFrame().locator('body').evaluate(() => {
    parent.postMessage({ giscus: { discussion: { totalCommentCount: 4, totalReplyCount: 3 } } }, '*');
  });
  await page.waitForFunction(() => document.querySelector('.note-header [data-comment-count]')?.textContent === '7');
  await page.goto(`${base}/notes/`, { waitUntil: 'networkidle' });
  await page.evaluate(() => { window.__memosDocument = document; });

  console.log('Checking combined desktop search on the notes page...');
  const searchButton = page.locator('.site-tools [data-mobile-overlay-target="search"]');
  const searchPanel = page.locator('#mobile-search-overlay');
  const search = searchPanel.locator('#mobile-search-input');
  const desktopResults = '#mobile-search-results';
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await searchButton.click();
  await page.waitForFunction(() => document.activeElement?.id === 'mobile-search-input');
  await checkDesktopToolDrawer(searchPanel);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await search.fill('sharedsignal');
  await searchResults(page, desktopResults, [reference, alpha, beta]);
  await searchResults(page, '.notes-search-results', [reference]);
  assert(await searchPanel.locator(desktopResults).isVisible(), 'The drawer contains the input and results');
  assert.equal(await page.locator('.notes-list .notes-month').first().isVisible(), false);
  await search.fill('gentleword');
  await searchResults(page, desktopResults, [alpha]);
  await page.locator('.notes-filter-empty').waitFor();
  await search.fill('');
  await page.locator('.notes-list .notes-month').first().waitFor();
  await page.locator(desktopResults).waitFor({ state: 'hidden' });
  await page.keyboard.press('Escape');
  assert.equal(await searchButton.getAttribute('aria-expanded'), 'false');
  assert(await searchButton.evaluate(button => button === document.activeElement), 'Escape restores focus to search');

  await page.locator('.site-nav a[href="/memos/"]').click();
  await settled(page, 'memos');
  await page.waitForSelector('.memos-aside [data-memos-calendar] button');
  await visibleCards(page, [beta, alpha, gamma]);
  assert(await page.evaluate(() => window.__memosDocument === document), 'Notes → memos uses the existing SPA document');

  console.log('Checking desktop sidebar and centered memo feed...');
  for (const width of [961, 1200, 1440, 2560]) {
    await page.setViewportSize({ width, height: 1000 });
    const { sidebarRight, feedLeft, feedRight, layoutRight, pageCenter } = await page.locator('.memos-page').evaluate(element => {
      const sidebar = element.querySelector('.memos-sidebar').getBoundingClientRect();
      const feed = element.querySelector('.memos-feed').getBoundingClientRect();
      const page = document.documentElement.getBoundingClientRect();
      return {
        sidebarRight: sidebar.right, feedLeft: feed.left, feedRight: feed.right,
        layoutRight: element.getBoundingClientRect().right, pageCenter: page.left + page.width / 2,
      };
    });
    assert(feedLeft - sidebarRight >= 23, `The feed leaves room for the filters at ${width}px`);
    if (width >= 1440) {
      assert(Math.abs((feedLeft + feedRight) / 2 - pageCenter) < 1, `The feed is centered on the page at ${width}px`);
    } else if (width === 961) {
      assert(Math.abs(feedRight - layoutRight) < 1, 'The feed uses the available width at the desktop breakpoint');
    }
  }
  await page.setViewportSize({ width: 1440, height: 1000 });

  assert.equal(await page.locator(`[data-memo-url="${beta}"] [data-ui-aria="memos.pinned"]`).count(), 1, 'Pinned memo has a marker and precedes newer ordinary entries');

  console.log('Checking combined desktop search and memo highlights...');
  assert.equal(await page.locator('[data-memos-page] input[type="search"]').count(), 0, 'Memos uses the site search input');
  const feed = page.locator('.memos-feed');
  const activeFilters = page.locator('[data-memos-active]');
  const filtersAboveFeed = () => activeFilters.evaluate(row => {
    const feed = row.nextElementSibling;
    if (!feed?.matches('.memos-feed')) return false;
    const rowBounds = row.getBoundingClientRect();
    const feedBounds = feed.getBoundingClientRect();
    return rowBounds.height > 0 && rowBounds.bottom < feedBounds.top &&
      rowBounds.left === feedBounds.left && rowBounds.right === feedBounds.right;
  });
  const alphaCard = page.locator(`[data-memo-url="${alpha}"]`);
  const feedCards = feed.locator('[data-memo-card]');
  const actions = alphaCard.locator('.memo-actions');
  const hasCompactActions = (row = actions) => row.evaluate(footer => {
    const { left, width } = footer.getBoundingClientRect();
    const { left: first, top } = footer.firstElementChild.getBoundingClientRect();
    const { right: last, top: lastTop } = footer.lastElementChild.getBoundingClientRect();
    return Math.abs(first - left) < 1 && top === lastTop && last - first < Math.min(width, 230);
  });
  assert(await feed.evaluate(element => {
    const style = getComputedStyle(element);
    return style.outlineStyle === 'solid' && style.outlineWidth === '1px' && parseFloat(style.borderRadius) > 0;
  }), 'A single rounded outline wraps the timeline');
  assert.deepEqual(await feedCards.evaluateAll(cards => cards.map(card => getComputedStyle(card).borderTopWidth)), ['0px', '1px', '1px']);
  assert.equal(await alphaCard.locator('.memo-updated time').textContent(), '2026-10-03');
  await alphaCard.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelector('[data-memo-url="/memos/alpha-record/"] [data-comment-count]')?.textContent === '5');
  assert.equal(await alphaCard.locator('.memo-actions > *').count(), 5, 'Five actions share the footer');
  assert(await hasCompactActions(), 'The feed actions stay together at the left');
  assert.equal(await alphaCard.locator('.memo-permalink .material-symbol').count(), 0, 'Dates have no external-link icon');
  assert.equal(await alphaCard.locator('[data-memo-views]').textContent(), '42');
  assert.equal(await page.locator(`[data-memo-url="${beta}"] [data-comment-count]`).textContent(), '0', 'An absent discussion has zero comments');
  assert(!hits.some(path => path.startsWith('/memos/') && path !== '/memos/'), 'Reading the feed does not record a visit to each memo');
  assert.equal(await alphaCard.evaluate(el => getComputedStyle(el).cursor), 'pointer');
  const emptyAvatar = alphaCard.locator('.memo-avatar-empty');
  assert(await emptyAvatar.isVisible(), 'A memo with no GitHub username shows a blank avatar');
  assert.equal(await emptyAvatar.evaluate(el => getComputedStyle(el).borderRadius), '8px');
  assert(await alphaCard.locator('.memo-number, [data-like-count]').evaluateAll(nodes => nodes.every(node => {
    const style = getComputedStyle(node);
    return style.fontFamily.includes('Cormorant Garamond') && style.fontStyle === 'italic';
  })), 'All post dates and counters use italic Cormorant Garamond');
  await page.evaluate(() => document.fonts.ready);
  const cdp = await context.newCDPSession(page);
  await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
  const { root: fontRoot } = await cdp.send('DOM.getDocument');
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: fontRoot.nodeId, selector: '.memo-permalink time' });
  const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
  assert(fonts.some(font => font.isCustomFont && /CormorantGaramond.*Italic/i.test(font.postScriptName)), 'Dates render the actual Cormorant Garamond italic font file');
  assert.equal(await alphaCard.locator('.memo-updated > span').textContent(), 'updated');
  assert(await alphaCard.locator('.memo-updated > span').evaluate(el => { const style = getComputedStyle(el); return style.fontFamily.includes('Cormorant Garamond') && style.fontStyle === 'italic' && parseFloat(style.fontSize) >= 16; }), 'Updated uses the enlarged italic metadata face');
  const background = await alphaCard.evaluate(el => getComputedStyle(el).backgroundColor);
  assert.equal(background, 'rgba(0, 0, 0, 0)', 'Posts inherit the page background');
  await alphaCard.hover();
  assert.equal(await alphaCard.evaluate(el => getComputedStyle(el).backgroundColor), background, 'Hover does not highlight the post');
  assert(await page.locator('.memos-aside [data-memos-calendar] button, .memos-aside [data-memos-tags] small').evaluateAll(nodes => nodes.every(node => getComputedStyle(node).fontStyle === 'normal')), 'Calendar and tag counts keep normal type');
  const typography = await alphaCard.evaluate(card => {
    const body = getComputedStyle(card.querySelector('.memo-content'));
    return [...card.querySelectorAll('.memo-tag, .memo-location')].every(node => {
      const style = getComputedStyle(node);
      return style.fontSize === body.fontSize && style.lineHeight === body.lineHeight;
    });
  });
  assert(typography, 'Memo tags and location match body font size and line height');
  await alphaCard.locator('em').evaluate(element => { window.__memoEm = element; });
  await alphaCard.locator('a[href="/notes/reference/"]').evaluate(element => { window.__memoLink = element; });
  await searchButton.click();
  await search.fill('sharedsignal');
  await searchResults(page, desktopResults, [reference, alpha, beta]);
  await visibleCards(page, [alpha, beta]);
  for (const [query, expected] of [
    ['gentleword', [alpha]], ['alpha-record', [alpha]], ['Riverside', [alpha]],
    ['2026-09-30', [gamma]], ['walking', [beta]], ['unfindable-token', []],
  ]) {
    await search.fill(query);
    await visibleCards(page, expected);
    await searchResults(page, desktopResults, expected);
    if (query === 'gentleword') {
      assert.equal(await alphaCard.evaluate(card => getComputedStyle(card).borderTopWidth), '0px', 'The first visible post has no divider above it');
      assert.equal(await alphaCard.locator('em').textContent(), 'gentleword');
      assert(await page.evaluate(() => Boolean(CSS.highlights?.get('memo-search')?.size) || Boolean(document.querySelector('.memo-search-highlight'))), 'Visible body matches are highlighted');
    }
  }
  await search.fill('anchorword');
  await visibleCards(page, [alpha]);
  assert.equal(await alphaCard.locator('a[href="/notes/reference/"]').textContent(), 'anchorword');
  assert(await page.evaluate(() => window.__memoEm.isConnected && window.__memoLink.isConnected), 'Search preserves emphasis and link nodes');
  await search.fill('');
  await visibleCards(page, [beta, alpha, gamma]);
  await page.keyboard.press('Escape');

  console.log('Checking calendar and tag intersection, month navigation and reset...');
  const sidebar = page.locator('.memos-aside');
  const calendarGrid = sidebar.locator('[data-memos-calendar]');
  const monthLabel = await sidebar.locator('[data-memos-month-label]').boundingBox();
  const previousMonth = await sidebar.locator('[data-memos-month="-1"]').boundingBox();
  const nextMonth = await sidebar.locator('[data-memos-month="1"]').boundingBox();
  assert(monthLabel.x + monthLabel.width < previousMonth.x && nextMonth.x - previousMonth.x - previousMonth.width <= 4,
    'The month label sits left of adjacent month navigation buttons');
  assert.deepEqual(await calendarGrid.locator('.memos-outside-month').allTextContents(), ['27', '28', '29', '30']);
  await sidebar.locator('[data-memos-date="2026-10-02"]').click();
  await visibleCards(page, [beta, alpha]);
  await sidebar.locator('[data-memo-tag="reading"]').click();
  await visibleCards(page, [alpha]);
  assert(await filtersAboveFeed(), 'Desktop active filters sit above and outside the feed outline');
  assert.equal(await activeFilters.locator('[data-memos-active-label]').textContent(), '#reading / 2026-10-02');
  assert.equal(await page.locator('.memos-sidebar [data-memos-active]').count(), 0);
  await activeFilters.locator('[data-memos-reset]').click();
  await visibleCards(page, [beta, alpha, gamma]);
  assert(await activeFilters.isHidden(), 'Reset hides the filter summary');
  assert.equal(await sidebar.locator('button[aria-pressed="true"]').count(), 0, 'Reset clears both calendar and tag state');
  await sidebar.locator('[data-memos-month="-1"]').click();
  assert.deepEqual(await calendarGrid.locator('.memos-outside-month').allTextContents(), ['30', '31', '1', '2', '3']);
  await sidebar.locator('[data-memos-select-month]').click();
  await visibleCards(page, [gamma]);
  assert.equal(new URL(page.url()).searchParams.get('month'), '2026-09', 'The month filter has a shareable URL');
  await page.locator('[data-memos-reset]').click();
  await sidebar.locator('[data-memos-date="2026-09-30"]').click();
  await visibleCards(page, [gamma]);
  await page.locator('[data-memos-reset]').click();
  await visibleCards(page, [beta, alpha, gamma]);

  console.log('Checking multiple tags and dates...');
  await sidebar.locator('[data-memo-tag="reading"]').click();
  await sidebar.locator('[data-memo-tag="walking"]').click({ modifiers: ['Control'] });
  await visibleCards(page, [alpha, beta, gamma]);
  assert.deepEqual(new URL(page.url()).searchParams.getAll('tag'), ['reading', 'walking']);
  await sidebar.locator('[data-memos-month="1"]').click();
  await sidebar.locator('[data-memos-date="2026-10-02"]').click();
  await sidebar.locator('[data-memos-month="-1"]').click();
  await sidebar.locator('[data-memos-date="2026-09-30"]').click({ modifiers: ['Control'] });
  await visibleCards(page, [alpha, beta, gamma]);
  assert.deepEqual(new URL(page.url()).searchParams.getAll('date'), ['2026-10-02', '2026-09-30']);
  await sidebar.locator('[data-memo-tag="walking"]').click({ modifiers: ['Control'] });
  await visibleCards(page, [alpha, gamma]);
  await sidebar.locator('[data-memos-date="2026-09-30"]').click({ modifiers: ['Control'] });
  await visibleCards(page, [alpha]);
  await page.locator('[data-memos-reset]').click();
  await visibleCards(page, [alpha, beta, gamma]);

  console.log('Checking independent footnote anchors across memo cards...');
  const fragments = await page.locator('[data-memo-card] .memo-content').evaluateAll(contents => contents.flatMap(content =>
    [...content.querySelectorAll('a[href^="#"]')].map(link => {
      const id = decodeURIComponent(link.getAttribute('href').slice(1));
      const target = document.getElementById(id);
      return { id, local: Boolean(target && content.contains(target)), count: [...document.querySelectorAll('[id]')].filter(node => node.id === id).length };
    })));
  assert(fragments.length >= 4, 'Both repeated footnotes supply reference and return links');
  assert(fragments.every(fragment => fragment.local && fragment.count === 1), 'Each footnote reference and return anchor stays inside its own memo');

  console.log('Checking the feed carousel and full detail through SPA navigation...');
  const alphaGallery = alphaCard.locator('.md-gallery.is-carousel');
  assert.equal(await alphaGallery.locator('.md-carousel-item img').count(), 6, 'The feed carousel includes every consecutive photo');
  assert.equal(await alphaGallery.locator('figcaption').first().evaluate(element => getComputedStyle(element).position), 'absolute', 'Carousel captions overlay the image');
  await alphaGallery.press('End');
  assert(await alphaGallery.evaluate(gallery => gallery.scrollLeft > 0 && gallery.scrollWidth - gallery.clientWidth - gallery.scrollLeft <= 1), 'The last photo is reachable from the feed');
  await alphaGallery.locator('img').last().evaluate(image => {
    image.loading = 'eager';
    return image.decode();
  });
  await alphaGallery.press('Enter');
  await page.locator('.zoom-caption').getByText('Photo 6').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.zoom-overlay').waitFor({ state: 'hidden' });

  async function checkSingleImageLimits() {
    await page.locator(`[data-memo-url="${gamma}"] .memo-content img`).evaluateAll(images => Promise.all(images.map(image => {
      image.loading = 'eager';
      return image.decode();
    })));
    await page.waitForFunction(url => {
      const content = document.querySelector(`[data-memo-url="${url}"] .memo-content`);
      if (!content) return false;
      const images = [...content.querySelectorAll('img')];
      if (images.length !== 2) return false;
      const width = (content.getBoundingClientRect().width - 8) / 2;
      return images.every(image => {
        const bounds = image.getBoundingClientRect();
        return bounds.width > 0 && bounds.width <= width + 1 && bounds.height > 0 && bounds.height <= width * .75 + 1;
      });
    }, gamma);
    const sizes = await page.locator(`[data-memo-url="${gamma}"] .memo-content`).evaluate(content => {
      const width = (content.getBoundingClientRect().width - 8) / 2;
      return [...content.querySelectorAll('img')].map(image => {
        const bounds = image.getBoundingClientRect();
        return { width: bounds.width, height: bounds.height, maxWidth: width, maxHeight: width * .75 };
      });
    });
    assert.equal(sizes.length, 2);
    assert(sizes.every(size => size.width > 0 && size.width <= size.maxWidth + 1 && size.height > 0 && size.height <= size.maxHeight + 1), `Standalone images must fit within one grid cell: ${JSON.stringify(sizes)}`);
  }
  await checkSingleImageLimits();
  assert.equal(await page.locator(`[data-memo-url="${gamma}"] .md-gallery`).count(), 0, 'Prose separates standalone photos');
  await searchButton.click();
  await search.fill('gentleword');
  await visibleCards(page, [alpha]);
  await page.keyboard.press('Escape');
  await sidebar.locator('[data-memo-tag="reading"]').click();
  assert.equal(new URL(page.url()).searchParams.get('q'), 'gentleword');
  assert.equal(new URL(page.url()).searchParams.get('tag'), 'reading');
  const feedBounds = await alphaCard.boundingBox();
  await alphaCard.locator('.memo-permalink').click();
  await settled(page, 'memo');
  assert.equal(new URL(page.url()).pathname, alpha);
  const detailBounds = await page.locator('.memo-detail-post').boundingBox();
  assert(Math.abs(feedBounds.x - detailBounds.x) < 2 && Math.abs(feedBounds.width - detailBounds.width) < 2, 'Detail keeps the feed column position and width');
  assert.equal(await page.locator('[data-reader-toggle], [data-reader-exit], .reading-time, [data-mobile-progress-text]').count(), 0, 'Memo detail has no reader mode or reading-time controls');
  assert.equal(await page.locator('.memo-updated time').textContent(), '2026-10-03');
  assert.equal(await page.locator('.article-meta-rows, .note-header').count(), 0, 'Memo detail has no article metadata section');
  assert.equal(await page.locator('.memo-detail-post .memo-actions > *').count(), 5);
  assert(await hasCompactActions(page.locator('.memo-detail-post .memo-actions')), 'Detail actions stay together at the left');
  const detailSeparators = await page.locator('.memo-detail-page').evaluate(page => {
    const post = getComputedStyle(page.querySelector('.memo-detail-post'));
    const comments = getComputedStyle(page.querySelector('.post-comments'));
    return { outline: getComputedStyle(page).outlineStyle, postBorder: post.borderTopStyle,
      commentsBorder: comments.borderTopStyle, commentsSpaced: parseFloat(comments.marginTop) > 0 };
  });
  assert.deepEqual(detailSeparators, { outline: 'none', postBorder: 'none', commentsBorder: 'none', commentsSpaced: true },
    'Spacing separates the memo detail sections');
  assert.equal(await page.locator('.memo-detail-page > #comments').count(), 1, 'Comments follow the shared post');
  assert.equal(await page.locator('.post-content img').count(), 6, 'The detail page preserves all original images');
  assert.equal(await page.locator('.post-content .md-gallery').count(), 0, 'Only the feed groups unauthored galleries automatically');
  assert.equal(await page.locator('.post-content figcaption').first().evaluate(element => getComputedStyle(element).position), 'static', 'Detail captions use normal Markdown styling');
  assert(await page.evaluate(() => window.__memosDocument === document), 'Memos → detail retains the SPA document');
  await page.goBack();
  await settled(page, 'memos');
  await visibleCards(page, [alpha]);
  assert.equal(await search.inputValue(), 'gentleword', 'Browser back restores the memo query');
  assert.equal(await searchButton.getAttribute('aria-expanded'), 'false', 'Browser back leaves the filtered page accessible');
  assert.equal(await sidebar.locator('[data-memo-tag="reading"]').getAttribute('aria-pressed'), 'true', 'Browser back restores the tag filter');
  assert(await page.evaluate(() => window.__memosDocument === document), 'Browser back restores memos within the SPA');
  await page.locator('[data-memos-reset]').click();
  await visibleCards(page, [beta, alpha, gamma]);
  assert.equal(await search.inputValue(), '', 'Reset clears the site search input');
  await page.keyboard.press('Escape');

  const betaGalleries = page.locator(`[data-memo-url="${beta}"] .md-gallery.is-carousel`);
  assert.equal(await betaGalleries.count(), 2, 'Authored galleries and linked photo rows both use the feed carousel');
  assert.deepEqual(await betaGalleries.last().locator('.md-carousel-item a').evaluateAll(links => links.map(link => link.getAttribute('href'))), ['/notes/', '/archive/']);
  await page.locator(`[data-memo-url="${beta}"] .memo-permalink`).click();
  await settled(page, 'memo');
  await page.waitForSelector('.md-gallery .md-carousel-track');
  assert.equal(await page.locator('.post-content .md-gallery.is-carousel').count(), 1, 'Detail only displays the authored gallery as a carousel');
  await page.locator('.memo-detail-back').click();
  await settled(page, 'memos');

  await alphaCard.locator('a[href="/notes/reference/"]').click();
  await settled(page, 'note');
  await page.locator('[data-reader-toggle]').click();
  assert.equal(await page.locator('body').getAttribute('data-reader-mode'), 'immersive');
  await page.locator('.post-content a').click();
  await settled(page, 'memo');
  assert.equal(await page.locator('body').getAttribute('data-reader-mode'), null, 'Entering a memo clears reader mode');
  await page.locator('.memo-detail-back').click();
  await settled(page, 'memos');
  await visibleCards(page, [beta, alpha, gamma]);

  await alphaCard.locator('.memo-content > p').first().click({ position: { x: 2, y: 2 } });
  await settled(page, 'memo');
  assert.equal(new URL(page.url()).pathname, alpha, 'Clicking ordinary post content opens its detail');
  await page.locator('.memo-comment-action').click();
  await page.waitForFunction(() => location.hash === '#comments');
  await page.waitForSelector('#giscus iframe');
  const widget = page.frames().find(frame => frame.url().startsWith('https://giscus.app/'));
  assert.equal(new URL(widget.url()).searchParams.get('emitMetadata'), '1');
  await widget.evaluate(() => parent.postMessage({ giscus: { discussion: { totalCommentCount: 3, totalReplyCount: 4 } } }, '*'));
  await page.waitForFunction(() => document.querySelector('[data-comment-count]')?.textContent === '7');
  await page.locator('.memo-detail-back').click();
  await settled(page, 'memos');
  await page.locator(`[data-memo-url="${gamma}"]`).scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelector('[data-memo-url="/memos/gamma-record/"] [data-memo-views]')?.textContent === '42');
  assert.equal(await page.locator(`[data-memo-url="${gamma}"] [data-comment-count]`).textContent(), '—', 'Failed comment counts stay unknown');

  const navOrder = ['/graph/', '/memos/', '/about/'];
  for (const selector of ['.site-nav .nav-link', '.mobile-drawer-nav .drawer-nav-link']) {
    assert.deepEqual(await page.locator(selector).evaluateAll(links => links.slice(-3).map(link => link.getAttribute('href'))), navOrder);
  }
  const globalTags = page.locator('#mobile-tags-overlay');
  const tagsButton = page.locator('.site-tools [data-mobile-overlay-target="tags"]');
  await searchButton.click();
  await tagsButton.click();
  await globalTags.waitFor({ state: 'visible' });
  assert.equal(await searchButton.getAttribute('aria-expanded'), 'false', 'Tags replaces the search drawer');
  await checkDesktopToolDrawer(globalTags);
  assert.deepEqual(await globalTags.locator('[data-mobile-tag]').evaluateAll(links => links.map(link => link.dataset.mobileTag)), ['notebook', 'shared']);
  assert.equal(await page.locator('.page-frame main').evaluate(main => getComputedStyle(main).visibility), 'visible');
  await page.locator('#mobile-overlay-mask').click({ position: { x: 20, y: 20 } });
  assert.equal(await tagsButton.getAttribute('aria-expanded'), 'false', 'Clicking outside closes the drawer');

  console.log('Checking mobile note tags and independent memo filters...');
  await page.setViewportSize({ width: 390, height: 844 });
  // Let the responsive grid and its container-query units settle after resize.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await checkSingleImageLimits();
  assert.equal(await sidebar.isVisible(), false, 'Mobile filters are available through the overlay');
  assert.equal(await page.locator('.memos-feed').evaluate(feed => getComputedStyle(feed).outlineStyle), 'none');
  assert.equal(await page.locator('.memos-filter-toggle').evaluate(button => getComputedStyle(button).borderLeftWidth), '0px');
  assert.equal(await page.locator('.memo-content .footnotes').first().evaluate(footnotes => getComputedStyle(footnotes).borderTopWidth), '0px');
  assert.deepEqual(await page.locator('.memos-cards > .memo-card').evaluateAll(cards =>
    cards.map(card => getComputedStyle(card).borderTopWidth)), ['0px', '1px', '1px']);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await alphaGallery.evaluate(gallery => gallery.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const galleryBox = await alphaGallery.boundingBox();
  const touchY = galleryBox.y + galleryBox.height / 2;
  const touchX = galleryBox.x + galleryBox.width * .8;
  assert(await alphaGallery.evaluate((gallery, { x, y }) => gallery.contains(document.elementFromPoint(x, y)), { x: touchX, y: touchY }),
    'The carousel receives the touch gesture');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: touchX, y: touchY }] });
  for (let offset = 20; offset <= 140; offset += 20) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: touchX - offset, y: touchY }] });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForFunction(() => document.querySelector('[data-memo-url="/memos/alpha-record/"] .md-gallery').scrollLeft > 50, null, { timeout: 4000 });
  assert.equal(new URL(page.url()).pathname, '/memos/', 'Swiping the carousel stays on the feed');
  const opener = page.locator('.memos-filter-toggle');
  const overlay = page.locator('#mobile-memo-filters-overlay');
  await page.locator('#mobile-menu-toggle').click();
  await page.locator('#drawer-tags-btn').click();
  await globalTags.waitFor({ state: 'visible' });
  assert.equal(await page.locator('#mobile-overlay-mask').evaluate(element => getComputedStyle(element).backdropFilter), 'blur(12px)');
  assert.equal(await opener.getAttribute('aria-expanded'), 'false');
  assert.equal(await overlay.isVisible(), false);
  await globalTags.locator('[data-mobile-tag="shared"]').click();
  await settled(page, 'tag');
  assert.deepEqual(await page.locator('.notes-list .notes-month .notes-item-title a').evaluateAll(links => links.map(link => link.getAttribute('href'))), [reference]);
  await page.goBack();
  await settled(page, 'memos');
  await opener.click();
  await page.waitForFunction(() => document.body.classList.contains('is-memo-filters-overlay-open'));
  assert.equal(await page.locator('#mobile-overlay-container').getAttribute('aria-hidden'), 'false');
  assert.equal(await opener.getAttribute('aria-expanded'), 'true');
  await page.waitForFunction(() => document.activeElement === document.querySelector('#mobile-memo-filters-overlay [data-overlay-close]'), null, { timeout: 2000 });
  assert(await page.locator('.page-frame main').evaluate(element => element.inert), 'An open mobile memo overlay makes background content inert');
  await page.keyboard.press('Shift+Tab');
  assert(await overlay.evaluate(element => element.contains(document.activeElement) && document.activeElement !== element.querySelector('[data-overlay-close]')), 'Reverse Tab wraps to the last overlay control');
  await page.keyboard.press('Tab');
  assert(await overlay.locator('[data-overlay-close]').evaluate(element => document.activeElement === element), 'Tab wraps back to the first overlay control');
  await overlay.locator('[data-memo-tag="walking"]').click();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.body.classList.contains('is-memo-filters-overlay-open'));
  assert(await opener.evaluate(element => document.activeElement === element), 'Escape returns focus to the opener');
  assert.equal(await page.locator('#mobile-overlay-container').getAttribute('aria-hidden'), 'true');
  assert.equal(await opener.getAttribute('aria-expanded'), 'false');
  await visibleCards(page, [beta]);
  assert(await filtersAboveFeed(), 'Mobile active filters sit above and outside the feed outline');
  assert.equal(await activeFilters.locator('[data-memos-active-label]').textContent(), '#walking');
  await opener.click();
  assert.equal(await overlay.locator('[data-memo-tag="walking"]').getAttribute('aria-pressed'), 'true', 'Reopening preserves the selected filter');
  await overlay.locator('[data-overlay-close]').click();
  await page.waitForFunction(() => !document.body.classList.contains('is-memo-filters-overlay-open'));
  assert(await opener.evaluate(element => document.activeElement === element), 'The close button restores opener focus');
  assert.equal(await page.evaluate(() => document.body.style.overflow), '', 'Closing unlocks page scrolling');
  await page.locator('[data-memos-reset]').click();
  await visibleCards(page, [beta, alpha, gamma]);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'Memos remain within the mobile viewport');

  assert(await hasCompactActions(), 'The five actions stay together on mobile');
  console.log('Checking touch long-press selection and URL restoration...');
  await opener.click();
  const longPress = async locator => {
    const box = await locator.boundingBox();
    const touchPoints = [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints });
    await page.waitForTimeout(600);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await overlay.locator('[data-memo-tag="reading"]').tap();
  await longPress(overlay.locator('[data-memo-tag="walking"]'));
  assert.deepEqual(new URL(page.url()).searchParams.getAll('tag'), ['reading', 'walking']);
  // Move to October, then select another date in September using a long press.
  if (!(await overlay.locator('[data-memos-date="2026-10-02"]').count())) await overlay.locator('[data-memos-month="1"]').tap();
  await overlay.locator('[data-memos-date="2026-10-02"]').tap();
  await overlay.locator('[data-memos-month="-1"]').tap();
  await longPress(overlay.locator('[data-memos-date="2026-09-30"]'));
  assert.deepEqual(new URL(page.url()).searchParams.getAll('date'), ['2026-10-02', '2026-09-30']);
  await longPress(overlay.locator('[data-memo-tag="walking"]'));
  assert.deepEqual(new URL(page.url()).searchParams.getAll('tag'), ['reading']);
  const movingTag = await overlay.locator('[data-memo-tag="walking"]').boundingBox();
  const point = { x: movingTag.x + movingTag.width / 2, y: movingTag.y + movingTag.height / 2 };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: point.x + 30, y: point.y }] });
  await page.waitForTimeout(600);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.deepEqual(new URL(page.url()).searchParams.getAll('tag'), ['reading'], 'Dragging cancels a pending long press');
  await overlay.locator('[data-overlay-close]').tap();
  await visibleCards(page, [alpha, gamma]);
  await page.reload({ waitUntil: 'networkidle' });
  await visibleCards(page, [alpha, gamma]);
  assert.deepEqual(new URL(page.url()).searchParams.getAll('date'), ['2026-10-02', '2026-09-30'], 'Repeated date filters survive reload');
  for (const width of [1024, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    // Resize-driven layout updates settle on the next frames before measuring.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const before = await alphaCard.boundingBox();
    await alphaCard.locator('.memo-permalink').click();
    await settled(page, 'memo');
    const after = await page.locator('.memo-detail-post').boundingBox();
    assert(Math.abs(before.x - after.x) < 2 && Math.abs(before.width - after.width) < 2, `Detail preserves the feed column at ${width}px`);
    await page.locator('.memo-detail-back').click();
    await settled(page, 'memos');
  }

  console.log('Checking combined mobile search from both collections...');
  for (const kind of ['memos', 'notes']) {
    await page.goto(`${base}/${kind}/`);
    await page.locator('#mobile-menu-toggle').click();
    await page.locator('#drawer-search-btn').click();
    const mobileSearch = page.locator('#mobile-search-input');
    await mobileSearch.fill('sharedsignal');
    await searchResults(page, '#mobile-search-results', [reference, alpha, beta]);
    assert(await page.locator('#mobile-search-results').isVisible());
    await mobileSearch.fill('unfindable-token');
    await page.locator('#mobile-search-overlay [data-search-status="empty"]').waitFor();
    await mobileSearch.fill('sharedsignal');
    await page.locator('#mobile-search-results a[href="/notes/reference/"]').click();
    await settled(page, 'note');
  }
  assert.deepEqual(errors, [], 'Memos interactions have no uncaught browser errors');
  await context.close();
  console.log('Memos browser tests passed: search, highlights, calendar, tags, images, footnotes, SPA and mobile overlays.');
} finally {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
  await rm(fixture, { recursive: true, force: true });
}
