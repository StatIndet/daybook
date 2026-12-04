import { closeSlidingDialog, showSlidingDialog } from "./sliding-dialog";

(function () {
  const overlayTargets = ["tags", "memo-filters", "calendar-tags", "search"];
  const overlayClass = (target: string) => `is-${target}-overlay-open`;
  const overlayClasses = overlayTargets.map(overlayClass);
  const activeOverlay = () => overlayTargets.find(target => document.body.classList.contains(overlayClass(target)));
  const getOpenOverlayDialog = () => document.querySelector<HTMLDialogElement>("#mobile-overlay-container dialog[open]");
  const mobileViewport = window.matchMedia("(max-width: 960px)");
  let overlayOpener: HTMLElement | null = null;
  function getDrawerToggle() {
    return document.getElementById("mobile-menu-toggle");
  }

  function getDrawer() {
    return document.getElementById("mobile-drawer");
  }

  function getDrawerMask() {
    return document.getElementById("mobile-drawer-mask");
  }

  function getOverlayMask() {
    return document.getElementById("mobile-overlay-mask");
  }

  function updateScrollLock() {
    var isDrawerOpen = document.body.classList.contains("is-mobile-drawer-open");
    const target = activeOverlay();

    const overlay = document.getElementById("mobile-overlay-container");
    overlay?.setAttribute("aria-hidden", String(!target));
    overlay?.querySelectorAll<HTMLElement>("[data-overlay-panel]").forEach(panel => {
      panel.inert = panel.dataset.overlayPanel !== target;
    });
    document.querySelectorAll<HTMLElement>("[data-mobile-overlay-target]").forEach(button => {
      button.setAttribute("aria-expanded", String(button.dataset.mobileOverlayTarget === target));
    });
    const desktopToolOpen = !mobileViewport.matches && (target === "search" || target === "tags");
    const main = document.querySelector<HTMLElement>(".page-frame main");
    if (main) main.inert = desktopToolOpen || target === "calendar-tags" || target === "memo-filters" ||
      (target === "tags" && document.body.dataset.pageKind === "memos");
    const footer = document.querySelector<HTMLElement>(".home-footer");
    if (footer) footer.inert = desktopToolOpen;

    if (isDrawerOpen || target) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
  }

  function setDrawerOpen(isOpen: boolean) {
    var drawerToggle = getDrawerToggle();
    var drawer = getDrawer();
    var drawerMask = getDrawerMask();

    var expanded = isOpen ? "true" : "false";
    if (drawerToggle) drawerToggle.setAttribute("aria-expanded", expanded);
    if (drawer) drawer.setAttribute("aria-hidden", !isOpen ? "true" : "false");
    if (drawerMask) drawerMask.setAttribute("aria-hidden", !isOpen ? "true" : "false");

    if (isOpen) {
      document.body.classList.add("is-mobile-drawer-open");
    } else {
      document.body.classList.remove("is-mobile-drawer-open");
    }
    updateScrollLock();
  }

  function openOverlay(overlayTarget: string, focus = true) {
    const panel = document.getElementById(`mobile-${overlayTarget}-overlay`);
    if (!panel) return;
    const previous = getOpenOverlayDialog();
    if (previous && previous !== panel) previous.close();
    document.body.classList.remove(...overlayClasses);
    document.body.classList.add(overlayClass(overlayTarget));
    updateScrollLock();

    if (panel instanceof HTMLDialogElement) {
      panel.oncancel = event => {
        event.preventDefault();
        closeOverlays();
      };
      showSlidingDialog(panel, mobileViewport.matches);
      panel.querySelector<HTMLElement>("[data-overlay-close]")?.focus({ preventScroll: true });
      return;
    }

    if (overlayTarget === "search") document.dispatchEvent(new Event("daybook:search-open"));
    if (!focus) return;

    const control = panel.querySelector<HTMLElement>(overlayTarget === "search" ? "#mobile-search-input" : "[data-overlay-close]");
    if (!control) return;
    // Visibility can still be transitioning on the first frame.
    const focusWhenVisible = () => {
      if (!panel.isConnected || activeOverlay() !== overlayTarget) return;
      if (getComputedStyle(control).visibility !== "visible") {
        requestAnimationFrame(focusWhenVisible);
        return;
      }
      control.focus({ preventScroll: true });
    };
    requestAnimationFrame(focusWhenVisible);
  }

  function closeOverlays(immediate = false) {
    if (!immediate && !activeOverlay()) return;
    const panel = getOpenOverlayDialog();
    const opener = overlayOpener;
    overlayOpener = null;
    document.body.classList.remove(...overlayClasses);
    updateScrollLock();
    const restoreFocus = () => {
      if (!opener?.isConnected || activeOverlay()) return;
      const drawerClosed = opener.closest("#mobile-drawer") && !document.body.classList.contains("is-mobile-drawer-open");
      if (mobileViewport.matches && (drawerClosed || !opener.getClientRects().length)) {
        getDrawerToggle()?.focus({ preventScroll: true });
      } else if (opener.getClientRects().length) {
        opener.focus({ preventScroll: true });
      } else {
        document.querySelector<HTMLElement>(`.site-tools [aria-controls="${opener.getAttribute("aria-controls")}"]`)?.focus({ preventScroll: true });
      }
    };
    if (panel && !immediate) closeSlidingDialog(panel, restoreFocus);
    else {
      panel?.close();
      restoreFocus();
    }
  }

  document.addEventListener("keydown", function (event: KeyboardEvent) {
    const target = activeOverlay();
    const trapFocus = target === "calendar-tags" ||
      (mobileViewport.matches && document.body.dataset.pageKind === "memos" && (target === "tags" || target === "memo-filters"));
    if (event.key === "Tab" && trapFocus) {
      const panel = document.getElementById(`mobile-${target}-overlay`);
      const controls = Array.from(panel?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), [tabindex="0"]') || []).filter(el => el.getClientRects().length > 0);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (first && last) {
        if (event.shiftKey && (document.activeElement === first || !panel?.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && (document.activeElement === last || !panel?.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
      }
      return;
    }
    if (event.key !== "Escape") return;
    
    if (target) {
      if (getOpenOverlayDialog()) event.preventDefault();
      closeOverlays();
      return;
    }
    
    if (document.body.classList.contains("is-mobile-drawer-open")) {
      setDrawerOpen(false);
    }
  });

  document.addEventListener("click", function (event: MouseEvent) {
    var evTarget = event.target as HTMLElement;

    var toggleBtn = evTarget.closest("#mobile-menu-toggle");
    if (toggleBtn) {
      var isOpen = document.body.classList.contains("is-mobile-drawer-open");
      setDrawerOpen(!isOpen);
      return;
    }

    if (evTarget.closest("#mobile-drawer-mask")) {
      setDrawerOpen(false);
      return;
    }

    if (evTarget.closest("#mobile-overlay-mask")) {
      closeOverlays();
      return;
    }

    if (evTarget.closest(".drawer-nav-link[href]:not([data-rss-open]), .drawer-footer-row a")) {
      setDrawerOpen(false);
      return;
    }

    const overlayBtn = evTarget.closest<HTMLElement>("[data-mobile-overlay-target]");
    if (overlayBtn) {
      if (overlayBtn.tagName === "A") {
        event.preventDefault();
      }
      const target = overlayBtn.dataset.mobileOverlayTarget;
      if (!target) return;
      if (activeOverlay() === target) {
        closeOverlays();
        return;
      }
      overlayOpener = overlayBtn;

      if (mobileViewport.matches && document.body.classList.contains("is-mobile-drawer-open")) {
        setDrawerOpen(false);
        
        var motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
        if (motionQuery && motionQuery.matches) {
           openOverlay(target || "");
        } else {
           var opened = false;
           var drawer = getDrawer();
           var onTransitionEnd = function(e: TransitionEvent) {
             if (e && e.target !== drawer || e.propertyName !== "transform") return;
             if (drawer) drawer.removeEventListener("transitionend", onTransitionEnd);
             if (!opened) {
               opened = true;
               if (overlayOpener === overlayBtn && overlayBtn.isConnected) openOverlay(target);
             }
           };
           if (drawer) drawer.addEventListener("transitionend", onTransitionEnd);
           window.setTimeout(function() {
             if (!opened) {
               if (drawer) drawer.removeEventListener("transitionend", onTransitionEnd);
               opened = true;
               if (overlayOpener === overlayBtn && overlayBtn.isConnected) openOverlay(target);
             }
           }, 450);
        }
      } else {
        openOverlay(target || "");
      }
      return;
    }

    if (evTarget.closest("[data-overlay-close]")) {
      closeOverlays();
      return;
    }
    
    var tagLink = evTarget.closest("[data-mobile-tag]");
    if (tagLink) {
       closeOverlays();
    }
  });

  window.addEventListener("resize", () => {
    if (activeOverlay()) {
      updateScrollLock();
    }
  });
  mobileViewport.addEventListener("change", () => {
    if (!mobileViewport.matches && document.body.classList.contains("is-mobile-drawer-open")) setDrawerOpen(false);
    const panel = getOpenOverlayDialog();
    if (!panel || panel.inert) return;
    if (!mobileViewport.matches && panel.dataset.overlayPanel === "memo-filters") closeOverlays(true);
    else showSlidingDialog(panel, mobileViewport.matches);
  });
  document.addEventListener("daybook:page-load", event => {
    // A direct search link opens the results, while Back restores the filtered page.
    const searchLink = event.detail?.navigationType !== "traverse" && event.detail?.url?.searchParams.get("q")?.trim();
    if (!mobileViewport.matches && searchLink && !activeOverlay()) {
      overlayOpener = document.querySelector(".site-tools [data-mobile-overlay-target='search']");
      openOverlay("search", false);
    } else updateScrollLock();
  });
  window.daybookCloseMobileOverlays = closeOverlays;

})();
