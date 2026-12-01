const DAY_MS = 86_400_000;
const units = ["year", "month", "day"] as const;
type Unit = (typeof units)[number];

export interface TimelineRange {
  first: number;
  last: number;
}

export interface TimelineSelection {
  cutoff: number | null;
  unit: Unit | null;
}

function isoDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

export function graphCalendarDay(value: unknown): number | null {
  // Keep the authored calendar day in timestamps with an explicit offset.
  if (typeof value !== "string") return null;
  const date = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const day = Date.parse(`${date}T00:00:00Z`) / DAY_MS;
  return Number.isFinite(day) && isoDay(day) === date ? day : null;
}

function periodAt(day: number, unit: Unit): number {
  if (unit === "day") return day;
  const date = new Date(day * DAY_MS);
  const year = date.getUTCFullYear();
  return unit === "year" ? year : year * 12 + date.getUTCMonth();
}

function periodEnd(period: number, unit: Unit): number {
  if (unit === "day") return period;
  const date = new Date(0);
  if (unit === "year") date.setUTCFullYear(period + 1, 0, 0);
  else date.setUTCFullYear(Math.floor(period / 12), period % 12 + 1, 0);
  return date.getTime() / DAY_MS;
}

function initialUnit({ first, last }: TimelineRange): Unit {
  if (last - first <= 90) return "day";
  return periodAt(last, "month") - periodAt(first, "month") <= 36 ? "month" : "year";
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const TICKS_PER_WIDTH = 28;
const TICK_BUFFER = 20;
const TICK_SHOULDER = 0.07;
const TICK_SLOPE = Math.hypot(1, TICK_SHOULDER) - TICK_SHOULDER;
const keySteps = new Map([
  ["ArrowLeft", -1], ["ArrowDown", -1], ["ArrowRight", 1], ["ArrowUp", 1],
  ["PageDown", -10], ["PageUp", 10],
]);

function span(className: string, text = ""): HTMLSpanElement {
  const element = document.createElement("span");
  element.className = className;
  element.textContent = text;
  return element;
}

function createDateReadout() {
  const element = document.createElement("time");
  element.className = "graph-timeline-date";
  const slots = Array.from("0000-00-00", (character) => {
    const slot = span(character === "-" ? "graph-timeline-dash" : "graph-timeline-digit");
    const glyph = span("graph-timeline-glyph", character);
    slot.append(glyph);
    element.append(slot);
    return { slot, glyph };
  });

  function stopRolls(container: HTMLElement) {
    for (const animation of container.getAnimations({ subtree: true })) {
      animation.onfinish = null;
      animation.cancel();
    }
  }

  function snapshot(glyph: HTMLSpanElement) {
    const { transform, opacity, filter } = getComputedStyle(glyph);
    return { glyph, pose: { transform, opacity: Number(opacity), filter } };
  }

  function settle() {
    stopRolls(element);
    for (const { slot, glyph } of slots)
      if (slot.childElementCount > 1) slot.replaceChildren(glyph);
  }

  function show(day: number, direction: number, animate: boolean) {
    const date = isoDay(day);
    element.dateTime = date;
    if (!animate) settle();
    slots.forEach((digit, index) => {
      const value = date[index]!;
      if (digit.glyph.textContent === value) return;
      if (!animate) {
        digit.glyph.textContent = value;
        return;
      }

      const current = snapshot(digit.glyph);
      const previousGlyph = digit.glyph.previousElementSibling as HTMLSpanElement | null;
      const previous = previousGlyph ? snapshot(previousGlyph) : null;
      const returning = previous?.glyph.textContent === value ? previous : null;
      // Reuse a returning numeral's painted position during a reversal.
      const outgoing = !returning && previous && previous.pose.opacity > current.pose.opacity
        ? previous : current;
      const incoming = returning?.glyph ?? span("graph-timeline-glyph", value);
      stopRolls(digit.slot);
      digit.glyph = incoming;
      digit.slot.replaceChildren(outgoing.glyph, incoming);
      outgoing.glyph.animate([
        outgoing.pose,
        { opacity: outgoing.pose.opacity * 0.64, filter: "blur(0.16em)", offset: 0.38 },
        { opacity: outgoing.pose.opacity * 0.24, filter: "blur(0.21em)", offset: 0.67 },
        { transform: `translateY(${-direction * 53}%)`, opacity: 0, filter: "blur(0.23em)" },
      ], { duration: 210, easing: "cubic-bezier(0.36, 0.06, 0.34, 1)", fill: "forwards" })
        .onfinish = () => outgoing.glyph.remove();

      const sharp = { transform: "translateY(0)", opacity: 1, filter: "blur(0)" };
      const easing = "cubic-bezier(0.25, 0.12, 0.34, 1)";
      if (returning) {
        incoming.animate([returning.pose, sharp], { duration: 190, easing });
        return;
      }
      incoming.animate([
        { transform: `translateY(${direction * 55}%)`, opacity: 0, filter: "blur(0.23em)" },
        { opacity: 0.36, filter: "blur(0.17em)", offset: 0.4 },
        { opacity: 0.83, filter: "blur(0.064em)", offset: 0.68 },
        { transform: `translateY(${-direction * 7}%)`, opacity: 1, filter: "blur(0.012em)", offset: 0.84 },
        sharp,
      ], { duration: 260, easing });
    });
  }

  return { element, show, settle };
}

export function createGraphTimeline(
  button: HTMLButtonElement,
  selection: TimelineSelection,
  change: () => void,
) {
  const english = document.documentElement.lang.toLowerCase().startsWith("en");
  const copy = english
    ? { cutoff: "Article cutoff date", scale: "Timeline unit", year: "Year", month: "Month", day: "Day", empty: "No dated articles" }
    : { cutoff: "文章截止日期", scale: "时间轴单位", year: "年", month: "月", day: "日", empty: "图谱中没有带日期的文章" };
  const format = new Intl.DateTimeFormat(english ? "en" : "zh-CN", { dateStyle: "long", timeZone: "UTC" });
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const element = document.createElement("div");
  element.id = "graph-timeline";
  element.className = "graph-timeline";
  element.hidden = true;
  button.disabled = true;
  button.setAttribute("aria-controls", element.id);
  button.setAttribute("aria-expanded", "false");
  const track = document.createElement("div");
  track.className = "graph-timeline-track";
  track.tabIndex = 0;
  track.setAttribute("role", "slider");
  track.setAttribute("aria-label", copy.cutoff);
  const marks = span("graph-timeline-ticks");
  marks.setAttribute("aria-hidden", "true");
  const ticks = Array.from({ length: TICK_BUFFER * 2 + 1 }, () => span("graph-timeline-tick"));
  marks.append(...ticks);
  const pin = span("graph-timeline-pin");
  pin.setAttribute("aria-hidden", "true");
  const date = createDateReadout();
  pin.append(date.element, span("graph-timeline-stem"));
  track.append(marks, pin);
  const scale = document.createElement("div");
  scale.className = "graph-timeline-units";
  scale.setAttribute("role", "group");
  scale.setAttribute("aria-label", copy.scale);
  const scaleButtons = units.map((unit) => {
    const control = document.createElement("button");
    control.type = "button";
    control.textContent = copy[unit];
    control.onclick = () => setUnit(unit);
    return control;
  });
  scale.append(...scaleButtons);
  element.append(track, scale);

  let range: TimelineRange | null = null;
  let firstPeriod = 0, lastPeriod = 0;
  let position = 0, spacing = 1, width = 0, frame = 0;

  function paintTicks() {
    const anchor = Math.floor(position);
    ticks.forEach((tick, index) => {
      const period = anchor + index - TICK_BUFFER;
      tick.hidden = period < firstPeriod || period > lastPeriod;
      if (tick.hidden) return;
      const offset = (period - position) * spacing / TICKS_PER_WIDTH;
      const distance = Math.hypot(offset * 2, TICK_SHOULDER) - TICK_SHOULDER;
      const height = 1 - 0.78 * Math.min(1, distance / TICK_SLOPE);
      tick.style.transform = `translate3d(${width * (0.5 + offset)}px, 0, 0) translateX(-50%)`;
      tick.style.height = `calc(var(--timeline-tick-height) * ${height})`;
    });
  }

  const resize = new ResizeObserver(() => {
    if (element.hidden) return;
    width = track.clientWidth;
    paintTicks();
  });
  resize.observe(track);

  function animateTicks(target: number, zoom = 0) {
    cancelAnimationFrame(frame);
    frame = 0;
    if (motion.matches || (position === target && spacing === 1 && zoom === 0)) {
      position = target;
      spacing = 1;
      paintTicks();
      return;
    }
    const start = performance.now();
    const from = position;
    const fromSpacing = spacing;
    function update(time: number) {
      const progress = clamp((time - start) / 260, 0, 1);
      const remaining = (1 - progress) ** 3;
      position = target + (from - target) * remaining;
      const zoomOffset = zoom * Math.sin(Math.PI * progress) ** 2;
      spacing = clamp(1 + (fromSpacing - 1) * remaining + zoomOffset, 0.72, 1.34);
      paintTicks();
      frame = progress < 1 ? requestAnimationFrame(update) : 0;
    }
    update(start);
  }

  function showDate(day: number, direction = 0) {
    track.setAttribute("aria-valuenow", String(day));
    track.setAttribute("aria-valuetext", format.format(day * DAY_MS));
    date.show(day, direction, direction !== 0 && !motion.matches);
  }

  function updateUnits() {
    const unit = selection.unit!;
    firstPeriod = periodAt(range!.first, unit);
    lastPeriod = periodAt(range!.last, unit);
    scaleButtons.forEach((control, index) =>
      control.setAttribute("aria-pressed", String(units[index] === unit)),
    );
  }

  function select(day: number) {
    if (selection.cutoff === null || selection.cutoff === day) return;
    const direction = Math.sign(day - selection.cutoff);
    selection.cutoff = day;
    showDate(day, direction);
    change();
  }

  function selectPeriod(period: number) {
    const unit = selection.unit!;
    // Keep the exact cutoff when the selected period has not changed.
    if (period === periodAt(selection.cutoff!, unit)) return;
    select(clamp(periodEnd(period, unit), range!.first, range!.last));
  }

  function setUnit(unit: Unit) {
    if (selection.cutoff === null || unit === selection.unit) return;
    const finer = units.indexOf(unit) > units.indexOf(selection.unit!);
    const offset = clamp(position - periodAt(selection.cutoff, selection.unit!), -0.5, 0.5);
    selection.unit = unit;
    updateUnits();
    drag = null;
    const target = periodAt(selection.cutoff, unit);
    position = target + offset;
    animateTicks(target, finer ? 0.25 : -0.23);
  }

  function changeUnit(direction: number) {
    const index = units.indexOf(selection.unit!);
    setUnit(units[clamp(index + direction, 0, units.length - 1)]!);
  }

  function showSelection() {
    element.hidden = selection.cutoff === null;
    button.setAttribute("aria-expanded", String(!element.hidden));
    if (element.hidden) return;
    updateUnits();
    width = track.clientWidth;
    position = periodAt(selection.cutoff!, selection.unit!);
    spacing = 1;
    paintTicks();
    showDate(selection.cutoff!);
  }

  function setRange(next: TimelineRange | null) {
    range = next;
    button.disabled = !next;
    button.setAttribute("data-tooltip", next ? button.getAttribute("aria-label") || "" : copy.empty);
    if (next) {
      selection.unit ??= initialUnit(next);
      track.setAttribute("aria-valuemin", String(next.first));
      track.setAttribute("aria-valuemax", String(next.last));
    } else selection.cutoff = null;
    showSelection();
  }

  interface Contact { x: number; y: number }
  const contacts = new Map<number, Contact>();
  let drag: { id: number; x: number; from: number; direction: number; moved: boolean } | null = null;
  let pinch = 0;
  const pitch = () => Math.max(1, width) * spacing / TICKS_PER_WIDTH;
  function pinchDistance() {
    const [a, b] = contacts.values();
    return a && b ? Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)) : 0;
  }

  track.onpointerdown = (event) => {
    if (event.button !== 0 || contacts.size === 2) return;
    event.preventDefault();
    track.setPointerCapture(event.pointerId);
    contacts.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (contacts.size === 2) {
      drag = null;
      pinch = pinchDistance();
      animateTicks(periodAt(selection.cutoff!, selection.unit!));
      return;
    }
    track.focus({ preventScroll: true });
    cancelAnimationFrame(frame);
    frame = 0;
    const fromPin = pin.contains(event.target as Node);
    drag = { id: event.pointerId, x: event.clientX, from: position, direction: fromPin ? 1 : -1, moved: false };
  };
  track.onpointermove = (event) => {
    if (!contacts.has(event.pointerId)) return;
    contacts.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch) {
      const distance = pinchDistance();
      const ratio = distance / pinch;
      if (ratio > 1.3 || ratio < 1 / 1.3) {
        changeUnit(ratio > 1 ? 1 : -1);
        pinch = distance;
      }
      return;
    }
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 3) return;
    drag.moved = true;
    position = clamp(drag.from + drag.direction * dx / pitch(), firstPeriod, lastPeriod);
    paintTicks();
    selectPeriod(Math.round(position));
  };
  function endPointer(event: PointerEvent) {
    if (!contacts.delete(event.pointerId)) return;
    if (pinch) {
      pinch = 0;
      return;
    }
    if (!drag || drag.id !== event.pointerId) return;
    if (!drag.moved && drag.direction === -1 && event.type === "pointerup") {
      const offset = event.clientX - track.getBoundingClientRect().left - width / 2;
      selectPeriod(clamp(Math.round(position + offset / pitch()), firstPeriod, lastPeriod));
    }
    drag = null;
    animateTicks(periodAt(selection.cutoff!, selection.unit!));
  }
  track.onpointerup = endPointer;
  track.onpointercancel = endPointer;
  track.onlostpointercapture = endPointer;

  let wheelDelta = 0, lastWheel = -Infinity, lastStep = -Infinity;
  element.addEventListener("wheel", (event) => {
    if (!event.deltaY || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? width : 1);
    if (event.timeStamp - lastWheel > 180 || Math.sign(wheelDelta) !== Math.sign(delta)) wheelDelta = 0;
    lastWheel = event.timeStamp;
    wheelDelta += delta;
    if (Math.abs(wheelDelta) < 32 || lastWheel - lastStep < 180) return;
    changeUnit(delta < 0 ? 1 : -1);
    wheelDelta = 0;
    lastStep = lastWheel;
  }, { passive: false });

  track.onkeydown = (event) => {
    if (selection.cutoff === null) return;
    const unit = selection.unit!;
    const period = periodAt(selection.cutoff, unit);
    const step = keySteps.get(event.key);
    if (event.key === "Home" || event.key === "End") select(event.key === "Home" ? range!.first : range!.last);
    else if (step !== undefined) selectPeriod(clamp(period + step, firstPeriod, lastPeriod));
    else return;
    event.preventDefault();
    animateTicks(periodAt(selection.cutoff, unit));
  };

  function stopMotion() {
    cancelAnimationFrame(frame);
    frame = 0;
    date.settle();
  }

  function clearPointers() {
    const ids = [...contacts.keys()];
    contacts.clear();
    drag = null;
    pinch = 0;
    for (const id of ids)
      if (track.hasPointerCapture(id)) track.releasePointerCapture(id);
  }

  function motionChanged() {
    if (!motion.matches || selection.cutoff === null) return;
    stopMotion();
    animateTicks(periodAt(selection.cutoff, selection.unit!));
  }
  motion.addEventListener("change", motionChanged);

  function close() {
    if (selection.cutoff === null) return;
    stopMotion();
    clearPointers();
    selection.cutoff = null;
    showSelection();
    button.focus({ preventScroll: true });
    change();
  }

  return {
    element,
    setRange,
    get open() { return !element.hidden; },
    close,
    toggle() {
      if (selection.cutoff !== null) close();
      else if (range) {
        selection.cutoff = range.last;
        showSelection();
        track.focus({ preventScroll: true });
        change();
      }
    },
    destroy() {
      stopMotion();
      clearPointers();
      resize.disconnect();
      motion.removeEventListener("change", motionChanged);
    },
  };
}
