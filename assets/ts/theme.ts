import { mountElasticSlider } from "./elastic-slider";

(function () {
  const root = document.documentElement;
  const mobileThemeModes = ["light", "system", "dark"] as const;
  let mobileThemeSlider: ReturnType<typeof mountElasticSlider> | undefined;
  let isTransitioning = false;

  // Polyfill translation lookup on client-side for dynamic updates
  // Since we don't have a JS i18n bundle, we'll derive translation from language
  
  const translations = {
    'zh_CN': {
      'theme.light': '浅色',
      'theme.dark': '深色',
      'theme.system': '跟随系统',
      'theme.system_light': '跟随系统（浅色）',
      'theme.system_dark': '跟随系统（深色）',
      'palette.cool': '冷色',
      'palette.warm': '暖色',
    },
    'en_US': {
      'theme.light': 'Light',
      'theme.dark': 'Dark',
      'theme.system': 'System',
      'theme.system_light': 'System (Light)',
      'theme.system_dark': 'System (Dark)',
      'palette.cool': 'Cool',
      'palette.warm': 'Warm',
    }
  };
  
  function T(key: keyof typeof translations['en_US']): string {
    const lang = root.lang.toLowerCase().startsWith('en') ? 'en_US' : 'zh_CN';
    return translations[lang][key] || key;
  }

  function savedThemeMode(): string {
    try {
      return localStorage.getItem("theme-mode") || "";
    } catch (error) {
      return "";
    }
  }

  function savedLegacyTheme(): string {
    try {
      return localStorage.getItem("theme") || "";
    } catch (error) {
      return "";
    }
  }

  function savedPalette(): string {
    try {
      return localStorage.getItem("palette") || "";
    } catch (error) {
      return "";
    }
  }

  function savedEyeCare(): string {
    try {
      return localStorage.getItem("eyeCare") || "";
    } catch (error) {
      return "";
    }
  }

  function storeThemeMode(mode: string) {
    try {
      localStorage.setItem("theme-mode", mode);
    } catch (error) {
    }
  }

  function storePalette(palette: string) {
    try {
      localStorage.setItem("palette", palette);
    } catch (error) {}
  }

  function getSystemPreferredTheme(): string {
    if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
      return "dark";
    }
    return "light";
  }

  function resolveInitialThemeMode(): string {
    const mode = savedThemeMode();
    if (mode === "system" || mode === "light" || mode === "dark") {
      return mode;
    }
    
    // Legacy migration
    const legacy = savedLegacyTheme();
    if (legacy === "light" || legacy === "dark") {
      storeThemeMode(legacy);
      try { localStorage.removeItem("theme"); } catch(e) {}
      return legacy;
    }
    
    return "system";
  }

  function preferredPalette(): string {
    const palette = savedPalette();
    if (palette === "warm" || palette === "default") return palette;
    
    // Legacy migration
    const legacy = savedEyeCare();
    if (legacy === "true") {
      storePalette("warm");
      try { localStorage.removeItem("eyeCare"); } catch(e) {}
      return "warm";
    } else if (legacy === "false") {
      storePalette("default");
      try { localStorage.removeItem("eyeCare"); } catch(e) {}
      return "default";
    }
    return "default";
  }

  function applyThemeMode(mode: string, remember: boolean) {
    const resolvedTheme = mode === "system" ? getSystemPreferredTheme() : mode;
    
    root.dataset['themeMode'] = mode;
    root.dataset['theme'] = resolvedTheme;

    if (remember) {
      storeThemeMode(mode);
    }
    
    syncThemeButtons();
  }

  function syncThemeButtons() {
    const mode = root.dataset['themeMode'] || "system";
    const resolved = root.dataset['theme'] || "light";

    // Desktop Buttons
    document.querySelectorAll(".theme-toggle").forEach(function (button) {
      if (button.tagName.toLowerCase() === "button") {
        if (mode === "system") {
          button.setAttribute("aria-label", T(`theme.system_${resolved}` as any));
          if (button.hasAttribute("data-tooltip")) {
             button.setAttribute("data-tooltip", T(`theme.system_${resolved}` as any));
          }
        } else {
          button.setAttribute("aria-label", T(`theme.${mode}` as any));
          if (button.hasAttribute("data-tooltip")) {
             button.setAttribute("data-tooltip", T(`theme.${mode}` as any));
          }
        }
      }
    });

    syncMobileThemeSlider(mode);
  }

  function syncMobileThemeSlider(mode: string) {
    const element = document.getElementById("mobile-theme-selector");
    if (mobileThemeSlider && mobileThemeSlider.element !== element) {
      mobileThemeSlider.destroy();
      mobileThemeSlider = undefined;
    }
    if (!element) return;

    if (!mobileThemeSlider) {
      const icons = element.querySelector("template")?.content.querySelectorAll("svg");
      if (icons?.length !== mobileThemeModes.length) return;
      const options = mobileThemeModes.map((option, index) => ({ icon: icons[index]!, label: () => T(`theme.${option}`) }));
      mobileThemeSlider = mountElasticSlider(element, options, window.matchMedia("(prefers-reduced-motion: reduce)"), selectMobileTheme);
    }
    const index = mobileThemeModes.findIndex(option => option === mode);
    mobileThemeSlider.sync(index < 0 ? mobileThemeModes.indexOf("system") : index);
  }

  function selectMobileTheme(index: number) {
    const mode = mobileThemeModes[index]!;
    if (isTransitioning) {
      syncMobileThemeSlider(root.dataset['themeMode'] || "system");
      return;
    }

    const nextResolved = mode === "system" ? getSystemPreferredTheme() : mode;
    if (nextResolved === root.dataset['theme'] || !shouldAnimateTheme()) {
      applyThemeMode(mode, true);
      return;
    }

    isTransitioning = true;
    root.dataset['themeMode'] = mode;
    storeThemeMode(mode);
    syncThemeButtons();

    // Let the elastic thumb settle into its new position before revealing the theme.
    setTimeout(function () {
      root.style.setProperty("view-transition-name", "theme-toggle-transition");
      root.dataset['themeChanging'] = "true";
      const transition = document.startViewTransition!(function () {
        applyThemeMode(mode, false);
      });
      const finish = () => {
        clearThemeTransition("themeChanging");
        isTransitioning = false;
      };
      transition.finished.then(finish, finish);
    }, 350);
  }

  function applyPalette(palette: string, remember: boolean) {
    const nextPalette = palette === "warm" ? "warm" : "default";
    root.dataset['palette'] = nextPalette;

    if (remember) {
      storePalette(nextPalette);
    }

    const checked = String(nextPalette === "warm");
    document.querySelectorAll(".palette-toggle").forEach(function (button) {
      if (button.getAttribute("role") === "switch") {
        button.setAttribute("aria-checked", checked);
        return;
      }
      button.setAttribute("aria-pressed", checked);
      if (button.hasAttribute("data-tooltip")) {
        button.setAttribute("data-tooltip", T(nextPalette === "warm" ? 'palette.warm' : 'palette.cool'));
      }
      button.setAttribute("aria-label", T(nextPalette === "warm" ? 'palette.warm' : 'palette.cool'));
    });
  }

  function shouldAnimateTheme(): boolean {
    if (!document.startViewTransition) {
      return false;
    }
    if (!window.matchMedia) {
      return true;
    }
    return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function clearThemeTransition(attributeName: string) {
    root.style.removeProperty("view-transition-name");
    delete root.dataset[attributeName];
  }
  
  const initialThemeMode = resolveInitialThemeMode();
  applyThemeMode(initialThemeMode, false);
  
  const resolvedPalette = preferredPalette();
  applyPalette(resolvedPalette, false);

  window.daybookSyncThemeButtons = function () {
    syncThemeButtons();
    applyPalette(root.dataset['palette'] || "default", false);
  };
  document.addEventListener("DOMContentLoaded", window.daybookSyncThemeButtons, { once: true });

  // Deprecated usage, but mapping for legacy callers
  window.daybookSetTheme = function(theme: string, remember: boolean) {
    applyThemeMode(theme, remember);
  };
  window.daybookSetPalette = applyPalette;
  window.daybookShouldAnimateTheme = shouldAnimateTheme;
  window.daybookClearThemeTransition = clearThemeTransition;

  document.addEventListener("daybook:page-load", function () {
    applyThemeMode(root.dataset['themeMode'] || "system", false);
    applyPalette(root.dataset['palette'] || "default", false);
  });

  if (window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function(e) {
      if (root.dataset['themeMode'] === "system") {
        const newResolved = e.matches ? "dark" : "light";
        if (!shouldAnimateTheme()) {
           root.dataset['theme'] = newResolved;
           syncThemeButtons();
           return;
        }
        
        root.style.setProperty("view-transition-name", "theme-toggle-transition");
        root.dataset['themeChanging'] = "true";
        
        const transition = document.startViewTransition!(function() {
           root.dataset['theme'] = newResolved;
           syncThemeButtons();
        });
        
        transition.finished.then(function() {
          clearThemeTransition("themeChanging");
        }, function() {
          clearThemeTransition("themeChanging");
        });
      }
    });
  }

  document.addEventListener("pointerdown", function (event: PointerEvent) {
    const target = event.target as HTMLElement | null;
    if (!target) return;
    const switchEl = target.closest(".material-switch");
    if (switchEl) {
      switchEl.classList.add("is-pressed");
    }
  });

  function removePressedState() {
    document.querySelectorAll(".material-switch.is-pressed").forEach(function (el) {
      el.classList.remove("is-pressed");
    });
  }

  document.addEventListener("pointerup", removePressedState);
  document.addEventListener("pointercancel", removePressedState);

  document.addEventListener("click", function (event: MouseEvent) {
    if (isTransitioning) return;

    const target = event.target as HTMLElement | null;
    if (!target) return;

    // Desktop toggle button
    const themeButton = target.closest(".theme-toggle");
    if (themeButton) {
      const currentMode = root.dataset['themeMode'] || "system";
      // cycle logic: system -> light -> dark -> system
      const nextMode = currentMode === "system" ? "light" : (currentMode === "light" ? "dark" : "system");
      const nextResolved = nextMode === "system" ? getSystemPreferredTheme() : nextMode;
      const currentResolved = root.dataset['theme'];

      if (nextResolved === currentResolved || !shouldAnimateTheme()) {
        applyThemeMode(nextMode, true);
        return;
      }

      isTransitioning = true;
      // Start view transition immediately for desktop, active state gives physical feedback
      root.style.setProperty("view-transition-name", "theme-toggle-transition");
      root.dataset['themeChanging'] = "true";

      const themeTransition = document.startViewTransition!(function () {
        applyThemeMode(nextMode, true);
      });

      themeTransition.finished.then(function () {
        clearThemeTransition("themeChanging");
        isTransitioning = false;
      }, function () {
        clearThemeTransition("themeChanging");
        isTransitioning = false;
      });

      return;
    }

    const paletteButton = target.closest(".palette-toggle");
    if (paletteButton) {
      const currentPalette = root.dataset['palette'] === "warm" ? "warm" : "default";
      const nextPalette = currentPalette === "warm" ? "default" : "warm";

      if (!shouldAnimateTheme()) {
        applyPalette(nextPalette, true);
        return;
      }

      isTransitioning = true;
      if (paletteButton.getAttribute("role") === "switch") {
        paletteButton.setAttribute("aria-checked", nextPalette === "warm" ? "true" : "false");
      }

      setTimeout(function () {
        root.style.setProperty("view-transition-name", "palette-toggle-transition");
        root.dataset['paletteChanging'] = nextPalette === "warm" ? "to-warm" : "from-warm";

        const paletteTransition = document.startViewTransition!(function () {
          applyPalette(nextPalette, true);
        });

        paletteTransition.finished.then(function () {
          clearThemeTransition("paletteChanging");
          isTransitioning = false;
        }, function () {
          clearThemeTransition("paletteChanging");
          isTransitioning = false;
        });
      }, 350);
    }
  });
})();
