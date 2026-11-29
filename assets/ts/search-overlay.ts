import { escapeHTML, getSearchQuery, highlightMatches, normalizeSearchText, searchArticles, setSearchQuery, type SearchResult } from "./search-engine";

const desktopToggle = '.site-tools [data-notes-tool="search"]';
const desktopInput = '.site-tools [data-notes-search]';
const searchInputs = `${desktopInput}, #mobile-search-input`;
let debounceTimer = 0;
let revision = 0;

function setDesktopSearch(open: boolean, focus = false): void {
  const button = document.querySelector<HTMLButtonElement>(desktopToggle);
  const panel = document.getElementById("notes-search-panel");
  if (!panel) return;

  panel.closest("[data-notes-tools]")?.classList.toggle("is-search-open", open);
  panel.closest("[data-notes-tools]")?.classList.toggle("has-open-panel", open);
  panel.inert = !open;
  panel.setAttribute("aria-hidden", String(!open));
  button?.setAttribute("aria-expanded", String(open));
  if (open && focus) panel.querySelector<HTMLInputElement>("[data-notes-search]")?.focus();
}

function renderCard(item: SearchResult, query: string, inList: boolean): string {
  const url = escapeHTML(item.url);
  const title = escapeHTML(item.title);
  const highlightedTitle = highlightMatches(item.title, query);
  const titleLayout = highlightedTitle === title ? item.titleLayout || title : highlightedTitle;
  const indicators = [
    item.pinned && '<span class="notes-item-pin" aria-hidden="true" data-article-shared="pin"></span>',
    item.hasMusic && '<span class="material-symbol notes-item-music" aria-hidden="true" data-article-shared="music">music_note_2</span>',
    item.hasTranslation && '<span class="material-symbol notes-item-bilingual" aria-hidden="true" data-article-shared="bilingual">translate</span>',
  ].filter(Boolean).join("");

  const date = escapeHTML(item.date);
  const updated = escapeHTML(item.updated || "");
  const readingTime = item.readingMinutes === undefined ? "" : `<span class="reading-time" data-article-shared="reading">${item.readingMinutes} min</span>`;
  const updatedTime = updated ? `<span class="updated-time" data-article-shared="updated">&bull; updated <time datetime="${updated}">${updated}</time></span>` : "";
  const text = item.text || "";
  const keyword = normalizeSearchText(query);
  const match = text.toLowerCase().indexOf(keyword);
  const start = Math.max(0, match - 56);
  const end = match + keyword.length + 56;
  const snippet = match < 0 || normalizeSearchText(item.summary).includes(keyword)
    ? item.summary
    : (start ? "…" : "") + text.slice(start, end) + (end < text.length ? "…" : "");
  const summary = snippet ? `<p class="${inList ? "notes-item-summary" : "site-search-excerpt"}">${highlightMatches(snippet, query)}</p>` : "";

  return `
<article class="notes-item" data-note-card>
  <div class="notes-item-header" data-transition-scope="${url}">
    <h2 class="notes-item-title"><a href="${url}" data-title-transition-key="${url}">${titleLayout}</a></h2>
    <div class="notes-item-indicators">${indicators}</div>
    <p class="notes-item-meta"><time datetime="${date}" data-article-shared="published">${date}</time> ${readingTime} ${updatedTime}</p>
  </div>
  ${summary}
</article>`;
}

function renderGlobalResults(matches: SearchResult[], query: string): string {
  const english = document.documentElement.lang.startsWith("en");
  return (["notes", "memos"] as const).map(section => {
    const results = matches.filter(item => (item.section || "notes") === section);
    if (!results.length) return "";
    const label = section === "notes" ? (english ? "Notes" : "笔记") : (english ? "Memos" : "随记");
    return `<section class="site-search-group" data-search-section="${section}">
      <h2 class="site-search-heading" data-ui-text="nav.${section}">${label}</h2>
      ${results.map(item => renderCard(item, query, false)).join("")}
    </section>`;
  }).join("");
}

function renderNotesList(query: string, matches?: SearchResult[]): void {
  const list = document.querySelector(".notes-list");
  const results = list?.querySelector<HTMLElement>(".notes-search-results");
  const empty = list?.querySelector<HTMLElement>(".notes-filter-empty");
  if (!list || !results || !empty) return;
  const searching = Boolean(query);
  list.querySelectorAll<HTMLElement>(".notes-pinned, .notes-divider, .notes-month, .pagination, .notes-empty:not(.notes-filter-empty)").forEach(item => {
    item.hidden = searching;
  });

  const tag = location.pathname.match(/^\/(?:en_US\/)?tags\/([^/]+)/)?.[1];
  const tagSlug = tag ? decodeURIComponent(tag) : undefined;
  const items = matches?.filter(item => item.section !== "memos" && (!tagSlug ||
    item.tagIDs?.includes(tagSlug) || item.tags?.some(name => name.toLowerCase().replace(/\s+/g, "-") === tagSlug.toLowerCase())));
  results.innerHTML = items?.map(item => renderCard(item, query, true)).join("") || "";
  results.hidden = !items?.length;
  empty.hidden = !searching || !items || items.length > 0;
}

type SearchStatus = "loading" | "empty" | "error" | "";

function setGlobalResults(html: string, status: SearchStatus): void {
  document.querySelectorAll<HTMLElement>("[data-site-search-results]").forEach(container => {
    container.innerHTML = html;
    container.hidden = !html;
  });
  document.querySelectorAll<HTMLElement>("[data-search-status]").forEach(message => {
    message.hidden = message.dataset.searchStatus !== status;
  });
}

async function renderSearch(): Promise<void> {
  const ticket = ++revision;
  const query = getSearchQuery();
  document.querySelectorAll<HTMLInputElement>(searchInputs).forEach(input => {
    if (input.value.trim() !== query) input.value = query;
  });

  renderNotesList(query);
  setGlobalResults("", query ? "loading" : "");
  if (!query) return;

  try {
    const matches = await searchArticles(query);
    if (ticket !== revision) return;
    renderNotesList(query, matches);
    setGlobalResults(renderGlobalResults(matches, query), matches.length ? "" : "empty");
  } catch (error) {
    if (ticket !== revision) return;
    console.error(error);
    renderNotesList("");
    setGlobalResults("", "error");
  }
}

function syncPageSearch(): void {
  // Older links used a tag parameter on the notes collection.
  const url = new URL(location.href);
  const tag = url.searchParams.get("tag");
  if (tag && /^\/(?:en_US\/)?notes\/(?:page\/\d+\/)?$/.test(url.pathname) && window.daybookNavigateTo) {
    url.pathname = url.pathname.replace(/\/notes\/.*$/, `/tags/${encodeURIComponent(tag)}/`);
    url.searchParams.delete("tag");
    window.daybookNavigateTo(url.href);
    return;
  }

  setDesktopSearch(Boolean(getSearchQuery()) && matchMedia("(min-width: 961px)").matches);
  void renderSearch();
}

document.addEventListener("input", event => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !input.matches(searchInputs) || (event as InputEvent).isComposing) return;
  clearTimeout(debounceTimer);
  ++revision;
  debounceTimer = window.setTimeout(() => {
    if (input.isConnected) setSearchQuery(input.value.trim());
  }, 150);
});

document.addEventListener("click", event => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const button = target.closest(desktopToggle);
  if (button) {
    const open = button.getAttribute("aria-expanded") !== "true";
    window.daybookCloseMobileOverlays?.();
    setDesktopSearch(open, open);
    if (open) void renderSearch();
  } else if (target.closest('[data-mobile-overlay-target="search"]')) {
    void renderSearch();
  } else if (target.closest('[data-mobile-overlay-target="tags"], [data-mobile-overlay-target="memo-filters"]')) {
    setDesktopSearch(false);
  }
});

document.addEventListener("keydown", event => {
  const button = document.querySelector<HTMLButtonElement>(desktopToggle);
  if (event.key !== "Escape" || button?.getAttribute("aria-expanded") !== "true") return;
  setDesktopSearch(false);
  button.focus();
});

document.addEventListener("daybook:search-change", () => {
  clearTimeout(debounceTimer);
  void renderSearch();
});
document.addEventListener("daybook:before-swap", () => {
  clearTimeout(debounceTimer);
  ++revision;
});
document.addEventListener("daybook:page-load", syncPageSearch);
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", syncPageSearch);
else syncPageSearch();
