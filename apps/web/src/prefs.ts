import { useSyncExternalStore } from 'react';
import { PRESET_MODES, type PresetMode } from '@sketchmind/shared';

/** Small user preferences, kept in localStorage. Board data lives in IndexedDB. */
export interface Prefs {
  userName: string;
  mode: PresetMode;
  panelOpen: boolean;
  showProvider: boolean;
  /** Which tab of the AI panel is showing. */
  panelTab: 'actions' | 'chat';
  /** Grid lines on the board (the rulers always show). */
  showGrid: boolean;
  /** Built-in memory: the AI remembers useful things across boards and chats. */
  memoryOn: boolean;
}

const KEY = 'sketchmind:prefs';
const DEFAULTS: Prefs = {
  userName: '',
  mode: 'general',
  // On phones the panel is a bottom sheet, so start with it closed.
  panelOpen: typeof window === 'undefined' || window.innerWidth > 768,
  showProvider: true,
  panelTab: 'actions',
  showGrid: true,
  memoryOn: true,
};

function read(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>;
    const prefs = { ...DEFAULTS, ...raw };
    if (!PRESET_MODES.includes(prefs.mode)) prefs.mode = 'general';
    if (prefs.panelTab !== 'chat') prefs.panelTab = 'actions';
    return prefs;
  } catch {
    return DEFAULTS;
  }
}

let current = read();
const listeners = new Set<() => void>();

export function setPrefs(patch: Partial<Prefs>) {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Private mode or full storage: keep in memory only.
  }
  listeners.forEach((l) => l());
}

export const getPrefs = () => current;

export function usePrefs(): Prefs {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => current,
  );
}
