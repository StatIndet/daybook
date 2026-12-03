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
const fixture = await mkdtemp(path.join(tmpdir(), 'daybook-actions-'));
const output = path.join(fixture, 'public');
const exec = promisify(execFile);
let server, browser;
const likes = new Map();
let writes = 0, failNext = false;
const hits = [];
async function write(file, contents) {
  const dest = path.join(fixture, file);
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, contents);
}
async function settled(page, kind) {
  await page.waitForFunction(kind => document.body.dataset.pageKind === kind && !document.documentElement.classList.contains('is-transitioning'), kind);
}
async function ready(button, pressed, count) {
  await button.page().waitForFunction(({ path, pressed, count }) => {
    const button = [...document.querySelectorAll('[data-like-path]')].find(button => button.dataset.likePath === path);
    return button && !button.disabled && button.getAttribute('aria-pressed') === String(pressed) && button.querySelector('[data-like-count]').textContent === String(count);
  }, { path: await button.getAttribute('data-like-path'), pressed, count });
}
const pageCommentCounts = new Map([['/', 3], ['/en_US/', 4], ['/about/', 5], ['/en_US/about/', 6]]);
async function mockComments(context) {
  await context.route('https://giscus.app/api/discussions?**', route => {
    const path = new URL(route.request().url()).searchParams.get('term');
    const count = pageCommentCounts.get(path) ?? 0;
    const replies = count > 0 ? 1 : 0;
    return route.fulfill({ json: { discussion: { totalCommentCount: count - replies, totalReplyCount: replies } } });
  });
  await context.route('https://giscus.app/*/widget?**', route =>
    route.fulfill({ contentType: 'text/html', body: `<!doctype html><p>Mock comments</p><script>
      const host = new URL(new URL(location.href).searchParams.get('origin')).origin;
      parent.postMessage({ giscus: { resizeHeight: 320 } }, host);
    </script>` }));
}
async function checkPageComments(page, path, scrollBehavior) {
  const link = page.locator('.article-page-engagement [data-comment-path]');
  const section = page.locator('#comments[data-comments-on-demand]');
  const frame = section.locator('iframe');
  assert.equal(await link.getAttribute('data-comment-path'), path);
  assert.equal(await page.locator('.article-page-stat:has([data-page-viewers]) + [data-comment-path] + .like-entry').count(), 1);
  assert(await section.isHidden(), 'The comments section is collapsed before the click');
  assert.equal(await frame.count(), 0, 'The widget loads only after opening comments');
  await page.waitForFunction(count => document.querySelector('.article-page-engagement [data-comment-count]')?.textContent === String(count), pageCommentCounts.get(path));

  await section.evaluate(element => {
    const nativeScroll = element.scrollIntoView.bind(element);
    element.scrollIntoView = options => {
      element.dataset.testScrollBehavior = options.behavior;
      element.dataset.testScrollStart = String(scrollY);
      nativeScroll(options);
    };
  });
  const historyLength = await page.evaluate(() => history.length);
  await link.click();
  await page.waitForFunction(() => {
    const element = document.getElementById('comments');
    const inset = parseFloat(getComputedStyle(element).scrollMarginBlockStart);
    return scrollY > Number(element.dataset.testScrollStart) &&
      Math.abs(element.getBoundingClientRect().top - inset) < 3;
  });
  assert.equal(await section.getAttribute('data-test-scroll-behavior'), scrollBehavior);
  assert.equal(await page.evaluate(() => location.hash), '#comments');
  assert.equal(await page.evaluate(() => history.length), historyLength);
  assert(await section.evaluate(element => document.activeElement === element), 'Focus follows the comment jump');
  await frame.waitFor();
  const params = new URL(await frame.getAttribute('src')).searchParams;
  assert.equal(params.get('term'), path);
  assert.equal(params.get('strict'), '1');
  assert.match(new URL(params.get('theme')).pathname, /^\/immutable\/css\/components\/giscus-/);
}

try {
  await write('daybook.yaml', `site:
  url: https://example.com
comment:
  enabled: true
  provider: giscus
  giscus:
    repo: StatIndet/giscus
    repoId: R_kgDOU4xqeQ
    category: Announcements
    categoryId: DIC_kwDOU4xqec4DG4Zb
stats:
  enabled: true
profile:
  author:
    logoText: Actions Test
privacy:
  sections:
    hosting:
      zh_CN: "本站由 <Example Hosting> 托管。"
      en_US: "Hosted by <Example Hosting>."
    preferences:
      zh_CN: "本站在浏览器中保存外观偏好。"
    stats:
      zh_CN: "本站记录页面浏览量和在线人数。"
    likes:
      zh_CN: "本站将喜欢与 GitHub 账号关联。"
    comments:
      en_US: "Comments are public on GitHub Discussions."
`);
  await write('vault/pages/about.md', '---\ntitle: About\ndate: 2026-10-01\nupdated: 2026-10-03\n---\nAbout.');
  await write('vault/pages/about-en.md', '---\ntitle: About\n---\nAbout in English.');
  await write('vault/pages/home.md', '---\ntitle: Home\ndate: 2026-11-24\nupdate: 2026-11-26\n---\nHome.');
  await write('vault/pages/home-en.md', '---\ntitle: Home in English\ndate: 2026-11-25\nupdated: 2026-11-27\nupdate: 2026-11-26\n---\nHome in English.');
  await write('vault/notes/bilingual.md', '---\ndate: 2026-10-03\ni18n_key: bilingual\n---\n双语文章。');
  await write('vault/notes/bilingual-en.md', '---\ndate: 2026-10-03\ni18n_key: bilingual\nlang: en_US\n---\nBilingual article.');
  await write('vault/notes/example.md', '---\ndate: 2026-10-03\n---\nAn article with [a short memo](/memos/随记/).');
  await write('vault/memos/随记.md', '---\ndate: 2026-10-03T10:00:00+08:00\ntags: [日常]\nlocation: 公园\n---\n记录一段日常。 [Read the note](/notes/example/).');
  const binary = process.env.DAYBOOK_TEST_BINARY || path.join(fixture, process.platform === 'win32' ? 'daybook.exe' : 'daybook');
  if (!process.env.DAYBOOK_TEST_BINARY) await exec('go', ['build', '-o', binary, './cmd/daybook'], { cwd: root });
  await exec(binary, ['build'], { cwd: fixture });
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.xml': 'application/rss+xml' };
  server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      const token = req.headers.authorization === 'Bearer test-session' ? 'account-42' : null;
      res.setHeader('Content-Type', 'application/json');
      if (url.pathname === '/api/hit') {
        let body = '';
        for await (const chunk of req) body += chunk;
        const input = JSON.parse(body);
        hits.push({ input, cookie: req.headers.cookie });
        res.end(JSON.stringify({ path: input.path, pageViews: 1, totalViews: 1 }));
        return;
      }
      if (url.pathname === '/api/account') {
        res.writeHead(token ? 200 : 401).end(JSON.stringify(token ? { id: 42, login: 'reader' } : {}));
        return;
      }
      if (url.pathname !== '/api/likes') { res.writeHead(404).end('{}'); return; }
      let paths = url.searchParams.getAll('path');
      if (req.method === 'PUT') {
        writes++;
        if (failNext) { failNext = false; res.writeHead(503).end('{}'); return; }
        let body = '';
        for await (const chunk of req) body += chunk;
        const input = JSON.parse(body);
        paths = [input.path];
        if (!token) { res.writeHead(401).end('{}'); return; }
        const records = likes.get(input.path) || new Set();
        if (input.liked) records.add(token); else records.delete(token);
        likes.set(input.path, records);
      }
      res.end(JSON.stringify({ identity: 'github', items: paths.map(path => ({ path, count: likes.get(path)?.size || 0, liked: Boolean(likes.get(path)?.has(token)) })) }));
      return;
    }
    try {
      let file = path.resolve(output, '.' + decodeURI(url.pathname));
      if (!file.startsWith(output + path.sep) && file !== output) { res.writeHead(403).end(); return; }
      if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
      res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
      res.end(await readFile(file));
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] });
  await mockComments(context);
  const page = await context.newPage();
  await page.addInitScript(() => {
    localStorage.setItem('daybook:user-settings', JSON.stringify({ disableComments: true }));
  });
  const errors = [];
  let presenceSocket;
  await context.routeWebSocket(/\/api\/presence\?/, socket => { presenceSocket = socket; });
  page.on('pageerror', error => errors.push(error.message));
  const initialHit = Promise.withResolvers();
  await context.route('**/api/hit', async route => {
    await initialHit.promise;
    await route.continue();
  }, { times: 1 });
  await page.goto(base + '/notes/example/');
  const privacy = page.locator('#privacy-overlay');
  const privacyLink = page.locator('footer').getByRole('link', { name: '隐私', exact: true });
  await page.waitForFunction(() => document.querySelector('[data-like-path]').dataset.likeReady === 'true');
  assert(presenceSocket, 'Presence starts independently of the view response');
  assert.equal(hits.length, 0);
  assert(await privacy.isHidden(), 'The policy does not open on first visit');
  assert.equal((await context.cookies()).length, 0);
  initialHit.resolve();
  await page.waitForFunction(() => document.querySelector('[data-page-views]').textContent === '1');
  assert.deepEqual(hits[0], { input: { path: '/notes/example/' }, cookie: undefined });

  await page.locator('#giscus').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelector('#giscus iframe')?.style.height === '320px');
  assert.equal(await page.locator('#giscus').isVisible(), true, 'An old saved preference does not hide enabled comments');
  await privacyLink.focus();
  await page.keyboard.press('Enter');
  assert(await privacy.isVisible());
  assert.equal(await privacy.getByRole('heading').innerText(), '隐私政策');
  assert.match(await privacy.innerText(), /页面浏览量.*在线人数/);
  assert.equal(await privacy.locator('[data-ui-text="privacy.hosting"]').innerText(), '本站由 <Example Hosting> 托管。');
  assert.equal(await privacy.locator('[data-ui-text="privacy.preferences"]').innerText(), '本站在浏览器中保存外观偏好。');
  assert.equal(await privacy.locator('[data-ui-text="privacy.likes"]').innerText(), '本站将喜欢与 GitHub 账号关联。');
  assert(await privacy.locator('[data-ui-text="privacy.comments"]').isHidden());
  assert.equal(await privacy.locator('input').count(), 0);
  assert.equal(await privacy.locator('.paper-panel').evaluate(el => getComputedStyle(el).width), '860px');
  assert(await privacy.getByRole('heading').evaluate(el => document.activeElement === el));
  await page.keyboard.press('Tab');
  assert(await privacy.getByRole('button', { name: '关闭' }).evaluate(el => document.activeElement === el));
  await page.keyboard.press('Escape');
  await privacy.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement.matches('footer [data-privacy-open]'));
  assert.equal(page.url(), base + '/notes/example/');
  await privacyLink.click();
  await privacy.locator('.paper-backdrop').click({ position: { x: 10, y: 10 } });
  await privacy.waitFor({ state: 'hidden' });
  assert.equal(hits.length, 1, 'Opening the privacy policy does not record another view');

  const like = page.locator('[data-like-path]');
  await ready(like, false, 0);
  await context.route('https://giscus.app/api/oauth/authorize?**', route => {
    const callback = new URL(new URL(route.request().url()).searchParams.get('redirect_uri'));
    callback.searchParams.set('giscus', 'test-session');
    return route.fulfill({ status: 302, headers: { Location: callback.href } });
  });
  const account = page.locator('.site-tools [data-github-account]');
  await account.click();
  await page.waitForFunction(() => document.querySelector('[data-account-avatar]')?.getAttribute('src')?.includes('/u/42'));
  assert.equal(await account.getAttribute('aria-label'), '退出登录');
  await ready(like, false, 0);
  await like.click();
  await ready(like, true, 1);
  const secondTab = await context.newPage();
  await secondTab.goto(base + '/notes/example/');
  await ready(secondTab.locator('[data-like-path]'), true, 1);
  await secondTab.locator('.site-tools [data-github-account]').click();
  await ready(like, false, 1);
  await like.click(); // Signed-out like starts the same authorization flow.
  await ready(like, true, 1);
  await secondTab.close();
  await page.reload();
  await ready(like, true, 1);
  assert.equal(writes, 1, 'Revisiting never adds a like');
  await like.click();
  await ready(like, false, 0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  failNext = true;
  await like.click();
  await page.waitForFunction(() => document.querySelector('[data-like-feedback="error"]'));
  await ready(like, false, 0);
  assert.equal(await like.locator('.material-symbol').evaluate(icon => getComputedStyle(icon).animationName), 'like-reject');
  assert.equal(await page.locator('[data-like-entry]').innerText(), 'favorite\n0', 'No visible error text');
  await like.click();
  await ready(like, true, 1);
  assert.equal(await like.locator('.material-symbol').evaluate(icon => getComputedStyle(icon).animationName), 'like-confirm');
  assert.equal(await like.locator('.material-symbol').evaluate(icon => getComputedStyle(icon, '::before').animationName), 'like-ripple');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await like.locator('.material-symbol').evaluate(icon => getComputedStyle(icon).animationName), 'none');
  assert.equal(await like.locator('.material-symbol').evaluate(icon => getComputedStyle(icon, '::before').animationName), 'none');
  await page.waitForFunction(() => !document.querySelector('[data-like-feedback]'));
  assert.equal(await like.getAttribute('aria-label'), '取消喜欢');
  assert.equal(await page.locator('.like-status').count(), 0, 'Feedback never inserts inline status text');

  await page.locator('.site-nav a[href="/memos/"]').click();
  await settled(page, 'memos');
  await ready(like, false, 0);
  await like.click();
  await ready(like, true, 1);
  await page.locator('.memo-permalink').click();
  await settled(page, 'memo');
  await ready(like, true, 1);
  await like.click();
  await ready(like, false, 0);
  await page.goBack();
  await settled(page, 'memos');
  await ready(like, false, 0);
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  await other.goto(base + '/notes/example/');
  await ready(other.locator('[data-like-path]'), false, 1);
  await otherContext.close();

  // Global and article entries all point to the same site-wide feed.
  await page.goto(base + '/notes/example/');
  await ready(like, true, 1);
  const entries = page.locator('.site-tools [data-rss-open], .article-stagger-meta [data-rss-open]');
  assert.equal(await entries.count(), 2);
  assert.deepEqual(await entries.evaluateAll(links => links.map(link => link.getAttribute('href'))), ['/rss.xml', '/rss.xml']);
  const opener = page.locator('.site-tools [data-rss-open]');
  await opener.click();
  const dialog = page.locator('#rss-dialog');
  assert.equal(await dialog.evaluate(dialog => dialog.open), true);
  assert.equal(await dialog.locator('[data-rss-address]').inputValue(), base + '/rss.xml');
  await dialog.locator('[data-rss-copy]').click();
  await page.waitForFunction(() => document.querySelector('[data-rss-copy-text]').textContent === '已复制');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), base + '/rss.xml');
  await page.keyboard.press('Escape');
  assert.equal(await dialog.evaluate(dialog => dialog.open), false);
  assert(await opener.evaluate(link => document.activeElement === link));
  await page.locator('.site-tools .lang-toggle').click();
  await page.locator('.article-stagger-meta [data-rss-open]').click();
  assert.equal(await page.locator('#rss-title').textContent(), 'Subscribe to this site (RSS)');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await dialog.locator('[data-rss-copy]').click();
  await page.waitForFunction(() => document.querySelector('[data-rss-copy-text]').textContent === 'Copied');
  await page.waitForFunction(() => document.querySelector('[data-rss-copy-text]').textContent === 'Copy address');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('Denied'); }; });
  await dialog.locator('[data-rss-copy]').click();
  await page.waitForFunction(() => document.querySelector('.rss-status').textContent.includes('selected'));
  assert(await dialog.locator('[data-rss-address]').evaluate(input => input.selectionEnd === input.value.length && input.selectionStart === 0));
  await page.keyboard.press('Escape');
  await page.locator('footer').getByRole('link', { name: 'Privacy', exact: true }).click();
  assert.equal(await privacy.getByRole('heading').innerText(), 'Privacy policy');
  assert.equal(await privacy.locator('[data-ui-text="privacy.hosting"]').innerText(), 'Hosted by <Example Hosting>.');
  const preferences = privacy.locator('[data-ui-text="privacy.preferences"]');
  assert.equal(await preferences.textContent(), '');
  assert(await preferences.locator('..').isHidden(), 'The missing English notice leaves no paragraph');
  assert.equal(await privacy.locator('[data-ui-text="privacy.comments"]').innerText(), 'Comments are public on GitHub Discussions.');
  await privacy.getByRole('button', { name: 'Close' }).click();
  const feed = await (await context.request.get(base + '/rss.xml')).text();
  assert.match(feed, /\/notes\/example\//);
  assert.match(feed, /\/memos\/随记\//);

  await page.setViewportSize({ width: 390, height: 844 });
  failNext = true;
  await like.click();
  await page.waitForFunction(() => document.querySelector('[data-like-feedback="error"]'));
  await ready(like, true, 1);
  assert.equal(await like.locator('.material-symbol').evaluate(icon => getComputedStyle(icon).animationName), 'none');
  assert.equal(await page.locator('.like-status').count(), 0);
  await page.locator('.article-stagger-meta [data-rss-open]').click();
  assert(await dialog.evaluate(dialog => { const r = dialog.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }));
  await page.keyboard.press('Escape');
  await page.locator('#mobile-menu-toggle').click();
  await page.locator('#mobile-drawer [data-rss-open]').click();
  assert.equal(await dialog.evaluate(dialog => dialog.open), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('body').evaluate(body => body.classList.contains('is-mobile-drawer-open')), true, 'RSS Escape does not close the underlying drawer');
  console.log('Checking note/memo flips and archive count-up animation...');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(base + '/notes/example/');
  await ready(like, true, 1);
  const assertFlipping = async selector => {
    const counter = page.locator(selector).first();
    assert.equal(await counter.locator('.number-flip-current').evaluate(el => getComputedStyle(el).animationName), 'number-flip-in');
    assert.equal(await counter.evaluate(el => getComputedStyle(el, '::before').animationName), 'number-flip-out');
    return counter;
  };
  presenceSocket.send(JSON.stringify({ type: 'presence', path: '/notes/example/', pageViewers: 9, siteViewers: 99 }));
  await page.waitForFunction(() => document.querySelector('[data-page-viewers]')?.textContent === '9');
  await assertFlipping('[data-page-viewers]');
  presenceSocket.send(JSON.stringify({ type: 'presence', path: '/notes/example/', pageViewers: 10, siteViewers: 100 }));
  await page.waitForFunction(() => document.querySelector('[data-page-viewers]')?.textContent === '10');
  assert.equal(await page.locator('[data-page-viewers]').getAttribute('data-number-previous'), '9', 'Rapid updates flip from the latest confirmed value');
  await page.waitForTimeout(500);
  presenceSocket.send(JSON.stringify({ type: 'presence', path: '/notes/example/', pageViewers: 10, siteViewers: 100 }));
  await page.waitForTimeout(50);
  assert.equal(await page.locator('[data-page-viewers].is-number-flipping').count(), 0, 'An unchanged count does not animate');
  await like.click(); await ready(like, false, 0);
  await assertFlipping('[data-like-count]');
  await page.goto(base + '/memos/');
  const memoLike = page.locator('[data-like-path]');
  await ready(memoLike, false, 0);
  await memoLike.click(); await ready(memoLike, true, 1);
  await assertFlipping('[data-like-count]');
  await page.goto(base + '/archive/');
  await page.waitForFunction(() => document.querySelector('[data-site-views-anim]')?.textContent === '0.0');
  assert.equal(await page.locator('.archive-stats-secondary .archive-stat-num').count(), 2);
  await page.evaluate(() => {
    const views = document.querySelector('[data-site-views-anim]');
    views.classList.remove('anim-done');
    views.dataset.target = '42000';
    document.dispatchEvent(new Event('daybook:stats-loaded'));
  });
  await page.waitForFunction(() => {
    const value = Number(document.querySelector('[data-site-views-anim]').textContent);
    return value > 0 && value < 42;
  });
  assert.equal(await page.locator('.archive-stat-num.number-flip').count(), 0, 'Archive uses the original count-up, not a flip');
  await page.waitForFunction(() => document.querySelector('[data-site-views-anim]').textContent === '42.0');
  presenceSocket.send(JSON.stringify({ type: 'presence', path: '/archive/', pageViewers: 1, siteViewers: 17 }));
  await page.waitForFunction(() => document.querySelector('[data-site-viewers]')?.textContent === '17');
  assert.equal(await page.locator('[data-site-viewers].number-flip').count(), 0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => {
    const views = document.querySelector('[data-site-views-anim]');
    views.classList.remove('anim-done');
    views.dataset.target = '2000';
    document.dispatchEvent(new Event('daybook:stats-loaded'));
  });
  assert.equal(await page.locator('[data-site-views-anim]').textContent(), '2.0', 'System reduced motion updates archive counters immediately');
  await page.goto(base + '/notes/bilingual/');
  await ready(like, false, 0);
  assert.equal(await page.locator('.article-meta-rows > div').count(), 3);
  assert.equal(await page.locator('.article-meta-rows > div:nth-child(2) [data-page-views]').count(), 1);
  assert.equal(await page.locator('.article-meta-rows > div:nth-child(2) [data-page-viewers]').count(), 1);
  assert(await page.locator('.article-stagger-meta > *').evaluateAll(items => items.every((item, index) => item.style.getPropertyValue('--stagger-index') === String(index))), 'Metadata entrance order continues across both rows');
  const actions = page.locator('.article-actions-meta');
  assert.equal(await actions.locator('[data-tooltip]').count(), 6, 'All article actions have tooltips');
  assert.equal(await actions.locator('[data-ui-text]').count(), 0, 'Article actions use icons without text labels');
  const expectedHoverColor = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--color-hover-text)';
    document.body.appendChild(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  const translation = actions.locator('.bilingual-toggle-btn');
  await translation.hover();
  await translation.page().waitForFunction(
    ({ expected }) => getComputedStyle(document.querySelector('.bilingual-toggle-btn')).color === expected,
    { expected: expectedHoverColor }
  );
  assert.equal(await translation.evaluate(el => getComputedStyle(el).color), expectedHoverColor);
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForFunction(() => {
      const el = document.querySelector('.article-actions-meta');
      return !!el && el.scrollWidth <= el.clientWidth + 1;
    });
    assert(await actions.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Article actions fit without horizontal overflow');
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('.site-nav a[href="/about/"]').click();
  await settled(page, 'about');
  const aboutMeta = page.locator('.about-content .article-page-meta');
  const aboutLike = aboutMeta.locator('[data-like-path]');
  await ready(aboutLike, false, 0);
  assert.equal(await aboutLike.getAttribute('data-like-path'), '/about/');
  assert.deepEqual(await aboutMeta.locator('time').allTextContents(), ['2026-10-01', '2026-10-03']);
  presenceSocket.send(JSON.stringify({ type: 'presence', path: '/about/', pageViewers: 3, siteViewers: 10 }));
  await page.waitForFunction(() => document.querySelector('.about-content [data-page-viewers]')?.textContent === '3');
  await aboutLike.click();
  await ready(aboutLike, true, 1);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await checkPageComments(page, '/about/', 'smooth');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await ready(aboutLike, true, 1);
  await page.locator('#comments iframe').waitFor();
  assert.equal(await page.evaluate(() => location.hash), '#comments', 'Reloading a comment link keeps the thread open');
  assert.equal(await page.locator('.about-content .bilingual-toggle-btn').count(), 0,
    'The About title has no translation button');

  const homeMeta = page.locator('.home-page .article-page-meta');
  const homeLike = homeMeta.locator('[data-like-path]');
  await page.locator('.persistent-logo').click();
  await settled(page, 'home');
  for (const [path, date, updated] of [
    ['/', '2026-11-24', '2026-11-26'],
    ['/en_US/', '2026-11-25', '2026-11-27'],
  ]) {
    if (path !== '/') await page.goto(base + path);
    assert.deepEqual(await homeMeta.locator('time').allTextContents(), [date, updated]);
    assert.equal(await homeLike.getAttribute('data-like-path'), path);
    assert.equal(await homeMeta.locator('[data-page-views]').getAttribute('data-path'), path);
    await page.waitForFunction(() => document.querySelector('.home-page [data-page-views]')?.textContent === '1');
    presenceSocket.send(JSON.stringify({ type: 'presence', path, pageViewers: 4, siteViewers: 10 }));
    await page.waitForFunction(() => document.querySelector('.home-page [data-page-viewers]')?.textContent === '4');
    await ready(homeLike, false, 0);
    await homeLike.click();
    await ready(homeLike, true, 1);
    await page.setViewportSize({ width: 320, height: 800 });
    assert(await homeMeta.evaluate(el => getComputedStyle(el).alignItems === 'flex-end' && el.scrollWidth <= el.clientWidth + 1));
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await checkPageComments(page, path, 'smooth');
    await page.emulateMedia({ reducedMotion: 'reduce' });
  }
  await page.evaluate(() => window.daybookNavigateTo('/en_US/about/#giscus'));
  await settled(page, 'about');
  await page.locator('#comments iframe').waitFor();
  assert.equal(await page.evaluate(() => location.hash), '#giscus', 'Giscus anchors open the thread after SPA navigation');
  assert.deepEqual(errors, []);
  await context.close();

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', colorScheme: 'dark' });
  await mockComments(mobile);
  await mobile.routeWebSocket(/\/api\/presence\?/, () => {});
  const phone = await mobile.newPage();
  await phone.goto(base + '/en_US/about/');
  await checkPageComments(phone, '/en_US/about/', 'instant');
  await phone.goto(base + '/en_US/notes/example/');
  const mobilePrivacy = phone.locator('#privacy-overlay');
  const mobileLink = phone.locator('footer').getByRole('link', { name: 'Privacy', exact: true });
  await phone.setViewportSize({ width: 320, height: 568 });
  assert(await mobilePrivacy.isHidden());
  await mobileLink.click();
  assert.equal(await mobilePrivacy.getByRole('heading').innerText(), 'Privacy policy');
  assert.equal(await mobilePrivacy.locator('[data-ui-text="privacy.comments"]').innerText(), 'Comments are public on GitHub Discussions.');
  const paper = await mobilePrivacy.locator('.paper-panel').boundingBox();
  assert(paper.x >= 0 && paper.y >= 0 && paper.x + paper.width <= 320 && paper.y + paper.height <= 568, 'Privacy paper fits a short mobile viewport');
  await mobilePrivacy.getByRole('button', { name: 'Close' }).click();
  await phone.waitForFunction(() => document.activeElement.matches('footer [data-privacy-open]'));
  assert.equal((await mobile.cookies()).length, 0);
  await phone.locator('#mobile-menu-toggle').click();
  const mobileAccount = phone.locator('#mobile-drawer [data-github-account]');
  await mobileAccount.waitFor({ state: 'visible' });
  const accountBox = await mobileAccount.boundingBox();
  const searchBox = await phone.locator('#drawer-search-btn').boundingBox();
  assert(accountBox.y + accountBox.height <= searchBox.y + 1, 'Login sits above drawer search');
  assert(await phone.locator('.site-tools [data-github-account]').isHidden());
  await mobile.close();

  const noStorage = await browser.newContext();
  await mockComments(noStorage);
  await noStorage.addInitScript(() => {
    Storage.prototype.getItem = () => { throw new Error('Storage disabled'); };
    Storage.prototype.setItem = () => { throw new Error('Storage disabled'); };
  });
  await noStorage.routeWebSocket(/\/api\/presence\?/, () => {});
  const temporary = await noStorage.newPage();
  await temporary.goto(base + '/notes/example/');
  await temporary.waitForFunction(() => document.querySelector('[data-page-views]').textContent === '1');
  await temporary.locator('.site-nav a[href="/memos/"]').click();
  await settled(temporary, 'memos');
  const temporaryPrivacy = temporary.locator('#privacy-overlay');
  assert(await temporaryPrivacy.isHidden());
  await temporary.locator('footer [data-privacy-open]').click();
  assert(await temporaryPrivacy.isVisible(), 'Privacy link works after SPA navigation with browser storage blocked');
  assert.equal(await temporaryPrivacy.locator('[data-ui-text="privacy.hosting"]').innerText(), '本站由 <Example Hosting> 托管。');
  await noStorage.close();
  console.log('Article actions and privacy passed: page views, live presence, likes, comments, RSS and the footer policy on desktop and mobile.');
} finally {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
  await rm(fixture, { recursive: true, force: true });
}
