import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  resendVerificationEmail,
  verifyEmailToken,
  type VerifyEmailResponse,
} from '../services/verificationApi'

type VerifyState = 'loading' | 'success' | 'error'

// Deduplicate StrictMode double-mounts in memory without persisting tokens in storage.
const inFlightVerifications = new Map<string, Promise<VerifyEmailResponse>>()

function runVerifyOnce(token: string): Promise<VerifyEmailResponse> {
  const existing = inFlightVerifications.get(token)
  if (existing) return existing
  const promise = verifyEmailToken(token).finally(() => {
    window.setTimeout(() => {
      inFlightVerifications.delete(token)
    }, 250)
  })
  inFlightVerifications.set(token, promise)
  return promise
}

export function VerifyEmailPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [initialToken] = useState(
    () => new URLSearchParams(location.search).get('token')?.trim() ?? '',
  )

  const [state, setState] = useState<VerifyState>(initialToken ? 'loading' : 'error')
  const [message, setMessage] = useState<string>(
    initialToken
      ? 'Verifying your email address...'
      : 'This verification link is missing or invalid.',
  )
  const [resendEmail, setResendEmail] = useState('')
  const [resending, setResending] = useState(false)
  const [resendStatus, setResendStatus] = useState<string | null>(null)
  const [resendError, setResendError] = useState<string | null>(null)

  useEffect(() => {
    if (location.search) {
      navigate(location.pathname, { replace: true })
    }
  }, [location.pathname, location.search, navigate])

  useEffect(() => {
    if (!initialToken) return
    let cancelled = false

    runVerifyOnce(initialToken)
      .then((result) => {
        if (cancelled) return
        setState('success')
        setMessage(result.message)
      })
      .catch((error) => {
        if (cancelled) return
        setState('error')
        setMessage(
          error instanceof Error ? error.message : 'Unable to verify this email link.',
        )
      })

    return () => {
      cancelled = true
    }
  }, [initialToken])

  const handleResend = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (resending) return

    const trimmed = resendEmail.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setResendError('Enter a valid email address.')
      return
    }

    setResending(true)
    setResendStatus(null)
    setResendError(null)
    try {
      const response = await resendVerificationEmail(trimmed)
      setResendStatus(
        response.message?.trim() ||
          'If an eligible account exists for that email address, you may receive a verification link shortly.',
      )
    } catch (error) {
      setResendError(error instanceof Error ? error.message : 'Unable to resend verification email.')
    } finally {
      setResending(false)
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
            <span className="section-kicker">Account Security</span>
            <h2>VERIFY YOUR <em>ACCESS</em>.</h2>
            <p>
              Confirm your email address once to activate sign-in for your workspace.
            </p>
          </div>

          <div className="auth-visual-frame" aria-hidden="true">
            <div className="auth-visual-head">
              <span>Verification Flow</span>
              <span>Single-Use Link</span>
            </div>
            <div className="auth-visual-canvas">
              <div className="auth-node">REGISTER</div>
              <span className="auth-arrow" />
              <div className="auth-node is-accent">VERIFY</div>
              <span className="auth-arrow" />
              <div className="auth-node">SIGN IN</div>
            </div>
          </div>
        </section>

        <section className="auth-panel">
          <div className="auth-form auth-check-email">
            <span className="section-kicker">Email verification</span>
            <h1>
              {state === 'loading' && 'Verifying email.'}
              {state === 'success' && 'Email verified.'}
              {state === 'error' && 'Verification unavailable.'}
            </h1>

            {state === 'error' ? (
              <p className="auth-error" role="alert">
                {message}
              </p>
            ) : (
              <p className={state === 'success' ? 'auth-status' : 'auth-copy'} role="status">
                {message}
              </p>
            )}

            {state === 'success' && (
              <button
                className="command-primary"
                type="button"
                onClick={() => navigate('/login')}
              >
                Continue to sign in
              </button>
            )}

            {state === 'error' && (
              <form className="auth-resend-form" noValidate onSubmit={handleResend}>
                {resendStatus && (
                  <p className="auth-status" role="status">
                    {resendStatus}
                  </p>
                )}
                {resendError && (
                  <p className="auth-error" role="alert">
                    {resendError}
                  </p>
                )}
                <label>
                  Email
                  <input
                    type="email"
                    autoComplete="email"
                    value={resendEmail}
                    disabled={resending}
                    onChange={(event) => {
                      setResendEmail(event.target.value)
                      if (resendError) setResendError(null)
                    }}
                    placeholder="you@example.com"
                    required
                  />
                </label>
                <button className="command-primary" type="submit" disabled={resending}>
                  {resending ? 'Sending link...' : 'Resend verification email'}
                </button>
              </form>
            )}

            <button
              className="auth-alternate"
              type="button"
              onClick={() => navigate('/login')}
            >
              Back to sign in
            </button>
          </div>
        </section>
      </div>
    </main>
  )
}
