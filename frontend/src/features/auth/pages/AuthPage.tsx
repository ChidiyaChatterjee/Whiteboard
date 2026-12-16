import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { AuthApiError, loginUser } from '../../../services/authService'
import {
  registerWithVerification,
  resendVerificationEmail,
} from '../services/verificationApi'

export function AuthPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const signup = location.pathname === '/signup'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null)
  const [unverifiedLoginEmail, setUnverifiedLoginEmail] = useState<string | null>(null)
  const [resending, setResending] = useState(false)
  const [resendMessage, setResendMessage] = useState<string | null>(null)
  const [resendError, setResendError] = useState<string | null>(null)

  const GENERIC_RESEND_FALLBACK =
    'If an unverified account exists for that email address, a verification link has been sent.'

  const handleResend = async (targetEmail: string) => {
    if (resending) return
    const normalizedTarget = targetEmail.trim().toLowerCase()
    setResending(true)
    setResendMessage(null)
    setResendError(null)
    try {
      const response = await resendVerificationEmail(normalizedTarget)
      setResendMessage(response.message?.trim() || GENERIC_RESEND_FALLBACK)
    } catch (error) {
      setResendError(error instanceof Error ? error.message : 'Unable to resend verification email.')
    } finally {
      setResending(false)
    }
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting) return

    const trimmedEmail = email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFormError('Enter a valid email address.')
      return
    }
    if (password.length < 8) {
      setFormError('Password must be at least 8 characters.')
      return
    }

    setFormError(null)
    setResendMessage(null)
    setResendError(null)
    setUnverifiedLoginEmail(null)
    setSubmitting(true)

    try {
      if (signup) {
        const result = await registerWithVerification(trimmedEmail, password)
        if (result.verification_required) {
          setPendingVerificationEmail(result.user.email)
          setPassword('')
          return
        }
        navigate('/dashboard')
      } else {
        await loginUser(trimmedEmail, password)
        navigate('/dashboard')
      }
    } catch (error) {
      if (!signup && error instanceof AuthApiError && error.code === 'EMAIL_NOT_VERIFIED') {
        setUnverifiedLoginEmail(trimmedEmail)
      }
      setFormError(error instanceof Error ? error.message : 'Unable to complete authentication.')
    } finally {
      setSubmitting(false)
    }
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
              Sketch ideas, draw diagrams, and connect concepts on one clean digital canvas.
            </p>
          </div>

          <div className="auth-visual-frame" aria-hidden="true">
            <div className="auth-visual-head">
              <span>Board Preview</span>
              <span>Local Drafts</span>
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
          {pendingVerificationEmail ? (
            <div className="auth-form auth-check-email">
              <span className="section-kicker">Email verification</span>
              <h1>Check your email.</h1>
              <p className="auth-copy">
                We sent a verification link to <strong>{pendingVerificationEmail}</strong>. Open the link in your inbox to verify your account before signing in.
              </p>

              {resendMessage && (
                <p className="auth-status" role="status">
                  {resendMessage}
                </p>
              )}
              {resendError && (
                <p className="auth-error" role="alert">
                  {resendError}
                </p>
              )}

              <button
                className="command-primary"
                type="button"
                disabled={resending}
                onClick={() => {
                  void handleResend(pendingVerificationEmail)
                }}
              >
                {resending ? 'Sending link...' : 'Resend verification email'}
              </button>

              <button
                className="auth-alternate"
                type="button"
                onClick={() => {
                  setPendingVerificationEmail(null)
                  setFormError(null)
                  setResendMessage(null)
                  setResendError(null)
                  navigate('/login')
                }}
              >
                Back to sign in
              </button>
            </div>
          ) : (
            <form className="auth-form" noValidate onSubmit={handleSubmit}>
              <span className="section-kicker">{signup ? 'Create account' : 'Account sign in'}</span>
              <h1>{signup ? 'Start a new board.' : 'Welcome back.'}</h1>
              {formError && (
                <p className="auth-error" id="auth-form-error" role="alert">
                  {formError}
                </p>
              )}
              {unverifiedLoginEmail && (
                <div className="auth-resend-box">
                  {resendMessage && (
                    <p className="auth-status" role="status">
                      {resendMessage}
                    </p>
                  )}
                  {resendError && (
                    <p className="auth-error" role="alert">
                      {resendError}
                    </p>
                  )}
                  <button
                    className="auth-resend-btn"
                    type="button"
                    disabled={resending}
                    onClick={() => {
                      void handleResend(unverifiedLoginEmail)
                    }}
                  >
                    {resending ? 'Sending verification email...' : 'Resend verification email'}
                  </button>
                </div>
              )}
              <label>
                Email
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  disabled={submitting}
                  onChange={(event) => {
                    setEmail(event.target.value)
                    if (formError) setFormError(null)
                    if (unverifiedLoginEmail) setUnverifiedLoginEmail(null)
                    if (resendMessage) setResendMessage(null)
                    if (resendError) setResendError(null)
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
                  autoComplete={signup ? 'new-password' : 'current-password'}
                  value={password}
                  disabled={submitting}
                  onChange={(event) => {
                    setPassword(event.target.value)
                    if (formError) setFormError(null)
                  }}
                  aria-invalid={Boolean(formError && password.length < 8)}
                  aria-describedby={formError ? 'auth-form-error' : undefined}
                  required
                  minLength={8}
                />
              </label>
              <button className="command-primary" type="submit" disabled={submitting}>
                {submitting
                  ? (signup ? 'Creating account...' : 'Signing in...')
                  : (signup ? 'Create account' : 'Continue')}
              </button>
              <button
                className="auth-alternate"
                type="button"
                disabled={submitting}
                onClick={() => {
                  setFormError(null)
                  setUnverifiedLoginEmail(null)
                  setResendMessage(null)
                  setResendError(null)
                  navigate(signup ? '/login' : '/signup')
                }}
              >
                {signup ? 'Already have an account? Sign in' : 'New here? Create an account'}
              </button>
            </form>
          )}
        </section>
      </div>
    </main>
  )
}
