export async function loadCalendarArticle(
  url: string,
  index: number,
  signal: AbortSignal,
): Promise<HTMLElement> {
  const response = await fetch(url, { signal, mode: 'same-origin' });
  if (!response.ok) throw new Error('Could not load the article');

  const documentTemplate = document.createElement('template');
  documentTemplate.innerHTML = await response.text();
  const body = documentTemplate.content.querySelector<HTMLElement>('article.note > .post-content');
  if (!body) throw new Error('Article body is missing');

  // Several notes can use the same heading or footnote ID on a single day.
  const ids = new Map<string, string>();
  for (const target of body.querySelectorAll<HTMLElement>('[id]')) {
    const id = 'calendar-note-' + index + '-' + target.id;
    ids.set(target.id, id);
    target.id = id;
  }

  const source = new URL(response.url);
  for (const attribute of ['href', 'src', 'poster']) {
    for (const element of body.querySelectorAll('[' + attribute + ']')) {
      const value = element.getAttribute(attribute);
      if (!value) continue;
      try {
        const target = new URL(value, source);
        if (attribute === 'href' && target.origin === source.origin && target.pathname === source.pathname && target.search === source.search && target.hash) {
          const id = ids.get(decodeURIComponent(target.hash.slice(1)));
          if (id) {
            element.setAttribute('href', '#' + encodeURIComponent(id));
            continue;
          }
        }
        element.setAttribute(attribute, target.href);
      } catch {
        // Leave unparseable author-supplied URLs as they were in the note.
      }
    }
  }
  for (const attribute of ['for', 'aria-labelledby', 'aria-describedby', 'aria-controls']) {
    for (const element of body.querySelectorAll('[' + attribute + ']')) {
      const references = element.getAttribute(attribute)!.split(/\s+/);
      element.setAttribute(attribute, references.map(id => ids.get(id) || id).join(' '));
    }
  }

  return body;
}
