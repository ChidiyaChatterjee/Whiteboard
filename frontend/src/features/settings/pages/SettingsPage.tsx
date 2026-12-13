import { useNavigate } from 'react-router-dom'
import { Check } from 'lucide-react'
import { CURRENT_BOARD_SCHEMA_VERSION } from '../../editor/validation/boardDocumentSchema'
import { useSettingsStore } from '../../../stores/settingsStore'

export function SettingsPage() {
  const navigate = useNavigate()
  const { canvasGrid, localAutosave, setCanvasGrid, setLocalAutosave } = useSettingsStore()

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
        </header>

        <div className="settings-card">
          <div className="settings-card-header">
            <span>WORKSPACE // PREFERENCES</span>
            <span>02 CONTROLS</span>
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
        </div>

        <footer className="settings-meta-strip" aria-label="Storage and engine status">
          <span>STORAGE &amp; ENGINE</span>
          <span>STORAGE: INDEXEDDB LOCAL · SCHEMA V{CURRENT_BOARD_SCHEMA_VERSION}</span>
        </footer>
      </section>
    </main>
  )
}

