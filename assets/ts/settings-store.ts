export interface DaybookSettings {
  disableComments: boolean;
  reducedMotion: boolean;
}

const STORAGE_KEY = 'daybook:user-settings';

const DEFAULT_SETTINGS: DaybookSettings = {
  disableComments: false,
  reducedMotion: false
};

let currentSettings: DaybookSettings = { ...DEFAULT_SETTINGS };

export function loadSettings(): DaybookSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      currentSettings = {
        disableComments: saved?.disableComments === true,
        reducedMotion: saved?.reducedMotion === true,
      };
    }
  } catch (e) {
    console.error('[Daybook] Failed to parse settings from localStorage', e);
  }
  return currentSettings;
}

export function getSettings(): DaybookSettings {
  return currentSettings;
}

export function updateSetting<K extends keyof DaybookSettings>(key: K, value: DaybookSettings[K]) {
  currentSettings[key] = value;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(currentSettings));
  } catch (e) {
    console.error('[Daybook] Failed to save settings to localStorage', e);
  }
  
  syncSettingsToDOM();
  document.dispatchEvent(new CustomEvent('daybook:settings-change', { detail: currentSettings }));
}

export function syncSettingsToDOM() {
  const html = document.documentElement;
  if (currentSettings.disableComments) {
    html.setAttribute('data-comments-disabled', 'true');
  } else {
    html.removeAttribute('data-comments-disabled');
  }

  if (currentSettings.reducedMotion) {
    html.setAttribute('data-reduced-motion', 'true');
  } else {
    html.removeAttribute('data-reduced-motion');
  }
}

// Ensure state is loaded and synced when module initializes
loadSettings();
syncSettingsToDOM();

// Keep state synced across different ES modules if they are bundled separately
document.addEventListener('daybook:settings-change', (e: Event) => {
  const customEvent = e as CustomEvent<DaybookSettings>;
  if (customEvent.detail) {
    const { disableComments, reducedMotion } = customEvent.detail;
    currentSettings = {
      disableComments: disableComments ?? currentSettings.disableComments,
      reducedMotion: reducedMotion ?? currentSettings.reducedMotion,
    };
  }
});
