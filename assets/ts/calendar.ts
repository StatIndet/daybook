import { loadCalendarArticle } from './calendar-article';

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
  const pickerOffsets: Readonly<Record<string, number>> = {
    ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3,
  };

  function isDayKey(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = utcDate(value);
    return Number.isFinite(date.getTime()) && dayKey(date) === value;
  }

  function initCalendar() {
    const page = document.querySelector<HTMLElement>('[data-calendar]:not([data-calendar-ready])');
    if (!page) return;

    const compact = window.matchMedia('(width < 1200px)');
    const articles = JSON.parse(page.querySelector('[data-calendar-articles]')!.textContent || '[]') as CalendarArticle[];
    const workspace = page.querySelector<HTMLElement>('[data-calendar-workspace]')!;
    const grid = page.querySelector<HTMLElement>('[data-calendar-grid]')!;
    const weekdays = page.querySelector<HTMLElement>('[data-calendar-weekdays]')!;
    const picker = page.querySelector<HTMLElement>('[data-calendar-picker]')!;
    const pickerTrigger = picker.querySelector<HTMLButtonElement>('[data-calendar-month]')!;
    const pickerLabel = picker.querySelector<HTMLElement>('[data-calendar-month-label]')!;
    const pickerPopover = picker.querySelector<HTMLElement>('[data-calendar-picker-popover]')!;
    const pickerYearLabel = picker.querySelector<HTMLElement>('[data-calendar-picker-year]')!;
    const pickerYearButtons = [...picker.querySelectorAll<HTMLButtonElement>('[data-calendar-year-shift]')];
    const monthButtons = [...page.querySelectorAll<HTMLButtonElement>('[data-calendar-shift]')];
    const tagToggle = page.querySelector<HTMLButtonElement>('[data-calendar-tag-toggle]')!;
    const tagSheet = document.getElementById('mobile-calendar-tags-overlay')!;
    const tagButtons = [
      ...page.querySelectorAll<HTMLButtonElement>('[data-calendar-tag]'),
      ...tagSheet.querySelectorAll<HTMLButtonElement>('[data-calendar-tag]'),
    ];
    const panel = page.querySelector<HTMLElement>('#calendar-day-panel')!;
    const closeButton = panel.querySelector<HTMLButtonElement>('[data-calendar-close]')!;
    const panelBody = panel.querySelector<HTMLElement>('[data-calendar-panel-body]')!;
    const panelHeading = panel.querySelector<HTMLElement>('[data-calendar-day-title]')!;
    const panelPosts = panel.querySelector<HTMLElement>('[data-calendar-posts]')!;
    const emptyDay = panel.querySelector<HTMLElement>('[data-calendar-empty-day]')!;
    const articleLoading = panel.querySelector<HTMLElement>('[data-calendar-loading]')!;
    const articleError = panel.querySelector<HTMLElement>('[data-calendar-load-error]')!;
    const articlesByDay = new Map<string, CalendarArticle[]>();

    const lang = document.documentElement.lang;
    const monthLabel = new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'long', timeZone: 'UTC' });
    const shortMonthLabel = new Intl.DateTimeFormat(lang, { month: 'short', timeZone: 'UTC' });
    const dateLabel = new Intl.DateTimeFormat(lang, { dateStyle: 'full', timeZone: 'UTC' });
    const compactDateLabel = new Intl.DateTimeFormat(lang, {
      month: 'long', day: 'numeric', weekday: 'long', timeZone: 'UTC',
    });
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
    const defaultDay = () => month === currentMonth ? today : month + '-01';
    let focusDay = selectedDay || defaultDay();
    let pickerYear = Number(month.slice(0, 4));
    let pickerListeners: AbortController | undefined;
    let articleLoad: AbortController | undefined;

    const pickerMonths = Array.from({ length: 12 }, (_, index) => {
      const number = String(index + 1).padStart(2, '0');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'calendar-picker-option';
      button.dataset.calendarPickMonth = number;
      button.textContent = shortMonthLabel.format(utcDate('2000-' + number + '-01'));
      return button;
    });
    picker.querySelector('[data-calendar-picker-months]')!.append(...pickerMonths);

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
      if (url.hash.startsWith('#calendar-note-')) url.hash = '';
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

    function renderMonthControls() {
      pickerLabel.textContent = monthLabel.format(utcDate(month + '-01'));
      for (const button of monthButtons) {
        button.disabled = !isDayKey(shiftedMonth(Number(button.dataset.calendarShift)) + '-01');
      }
    }

    function pickerMonthKey(number: string) {
      return String(pickerYear).padStart(4, '0') + '-' + number;
    }

    function renderPicker() {
      pickerYearLabel.textContent = String(pickerYear).padStart(4, '0');
      pickerYearButtons[0]!.disabled = pickerYear === 0;
      pickerYearButtons[1]!.disabled = pickerYear === 9999;
      for (const button of pickerMonths) {
        const key = pickerMonthKey(button.dataset.calendarPickMonth!);
        button.setAttribute('aria-label', monthLabel.format(utcDate(key + '-01')));
        button.setAttribute('aria-pressed', String(key === month));
        if (key === currentMonth) button.setAttribute('aria-current', 'date');
        else button.removeAttribute('aria-current');
      }
    }

    function closePicker(restoreFocus = false) {
      if (!pickerListeners) return;
      pickerListeners.abort();
      pickerListeners = undefined;
      pickerTrigger.setAttribute('aria-expanded', 'false');
      pickerPopover.inert = true;
      if (restoreFocus) pickerTrigger.focus({ preventScroll: true });
    }

    function openPicker() {
      pickerYear = Number(month.slice(0, 4));
      renderPicker();
      pickerListeners = new AbortController();
      const { signal } = pickerListeners;
      document.addEventListener('pointerdown', event => {
        if (!picker.contains(event.target as Node)) closePicker();
      }, { signal });
      document.addEventListener('daybook:before-swap', () => closePicker(), { signal });
      pickerTrigger.setAttribute('aria-expanded', 'true');
      pickerPopover.inert = false;
      pickerMonths[Number(month.slice(5)) - 1]?.focus({ preventScroll: true });
    }

    function renderGrid() {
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
        const posts = articlesByDay.get(key) || [];
        const button = document.createElement('button');
        button.className = 'calendar-day';
        button.type = 'button';
        button.disabled = key.length !== 10;
        button.dataset.calendarDay = key;
        button.toggleAttribute('data-outside-month', monthOf(key) !== month);
        button.toggleAttribute('data-has-articles', posts.length > 0);
        button.setAttribute('aria-label', dateLabel.format(date));
        button.setAttribute('aria-controls', panel.id);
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
        const cell = document.createElement('div');
        cell.className = 'calendar-cell';
        cell.append(button);
        days.append(cell);

        if (day < 8 - first.getUTCDay()) {
          const name = document.createElement('span');
          name.textContent = weekdayLabel.format(date);
          weekdayNames.append(name);
        }
      }
      weekdays.replaceChildren(weekdayNames);
      grid.replaceChildren(days);
    }

    async function showArticleBodies(posts: CalendarArticle[], entries: HTMLElement[]) {
      const controller = new AbortController();
      articleLoad = controller;
      articleLoading.hidden = false;
      panelPosts.setAttribute('aria-busy', 'true');
      const bodies = await Promise.all(posts.map((post, index) =>
        loadCalendarArticle(post.url, index, controller.signal).catch(() => null),
      ));
      if (controller.signal.aborted || !panelPosts.isConnected) return;

      articleLoading.hidden = true;
      panelPosts.removeAttribute('aria-busy');
      articleError.hidden = bodies.every(Boolean);
      bodies.forEach((body, index) => {
        if (body) entries[index]!.append(body);
      });
      document.dispatchEvent(new Event('daybook:article-content-swapped'));
    }

    function renderPanel(activeDay: string) {
      articleLoad?.abort();
      articleLoad = undefined;
      articleLoading.hidden = true;
      articleError.hidden = true;
      panelPosts.removeAttribute('aria-busy');
      const hadArticleBodies = Boolean(panelPosts.querySelector('.post-content'));
      workspace.toggleAttribute('data-panel-open', Boolean(activeDay));
      panel.inert = !activeDay;
      if (!activeDay) {
        if (hadArticleBodies) {
          panelPosts.replaceChildren();
          document.dispatchEvent(new Event('daybook:article-content-swapped'));
        }
        return;
      }

      const articlesForDay = articlesByDay.get(activeDay) || [];
      const format = compact.matches ? compactDateLabel : dateLabel;
      panelHeading.textContent = format.format(utcDate(activeDay));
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
          summary.className = 'calendar-article-summary';
          summary.textContent = post.summary;
          article.append(summary);
        }
        return article;
      });
      panelPosts.replaceChildren(...entries);
      panelBody.scrollTop = 0;
      if (hadArticleBodies) document.dispatchEvent(new Event('daybook:article-content-swapped'));
      if (compact.matches && entries.length) void showArticleBodies(articlesForDay, entries);
    }

    function renderSelection() {
      const activeDay = selectedDay || (compact.matches ? defaultDay() : '');
      for (const button of grid.querySelectorAll<HTMLButtonElement>('[data-calendar-day]')) {
        button.setAttribute('aria-expanded', String(button.dataset.calendarDay === activeDay));
        button.tabIndex = button.dataset.calendarDay === focusDay ? 0 : -1;
      }
      renderPanel(activeDay);
    }

    function render() {
      articlesByDay.clear();
      for (const article of articles) {
        if (tag && !article.tagIDs?.includes(tag)) continue;
        const posts = articlesByDay.get(article.date);
        if (posts) posts.push(article);
        else articlesByDay.set(article.date, [article]);
      }
      for (const button of tagButtons) button.setAttribute('aria-pressed', String(button.dataset.calendarTag === tag));
      tagToggle.toggleAttribute('data-filter-active', Boolean(tag));
      renderMonthControls();
      renderGrid();
      renderSelection();
    }

    function findDay(key: string) {
      return grid.querySelector<HTMLButtonElement>('[data-calendar-day="' + key + '"]:enabled');
    }

    function changeMonth(nextMonth: string) {
      month = nextMonth;
      selectedDay = '';
      focusDay = defaultDay();
      render();
      saveState();
    }

    function selectTag(nextTag: string) {
      tag = tag === nextTag ? '' : nextTag;
      render();
      saveState();
    }

    function closePanel() {
      focusDay = selectedDay;
      selectedDay = '';
      renderSelection();
      saveState();
      findDay(focusDay)?.focus({ preventScroll: true });
    }

    page.addEventListener('click', event => {
      const button = (event.target as Element).closest<HTMLButtonElement>('button');
      if (!button) return;
      const { calendarTag, calendarShift, calendarDay, calendarYearShift, calendarPickMonth } = button.dataset;
      if (button === pickerTrigger) {
        if (pickerListeners) closePicker(true);
        else openPicker();
      } else if (calendarYearShift) {
        pickerYear += Number(calendarYearShift);
        renderPicker();
        if (button.disabled) pickerMonths[0]?.focus({ preventScroll: true });
      } else if (calendarPickMonth) {
        const nextMonth = pickerMonthKey(calendarPickMonth);
        closePicker(true);
        if (nextMonth !== month) changeMonth(nextMonth);
      } else if (calendarTag !== undefined) {
        selectTag(calendarTag);
      } else if (calendarDay) {
        if (compact.matches && calendarDay === selectedDay) return;
        selectedDay = focusDay = calendarDay;
        const nextMonth = monthOf(calendarDay);
        const restoreDayFocus = nextMonth !== month && document.activeElement === button;
        if (nextMonth === month) {
          renderSelection();
        } else {
          month = nextMonth;
          render();
        }
        saveState();
        if (!compact.matches) closeButton.focus({ preventScroll: true });
        else if (restoreDayFocus) findDay(calendarDay)?.focus({ preventScroll: true });
      } else if (calendarShift) {
        changeMonth(shiftedMonth(Number(calendarShift)));
      } else if (button.hasAttribute('data-calendar-today')) {
        changeMonth(currentMonth);
      } else if (button === closeButton) {
        closePanel();
      }
    });

    tagSheet.addEventListener('click', event => {
      const button = (event.target as Element).closest<HTMLButtonElement>('[data-calendar-tag]');
      if (button) selectTag(button.dataset.calendarTag!);
    });

    picker.addEventListener('focusout', event => {
      if (event.relatedTarget instanceof Node && !picker.contains(event.relatedTarget)) closePicker();
    });
    pickerPopover.addEventListener('keydown', event => {
      const offset = pickerOffsets[event.key];
      const index = pickerMonths.indexOf(event.target as HTMLButtonElement);
      if (!offset || index < 0) return;
      const next = pickerMonths[index + offset];
      if (!next) return;
      event.preventDefault();
      next.focus({ preventScroll: true });
    });
    page.addEventListener('keydown', event => {
      if (event.key === 'Escape' && pickerListeners) {
        event.preventDefault();
        event.stopPropagation();
        closePicker(true);
        return;
      }
      if (event.key === 'Escape' && selectedDay && !compact.matches) {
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

    function updateLayout() {
      if (!compact.matches && document.body.classList.contains('is-calendar-tags-overlay-open')) {
        window.daybookCloseMobileOverlays?.();
      }
      renderSelection();
    }
    compact.addEventListener('change', updateLayout);
    document.addEventListener('daybook:before-swap', () => {
      articleLoad?.abort();
      compact.removeEventListener('change', updateLayout);
    }, { once: true });

    render();
    page.setAttribute('data-calendar-ready', '');
  }

  document.addEventListener('daybook:page-load', initCalendar);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initCalendar, { once: true });
  else initCalendar();
})();
