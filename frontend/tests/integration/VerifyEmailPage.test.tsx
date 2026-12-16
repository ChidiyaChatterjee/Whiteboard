// @vitest-environment jsdom
import { StrictMode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { VerifyEmailPage } from '../../src/features/auth/pages/VerifyEmailPage'
import * as verificationApi from '../../src/features/auth/services/verificationApi'
import { AuthApiError } from '../../src/services/authService'

const mockNavigate = vi.fn()

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  }
})

describe('VerifyEmailPage', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    mockNavigate.mockReset()
    vi.restoreAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('verifies token once under StrictMode, strips query param, and navigates to login', async () => {
    const verifySpy = vi.spyOn(verificationApi, 'verifyEmailToken').mockResolvedValue({
      email_verified: true,
      message: 'Your email has been verified. You can now sign in.',
    })

    render(
      <StrictMode>
        <MemoryRouter initialEntries={['/verify-email?token=valid-token-1234567890']}>
          <Routes>
            <Route path="/verify-email" element={<VerifyEmailPage />} />
          </Routes>
        </MemoryRouter>
      </StrictMode>,
    )

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Email verified.' })).toBeTruthy()
    })

    expect(verifySpy).toHaveBeenCalledTimes(1)
    expect(verifySpy).toHaveBeenCalledWith('valid-token-1234567890')
    expect(mockNavigate).toHaveBeenCalledWith('/verify-email', { replace: true })
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)

    fireEvent.click(screen.getByRole('button', { name: 'Continue to sign in' }))
    expect(mockNavigate).toHaveBeenCalledWith('/login')
  })

  it('handles expired or invalid verification tokens and supports resend', async () => {
    vi.spyOn(verificationApi, 'verifyEmailToken').mockRejectedValue(
      new AuthApiError(
        'This verification link has expired. Request a new one.',
        400,
        'VERIFICATION_TOKEN_EXPIRED',
      ),
    )
    const resendSpy = vi.spyOn(verificationApi, 'resendVerificationEmail').mockResolvedValue({
      message: 'If an unverified account exists for that email address, a verification link has been sent.',
    })

    render(
      <MemoryRouter initialEntries={['/verify-email?token=expired-token-1234567890']}>
        <Routes>
          <Route path="/verify-email" element={<VerifyEmailPage />} />
        </Routes>
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Verification unavailable.' })).toBeTruthy()
    })
    expect(screen.getByRole('alert').textContent).toContain('expired')
    expect(screen.getByRole('alert').textContent).not.toContain('expired-token-1234567890')

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'user@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Resend verification email' }))

    await waitFor(() => {
      expect(resendSpy).toHaveBeenCalledWith('user@example.com')
      expect(screen.getByRole('status').textContent).toContain('verification link has been sent')
    })
  })

  it('shows error immediately when verification link has no token', () => {
    const verifySpy = vi.spyOn(verificationApi, 'verifyEmailToken')

    render(
      <MemoryRouter initialEntries={['/verify-email']}>
        <Routes>
          <Route path="/verify-email" element={<VerifyEmailPage />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(verifySpy).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { name: 'Verification unavailable.' })).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('missing or invalid')
  })
})
