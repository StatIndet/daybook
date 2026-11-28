const mobileViewport = window.matchMedia("(max-width: 960px)");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const scrollDirectionThreshold = 8;

let initialized = false;
let frame = 0;
let lastDirectionY = 0;
let mobileUI: HTMLElement | null = null;
let mobileProgress: HTMLElement | null = null;
let mobilePercentage: HTMLElement | null = null;
let mobileJumps: HTMLElement | null = null;
let desktopPercentages: NodeListOf<HTMLElement>;
let progressCircles: NodeListOf<SVGElement>;

const noteResize = new ResizeObserver(requestUpdate);

export function initReadingControls() {
  if (!initialized) {
    window.addEventListener("scroll", requestUpdate, { passive: true });
    window.addEventListener("resize", requestUpdate);
    window.visualViewport?.addEventListener("scroll", requestUpdate, { passive: true });
    window.visualViewport?.addEventListener("resize", requestUpdate);
    document.addEventListener("daybook:reader-mode-change", requestUpdate);
    document.addEventListener("click", handleJump);
    initialized = true;
  }

  noteResize.disconnect();
  const note = document.querySelector<HTMLElement>('body[data-page-kind="note"] .note');
  mobileUI = document.querySelector<HTMLElement>("[data-mobile-reading-ui]");
  mobileProgress = mobileUI?.querySelector<HTMLElement>('[role="progressbar"]') ?? null;
  mobilePercentage = mobileUI?.querySelector<HTMLElement>("[data-mobile-progress-text]") ?? null;
  mobileJumps = mobileUI?.querySelector<HTMLElement>(".mobile-reading-jumps") ?? null;
  desktopPercentages = document.querySelectorAll("[data-desktop-progress-text]");
  progressCircles = document.querySelectorAll("[data-progress-circle]");
  lastDirectionY = Math.max(0, window.scrollY);
  setExpanded(false);

  if (note) {
    noteResize.observe(note);
    requestUpdate();
  }
}

function handleJump(event: MouseEvent) {
  const button = (event.target as Element).closest<HTMLButtonElement>(
    ".back-to-top-btn, .go-to-bottom-btn, .reading-progress-btn, .mobile-reading-jump"
  );
  if (!button) return;

  const behavior = reducedMotion.matches ? "instant" : "smooth";
  if (button.matches(".back-to-top-btn, .mobile-top-btn")) {
    window.scrollTo({ top: 0, behavior });
    return;
  }

  // The desktop outline's end shortcut targets the last heading.
  if (!button.matches(".mobile-bottom-btn")) {
    const headings = document.querySelectorAll(".post-content :is(h1, h2, h3, h4, h5, h6)");
    const lastHeading = headings[headings.length - 1];
    if (lastHeading) {
      lastHeading.scrollIntoView({ block: "start", behavior });
      return;
    }
  }
  window.scrollTo({ top: document.documentElement.scrollHeight, behavior });
}

function requestUpdate() {
  if (frame || !mobileUI) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    updateReadingControls();
  });
}

function setExpanded(expanded: boolean) {
  mobileUI?.classList.toggle("is-expanded", expanded);
  if (mobileJumps) mobileJumps.inert = !expanded;
}

function updateReadingControls() {
  if (!mobileUI || !mobileProgress || !mobilePercentage) return;

  const root = document.documentElement;
  const range = Math.max(0, root.scrollHeight - root.clientHeight);
  const scrollY = Math.max(0, Math.min(range, window.scrollY));
  const progress = range > 0 ? (scrollY / range) * 100 : 0;
  const roundedProgress = Math.round(progress);
  const progressText = `${roundedProgress}%`;

  desktopPercentages.forEach(element => {
    if (element.textContent !== progressText) element.textContent = progressText;
  });
  const circumference = 62.8318;
  progressCircles.forEach(circle => {
    circle.style.strokeDashoffset = String(circumference * (1 - roundedProgress / 100));
  });

  if (!mobileViewport.matches || scrollY === 0) {
    setExpanded(false);
    lastDirectionY = scrollY;
  } else if (Math.abs(scrollY - lastDirectionY) >= scrollDirectionThreshold) {
    // An upward swipe moves the article content up and increases scrollY.
    setExpanded(scrollY > lastDirectionY);
    lastDirectionY = scrollY;
  }

  mobileProgress.style.setProperty("--mobile-reading-progress", `${progress}%`);
  if (mobilePercentage.textContent !== progressText) {
    mobilePercentage.textContent = progressText;
    mobileProgress.setAttribute("aria-valuenow", String(roundedProgress));
  }

  const viewport = window.visualViewport;
  if (viewport && mobileViewport.matches) {
    const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
    mobileUI.style.setProperty("--mobile-reading-viewport-bottom", `${inset}px`);
  }
}
