#!/usr/bin/env bash
set -euo pipefail

echo "==> Phase A: Dependency and Frontend Validation"
if [ -z "${CI:-}" ]; then npm ci; fi
# The binary is exercised from an external vault, so resolve the repository's
# Playwright installation before changing the working directory.
export DAYBOOK_OG_PLAYWRIGHT_MODULE="${DAYBOOK_OG_PLAYWRIGHT_MODULE:-$(pwd)/node_modules/playwright/index.mjs}"
npm run typecheck
node scripts/graph-query-test.mjs
node --test test/graph-controls.test.mjs
npm run build:js
npm run build:vendor
npm run test:giscus
node scripts/graph-browser-test.mjs
node scripts/gallery-browser-test.mjs

echo "==> Phase B: Go Validation"
go test ./...

TEMP_DIR=$(mktemp -d)

cleanup() {
  if [[ -n "${SERVER_PID:-}" ]] && kill -0 "$SERVER_PID" 2>/dev/null; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  rm -rf "${TEMP_DIR:-}"
}
trap cleanup EXIT INT TERM

DAYBOOK_BIN="$TEMP_DIR/daybook-bin"
echo "==> Building Daybook binary to $DAYBOOK_BIN"
go build -o "$DAYBOOK_BIN" ./cmd/daybook
# Reuse this exact binary in the isolated browser fixtures below.
export DAYBOOK_TEST_BINARY="$DAYBOOK_BIN"

echo "==> Phase C: Standalone Smoke Test"
VAULT_DIR="$TEMP_DIR/vault"
mkdir -p "$VAULT_DIR/vault/notes"
mkdir -p "$VAULT_DIR/vault/memos"
mkdir -p "$VAULT_DIR/vault/pages"

cat << 'YAML' > "$VAULT_DIR/daybook.yaml"
site:
  url: https://example.com
profile:
  author:
    logoText: Smoke Test Vault
seo:
  pages:
    notes:
      description:
        zh_CN: "测试笔记栏目。"
        en_US: "Notes from the smoke test."
    archive:
      description:
        zh_CN: "测试文章归档。"
        en_US: " "
    graph:
      description:
        zh_CN: "测试知识图谱。"
    memos:
      description:
        zh_CN: "测试随记栏目。"
    calendar:
      description:
        zh_CN: "测试发布日期。"
    tag:
      description:
        en_US: "Related to {Tag} on {SiteName}."
privacy:
  sections:
    preferences:
      zh_CN: "浏览器偏好文案测试。"
    hosting:
      zh_CN: "托管文案测试。"
    stats:
      zh_CN: "统计文案测试。"
    account:
      zh_CN: "登录文案测试。"
    likes:
      zh_CN: "点赞文案测试。"
    comments:
      zh_CN: "评论文案测试。"
YAML

cat << 'ABOUT' > "$VAULT_DIR/vault/pages/about.md"
---
title: "About"
---
ABOUT

cat << 'HOME' > "$VAULT_DIR/vault/pages/home.md"
---
title: "Smoke Test Home"
summary: "A homepage written in Markdown."
date: "2026-11-24"
update: "2026-11-26"
---

Read the **smoke fixture** at [[notes/smoke-test]].
HOME

cat << 'HOME' > "$VAULT_DIR/vault/pages/home-en.md"
---
title: "English Smoke Test Home"
summary: "An English homepage summary."
---

An English homepage.
HOME

cat << 'MD' > "$VAULT_DIR/vault/notes/smoke-test.md"
---
date: "2026-08-24"
math: true
tags: [smoke]
---
Hello World from the smoke test!

Related short entry: [[memos/smoke-memo]].

## Heading 1
Line of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\nLine of text.\n\n

## Heading 2
This is a test of KaTeX inline $E=mc^2$ and display:
$$
\int_0^\infty e^{-x^2} dx = \frac{\sqrt{\pi}}{2}
$$

More text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\nMore text.\n\n

## Heading 3
More content here.

Even more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\nEven more text.\n\n

## Heading 4
End of document.
MD

cat << 'MD' > "$VAULT_DIR/vault/memos/smoke-memo.md"
---
date: "2026-10-02T18:30:00+08:00"
tags: [smoke, daily]
location: Riverside
---
A short memo from the smoke test, linked to [[notes/smoke-test]].

- [x] Publish a short entry without a title property.
- [ ] Keep writing.
MD

cat << 'MD' > "$VAULT_DIR/vault/memos/draft-memo.md"
---
date: "2026-10-02"
draft: true
---
Unpublished memo body must stay private.
MD

cat << 'MD' > "$VAULT_DIR/vault/memos/invalid-memo.md"
---
date: "not-a-date"
---
Invalid memo body must not be published.
MD

cd "$VAULT_DIR"
echo "==> Running daybook build in temporary vault"
"$DAYBOOK_BIN" build

echo "==> Asserting generated assets"
if [ ! -f "public/index.html" ]; then
    echo "ERROR: public/index.html is missing"
    exit 1
fi
node --input-type=module <<'JS'
import { readFileSync, existsSync } from 'node:fs';
const manifest = JSON.parse(readFileSync('public/assets-manifest.json', 'utf8'));
const home = readFileSync('public/index.html', 'utf8');
const homeEnglish = readFileSync('public/en_US/index.html', 'utf8');
const homeArticle = home.match(/<article class="home-page">([\s\S]*?)<\/article>/)?.[1] || '';
for (const [html, title, summary] of [
  [home, '首页 | Smoke Test Vault', 'A homepage written in Markdown.'],
  [homeEnglish, 'Home | Smoke Test Vault', 'An English homepage summary.'],
]) {
  if (!html.includes(`<title>${title}</title>`) ||
      !html.includes(`name="description" content="${summary}"`) ||
      !html.includes(`property="og:description" content="${summary}"`) ||
      !html.includes(`name="twitter:description" content="${summary}"`)) {
    throw new Error(`Homepage metadata does not match the language and article summary: ${title}`);
  }
}
if (!homeArticle.includes('<h1>Smoke Test Home</h1>') ||
    !homeArticle.includes('<p class="home-summary">A homepage written in Markdown.</p>') ||
    !homeArticle.includes('<strong>smoke fixture</strong>') || !homeArticle.includes('href="/notes/smoke-test/"') ||
    !homeArticle.includes('<time datetime="2026-11-24">2026-11-24</time>') ||
    !homeArticle.includes('<time datetime="2026-11-26">2026-11-26</time>') ||
    /bilingual-toggle|data-page-views|data-like-path/.test(homeArticle) ||
    !homeEnglish.includes('<h1>English Smoke Test Home</h1>') ||
    !homeEnglish.includes('An English homepage.') || homeEnglish.includes('article-page-meta') ||
    existsSync('public/github-profile.json')) {
  throw new Error('The generated homepages must come from the vault Markdown files');
}
for (const [route, description] of [
  ['notes', '测试笔记栏目。'],
  ['en_US/notes', 'Notes from the smoke test.'],
  ['archive', '测试文章归档。'],
  ['en_US/archive', ''],
  ['graph', '测试知识图谱。'],
  ['memos', '测试随记栏目。'],
  ['calendar', '测试发布日期。'],
  ['en_US/calendar', ''],
  ['tags/smoke', ''],
  ['en_US/tags/smoke', 'Related to smoke on Smoke Test Vault.'],
]) {
  const html = readFileSync(`public/${route}/index.html`, 'utf8');
  const structuredData = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const descriptionFields = ['name="description"', 'property="og:description"', 'name="twitter:description"'];
  if (!description) {
    if (descriptionFields.some(field => html.includes(field + ' content=')) ||
        structuredData['@graph'].some(node => Object.hasOwn(node, 'description'))) {
      throw new Error('Unconfigured collection description was emitted: ' + route);
    }
  } else if (descriptionFields.some(field => !html.includes(field + ' content="' + description + '"')) ||
      !structuredData['@graph'].some(node => node.description === description)) {
    throw new Error('Collection metadata does not match its configured description: ' + route);
  }
}
if (!home.includes('<p data-ui-text="privacy.text" data-ui-optional>浏览器偏好文案测试。托管文案测试。</p>') ||
    !homeEnglish.includes('<p data-ui-text="privacy.text" data-ui-optional hidden></p>')) {
  throw new Error('Legacy privacy copy must become one paragraph without text for disabled features or missing languages');
}
for (const asset of [
  '/js/giscus-loader.js',
  ...['default', 'warm'].flatMap(palette => ['light', 'dark'].map(theme => `/css/components/giscus-${palette}-${theme}.css`)),
]) {
  if (!manifest[asset] || !existsSync(`public${manifest[asset]}`)) throw new Error(`Missing giscus asset: ${asset}`);
}
if (JSON.stringify(manifest).toLowerCase().includes('waline') || existsSync('public/vendor/waline')) {
  throw new Error('Obsolete Waline assets were emitted');
}
for (const route of ['memos', 'en_US/memos', 'memos/smoke-memo']) {
  if (!existsSync(`public/${route}/index.html`)) throw new Error(`Missing memos page: ${route}`);
}
for (const route of ['notes/smoke-test', 'memos/smoke-memo']) {
  const html = readFileSync(`public/${route}/index.html`, 'utf8');
  const og = html.match(/property="og:image" content="([^"]+)"/)?.[1];
  const twitter = html.match(/name="twitter:image" content="([^"]+)"/)?.[1];
  if (!og || og !== twitter || !og.startsWith(`https://example.com/generated/og/${route.split('/')[0]}/`)) {
    throw new Error(`Missing absolute social image metadata: ${route}`);
  }
  const png = readFileSync(`public${new URL(og).pathname}`);
  if (png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || png.readUInt32BE(16) !== 1200 || png.readUInt32BE(20) !== 630) {
    throw new Error(`Invalid social PNG: ${route}`);
  }
}
const timeline = readFileSync('public/memos/index.html', 'utf8');
if (!timeline.includes('A short memo from the smoke test') || !timeline.includes('Riverside')) {
  throw new Error('Memos timeline is missing body or location');
}
const search = JSON.parse(readFileSync('public/search.json', 'utf8'));
const versions = search.flatMap(item => Object.values(item.versions));
for (const url of ['/notes/smoke-test/', '/memos/smoke-memo/']) {
  if (!versions.some(item => item.url === url)) throw new Error(`Search index is missing ${url}`);
}
if (versions.find(item => item.url === '/notes/smoke-test/').title !== 'smoke-test') {
  throw new Error('Note title was not derived from its filename');
}
const graph = JSON.parse(readFileSync('public/graph.json', 'utf8'));
const graphSearch = JSON.parse(readFileSync('public/graph-search.json', 'utf8'));
if (graph.version !== 1 || graphSearch.version !== 1 || !graphSearch.documents.some(doc => doc.id === '/notes/smoke-test/' && doc.text.includes('Hello World'))) {
  throw new Error('Graph search data is missing published note text or its version');
}
const note = graph.nodes.find(node => node.url === '/notes/smoke-test/');
const memo = graph.nodes.find(node => node.url === '/memos/smoke-memo/');
if (!note || !memo || !graph.links.some(link =>
  (link.source === note.id && link.target === memo.id) ||
  (link.source === memo.id && link.target === note.id))) {
  throw new Error('Notes and memos are not connected in the shared graph');
}
for (const slug of ['draft-memo', 'invalid-memo']) {
  if (existsSync(`public/memos/${slug}/index.html`) ||
      JSON.stringify(search).includes(slug) || JSON.stringify(graph).includes(slug) || JSON.stringify(graphSearch).includes(slug) || timeline.includes(slug)) {
    throw new Error(`Excluded memo leaked into published output: ${slug}`);
  }
}
JS
if [ ! -f "public/vendor/katex/katex.js" ] || [ ! -f "public/vendor/katex/katex.min.css" ]; then
    echo "ERROR: KaTeX assets are missing"
    exit 1
fi
if [ ! -d "public/vendor/fonts" ]; then
    echo "ERROR: Vendor fonts are missing"
    exit 1
fi

echo "==> Checking for source leaks in generated assets"
# Release scripts are minified; external source maps must not be shipped.
if find public -name "*.js.map" | grep -q .; then
    echo "ERROR: Found external .js.map in generated JS"
    exit 1
fi

echo "==> Starting Daybook dev server"
DAYBOOK_TEST_PORT="${DAYBOOK_TEST_PORT:-$(node --input-type=module -e 'import { createServer } from "node:net"; const server = createServer(); server.listen(0, "127.0.0.1", () => { process.stdout.write(String(server.address().port)); server.close(); });')}"
export DAYBOOK_TEST_URL="http://127.0.0.1:$DAYBOOK_TEST_PORT"
"$DAYBOOK_BIN" serve --addr "127.0.0.1:$DAYBOOK_TEST_PORT" &
SERVER_PID=$!

max_attempts=20
attempt=1
ready=0
while [ $attempt -le $max_attempts ]; do
  sleep 0.2
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "ERROR: Daybook test server failed to start on port $DAYBOOK_TEST_PORT."
    echo "Choose an available DAYBOOK_TEST_PORT before running ./scripts/check.sh."
    exit 1
  fi
  
  if curl -s -f "$DAYBOOK_TEST_URL/" > /dev/null; then
    ready=1
    break
  fi
  attempt=$((attempt + 1))
done

sleep 0.2
if ! kill -0 "$SERVER_PID" 2>/dev/null; then
  echo "ERROR: Daybook test server exited unexpectedly."
  exit 1
fi

if [ $ready -eq 0 ]; then
  echo "ERROR: Daybook test server did not become ready in time."
  exit 1
fi

echo "==> Phase D: Browser Runtime Regression Test"
cd - > /dev/null
node scripts/browser-test.mjs
node scripts/loading-feedback-timing-test.mjs
node scripts/navigation-loading-browser-test.mjs
node scripts/memos-browser-test.mjs
node scripts/article-actions-browser-test.mjs
node scripts/graph-static-test.mjs
node scripts/mobile-page-drawer-browser-test.mjs

echo "==> Calendar Browser Regression Test"
cat << 'MD' > "$VAULT_DIR/vault/notes/calendar-reading.md"
---
date: "2026-12-02T00:30:00+08:00"
updated: "2026-12-03"
tags: [Books/Reading, books-reading]
---
Read three chapters in the morning.
MD

cat << 'MD' > "$VAULT_DIR/vault/notes/calendar-walk.md"
---
date: "2026-12-02"
lang: en_US
tags: [Walking]
summary: "A walk along the river."
---
The walk began at the old bridge.
MD
(cd "$VAULT_DIR" && "$DAYBOOK_BIN" build)
node scripts/calendar-browser-test.mjs

echo "==> All checks passed successfully!"
