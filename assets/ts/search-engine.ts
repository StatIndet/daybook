export interface SearchResult {
  title: string;
  titleLayout?: string;
  summary: string;
  text?: string;
  section?: "notes" | "memos";
  tags: string[] | null;
  tagIDs: string[] | null;
  date: string;
  updated: string;
  location?: string;
  url: string;
  readingMinutes?: number;
  pinned: boolean;
  reviewIndicators?: { transitionName: string; icon: string; label: string }[];
  hasTranslation: boolean;
}

interface IndexItem {
  versions: Partial<Record<"zh_CN" | "en_US", SearchResult>>;
}

let indexPromise: Promise<SearchResult[]> | undefined;

function loadSearchIndex(): Promise<SearchResult[]> {
  indexPromise ??= fetch(document.body.dataset.searchIndexUrl || "/search.json")
    .then(async response => {
      if (!response.ok) throw new Error("Search index fetch failed");
      const data: IndexItem[] | null = await response.json();
      return (data || []).flatMap(({ versions }) => Object.values(versions));
    })
    .catch(error => {
      indexPromise = undefined;
      throw error;
    });
  return indexPromise;
}

export function normalizeSearchText(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

export async function searchArticles(query: string): Promise<SearchResult[]> {
  const keyword = normalizeSearchText(query);
  const items = await loadSearchIndex();
  return items.filter(item => normalizeSearchText([
    item.title, item.summary, item.date, item.location, ...(item.tags || []), item.text,
  ].join(" ")).includes(keyword));
}

export function getSearchQuery(): string {
  return new URLSearchParams(location.search).get("q")?.trim() || "";
}

export function setSearchQuery(query: string): void {
  const url = new URL(location.href);
  if (query) url.searchParams.set("q", query);
  else url.searchParams.delete("q");
  if (url.href !== location.href) {
    if (window.daybookReplaceURL) window.daybookReplaceURL(url.href);
    else history.replaceState(history.state, "", url);
  }
  document.dispatchEvent(new Event("daybook:search-change"));
}

export function escapeHTML(text: string): string {
  const escapes: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" };
  return text.replace(/[&<>'"]/g, char => escapes[char]!);
}

export function highlightMatches(text: string, query: string): string {
  const keyword = normalizeSearchText(query);
  const start = text.toLowerCase().indexOf(keyword);
  if (!keyword || start === -1) return escapeHTML(text);
  const end = start + keyword.length;
  return `${escapeHTML(text.slice(0, start))}<mark class="search-highlight">${escapeHTML(text.slice(start, end))}</mark>${escapeHTML(text.slice(end))}`;
}
