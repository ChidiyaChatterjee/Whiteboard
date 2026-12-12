import { useNavigate } from 'react-router-dom'

export function SettingsPage() {
  const navigate = useNavigate()
  return (
    <main className="simple-page">
      <header className="simple-header">
        <button className="app-wordmark" type="button" onClick={() => navigate('/dashboard')}>
          <span /> WHITEBOARD
        </button>
        <button type="button" onClick={() => navigate(-1)}>Close</button>
      </header>
      <section className="settings-content">
        <span className="section-kicker">Preferences / Personal</span>
        <h1>Settings</h1>
        <div className="settings-row">
          <div><strong>Canvas grid</strong><span>Show a quiet dot grid on the canvas.</span></div>
          <input type="checkbox" defaultChecked />
        </div>
        <div className="settings-row">
          <div><strong>Local autosave</strong><span>Save boards in this browser.</span></div>
          <input type="checkbox" defaultChecked />
        </div>
      </section>
    </main>
  )
}
