# Daybook

Daybook is a minimalist static blog generator for Go and HTML beginners, featuring native Obsidian Markdown compatibility, zero-framework TypeScript interactions, and a clean, reading-focused design.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/StatIndet/daybook-vault)

To publish a blog, start with the [vault template](https://github.com/StatIndet/daybook-vault). Open its `vault/` folder in Obsidian, edit `pages/home.md` for the homepage, and write articles in `notes/`. Run the build from the template repository root.

[![Ko-fi](https://img.shields.io/badge/Ko--fi-Support%20Daybook-FF6433?style=for-the-badge&logo=kofi&logoColor=white)](https://ko-fi.com/shizhi)
[![爱发电](https://img.shields.io/badge/爱发电-Support%20Daybook-946CE6?style=for-the-badge&logo=afdian&logoColor=white)](https://afdian.com/a/shi-zhi)

## Desktop

|                        Homepage                            |                            Notes                             |                         Reading Mode                         |                          Footnotes                           |
| :----------------------------------------------------------: | :----------------------------------------------------------: | :----------------------------------------------------------: | :----------------------------------------------------------: |
| [Markdown homepage](#markdown-homepage) | ![Daybook notes page](https://raw.githubusercontent.com/StatIndet/picture/main/daybook/%E7%AC%94%E8%AE%B0.png) | ![Daybook reading mode](https://raw.githubusercontent.com/StatIndet/picture/main/daybook/%E9%98%85%E8%AF%BB%E6%A8%A1%E5%BC%8F.png) | ![Daybook footnotes](https://raw.githubusercontent.com/StatIndet/picture/main/daybook/%E6%B3%A8%E9%87%8A.png) |
|                         Attachments                          |                       Knowledge Graph                        |                     Archive & Statistics                     |                            About                             |
| ![Daybook attachments](https://raw.githubusercontent.com/StatIndet/picture/main/daybook/%E9%99%84%E4%BB%B6.png) | ![Daybook knowledge graph](https://raw.githubusercontent.com/StatIndet/picture/main/daybook/%E5%85%B3%E7%B3%BB%E5%9B%BE%E8%B0%B1.png) | ![Daybook archive and statistics](https://raw.githubusercontent.com/StatIndet/picture/main/daybook/%E5%BD%92%E6%A1%A3%E7%95%8C%E9%9D%A2%E4%B8%8E%E7%BB%9F%E8%AE%A1.png) | ![Daybook about page](https://raw.githubusercontent.com/StatIndet/picture/main/daybook/about%E7%95%8C%E9%9D%A2.png) |

## Mobile

|                        Mobile Layout                         |                        Mobile Drawer                         |                       Reading Progress                       |
| :----------------------------------------------------------: | :----------------------------------------------------------: | :----------------------------------------------------------: |
| ![Daybook mobile layout](https://raw.githubusercontent.com/StatIndet/picture/main/daybook/%E7%A7%BB%E5%8A%A8%E7%AB%AF%E5%B8%83%E5%B1%80.png) | ![Daybook mobile drawer](https://raw.githubusercontent.com/StatIndet/picture/main/daybook/%E7%A7%BB%E5%8A%A8%E7%AB%AF%E6%8A%BD%E5%B1%89.png) | ![Daybook reading progress bar](https://raw.githubusercontent.com/StatIndet/picture/main/daybook/%E9%A1%B6%E9%83%A8%E8%BF%9B%E5%BA%A6%E6%9D%A1.png) |



## Architecture

This repository (`StatIndet/daybook`) contains the Daybook CLI source code. It includes:
* **Go runtime**: Core CLI application and build engine.
* **Embedded assets**: Templates, CSS, and generated static files (`internal/embedded/`).
* **Frontend source**: TypeScript source files (`assets/ts/`).
* **Vendor pipeline**: npm-based asset generation for fonts and KaTeX.
* **Release workflow**: GitHub Actions for building cross-platform standalone binaries.

### The Vault
Your blog content lives in an independent directory called a **Vault**, which is completely separated from this source repository.

The CLI runs inside your Vault and expects the following structure:
```
my-vault/
├── daybook.yaml
└── vault/                  # Open this directory in Obsidian
    ├── notes/              # Long-form articles
    ├── memos/              # Short, title-free entries (optional)
    ├── pages/              # About pages
    └── attachments/
```

## Installation

### Prebuilt Binaries (Recommended)

The easiest way to install Daybook is using our release installer. This script will automatically detect your OS and architecture, download the latest prebuilt CLI, verify its checksum, and install it without requiring Go. Building social preview images also requires Node.js (>=24) and the local browser setup described below.

#### Linux / macOS / BSD

```sh
curl -fsSL https://install.daybook.page | sh
```

By default, the executable is installed to `~/.local/bin/daybook`. You do not need root/sudo privileges. Ensure `~/.local/bin` is in your `$PATH`.

#### Windows

Open PowerShell and run:

```powershell
irm https://install.daybook.page/windows | iex
```

By default, the executable is installed to `%LOCALAPPDATA%\Programs\Daybook\bin\daybook.exe`. The installer will automatically add this directory to your User PATH. No administrator privileges or WSL are required.

### Platform Support

| Operating System | Architectures | Status |
|---|---|---|
| Linux | amd64, arm64 | Native tested |
| macOS | amd64, arm64 | Build-supported / experimental |
| Windows | amd64, arm64 | Native tested |
| FreeBSD | amd64 | Build-supported / experimental |
| OpenBSD | amd64, arm64 | Build-supported / experimental |
| NetBSD | amd64 | Build-supported / experimental |
| DragonFly BSD | amd64 | Build-supported / experimental |

Alternatively, you can manually download the binaries from [GitHub Releases](https://github.com/StatIndet/daybook/releases).

Static social-card generation requires a platform supported by [Playwright Chromium](https://playwright.dev/docs/intro#system-requirements). The Go CLI can still be compiled on the other platforms listed above, but full site builds need the browser runtime; use a supported build machine to generate the static site.

### Build from Source
Building from source is recommended for development. Ensure you have **Go**, **Node.js** (>=24), and **npm** installed.

```bash
git clone https://github.com/StatIndet/daybook.git
cd daybook
./scripts/install-cli.sh
```
This script installs npm dependencies, builds frontend assets, and installs the `daybook` executable to your Go bin path (`$GOBIN` or `$(go env GOPATH)/bin`).

## CLI Commands

Run these commands inside your Vault directory:

* `daybook build`: Reads `daybook.yaml`, `vault/notes/` and `vault/memos/`, compiles your site, and outputs static HTML to `public/`. At least one of the two content directories must exist.
* `daybook build --verbose`: Prints timestamped stages, completed files and stage durations without animation.
* `daybook setup-og [--with-deps | --user-deps]`: Installs the pinned Playwright package and Chromium in the current user's caches. Requires Node.js (>=24), npm and network access. Run once before the first build, and again when a CLI update changes the bundled Playwright version. This command can run outside a vault. Add `--with-deps` on a fresh Linux build machine to install Chromium system libraries as well; this uses Playwright's OS dependency installer and requires root or sudo. On Debian/Ubuntu hosts without those privileges, use `--user-deps` to download authenticated APT packages and extract the needed libraries into the user cache; only Chromium loads those libraries, and system packages remain unchanged.
* `daybook serve`: Starts a local web server at `http://localhost:1313` to preview your site. Use `daybook serve --addr 127.0.0.1:1415` to select another address or port.
* `daybook version`: Prints the current CLI version.

Interactive builds keep two live lines: the current task, completed count and elapsed time above a terminal-width Pac-Man bar. Its mouth animates while waiting; its position moves only when work completes. The percentage is weighted overall work, not an estimate of remaining time. Social cards report each completed image and then validate the generated PNGs. Warnings remain in terminal history; the final summary includes content, social-card and warning counts.

Redirected output, CI (`CI=true`) and unsupported terminals (`TERM=dumb` or unset) use plain stage start/end logs with no cursor controls. `NO_COLOR=1` disables color while keeping interactive progress. Use `--verbose` to diagnose an individual file or compare stage timings.

## Development

If you are modifying the Daybook CLI itself, follow this workflow:

```bash
# Install npm dependencies
npm ci

# Build first-party TypeScript files
npm run build:js

# Build third-party vendor assets (KaTeX, Fonts)
npm run build:vendor

# Install the local browser and select this checkout's Playwright package
npx playwright install chromium
export DAYBOOK_OG_PLAYWRIGHT_MODULE="$PWD/node_modules/playwright/index.mjs"

# Run Go tests (including real PNG generation in temporary vaults)
go test ./...

# Build the temporary binary for local testing
go build -o daybook-cli ./cmd/daybook

# Run required integrity and functional browser checks (excludes optional TOC diagnostics)
./scripts/check.sh
```

TOC geometry, screenshots and desktop/mobile outline checks are opt-in:
`npm run test:toc`. They are not run by `check.sh`, CI or Release. See
[the TOC diagnostics guide](scripts/manual/toc/GUIDE.md) for prerequisites and
checks against a served article or external vault.

The required checks retain generated-output, privacy, navigation, search and OG
rendering coverage. `check.sh` builds the CLI once and shares that binary with
the isolated memo and article-action fixtures through `DAYBOOK_TEST_BINARY`;
those scripts still compile their own binary when run separately. Browser smoke
tests do not save unasserted screenshots or scan the RSS animation frame by frame.
Release requires a successful main-branch CI run for the exact tagged commit, then
rebuilds and packages the assets and binaries without rerunning browser tests. If
CI is still running when the tag is pushed, rerun Release after CI succeeds.

> **Note**: Do not modify generated files in `internal/embedded/static/js/` or `internal/embedded/static/vendor/` directly. Always modify the source TypeScript or update the npm package and run the corresponding build scripts.

### Static social preview images

Install Node.js (>=24) and npm on the **build machine**, then run:

```sh
daybook setup-og
cd /path/to/my-vault
daybook build
```

Set `site.url` in `daybook.yaml` to your public origin (for example `https://blog.example`) so image metadata contains absolute URLs. Each published note and memo gets a **1200 × 630 PNG** at `public/generated/og/notes/<hash>.png` or `public/generated/og/memos/<hash>.png`. The hash comes from the canonical page URL, so filenames remain safe and stable for Chinese titles, nested paths and language variants. Builds regenerate the files; social platforms may retain an older preview until their cache refreshes.

Notes use the filename title, a cleaned `summary` (or a body excerpt), publication date, reading time, optional update date and up to three tags. Memos use the author, date, body text and up to four images. Additional images appear as a `+N` overlay. Memo social titles use the author and date instead of the filename. Long text is truncated to fit. Drafts and invalid entries produce no images. Both `og:image` and `twitter:image`, plus structured data, reference the generated PNG.

Set `github.username` in `daybook.yaml` to use that account's avatar in the memo timeline, memo details and social preview images. Leave `username: ""` for a blank memo avatar. Older `profile.author.avatar` entries can be removed.

Dedicated embedded HTML/CSS templates are rendered in one local Playwright Chromium session per build. The renderer waits for fonts and images, uses a fixed light canvas and disables page JavaScript. It reads bundled fonts and local attachments from the generated site. Remote memo images and configured GitHub avatars are fetched **during the build** and must be reachable. Missing resources, browser setup problems and screenshot failures stop the build with the affected page/resource in the error. No remote browser or image-generation service is used, and hosting the resulting site needs only static files.

`setup-og` stores the pinned npm runtime under the OS user cache directory in `daybook/og/`; Chromium uses Playwright's browser cache (including `PLAYWRIGHT_BROWSERS_PATH` when set). Linux machines missing browser system libraries can run `daybook setup-og --with-deps` or follow [Playwright's system-dependency instructions](https://playwright.dev/docs/browsers#install-system-dependencies). For CI or source development, `DAYBOOK_OG_PLAYWRIGHT_MODULE` can point to an absolute installed `playwright` package directory or its `index.mjs` file. `./scripts/check.sh` selects the checkout's package automatically; CI installs Chromium before running it. Keep the pinned runtime version in `internal/og/runtime.go` aligned with `package-lock.json` when updating Playwright.

For an external vault deployed through Cloudflare Workers Builds, install the renderer after downloading the CLI and before building. With a vault-local CLI installer, the npm build script should run:

```sh
npm run daybook:setup && ./.daybook/bin/daybook setup-og --user-deps && ./.daybook/bin/daybook build
```

Use Node.js 24 or newer. Run `setup-og --user-deps` on every fresh Cloudflare build environment (its build user cannot install system packages with root/sudo), even when the CLI binary is cached: the Playwright package and Chromium have separate caches, and cached downloads do not provide Linux system libraries such as `libatk-1.0.so.0`. Repeating setup is safe and also selects the runtime required by an updated CLI. The release archive contains the CLI and embedded site assets, not Playwright or Chromium.

## Acknowledge

[Retypeset](https://github.com/radishzzz/astro-theme-retypeset)

## License

This project is open-sourced under the [MIT License](LICENSE).

## Markdown homepage

Add `vault/pages/home.md` to your external vault. Its YAML frontmatter and body use the same format as `vault/pages/about.md`. The homepage displays the frontmatter title and optional summary above the Markdown body.

The article footer displays the optional `date` and `updated` properties. `update` is also accepted as an alias for `updated`. With `stats.enabled` and the site's statistics service, the footer also shows views, live readers and likes.

```markdown
---
title: My Daybook
summary: A place for notes and ideas.
date: 2026-11-24
updated: 2026-11-26
---

Welcome to my [notes](/notes/).

::github-contributions{user="StatIndet"}
```

Add `vault/pages/home-en.md` for an English homepage at `/en_US/`. Without it, the English route uses the primary Markdown file. Without a published home file, Daybook displays the configured homepage title and summary, with the site name as the default title.

### ASCII art

Use an `ascii` fenced block for character drawings. Daybook preserves spacing and line breaks, uses compact monospace styling, and lets readers scroll wide drawings horizontally.

````markdown
```ascii
 /\_/\
( o.o )
 > ^ <
```
````

### GitHub contribution calendar

Place `::github-contributions{user="YOUR_GITHUB_LOGIN"}` on its own line in a homepage, About page, note or memo. Daybook reads the account’s public contribution calendar once per build and writes the heatmap into the HTML. It displays a profile link if GitHub is unavailable. The calendar uses public data and requires no token. The `github` section from older vault configurations can be removed.

A deployment with a contribution service can opt into updates using `::github-contributions{user="YOUR_GITHUB_LOGIN" live="true"}`. The browser requests `GET /api/github-contributions?user=YOUR_GITHUB_LOGIN` on the blog origin. The endpoint returns `updatedAt` as an ISO timestamp and `days` as an array of objects with `date` (YYYY-MM-DD), `count` and `level` (0–4). The page uses its build snapshot until a newer response arrives.

### Articles and interface language

Every non-draft note is published in Notes, Archive, tags, search, RSS, the sitemap and the graph. Memos have their own timeline at `/memos/` and share RSS, links, search and the graph with notes, but do not appear in Archive. Set `draft: true` to keep unfinished content out of the build. There is no separate listing or discoverability setting.

Notes and memos use the Markdown filename (without `.md`) as their title. The `title` frontmatter property is no longer used. Keep existing filenames when migrating to preserve published URLs. A valid `date` is required: use `YYYY-MM-DD`, or RFC 3339 when the time matters, for example `2026-10-02T18:30:00+08:00`. Entries with missing or invalid dates are skipped and reported during the build.

Chinese and English article versions both appear in Notes, Archive, tags, search and the graph. Each article keeps its canonical URL and original text. The global language button changes the interface; on an article it uses `?ui=zh_CN` or `?ui=en_US`. The separate `translate` icon in article metadata opens the corresponding translation. Existing `/en_US/` URL paths remain unchanged; HTML language and `hreflang` values use BCP 47 (`zh-CN`, `en-US`).

Add a review label to a note's `tags` frontmatter to show its matching icon in the notes list, article header and search results. Each pair displays one icon even if the note includes both labels.

| Chinese tag | English tag | Material Symbol |
| --- | --- | --- |
| `乐评` | `music-review` | `music_note_2` |
| `书评` | `book-review` | `menu_book` |
| `游戏` | `game` | `sports_esports` |
| `影评` | `screen-review` | `movie` |

Music embeds render independently of the review icon.

### Interactive graph

The upper-left toolbar on `/graph/` provides search, orphans, tags, attachments, existing notes only, a timeline, recentering and graph settings. Search opens a compact query field below the toolbar. Graph settings opens the always-expanded Display and Forces sections. On narrow screens the toolbar uses two rows and settings open as a fullscreen layer. Settings stay in the current browser and are shared across interface languages. Recenter only moves the camera. Restore defaults clears queries and tuning while keeping a local graph’s scope. Use Full graph to leave that scope.

Use the search field for plain text or the query syntax below. Matching is case-insensitive; an empty query shows all nodes allowed by the toolbar filters.

| Query | Example | Matches |
| --- | --- | --- |
| Plain words | `项目 计划` | Filename/title or published body containing both words |
| Quoted phrase | `"Hello World"` | The complete phrase |
| Relative path | `path:"notes/My Project"` | Published Vault-relative paths, including spaces; never local absolute paths |
| Filename | `file:.md` | Filenames including the extension |
| Tag | `tag:work` | The tag itself and descendants such as `work/project` |
| Same line | `line:(甲 乙)` | Both terms within one published line |
| Same section | `section:(甲 乙)` | Both terms within one heading section; headings inside code blocks do not split sections |
| Property exists | `[status]` | A public property is present |
| Property value | `[status:done]` | A public scalar value or an item in its scalar list matches |

Combine conditions with spaces (AND), `OR`, `-` (exclude), and parentheses. Exclusion has the highest precedence, followed by AND, then OR. For example, `path:"notes/My Project" (tag:work OR tag:study) -file:archive` matches that path and either tag while excluding filenames containing `archive`. Custom properties must be included in `graph.searchProperties`; see **Graph search data** below.

Regular expressions, numeric comparisons, task and block operators are not supported. Invalid syntax shows an error below the field and keeps the previous valid result. If the content index cannot load, `path:`, `file:` and `tag:` remain available. Syntax help is documented here rather than displayed in the graph UI.

Tags and attachments are added for matching notes; attachments can also match filename/path queries directly. Orphans are determined after filtering, using the currently visible links. Missing-note placeholders can be displayed but cannot create files. Arrows preserve both citation directions while reciprocal citations contribute only one physical link.

Open Timeline to start at the most recent authored date. Drag the tick marks beneath the fixed pointer or scroll over the ruler with the mouse wheel to include articles published through the displayed date. Drag the unit slider or tap Year, Month or Day to change the tick interval while keeping that date. The arrow keys move one tick when the date has focus, and Home and End jump to the first and last dates. Year and month steps include articles through the end of the selected year or month. The cutoff combines with the search and toolbar filters, and tags, attachments and missing targets appear with their dated articles. Close the timeline to restore the complete filtered graph.

Force values are multipliers of Daybook’s defaults. Link distance is measured in graph coordinates. SVG is retained for this first version and is not intended as a guarantee of smooth graphs with tens of thousands of nodes.

### Graph search data

The static build publishes a versioned `graph.json` with vault-relative paths and directed citations, plus an independently loaded `graph-search.json` beside it in each interface language. Search text comes from the published article HTML: hidden comments, frontmatter, scripts and generated controls are excluded, while visible code remains searchable. Lines and heading sections are retained; a `#` inside a code fence does not start a section. Draft notes are excluded. Both language routes contain all published note and memo versions, matching the graph.

Public note metadata (`title`, `date`, `updated`, `tags`, `summary`, `lang`, `slug`, `pinned`, `section`, `location`, `url`, `i18n_key`) is searchable by default. To publish additional custom frontmatter values for property queries, opt in explicitly in the **external vault's** `daybook.yaml`:

```yaml
graph:
  searchProperties: [status, aliases] # Default: []
```

Only the named properties are added to the public JSON. Supported values are strings, numbers, booleans, null, timestamps and lists of these scalars; nested objects and nested lists are omitted. The canonical filename-derived title takes precedence over obsolete `title` frontmatter. File metadata exposes only vault-relative paths, never the build machine's absolute paths. Treat allowlisted values as published content; browser filtering does not make indexed data private.

### Reading and image viewing

Notes retain their outline in reader mode: a desktop sidebar or a compact-screen TOC drawer. The image viewer groups photos from the current article or memo, with previous/next buttons and a position counter. Use Left/Right or Home/End to navigate, the wheel or +/- to zoom, 0 to fit, and Escape to close. Double-click to toggle zoom, drag to pan an enlarged photo, or swipe horizontally on touch to change photos. Linked images and images marked `no-lightbox` keep their authored behavior.

### Memos

Create Markdown files in `vault/memos/`. The timeline displays each entry's body directly, with its date, optional tags and optional location. Search covers body text, filenames, dates, locations and tags, and combines with calendar and tag filters. Click to select one tag/date; Ctrl-click (or Command-click) or long-press on touch to add or remove selections. Selections within each category are combined with OR, while tags, dates and search are combined with AND. Repeated `tag` and `date` URL parameters preserve and share multiple selections. The timeline places consecutive photos and authored galleries in the same carousel used in articles. Scroll, drag or use the arrow keys to browse the photos. Standalone photos stay in place, and detail pages use normal Markdown image rendering. Memos use the same Markdown, Obsidian links and attachment syntax as notes.

For example, save `vault/memos/Evening walk.md`:

```markdown
---
date: 2026-10-02T18:30:00+08:00
tags: [daily, reading]
location: Riverside
pinned: false
draft: false
---
An idea from today's walk: leave some room for unfinished thoughts.

This connects to [[notes/My reading note|my reading note]].
```

Only `date` is required; a date without a time is also valid. `location` is a plain-text label. The filename provides the entry's search/link label and its stable detail URL (`/memos/Evening%20walk/` in this example), while the timeline does not add an article title. Prefix cross-collection Obsidian links with `notes/` or `memos/` when the filename is ambiguous.

Set `pinned: true` to place a memo at the top of the timeline with a pin marker. Pinned and unpinned entries each remain newest first. Set `pinned: false` or omit it to unpin; rebuild the site to apply the change. Search, calendar and tag filters still apply to pinned entries.

Memos use a shared post layout in the timeline and detail view, with comment, like, view, share and site-wide RSS actions. Comment counts include replies and load when the corresponding entries approach the viewport. View counts in the timeline are read without recording visits to each memo. Unavailable counts display a dash.

Memos support an optional `updated` property (a date or RFC 3339 timestamp), shown in the timeline and detail page without changing publication-date ordering. Memos do not calculate word counts or reading time, and their detail pages do not offer reader mode. The old `pin` frontmatter property has been renamed to `pinned` for both notes and memos; rename it in existing files.

### Asset builds

`npm run build:js` also builds flattened common, homepage and other-page CSS bundles. The router waits for destination styles before swapping pages, and loads article modules on demand. Code fonts are requested when code is present. Material Symbols are subset from template, TypeScript and Go callout sources; their `FILL` axis remains variable. The paper texture lives in `assets/images/`. The WebP generated by `npm run build:images` loads when a share, RSS or privacy panel opens. CSS, scripts, fonts and their dependent resources receive content-hash names; `_headers` uses immutable caching for those names and revalidation for HTML and unversioned resources.

Route requests taking more than 400ms show the system progress cursor on desktop or an italic `Waiting...` logo with a 2px indeterminate bar at mobile widths (≤960px). The indicator clears when the target HTML and page assets are ready, before the page transition. Images and comments load independently. The system reduced-motion setting uses static mobile feedback.

To inspect slow navigation locally, serve an external vault, open browser DevTools → Network, select Slow 4G/3G and Disable cache, then click a page link. SPA page requests appear under Fetch/XHR. Test again with throttling off and caching enabled to check fast navigation. `DAYBOOK_TEST_URL=http://localhost:1313 node scripts/navigation-loading-browser-test.mjs` exercises controlled delays, cancellation, timeout, the system progress cursor, and mobile feedback against a built vault with at least one note and an About page; `check.sh` runs it against its temporary smoke vault.

### Comments with giscus

Enable Discussions and install the [giscus GitHub App](https://github.com/apps/giscus) on a public comments repository. Use the repository and category IDs shown by [giscus](https://giscus.app), then configure the **external vault's** `daybook.yaml`:

```yaml
comment:
  enabled: true
  provider: giscus
  giscus:
    repo: StatIndet/giscus
    repoId: R_kgDOU4xqeQ
    category: Announcements
    categoryId: DIC_kwDOU4xqec4DG4Zb
```

Replace these repository values for your own blog. Comments load when daybook.yaml enables giscus and supplies its repository and category values. Each article maps its canonical comment path to a discussion with strict matching within the selected category. The input appears above comments. The widget sends updated discussion metadata to refresh the displayed count. Articles with `comment: false` omit the widget. Comment loading starts when the section approaches the viewport. Reading public comments requires no login; posting uses GitHub authorization. The old Waline configuration and vendor assets are no longer used; this change does not import old comments.

The vault Worker serves counts at `GET /api/comment-count?path=/about/`. Daybook generates `public/comment-routes.json` with the configured repository, category and published comment paths. Deploy the Worker alongside the new build. The frontend groups up to eight visible paths in one request using repeated `path` parameters. The response maps paths to counts under `counts`. A missing discussion has a count of zero. An unavailable count displays a dash. Use the vault's local Wrangler preview to test the endpoint with the widget closed.

In the comments repository's default branch, add `giscus.json` to allow your production and preview origins and select the default order. For example:

```json
{
  "origins": [
    "https://daybook.page",
    "https://giscus.app",
    "http://localhost:1313",
    "http://127.0.0.1:1313"
  ],
  "defaultCommentOrder": "newest"
}
```

The four giscus themes are generated from `tokens.css`, existing font declarations and `components/giscus-theme.css` by `npm run build:css`. Palette, light/dark mode and interface language update the existing iframe. Theme and font URLs use the current build's asset manifest and the current page's origin, so local previews do not request unpublished hashes from production. Generated `_headers` and `daybook serve` allow cross-origin requests for the public theme and font assets.

For local review, build the updated CLI, run it in your vault, and start `daybook serve`. Open an article at `http://localhost:1313`, scroll to comments, and test the language and palette controls. Preview comments are real GitHub Discussions: use a dedicated test article for posting. Browsers may request permission for the giscus iframe to fetch local theme resources. If local network access is blocked, review the same build through a public HTTPS preview; do not substitute production theme URLs with new local hashes. See the [official advanced configuration](https://github.com/giscus/giscus/blob/main/ADVANCED-USAGE.md) for the origin, theme and runtime configuration protocol.

### 喜欢与 RSS 入口

开启 `stats.enabled` 后，读者可以用同一个 GitHub 账号在文章、随记和关于页点赞或取消。页首、移动侧栏与评论区复用 giscus 会话。Worker 通过 GitHub 验证账号 ID，跨设备登录可恢复点赞。历史匿名点赞保留在总数中。部署需要同时更新 CLI 和 vault 的 Worker，使用现有的 `0002_likes.sql` 数据表。

右上角工具栏、手机导航抽屉和文章 metadata 提供「订阅本站更新（RSS）」入口，可打开或复制 `/rss.xml`。所有入口都订阅已发布的 notes 与 memos；当前 feed 提供标题、链接、日期和可选摘要，不提供逐篇修改或评论通知。纯静态部署可使用 RSS；喜欢功能需模板仓库的 Worker 与 D1。交互回归包含在 `scripts/check.sh` 中。

### 栏目描述与隐私文案

在外部 vault 的 `daybook.yaml` 中，可以按语言设置栏目描述和隐私政策正文。

```yaml
seo:
  pages:
    notes:
      description: {zh_CN: "", en_US: ""}
    archive:
      description: {zh_CN: "", en_US: ""}
    graph:
      description: {zh_CN: "", en_US: ""}
    memos:
      description: {zh_CN: "", en_US: ""}
    calendar:
      description: {zh_CN: "", en_US: ""}
    tag:
      description: {zh_CN: "", en_US: ""}
privacy:
  text:
    zh_CN: ""
    en_US: ""
```

`seo.pages` 支持 `notes`、`archive`、`graph`、`memos`、`calendar` 和 `tag`。同一条描述用于网页摘要、社交分享预览和结构化数据。`tag` 描述可用 `{Tag}` 和 `{SiteName}` 插入标签名与站点名。

在 `privacy.text.zh_CN` 和 `privacy.text.en_US` 分别填写完整的隐私政策。长文本可用 YAML 的 `>-` 写在多行，页面会显示为一段。

各项均为纯文本。省略某种语言或留空时，该语言的页面省略相应描述或隐私政策正文。修改后在 vault 中运行 `daybook build` 即可更新。

### 隐私与统计

页脚的「隐私」链接打开纸张面板，说明浏览器偏好、站点统计、GitHub 登录和评论。面板显示 `daybook.yaml` 中配置的政策正文。

开启 `stats.enabled` 后，前端通过 `POST /api/hit` 发送页面路径并累计浏览量。在线人数按当前 WebSocket 连接统计。同一读者打开多个标签页时，每个连接分别计数。两项统计均无需 Cookie。

更新部署时，请使用同一版本的 CLI 和 vault Worker。已有的浏览量和点赞数据会继续使用。可通过 `daybook serve` 预览界面，通过 vault 的本地 Worker 验证统计与点赞。
