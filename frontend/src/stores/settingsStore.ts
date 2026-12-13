import { create } from 'zustand'

export const SETTINGS_STORAGE_KEY = 'whiteboard.settings.v1'

export interface WhiteboardSettings {
  canvasGrid: boolean
  localAutosave: boolean
}

const DEFAULT_SETTINGS: WhiteboardSettings = {
  canvasGrid: true,
  localAutosave: true,
}

export function loadSettings(): WhiteboardSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY)
    if (!raw) return DEFAULT_SETTINGS
    const parsed = JSON.parse(raw) as Partial<WhiteboardSettings>
    return {
      canvasGrid: typeof parsed.canvasGrid === 'boolean' ? parsed.canvasGrid : true,
      localAutosave: typeof parsed.localAutosave === 'boolean' ? parsed.localAutosave : true,
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

function persistSettings(settings: WhiteboardSettings) {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Ignore storage errors when quota or private mode blocks localStorage.
  }
}

interface SettingsState extends WhiteboardSettings {
  setCanvasGrid: (canvasGrid: boolean) => void
  setLocalAutosave: (localAutosave: boolean) => void
  hydrateSettings: () => void
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  ...loadSettings(),
  setCanvasGrid: (canvasGrid) => {
    const next: WhiteboardSettings = { canvasGrid, localAutosave: get().localAutosave }
    persistSettings(next)
    set({ canvasGrid })
  },
  setLocalAutosave: (localAutosave) => {
    const next: WhiteboardSettings = { canvasGrid: get().canvasGrid, localAutosave }
    persistSettings(next)
    set({ localAutosave })
  },
  hydrateSettings: () => set(loadSettings()),
}))
