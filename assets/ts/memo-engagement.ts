import { updateNumber } from "./number-flip";
// Read-only counts for visible posts. Likes remain independent of giscus.
type CommentCount = { count: number; expires: number };
const comments = new Map<string, CommentCount>();
let lifetime: AbortController | null = null;
let observer: IntersectionObserver | null = null;
const normalize = (path: string) => decodeURI(new URL(path, location.origin).pathname);
const keyFor = (link: HTMLElement) => JSON.stringify([link.dataset.commentRepo, link.dataset.commentCategory, link.dataset.commentPath]);
const validCount = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;

async function loadComments(links: HTMLElement[], signal: AbortSignal): Promise<void> {
  const query = new URLSearchParams();
  const previous = new Map<string, CommentCount | undefined>();
  for (const link of links) {
    const key = keyFor(link);
    const cached = comments.get(key);
    if (cached) updateNumber(link.querySelector('[data-comment-count]')!, cached.count.toLocaleString());
    if (!cached || cached.expires <= Date.now()) {
      previous.set(key, cached);
      query.append('path', link.dataset.commentPath!);
    }
  }
  if (!previous.size) return;
  const response = await fetch(`/api/comment-count?${query}`, {
    credentials: 'omit', signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
  if (!response.ok) return;
  const { counts } = await response.json();
  for (const link of links) {
    const key = keyFor(link);
    const count = counts?.[link.dataset.commentPath!];
    // A widget update received while this request was pending takes precedence.
    if (signal.aborted || !link.isConnected || !validCount(count) ||
        !previous.has(key) || comments.get(key) !== previous.get(key)) continue;
    if (comments.size >= 500) comments.delete(comments.keys().next().value!);
    comments.set(key, { count, expires: Date.now() + 60000 });
    updateNumber(link.querySelector('[data-comment-count]')!, count.toLocaleString());
  }
}

async function loadViews(element: HTMLElement, signal: AbortSignal): Promise<void> {
  const query = new URLSearchParams({ path: element.dataset.path || '' });
  const response = await fetch(`/api/stats?${query}`, {
    credentials: 'omit', signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
  if (!response.ok) return;
  const data = await response.json();
  if (!signal.aborted && element.isConnected && validCount(data.pageViews) && normalize(data.path) === normalize(element.dataset.path!)) {
    updateNumber(element, data.pageViews.toLocaleString());
  }
}

export function initMemoEngagement(): void {
  lifetime?.abort();
  observer?.disconnect();
  const controller = new AbortController();
  lifetime = controller;
  const tasks: (() => Promise<void>)[] = [];
  let active = 0;
  const drain = () => {
    if (controller.signal.aborted) return;
    while (active < 3 && tasks.length) {
      const task = tasks.shift()!;
      active++;
      void task().catch(() => {}).finally(() => { active--; drain(); });
    }
  };
  observer = new IntersectionObserver(entries => {
    const links: HTMLElement[] = [];
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const post = entry.target;
      observer?.unobserve(post);
      const link = post.querySelector<HTMLElement>('[data-comment-path]');
      if (link) links.push(link);
      // Detail views are populated by the existing page-hit response. Reading
      // timeline counts must not record a hit on every visible memo.
      if (post.hasAttribute('data-memo-card')) {
        const views = post.querySelector<HTMLElement>('[data-memo-views]');
        if (views) tasks.push(() => loadViews(views, controller.signal));
      }
    }
    for (let i = 0; i < links.length; i += 8) {
      const batch = links.slice(i, i + 8);
      tasks.unshift(() => loadComments(batch, controller.signal));
    }
    drain();
  }, { rootMargin: '160px' });
  document.querySelectorAll('.memo-card, .note-header, .article-page-engagement').forEach(post => observer!.observe(post));
}

document.addEventListener('daybook:before-swap', () => { lifetime?.abort(); observer?.disconnect(); });
document.addEventListener('daybook:comments-loaded', event => {
  const { path, count } = (event as CustomEvent<{ path: string; count: number }>).detail;
  if (!validCount(count)) return;
  for (const link of document.querySelectorAll<HTMLElement>('[data-comment-path]')) {
    if (link.dataset.commentPath !== path) continue;
    comments.set(keyFor(link), { count, expires: Date.now() + 60000 });
    updateNumber(link.querySelector('[data-comment-count]')!, count.toLocaleString());
  }
});

export function revealCommentTarget(hash: string): HTMLElement | null {
  if (hash !== '#comments' && hash !== '#giscus') return null;
  const target = document.querySelector<HTMLElement>(hash === '#comments' ? '.post-comments#comments' : '.post-comments > #giscus');
  target?.closest('[data-comments-on-demand]')?.setAttribute('data-comments-open', '');
  return target;
}

// Update the fragment without creating an entry outside the SPA router.
document.addEventListener('click', event => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[data-comment-path]');
  if (!link) return;
  const url = new URL(link.href);
  if (url.origin !== location.origin || url.pathname !== location.pathname || url.search !== location.search) return;
  const section = revealCommentTarget(url.hash);
  if (!section) return;
  event.preventDefault();
  if (window.daybookReplaceURL) window.daybookReplaceURL(url.href);
  else history.replaceState(history.state, '', url.href);
  const smooth = section.hasAttribute('data-comments-on-demand') &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches;
  section.scrollIntoView({ behavior: smooth ? 'smooth' : 'instant' });
  section.focus({ preventScroll: true });
});
