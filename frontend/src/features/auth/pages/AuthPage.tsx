import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Check, Eye, EyeOff } from 'lucide-react'
import { AuthApiError, loginUser } from '../../../services/authService'
import {
  registerWithVerification,
  resendVerificationEmail,
} from '../services/verificationApi'
import {
  evaluatePasswordStrength,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '../utils/passwordStrength'

const GENERIC_RESEND_FALLBACK =
  'If an eligible account exists for that email address, you may receive a verification link shortly.'

export function AuthPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const signup = location.pathname === '/signup'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null)
  const [unverifiedLoginEmail, setUnverifiedLoginEmail] = useState<string | null>(null)
  const [resending, setResending] = useState(false)
  const [resendMessage, setResendMessage] = useState<string | null>(null)
  const [resendError, setResendError] = useState<string | null>(null)

  const passwordEvaluation = evaluatePasswordStrength(password)
  const hasConfirmValue = confirmPassword.length > 0
  const passwordsMatch = password === confirmPassword
  const hasAllCharacterTypes =
    passwordEvaluation.checks.hasUpper &&
    passwordEvaluation.checks.hasLower &&
    passwordEvaluation.checks.hasNumber &&
    passwordEvaluation.checks.hasSymbol
  const canSubmitSignup =
    !submitting &&
    passwordEvaluation.isValid &&
    hasConfirmValue &&
    passwordsMatch

  const handleResend = async (targetEmail: string) => {
    if (resending) return
    const normalizedTarget = targetEmail.trim().toLowerCase()
    setResending(true)
    // Clear prior login error so verification error and resend feedback never appear together.
    setFormError(null)
    setResendMessage(null)
    setResendError(null)
    try {
      const response = await resendVerificationEmail(normalizedTarget)
      setResendMessage(response.message?.trim() || GENERIC_RESEND_FALLBACK)
    } catch (error) {
      setResendError(
        error instanceof Error
          ? error.message
          : 'Unable to resend verification email right now. Please try again later.',
      )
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

    if (signup) {
      if (!passwordEvaluation.isValid) {
        setFormError(
          passwordEvaluation.error ??
            `Password must be at least ${PASSWORD_MIN_LENGTH} characters long.`,
        )
        return
      }
      if (!passwordsMatch) {
        setFormError('Passwords do not match.')
        return
      }
    } else if (password.length < 8) {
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
          setConfirmPassword('')
          setShowPassword(false)
          setShowConfirmPassword(false)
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

  const clearAuthMessages = () => {
    if (formError) setFormError(null)
    if (unverifiedLoginEmail) setUnverifiedLoginEmail(null)
    if (resendMessage) setResendMessage(null)
    if (resendError) setResendError(null)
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
                    clearAuthMessages()
                  }}
                  aria-invalid={Boolean(formError && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))}
                  aria-describedby={formError ? 'auth-form-error' : undefined}
                  required
                />
              </label>

              <div className="auth-field-group">
                <label htmlFor="auth-password">Password</label>
                <div className="auth-password-field">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={signup ? 'new-password' : 'current-password'}
                    value={password}
                    disabled={submitting}
                    onChange={(event) => {
                      setPassword(event.target.value)
                      if (formError) setFormError(null)
                    }}
                    aria-invalid={Boolean(
                      (signup && password.length > 0 && !passwordEvaluation.isValid) ||
                        (!signup && formError && password.length < 8),
                    )}
                    aria-describedby={
                      signup
                        ? 'auth-password-requirements'
                        : formError
                          ? 'auth-form-error'
                          : undefined
                    }
                    required
                    minLength={signup ? PASSWORD_MIN_LENGTH : 8}
                    maxLength={PASSWORD_MAX_LENGTH}
                  />
                  <button
                    type="button"
                    className="auth-visibility-btn"
                    onClick={() => setShowPassword((visible) => !visible)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    disabled={submitting}
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              {signup && (
                <>
                  <div className="auth-strength" aria-live="polite">
                    <div className="auth-strength-head">
                      <span>Password strength</span>
                      <strong className={`is-${passwordEvaluation.label.toLowerCase()}`}>
                        {passwordEvaluation.label}
                      </strong>
                    </div>
                    <div
                      className="auth-strength-meter"
                      role="progressbar"
                      aria-label="Password strength"
                      aria-valuemin={0}
                      aria-valuemax={4}
                      aria-valuenow={password.length === 0 ? 0 : passwordEvaluation.score}
                      aria-valuetext={passwordEvaluation.label}
                    >
                      {[1, 2, 3, 4].map((segment) => (
                        <span
                          key={segment}
                          className={`auth-strength-bar${
                            password.length > 0 && passwordEvaluation.score >= segment
                              ? ` is-filled is-${passwordEvaluation.label.toLowerCase()}`
                              : ''
                          }`}
                        />
                      ))}
                    </div>
                    {passwordEvaluation.error && (
                      <p className="auth-field-error" role="alert">
                        {passwordEvaluation.error}
                      </p>
                    )}
                    <ul className="auth-requirements" id="auth-password-requirements">
                      <li className={passwordEvaluation.checks.minLength && passwordEvaluation.checks.withinMax ? 'is-met' : ''}>
                        <Check size={12} aria-hidden="true" />
                        <span>{PASSWORD_MIN_LENGTH}–{PASSWORD_MAX_LENGTH} characters</span>
                      </li>
                      <li className={passwordEvaluation.checks.notCommon ? 'is-met' : ''}>
                        <Check size={12} aria-hidden="true" />
                        <span>Avoid common or predictable passwords</span>
                      </li>
                      <li className={hasAllCharacterTypes ? 'is-met' : ''}>
                        <Check size={12} aria-hidden="true" />
                        <span>Encourage uppercase, lowercase, numbers &amp; symbols</span>
                      </li>
                    </ul>
                  </div>

                  <div className="auth-field-group">
                    <label htmlFor="auth-confirm-password">Confirm password</label>
                    <div className="auth-password-field">
                      <input
                        id="auth-confirm-password"
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmPassword}
                        disabled={submitting}
                        onChange={(event) => {
                          setConfirmPassword(event.target.value)
                          if (formError) setFormError(null)
                        }}
                        aria-invalid={Boolean(hasConfirmValue && !passwordsMatch)}
                        aria-describedby="auth-confirm-hint"
                        required
                      />
                      <button
                        type="button"
                        className="auth-visibility-btn"
                        onClick={() => setShowConfirmPassword((visible) => !visible)}
                        aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                        aria-pressed={showConfirmPassword}
                        disabled={submitting}
                      >
                        {showConfirmPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>
                  <p
                    id="auth-confirm-hint"
                    className={`auth-match-hint${
                      hasConfirmValue ? (passwordsMatch ? ' is-match' : ' is-mismatch') : ''
                    }`}
                    aria-live="polite"
                  >
                    {hasConfirmValue
                      ? passwordsMatch
                        ? 'Passwords match.'
                        : 'Passwords do not match.'
                      : 'Re-enter your password to confirm.'}
                  </p>
                </>
              )}

              <button
                className="command-primary"
                type="submit"
                disabled={signup ? !canSubmitSignup : submitting}
              >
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
                  setConfirmPassword('')
                  setShowPassword(false)
                  setShowConfirmPassword(false)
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
