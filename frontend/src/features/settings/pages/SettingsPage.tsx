import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check } from 'lucide-react'
import { useSettingsStore } from '../../../stores/settingsStore'

export function SettingsPage() {
  const navigate = useNavigate()
  const { canvasGrid, localAutosave, setCanvasGrid, setLocalAutosave } = useSettingsStore()
  const [activeSection, setActiveSection] = useState<'workspace' | 'persistence'>('workspace')

  const focusSection = (section: 'workspace' | 'persistence', id: string) => {
    setActiveSection(section)
    const element = document.getElementById(id)
    if (element && typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  return (
    <main className="simple-page settings-page">
      <header className="simple-header">
        <button className="app-wordmark" type="button" onClick={() => navigate('/dashboard')}>
          <span /> WHITEBOARD
        </button>
        <button className="settings-close" type="button" onClick={() => navigate(-1)}>
          Close
        </button>
      </header>

      <section className="settings-content">
        <header className="settings-heading">
          <span className="section-kicker">Preferences / Personal</span>
          <h1>Settings</h1>
          <p className="settings-subtitle">
            Configure canvas surface visibility, browser persistence, and local engine defaults.
          </p>
        </header>

        <div className="settings-layout">
          <nav className="settings-nav" aria-label="Settings sections">
            <button
              type="button"
              className={activeSection === 'workspace' ? 'is-active' : ''}
              onClick={() => focusSection('workspace', 'settings-workspace')}
            >
              <span>01</span>
              Workspace
            </button>
            <button
              type="button"
              className={activeSection === 'persistence' ? 'is-active' : ''}
              onClick={() => focusSection('persistence', 'settings-persistence')}
            >
              <span>02</span>
              Local Storage
            </button>
          </nav>

          <div className="settings-sections">
            <section id="settings-workspace" className="settings-group" aria-labelledby="settings-workspace-label">
              <div className="settings-group-header">
                <span id="settings-workspace-label">01 // WORKSPACE DISPLAY</span>
                <span>SURFACE</span>
              </div>

              <label className="settings-row" htmlFor="setting-canvas-grid">
                <div className="settings-row-copy">
                  <strong>Canvas grid</strong>
                  <span>Show a quiet dot grid on the canvas.</span>
                </div>
                <span className="settings-stamp-control">
                  <input
                    id="setting-canvas-grid"
                    className="settings-toggle-input"
                    type="checkbox"
                    checked={canvasGrid}
                    onChange={(event) => setCanvasGrid(event.target.checked)}
                  />
                  <span className="settings-stamp-box" aria-hidden="true">
                    {canvasGrid && <Check size={14} strokeWidth={2.5} />}
                  </span>
                  <span className={`settings-state-label${canvasGrid ? ' is-on' : ''}`}>
                    {canvasGrid ? 'ON' : 'OFF'}
                  </span>
                </span>
              </label>
            </section>

            <section id="settings-persistence" className="settings-group" aria-labelledby="settings-persistence-label">
              <div className="settings-group-header">
                <span id="settings-persistence-label">02 // PERSISTENCE &amp; ENGINE</span>
                <span>INDEXEDDB</span>
              </div>

              <label className="settings-row" htmlFor="setting-local-autosave">
                <div className="settings-row-copy">
                  <strong>Local autosave</strong>
                  <span>Save boards in this browser.</span>
                </div>
                <span className="settings-stamp-control">
                  <input
                    id="setting-local-autosave"
                    className="settings-toggle-input"
                    type="checkbox"
                    checked={localAutosave}
                    onChange={(event) => setLocalAutosave(event.target.checked)}
                  />
                  <span className="settings-stamp-box" aria-hidden="true">
                    {localAutosave && <Check size={14} strokeWidth={2.5} />}
                  </span>
                  <span className={`settings-state-label${localAutosave ? ' is-on' : ''}`}>
                    {localAutosave ? 'ON' : 'OFF'}
                  </span>
                </span>
              </label>
            </section>
          </div>
        </div>
      </section>
    </main>
  )
}

