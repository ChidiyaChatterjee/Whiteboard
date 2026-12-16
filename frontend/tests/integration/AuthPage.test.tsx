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

  it('shows resend verification option when unverified login is rejected', async () => {
    vi.spyOn(authService, 'loginUser').mockRejectedValue(
      new authService.AuthApiError(
        'Please verify your email address before signing in.',
        403,
        'EMAIL_NOT_VERIFIED',
      ),
    )
    const resendSpy = vi.spyOn(verificationApi, 'resendVerificationEmail').mockResolvedValue({
      message: 'If an unverified account exists for that email address, a verification link has been sent.',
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
      expect(screen.getByRole('status').textContent).toContain('verification link has been sent')
    })
  })

  it('shows Check your email state after registration and allows resending without Web Storage tokens', async () => {
    let resolveRegister!: (res: verificationApi.RegisterVerificationResponse) => void
    const registerSpy = vi.spyOn(verificationApi, 'registerWithVerification').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRegister = resolve
        }),
    )
    const resendSpy = vi.spyOn(verificationApi, 'resendVerificationEmail').mockResolvedValue({
      message: 'Verification link resent.',
    })

    render(
      <MemoryRouter initialEntries={['/signup']}>
        <AuthPage />
      </MemoryRouter>,
    )

    expect(screen.getByRole('heading', { name: 'Start a new board.' })).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: ' alex@example.com ' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret1234' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))

    expect(registerSpy).toHaveBeenCalledWith('alex@example.com', 'secret1234')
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
      expect(screen.getByRole('status').textContent).toBe('Verification link resent.')
    })

    fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }))
    expect(mockNavigate).toHaveBeenCalledWith('/login')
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
        'If an unverified account exists for that email address, a verification link has been sent.',
      )
    })

    // Editing email clears stale resend controls/status for the previous address
    fireEvent.change(emailInput, { target: { value: 'other@example.com' } })
    expect(screen.queryByRole('button', { name: 'Resend verification email' })).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })
})
