import { mountElasticSlider } from "./elastic-slider";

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
const TIMELINE_SHOWN = { opacity: 1, transform: "translateY(0) scale(1)" };
const TIMELINE_DISMISSED = { opacity: 0, transform: "translateY(14px) scale(0.96)" };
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
  element.inert = true;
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
  const unitSlider = document.createElement("div");
  unitSlider.className = "graph-timeline-unit-slider";
  unitSlider.setAttribute("aria-label", copy.scale);
  const scale = mountElasticSlider(unitSlider, units.map(unit => copy[unit]), motion, index => setUnit(units[index]!));
  element.append(track, unitSlider);

  let range: TimelineRange | null = null;
  let firstPeriod = 0, lastPeriod = 0;
  let position = 0, spacing = 1, width = 0, frame = 0;
  let presentation: Animation | undefined;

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

  function animateTicks(target: number, zoom = 0, duration = 260) {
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
      const progress = clamp((time - start) / duration, 0, 1);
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
    clearWheel();
    clearTickDrag();
    const target = periodAt(selection.cutoff, unit);
    position = target + offset;
    animateTicks(target, finer ? 0.25 : -0.23);
  }

  function stopPresentation() {
    if (!presentation) return;
    presentation.onfinish = null;
    presentation.cancel();
    presentation = undefined;
  }

  function present(open: boolean, animate: boolean) {
    element.inert = !open;
    button.setAttribute("aria-expanded", String(open));
    if (!animate || motion.matches) {
      stopPresentation();
      element.hidden = !open;
      return;
    }

    let from = open ? TIMELINE_DISMISSED : TIMELINE_SHOWN;
    if (presentation) {
      const style = getComputedStyle(element);
      from = { opacity: Number(style.opacity), transform: style.transform };
      stopPresentation();
    }
    element.hidden = false;
    const to = open ? TIMELINE_SHOWN : TIMELINE_DISMISSED;
    const remaining = Math.max(0.25, Math.abs(to.opacity - from.opacity));
    const animation = element.animate([from, to], {
      duration: (open ? 240 : 175) * remaining,
      easing: open ? "ease-out" : "ease-in",
      fill: "both",
    });
    presentation = animation;
    animation.onfinish = () => {
      if (presentation !== animation) return;
      element.hidden = !open;
      stopPresentation();
    };
  }

  function showSelection(animate = false) {
    const open = selection.cutoff !== null;
    present(open, animate);
    if (!open) return;
    updateUnits();
    scale.reset(units.indexOf(selection.unit!));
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

  let drag: { id: number; x: number; from: number; pitch: number; moved: boolean } | null = null;
  marks.onpointerdown = (event) => {
    if (event.button !== 0 || !event.isPrimary || drag) return;
    event.preventDefault();
    marks.setPointerCapture(event.pointerId);
    track.focus({ preventScroll: true });
    clearWheel();
    cancelAnimationFrame(frame);
    frame = 0;
    const pitch = Math.max(1, track.getBoundingClientRect().width) * spacing / TICKS_PER_WIDTH;
    drag = { id: event.pointerId, x: event.clientX, from: position, pitch, moved: false };
  };
  marks.onpointermove = (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 3) return;
    drag.moved = true;
    position = clamp(drag.from - dx / drag.pitch, firstPeriod, lastPeriod);
    paintTicks();
    selectPeriod(Math.round(position));
  };
  function endPointer(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return;
    drag = null;
    animateTicks(periodAt(selection.cutoff!, selection.unit!));
  }
  marks.onpointerup = endPointer;
  marks.onpointercancel = endPointer;
  marks.onlostpointercapture = endPointer;

  function clearTickDrag() {
    const pointer = drag?.id;
    drag = null;
    if (pointer !== undefined && marks.hasPointerCapture(pointer)) marks.releasePointerCapture(pointer);
  }

  let wheelPosition: number | null = null;
  let wheelTimer = 0;
  function clearWheel() {
    window.clearTimeout(wheelTimer);
    wheelPosition = null;
    wheelTimer = 0;
  }

  track.addEventListener("wheel", (event) => {
    if (selection.cutoff === null || drag || event.ctrlKey || event.metaKey) return;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (!delta) return;
    event.preventDefault();
    const steps = event.deltaMode === 1 ? delta / 3 : event.deltaMode === 2 ? delta * 5 : delta / 120;
    const start = wheelPosition ?? periodAt(selection.cutoff, selection.unit!);
    wheelPosition = clamp(start + steps, firstPeriod, lastPeriod);
    const nearest = Math.round(wheelPosition);
    selectPeriod(nearest);
    animateTicks(motion.matches ? nearest : wheelPosition, 0, 135);
    window.clearTimeout(wheelTimer);
    wheelTimer = window.setTimeout(() => {
      clearWheel();
      if (selection.cutoff !== null) animateTicks(periodAt(selection.cutoff, selection.unit!), 0, 155);
    }, 115);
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
    clearWheel();
    clearTickDrag();
    animateTicks(periodAt(selection.cutoff, unit));
  };

  function stopMotion() {
    cancelAnimationFrame(frame);
    frame = 0;
    clearWheel();
    date.settle();
  }

  function motionChanged() {
    if (!motion.matches) return;
    if (presentation) present(selection.cutoff !== null, false);
    if (selection.cutoff === null) return;
    stopMotion();
    animateTicks(periodAt(selection.cutoff, selection.unit!));
  }
  motion.addEventListener("change", motionChanged);

  function close() {
    if (selection.cutoff === null) return;
    stopMotion();
    clearTickDrag();
    scale.stop();
    selection.cutoff = null;
    showSelection(true);
    button.focus({ preventScroll: true });
    change();
  }

  return {
    element,
    setRange,
    get open() { return selection.cutoff !== null; },
    close,
    toggle() {
      if (selection.cutoff !== null) close();
      else if (range) {
        selection.cutoff = range.last;
        showSelection(true);
        track.focus({ preventScroll: true });
        change();
      }
    },
    destroy() {
      stopPresentation();
      stopMotion();
      clearTickDrag();
      scale.destroy();
      resize.disconnect();
      motion.removeEventListener("change", motionChanged);
    },
  };
}
