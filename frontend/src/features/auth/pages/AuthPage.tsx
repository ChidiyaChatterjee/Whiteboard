import { useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'

export function AuthPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const signup = location.pathname === '/signup'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmedEmail = email.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFormError('Enter a valid email address.')
      return
    }
    if (password.length < 6) {
      setFormError('Password must be at least 6 characters.')
      return
    }
    setFormError(null)
    navigate('/dashboard')
  }

  return (
    <main className="auth-page">
      <div className="auth-split">
        <section className="auth-showcase">
          <button className="app-wordmark" type="button" onClick={() => navigate('/')}>
            <span /> WHITEBOARD
          </button>

          <div className="auth-intro">
            <span className="section-kicker">Visual Workspace</span>
            <h2>MAKE YOUR <em>THINKING</em> VISIBLE.</h2>
            <p>
              Sketch ideas, draw diagrams, and connect concepts on one clean digital canvas saved in your browser.
            </p>
          </div>

          <div className="auth-visual-frame" aria-hidden="true">
            <div className="auth-visual-head">
              <span>Board Preview</span>
              <span>Auto-Saved</span>
            </div>
            <div className="auth-visual-canvas">
              <div className="auth-node">QUESTION</div>
              <span className="auth-arrow" />
              <div className="auth-node is-accent">STRUCTURE</div>
              <span className="auth-arrow" />
              <div className="auth-node">CLARITY</div>
            </div>
          </div>
        </section>

        <section className="auth-panel">
          <form className="auth-form" noValidate onSubmit={handleSubmit}>
            <span className="section-kicker">{signup ? 'Create account' : 'Personal workspace'}</span>
            <h1>{signup ? 'Start a new board.' : 'Welcome back.'}</h1>
            {formError && (
              <p className="auth-error" id="auth-form-error" role="alert">
                {formError}
              </p>
            )}
            <label>
              Email
              <input
                type="email"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value)
                  if (formError) setFormError(null)
                }}
                aria-invalid={Boolean(formError && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))}
                aria-describedby={formError ? 'auth-form-error' : undefined}
                required
              />
            </label>
            <label>
              Password
              <input
                type="password"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value)
                  if (formError) setFormError(null)
                }}
                aria-invalid={Boolean(formError && password.length < 6)}
                aria-describedby={formError ? 'auth-form-error' : undefined}
                required
                minLength={6}
              />
            </label>
            <button className="command-primary" type="submit">
              {signup ? 'Create account' : 'Continue'}
            </button>
            <button
              className="auth-alternate"
              type="button"
              onClick={() => {
                setFormError(null)
                navigate(signup ? '/login' : '/signup')
              }}
            >
              {signup ? 'Already have an account? Sign in' : 'New here? Create an account'}
            </button>
          </form>
        </section>
      </div>
    </main>
  )
}
