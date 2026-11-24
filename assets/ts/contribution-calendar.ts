interface Day {
  date: string;
  count: number;
  level: number;
}

interface Calendar {
  updatedAt: string;
  days: Day[];
}

async function loadCalendar(user: string): Promise<Calendar | null> {
  try {
    const response = await fetch(`/api/github-contributions?user=${encodeURIComponent(user)}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const calendar: Calendar = await response.json();
    if (!Number.isFinite(Date.parse(calendar.updatedAt)) ||
        !Array.isArray(calendar.days) || calendar.days.length === 0 || calendar.days.length > 54 * 7) return null;

    let previousDate: number | undefined;
    for (const day of calendar.days) {
      if (!day || typeof day.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day.date) ||
          !Number.isSafeInteger(day.count) || day.count < 0 ||
          !Number.isInteger(day.level) || day.level < 0 || day.level > 4) return null;
      const date = Date.parse(day.date);
      if (!Number.isFinite(date) || (previousDate !== undefined && date - previousDate !== 86_400_000)) return null;
      previousDate = date;
    }
    return calendar;
  } catch {
    return null;
  }
}

function updateCalendar(panel: HTMLElement, calendar: Calendar): void {
  if (!panel.isConnected || Date.parse(calendar.updatedAt) <= Date.parse(panel.dataset.calendarUpdated || "")) return;
  const grid = panel.querySelector<HTMLElement>(".github-calendar");
  const summary = panel.querySelector("[data-calendar-summary]");
  const scroll = panel.querySelector<HTMLElement>(".github-calendar-scroll");
  const key = panel.querySelector<HTMLElement>(".github-calendar-key");
  const firstDay = calendar.days[0];
  if (!grid || !summary || !scroll || !key || !firstDay) return;

  const cells = document.createDocumentFragment();
  const firstWeekday = new Date(firstDay.date).getUTCDay();
  for (let i = 0; i < firstWeekday; i++) {
    const cell = document.createElement("span");
    cell.setAttribute("aria-hidden", "true");
    cells.append(cell);
  }
  let total = 0;
  for (const day of calendar.days) {
    const cell = document.createElement("span");
    cell.className = "github-calendar-day";
    cell.dataset.level = String(day.level);
    cell.dataset.tooltip = `${day.date}: ${day.count}`;
    cells.append(cell);
    total += day.count;
  }
  const description = panel.lang === "en-US"
    ? `${total} contributions in the last year`
    : `${total} 次贡献（过去一年）`;
  grid.replaceChildren(cells);
  grid.setAttribute("aria-label", description);
  summary.textContent = description;
  panel.dataset.calendarUpdated = calendar.updatedAt;
  scroll.hidden = false;
  key.hidden = false;
}

function scrollCalendarWithWheel(event: WheelEvent): void {
  const { deltaMode, deltaX, deltaY } = event;
  if (!event.cancelable || event.ctrlKey || event.shiftKey || Math.abs(deltaX) >= Math.abs(deltaY)) return;

  const scroll = event.currentTarget as HTMLElement;
  const maxScroll = scroll.scrollWidth - scroll.clientWidth;
  const position = scroll.scrollLeft;
  // Let the page take over once the calendar reaches either edge.
  if (maxScroll <= 0 || (deltaY > 0 ? position >= maxScroll - 1 : position <= 1)) return;

  const unit = deltaMode === WheelEvent.DOM_DELTA_PAGE ? scroll.clientWidth
    : deltaMode === WheelEvent.DOM_DELTA_LINE ? 20 : 1;
  event.preventDefault();
  scroll.scrollLeft += deltaY * unit;
}

export function initContributionCalendars(): void {
  document.addEventListener("daybook:page-load", () => {
    for (const scroll of document.querySelectorAll<HTMLElement>(".github-calendar-scroll")) {
      scroll.addEventListener("wheel", scrollCalendarWithWheel, { passive: false });
    }

    const requests = new Map<string, Promise<Calendar | null>>();
    for (const panel of document.querySelectorAll<HTMLElement>("[data-calendar-user]")) {
      const user = panel.dataset.calendarUser?.toLowerCase();
      if (!user) continue;
      let request = requests.get(user);
      if (!request) {
        request = loadCalendar(user);
        requests.set(user, request);
      }
      void request.then(calendar => {
        if (calendar) updateCalendar(panel, calendar);
      });
    }
  });
}
