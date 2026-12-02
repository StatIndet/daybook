(() => {
  interface CalendarArticle {
    date: string;
    title: string;
    url: string;
    summary?: string;
    tagIDs?: string[];
  }

  const dayKey = (date: Date) => date.toISOString().split('T')[0]!;
  const utcDate = (key: string) => new Date(key + 'T00:00:00Z');
  const monthOf = (key: string) => key.slice(0, 7);
  const arrowOffsets: Readonly<Record<string, number>> = {
    ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7,
  };

  function isDayKey(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = utcDate(value);
    return Number.isFinite(date.getTime()) && dayKey(date) === value;
  }

  function initCalendar() {
    const page = document.querySelector<HTMLElement>('[data-calendar]:not([data-calendar-ready])');
    if (!page) return;

    const articles = JSON.parse(page.querySelector('[data-calendar-articles]')!.textContent || '[]') as CalendarArticle[];
    const workspace = page.querySelector<HTMLElement>('[data-calendar-workspace]')!;
    const grid = page.querySelector<HTMLElement>('[data-calendar-grid]')!;
    const weekdays = page.querySelector<HTMLElement>('[data-calendar-weekdays]')!;
    const picker = page.querySelector<HTMLSelectElement>('[data-calendar-month]')!;
    const monthButtons = [...page.querySelectorAll<HTMLButtonElement>('[data-calendar-shift]')];
    const tagButtons = [...page.querySelectorAll<HTMLButtonElement>('[data-calendar-tag]')];
    const panel = page.querySelector<HTMLElement>('#calendar-day-panel')!;
    const closeButton = panel.querySelector<HTMLButtonElement>('[data-calendar-close]')!;
    const panelBody = panel.querySelector<HTMLElement>('[data-calendar-panel-body]')!;
    const panelHeading = panel.querySelector<HTMLElement>('[data-calendar-day-title]')!;
    const panelPosts = panel.querySelector<HTMLElement>('[data-calendar-posts]')!;
    const emptyDay = panel.querySelector<HTMLElement>('[data-calendar-empty-day]')!;
    const emptyMonth = page.querySelector<HTMLElement>('[data-calendar-empty-month]')!;

    const lang = document.documentElement.lang;
    const monthLabel = new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'long', timeZone: 'UTC' });
    const dateLabel = new Intl.DateTimeFormat(lang, { dateStyle: 'full', timeZone: 'UTC' });
    const weekdayLabel = new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone: 'UTC' });

    const now = new Date();
    const today = dayKey(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
    const currentMonth = monthOf(today);
    const params = new URLSearchParams(location.search);
    const requestedDay = params.get('date') || '';
    const requestedMonth = params.get('month') || '';
    const requestedTag = params.get('tag') || '';
    let selectedDay = isDayKey(requestedDay) ? requestedDay : '';
    let month = monthOf(selectedDay) || (isDayKey(requestedMonth + '-01') ? requestedMonth : currentMonth);
    let tag = tagButtons.some(button => button.dataset.calendarTag === requestedTag) ? requestedTag : '';
    let focusDay = selectedDay || (month === currentMonth ? today : month + '-01');

    const tagCounts = new Map<string, number>();
    for (const article of articles) {
      for (const id of article.tagIDs || []) tagCounts.set(id, (tagCounts.get(id) || 0) + 1);
    }
    for (const button of tagButtons) {
      const count = button.querySelector('[data-calendar-tag-count]');
      if (count) count.textContent = String(tagCounts.get(button.dataset.calendarTag!) || 0);
    }

    function saveState() {
      const url = new URL(location.href);
      for (const [key, value] of [['month', month], ['date', selectedDay], ['tag', tag]] as const) {
        if (value) url.searchParams.set(key, value);
        else url.searchParams.delete(key);
      }
      if (window.daybookReplaceURL) window.daybookReplaceURL(url.href);
      else history.replaceState(history.state, '', url);
    }

    function shiftedMonth(offset: number) {
      const date = utcDate(month + '-01');
      date.setUTCMonth(date.getUTCMonth() + offset);
      return monthOf(dayKey(date));
    }

    function renderPicker(monthsWithArticles: Set<string>) {
      const months = [...new Set([month, currentMonth, ...monthsWithArticles])].sort().reverse();
      picker.replaceChildren(...months.map(key => new Option(monthLabel.format(utcDate(key + '-01')), key)));
      picker.value = month;
      for (const button of monthButtons) {
        button.disabled = !isDayKey(shiftedMonth(Number(button.dataset.calendarShift)) + '-01');
      }
    }

    function renderGrid(byDay: Map<string, CalendarArticle[]>) {
      const first = utcDate(month + '-01');
      const date = new Date(first);
      date.setUTCMonth(first.getUTCMonth() + 1, 0);
      const finalCell = date.getUTCDate() + 6 - date.getUTCDay();
      const days = document.createDocumentFragment();
      const weekdayNames = document.createDocumentFragment();

      for (let day = 1 - first.getUTCDay(); day <= finalCell; day++) {
        date.setTime(first.getTime());
        date.setUTCDate(day);
        const key = dayKey(date);
        const posts = byDay.get(key) || [];
        const button = document.createElement('button');
        button.className = 'calendar-day';
        button.type = 'button';
        button.tabIndex = key === focusDay ? 0 : -1;
        button.disabled = key.length !== 10;
        button.dataset.calendarDay = key;
        button.toggleAttribute('data-outside-month', monthOf(key) !== month);
        button.toggleAttribute('data-has-articles', posts.length > 0);
        button.setAttribute('aria-label', dateLabel.format(date));
        button.setAttribute('aria-controls', panel.id);
        button.setAttribute('aria-expanded', String(key === selectedDay));
        if (key === today) button.setAttribute('aria-current', 'date');

        const numeral = document.createElement('time');
        numeral.className = 'calendar-day-number';
        if (!button.disabled) numeral.dateTime = key;
        numeral.textContent = String(date.getUTCDate());
        button.append(numeral);
        for (const post of posts) {
          const title = document.createElement('span');
          title.className = 'calendar-day-article';
          title.textContent = post.title;
          title.title = post.title;
          button.append(title);
        }
        days.append(button);

        if (day < 8 - first.getUTCDay()) {
          const name = document.createElement('span');
          name.textContent = weekdayLabel.format(date);
          weekdayNames.append(name);
        }
      }
      weekdays.replaceChildren(weekdayNames);
      grid.replaceChildren(days);
    }

    function renderPanel(articlesForDay: CalendarArticle[]) {
      workspace.toggleAttribute('data-panel-open', Boolean(selectedDay));
      panel.inert = !selectedDay;
      if (!selectedDay) return;

      panelHeading.textContent = dateLabel.format(utcDate(selectedDay));
      emptyDay.hidden = articlesForDay.length !== 0;
      const entries = articlesForDay.map(post => {
        const article = document.createElement('article');
        article.className = 'calendar-panel-article';
        const heading = document.createElement('h3');
        const link = document.createElement('a');
        link.href = post.url;
        link.textContent = post.title;
        heading.append(link);
        article.append(heading);
        if (post.summary) {
          const summary = document.createElement('p');
          summary.textContent = post.summary;
          article.append(summary);
        }
        return article;
      });
      panelPosts.replaceChildren(...entries);
      panelBody.scrollTop = 0;
    }

    function render() {
      const byDay = new Map<string, CalendarArticle[]>();
      const monthsWithArticles = new Set<string>();
      for (const article of articles) {
        if (tag && !article.tagIDs?.includes(tag)) continue;
        const posts = byDay.get(article.date);
        if (posts) posts.push(article);
        else byDay.set(article.date, [article]);
        monthsWithArticles.add(monthOf(article.date));
      }
      for (const button of tagButtons) button.setAttribute('aria-pressed', String(button.dataset.calendarTag === tag));
      emptyMonth.hidden = monthsWithArticles.has(month);
      renderPicker(monthsWithArticles);
      renderGrid(byDay);
      renderPanel(byDay.get(selectedDay) || []);
    }

    function findDay(key: string) {
      return grid.querySelector<HTMLButtonElement>('[data-calendar-day="' + key + '"]:enabled');
    }

    function changeMonth(nextMonth: string) {
      month = nextMonth;
      selectedDay = '';
      focusDay = month === currentMonth ? today : month + '-01';
      render();
      saveState();
    }

    function closePanel() {
      const returnTo = selectedDay;
      selectedDay = '';
      render();
      saveState();
      findDay(returnTo)?.focus({ preventScroll: true });
    }

    page.addEventListener('click', event => {
      const button = (event.target as Element).closest<HTMLButtonElement>('button');
      if (!button) return;
      const { calendarTag, calendarShift, calendarDay } = button.dataset;
      if (calendarTag !== undefined) {
        tag = tag === calendarTag ? '' : calendarTag;
        render();
        saveState();
      } else if (calendarDay) {
        selectedDay = focusDay = calendarDay;
        month = monthOf(calendarDay);
        render();
        saveState();
        closeButton.focus({ preventScroll: true });
      } else if (calendarShift) {
        changeMonth(shiftedMonth(Number(calendarShift)));
      } else if (button.hasAttribute('data-calendar-today')) {
        changeMonth(currentMonth);
      } else if (button === closeButton) {
        closePanel();
      }
    });

    picker.addEventListener('change', () => changeMonth(picker.value));
    page.addEventListener('keydown', event => {
      if (event.key === 'Escape' && selectedDay) {
        event.preventDefault();
        closePanel();
        return;
      }
      const offset = arrowOffsets[event.key];
      const button = (event.target as Element).closest<HTMLButtonElement>('[data-calendar-day]');
      if (!offset || !button?.dataset.calendarDay) return;
      const next = utcDate(button.dataset.calendarDay);
      next.setUTCDate(next.getUTCDate() + offset);
      const nextDay = findDay(dayKey(next));
      if (!nextDay?.dataset.calendarDay) return;
      event.preventDefault();
      focusDay = nextDay.dataset.calendarDay;
      grid.querySelector<HTMLButtonElement>('[tabindex="0"]')?.setAttribute('tabindex', '-1');
      nextDay.tabIndex = 0;
      nextDay.focus();
    });

    render();
    page.setAttribute('data-calendar-ready', '');
  }

  document.addEventListener('daybook:page-load', initCalendar);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initCalendar, { once: true });
  else initCalendar();
})();
