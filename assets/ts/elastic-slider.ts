const INSET = 6;
const THUMB_GAP = 4;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const rubber = (distance: number, limit: number) => limit * distance / (2 * limit + Math.abs(distance));

interface Spring {
  value: number;
  speed: number;
}

function step(spring: Spring, target: number, stiffness: number, damping: number, dt: number) {
  spring.speed += (stiffness * (target - spring.value) - damping * spring.speed) * dt;
  spring.value += spring.speed * dt;
}

function atRest(spring: Spring, target: number, tolerance = 0.002): boolean {
  return Math.abs(spring.value - target) < tolerance && Math.abs(spring.speed) < tolerance * 10;
}

function layer(className: string): HTMLSpanElement {
  const element = document.createElement("span");
  element.className = className;
  return element;
}

type SliderOption = string | { icon: SVGElement; label: () => string };

export function mountElasticSlider(
  element: HTMLElement,
  options: readonly SliderOption[],
  motion: MediaQueryList,
  change: (index: number) => void,
) {
  const last = options.length - 1;
  element.classList.add("elastic-slider");
  element.tabIndex = 0;
  element.setAttribute("role", "slider");
  element.setAttribute("aria-valuemin", "0");
  element.setAttribute("aria-valuemax", String(last));
  element.style.setProperty("--slider-inset", `${INSET}px`);

  const visual = layer("elastic-slider-visual");
  visual.setAttribute("aria-hidden", "true");
  const makeLabels = () => {
    const row = layer("elastic-slider-labels");
    for (const option of options) {
      const label = layer("elastic-slider-label");
      if (typeof option === "string") label.textContent = option;
      else label.append(option.icon.cloneNode(true));
      row.append(label);
    }
    return row;
  };
  const magnified = layer("elastic-slider-magnified");
  magnified.append(makeLabels());
  visual.append(layer("elastic-slider-bed"), makeLabels(), layer("elastic-slider-thumb"), magnified);
  element.append(visual);

  const thumb: Spring = { value: 0, speed: 0 };
  const lift: Spring = { value: 0, speed: 0 };
  const jelly: Spring = { value: 0, speed: 0 };
  const pull: Spring = { value: 0, speed: 0 };
  let selected = 0, target = 0, width = 0, height = 0, pitch = 0;
  let frame = 0, previousTime = 0, settling = false;
  let drag: {
    id: number; left: number; scale: number; start: number; lastX: number; lastTime: number;
    offset: number; speed: number; moved: boolean;
  } | null = null;

  function thumbBox() {
    const raised = clamp(lift.value, 0, 1.1);
    const stretch = clamp(jelly.value, -0.19, 0.24);
    const w = (pitch + 2 * (INSET - THUMB_GAP) + 10 * raised) * (1 + stretch);
    const h = (height - 2 * THUMB_GAP + 13 * raised) * (1 - 1.18 * stretch);
    return { left: INSET + (thumb.value + 0.5) * pitch - w / 2, w, h, raised };
  }

  function paint() {
    if (!width) return;
    const box = thumbBox();
    const style = visual.style;
    style.setProperty("--slider-thumb-left", `${box.left}px`);
    style.setProperty("--slider-thumb-width", `${box.w}px`);
    style.setProperty("--slider-thumb-height", `${box.h}px`);
    style.setProperty("--slider-lift", String(box.raised));
    style.setProperty("--slider-pull", `${pull.value}px`);
    style.setProperty("--slider-bed-x", String(1 + box.raised * 0.045 + Math.abs(pull.value) / width * 0.85));
    style.setProperty("--slider-bed-y", String(1 + box.raised * 0.045));
  }

  function measure(size: { width: number; height: number }) {
    width = size.width;
    height = size.height;
    pitch = (width - 2 * INSET) / options.length;
  }

  const resize = new ResizeObserver(([entry]) => {
    if (!entry) return;
    measure(entry.contentRect);
    paint();
  });
  resize.observe(element);

  function snap(position: number) {
    cancelAnimationFrame(frame);
    frame = 0;
    previousTime = 0;
    thumb.value = position;
    thumb.speed = 0;
    for (const spring of [lift, jelly, pull]) {
      spring.value = 0;
      spring.speed = 0;
    }
    settling = false;
    paint();
  }

  function advance(time: number) {
    frame = 0;
    const elapsed = previousTime ? Math.min((time - previousTime) / 1000, 1 / 30) : 1 / 60;
    previousTime = time;
    const count = Math.max(1, Math.ceil(elapsed * 180));
    const dt = elapsed / count;
    const following = drag?.moved;
    const stiffness = following ? 1450 : 540;
    const damping = following ? 58 : 31;
    const raised = drag || settling ? 1 : 0;
    let pullTarget = 0;
    for (let i = 0; i < count; i++) {
      const speed = Math.abs(thumb.speed);
      const acceleration = stiffness * (target - thumb.value) - damping * thumb.speed;
      const braking = Math.max(0, -acceleration * Math.sign(thumb.speed));
      const stretch = 0.26 * speed / (3 + speed);
      const squash = 0.2 * braking / (52 + braking) * (6 / (6 + speed));
      step(thumb, target, stiffness, damping, dt);
      step(jelly, stretch - squash, 225, 15, dt);
      step(lift, raised, 680, 43, dt);
      if (following && drag) {
        const pointer = (drag.lastX - drag.left) / drag.scale;
        const box = thumbBox();
        const left = Math.min(0, pointer, box.left);
        const right = Math.max(0, pointer - width, box.left + box.w - width);
        pullTarget = rubber(left + right, height * 0.48);
      }
      step(pull, pullTarget, 580, 38, dt);
    }

    if (settling && lift.value > 0.92 && Math.abs(thumb.value - target) < 0.12) settling = false;
    const resting = !settling && atRest(thumb, target) && atRest(lift, drag ? 1 : 0)
      && atRest(jelly, 0) && atRest(pull, pullTarget, 0.05);
    if (resting && !drag) {
      snap(target);
      return;
    }
    paint();
    if (resting) previousTime = 0;
    else frame = requestAnimationFrame(advance);
  }

  function update() {
    if (motion.matches) snap(clamp(target, 0, last));
    else if (!frame) frame = requestAnimationFrame(advance);
  }

  function updateValueText(index: number) {
    const option = options[index]!;
    element.setAttribute("aria-valuetext", typeof option === "string" ? option : option.label());
  }

  function select(index: number) {
    selected = index;
    target = index;
    element.setAttribute("aria-valuenow", String(index));
    updateValueText(index);
  }

  function commit(index: number) {
    const changed = selected !== index;
    select(index);
    update();
    if (changed) change(index);
  }

  function position(x: number) {
    return (x - INSET) / pitch - 0.5;
  }

  element.onpointerdown = (event) => {
    if (event.button !== 0 || !event.isPrimary || drag || pitch <= 0) return;
    const bounds = element.getBoundingClientRect();
    const scale = bounds.width / width;
    const point = position((event.clientX - bounds.left) / scale);
    const offset = point - thumb.value;
    drag = {
      id: event.pointerId, left: bounds.left, scale, start: event.clientX, lastX: event.clientX,
      lastTime: event.timeStamp, offset: Math.abs(offset) < 0.52 ? offset : 0, speed: 0, moved: false,
    };
    element.focus({ preventScroll: true });
    element.setPointerCapture(event.pointerId);
    settling = false;
    target = clamp(Math.round(point), 0, last);
    update();
  };

  element.onpointermove = (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    if (!drag.moved && Math.abs(event.clientX - drag.start) < 4) return;
    drag.moved = true;
    const dt = Math.max(1, event.timeStamp - drag.lastTime);
    const speed = (event.clientX - drag.lastX) * 1000 / (pitch * drag.scale * dt);
    drag.speed = dt > 100 ? 0 : drag.speed * 0.43 + clamp(speed, -14, 14) * 0.57;
    drag.lastX = event.clientX;
    drag.lastTime = event.timeStamp;
    const raw = position((event.clientX - drag.left) / drag.scale) - drag.offset;
    const bounded = clamp(raw, 0, last);
    target = bounded + rubber(raw - bounded, 0.34);
    update();
  };

  function endPointer(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return;
    const nearest = clamp(Math.round(target), 0, last);
    const projected = drag.moved && target >= 0 && target <= last && event.timeStamp - drag.lastTime < 95
      ? clamp(Math.round(target + 0.08 * drag.speed), Math.max(0, nearest - 1), Math.min(last, nearest + 1))
      : nearest;
    drag = null;
    settling = true;
    commit(event.type === "pointerup" ? projected : selected);
  }
  element.onpointerup = endPointer;
  element.onpointercancel = endPointer;
  element.onlostpointercapture = endPointer;

  element.onkeydown = (event) => {
    let index = selected;
    switch (event.key) {
      case "Home": index = 0; break;
      case "End": index = last; break;
      case "ArrowLeft":
      case "ArrowDown": index--; break;
      case "ArrowRight":
      case "ArrowUp": index++; break;
      default: return;
    }
    event.preventDefault();
    commit(clamp(index, 0, last));
  };

  function stop() {
    const pointer = drag?.id;
    drag = null;
    target = selected;
    if (pointer !== undefined && element.hasPointerCapture(pointer)) element.releasePointerCapture(pointer);
    snap(selected);
  }

  function reset(index: number) {
    select(index);
    const style = getComputedStyle(element);
    measure({ width: parseFloat(style.width), height: parseFloat(style.height) });
    stop();
  }

  function motionChanged() {
    if (motion.matches) update();
  }
  motion.addEventListener("change", motionChanged);
  select(0);

  return {
    element,
    reset,
    sync(index: number) {
      if (selected === index) updateValueText(index);
      else reset(index);
    },
    stop,
    destroy() {
      stop();
      resize.disconnect();
      motion.removeEventListener("change", motionChanged);
    },
  };
}
