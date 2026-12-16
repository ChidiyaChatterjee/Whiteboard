// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthPage } from '../../src/features/auth/pages/AuthPage'
import * as verificationApi from '../../src/features/auth/services/verificationApi'
import * as authService from '../../src/services/authService'

const mockNavigate = vi.fn()

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  }
})

describe('AuthPage', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    mockNavigate.mockReset()
    vi.restoreAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('shows accessible validation errors for invalid email or password under 8 characters', () => {
    const loginSpy = vi.spyOn(authService, 'loginUser')

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthPage />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByRole('alert').textContent).toBe('Enter a valid email address.')
    expect(loginSpy).not.toHaveBeenCalled()
    expect(mockNavigate).not.toHaveBeenCalled()

    const emailInput = screen.getByLabelText('Email') as HTMLInputElement
    const passwordInput = screen.getByLabelText('Password') as HTMLInputElement
    fireEvent.change(emailInput, { target: { value: 'alex@example.com' } })
    expect(screen.queryByRole('alert')).toBeNull()

    fireEvent.change(passwordInput, { target: { value: '1234567' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByRole('alert').textContent).toBe('Password must be at least 8 characters.')
    expect(loginSpy).not.toHaveBeenCalled()
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it('clears previous unverified login error when resending and displays generic confirmation', async () => {
    vi.spyOn(authService, 'loginUser').mockRejectedValue(
      new authService.AuthApiError(
        'Please verify your email address before signing in.',
        403,
        'EMAIL_NOT_VERIFIED',
      ),
    )
    const resendSpy = vi.spyOn(verificationApi, 'resendVerificationEmail').mockResolvedValue({
      message:
        'If an eligible account exists for that email address, you may receive a verification link shortly.',
    })

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthPage />
      </MemoryRouter>,
    )

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'Alex@Example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret1234' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('verify your email')
    })
    expect(mockNavigate).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Resend verification email' }))
    await waitFor(() => {
      expect(resendSpy).toHaveBeenCalledWith('alex@example.com')
      expect(screen.getByRole('status').textContent).toBe(
        'If an eligible account exists for that email address, you may receive a verification link shortly.',
      )
    })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows network/server error without delivery confirmation when resend fails', async () => {
    vi.spyOn(authService, 'loginUser').mockRejectedValue(
      new authService.AuthApiError(
        'Please verify your email address before signing in.',
        403,
        'EMAIL_NOT_VERIFIED',
      ),
    )
    vi.spyOn(verificationApi, 'resendVerificationEmail').mockRejectedValue(
      new authService.AuthApiError(
        'Unable to reach the authentication server. Ensure the backend service is running.',
        0,
        'NETWORK_ERROR',
      ),
    )

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthPage />
      </MemoryRouter>,
    )

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'alex@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret1234' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resend verification email' })).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Resend verification email' }))
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Unable to reach the authentication server')
    })
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('shows Check your email state after registration with valid strong password and confirmation', async () => {
    let resolveRegister!: (res: verificationApi.RegisterVerificationResponse) => void
    const registerSpy = vi.spyOn(verificationApi, 'registerWithVerification').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRegister = resolve
        }),
    )
    const resendSpy = vi.spyOn(verificationApi, 'resendVerificationEmail').mockResolvedValue({
      message:
        'If an eligible account exists for that email address, you may receive a verification link shortly.',
    })

    render(
      <MemoryRouter initialEntries={['/signup']}>
        <AuthPage />
      </MemoryRouter>,
    )

    expect(screen.getByRole('heading', { name: 'Start a new board.' })).toBeTruthy()
    const submitBtn = screen.getByRole('button', { name: 'Create account' }) as HTMLButtonElement
    expect(submitBtn.disabled).toBe(true)

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: ' alex@example.com ' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Sunrise!2026#Plan' } })
    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'Sunrise!2026#Plan' },
    })
    expect(submitBtn.disabled).toBe(false)
    fireEvent.click(submitBtn)

    expect(registerSpy).toHaveBeenCalledWith('alex@example.com', 'Sunrise!2026#Plan')
    const pendingBtn = screen.getByRole('button', { name: 'Creating account...' }) as HTMLButtonElement
    expect(pendingBtn.disabled).toBe(true)

    resolveRegister({
      user: {
        id: 'user-1',
        email: 'alex@example.com',
        email_verified: false,
        created_at: '2026-12-15T10:00:00+00:00',
      },
      verification_required: true,
      message: 'Check your email.',
    })

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Check your email.' })).toBeTruthy()
    })
    expect(mockNavigate).not.toHaveBeenCalledWith('/dashboard')
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)

    fireEvent.click(screen.getByRole('button', { name: 'Resend verification email' }))
    await waitFor(() => {
      expect(resendSpy).toHaveBeenCalledWith('alex@example.com')
      expect(screen.getByRole('status').textContent).toBe(
        'If an eligible account exists for that email address, you may receive a verification link shortly.',
      )
    })

    fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }))
    expect(mockNavigate).toHaveBeenCalledWith('/login')
  })

  it('enforces live password strength, common denylist, max length, match feedback, and visibility toggles on signup', () => {
    render(
      <MemoryRouter initialEntries={['/signup']}>
        <AuthPage />
      </MemoryRouter>,
    )

    const passwordInput = screen.getByLabelText('Password') as HTMLInputElement
    const confirmInput = screen.getByLabelText('Confirm password') as HTMLInputElement
    const submitBtn = screen.getByRole('button', { name: 'Create account' }) as HTMLButtonElement

    // 1. Short (< 12) => Weak & disabled
    fireEvent.change(passwordInput, { target: { value: 'short12345' } })
    expect(screen.getByText('Weak')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('at least 12 characters')
    expect(submitBtn.disabled).toBe(true)

    // 2. Common >= 12 => Weak & disabled
    fireEvent.change(passwordInput, { target: { value: 'password1234' } })
    expect(screen.getByText('Weak')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('less common')
    expect(submitBtn.disabled).toBe(true)

    // 3. Exceeding max length (> 128) => Weak & disabled
    fireEvent.change(passwordInput, { target: { value: 'A1!' + 'x'.repeat(130) } })
    expect(screen.getByText('Weak')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('128 characters or fewer')
    expect(submitBtn.disabled).toBe(true)

    // 4. Long passphrase without all 4 character types => allowed, but variety item stays unticked
    fireEvent.change(passwordInput, { target: { value: 'aurora river cedar meadow' } })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(['Fair', 'Good', 'Strong']).toContain(
      screen.getByRole('progressbar', { name: 'Password strength' }).getAttribute('aria-valuetext'),
    )
    const varietyRequirement = screen
      .getByText('Encourage uppercase, lowercase, numbers & symbols')
      .closest('li')
    expect(varietyRequirement?.className).not.toContain('is-met')

    // Missing one class (e.g. no symbol) still keeps variety item unticked
    fireEvent.change(passwordInput, { target: { value: 'Sunrise2026Plan' } })
    expect(varietyRequirement?.className).not.toContain('is-met')

    fireEvent.change(confirmInput, { target: { value: 'aurora river cedar' } })
    expect(screen.getByText('Passwords do not match.')).toBeTruthy()
    expect(submitBtn.disabled).toBe(true)

    // 5. All 4 classes (upper, lower, number, symbol) + exact match ticks requirement & enables submit
    fireEvent.change(passwordInput, { target: { value: 'Sunrise!2026#Plan' } })
    fireEvent.change(confirmInput, { target: { value: 'Sunrise!2026#Plan' } })
    expect(varietyRequirement?.className).toContain('is-met')
    expect(screen.getByText('Strong')).toBeTruthy()
    expect(screen.getByText('Passwords match.')).toBeTruthy()
    expect(submitBtn.disabled).toBe(false)

    expect(passwordInput.type).toBe('password')
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }))
    expect(passwordInput.type).toBe('text')
    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }))
    expect(passwordInput.type).toBe('password')

    expect(confirmInput.type).toBe('password')
    fireEvent.click(screen.getByRole('button', { name: 'Show confirm password' }))
    expect(confirmInput.type).toBe('text')
  })

  it('navigates verified users to dashboard on login', async () => {
    vi.spyOn(authService, 'loginUser').mockResolvedValue({
      id: 'user-1',
      email: 'alex@example.com',
      created_at: '2026-12-15T10:00:00+00:00',
    })

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthPage />
      </MemoryRouter>,
    )

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'alex@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret1234' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/dashboard')
    })
  })

  it('clears stale resend prompt when email changes and prevents duplicate in-flight resend requests', async () => {
    vi.spyOn(authService, 'loginUser').mockRejectedValue(
      new authService.AuthApiError(
        'Please verify your email address before signing in.',
        403,
        'EMAIL_NOT_VERIFIED',
      ),
    )

    let resolveResend!: (res: verificationApi.ResendVerificationResponse) => void
    const resendSpy = vi.spyOn(verificationApi, 'resendVerificationEmail').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveResend = resolve
        }),
    )

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthPage />
      </MemoryRouter>,
    )

    const emailInput = screen.getByLabelText('Email') as HTMLInputElement
    fireEvent.change(emailInput, { target: { value: 'alex@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret1234' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resend verification email' })).toBeTruthy()
    })

    const resendBtn = screen.getByRole('button', { name: 'Resend verification email' })
    fireEvent.click(resendBtn)
    fireEvent.click(screen.getByRole('button', { name: 'Sending verification email...' }))
    expect(resendSpy).toHaveBeenCalledTimes(1)
    expect(resendSpy).toHaveBeenCalledWith('alex@example.com')

    resolveResend({ message: '' })
    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toBe(
        'If an eligible account exists for that email address, you may receive a verification link shortly.',
      )
    })

    // Editing email clears stale resend controls/status for the previous address
    fireEvent.change(emailInput, { target: { value: 'other@example.com' } })
    expect(screen.queryByRole('button', { name: 'Resend verification email' })).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })
})
