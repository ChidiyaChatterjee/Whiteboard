import { createContext, useEffect, type ReactNode } from 'react'
import { useSettingsStore } from '../../stores/settingsStore'

type Theme = 'light'

interface ThemeContextValue {
  theme: Theme
}

const ThemeContext = createContext<ThemeContextValue>({ theme: 'light' })

export function ThemeProvider({ children }: { children: ReactNode }) {
  const canvasGrid = useSettingsStore((state) => state.canvasGrid)
  const localAutosave = useSettingsStore((state) => state.localAutosave)

  useEffect(() => {
    document.documentElement.dataset.theme = 'light'
    document.documentElement.dataset.canvasGrid = String(canvasGrid)
    document.documentElement.dataset.localAutosave = String(localAutosave)
  }, [canvasGrid, localAutosave])

  return (
    <ThemeContext.Provider value={{ theme: 'light' }}>
      {children}
    </ThemeContext.Provider>
  )
}

