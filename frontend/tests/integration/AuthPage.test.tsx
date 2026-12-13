// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthPage } from '../../src/features/auth/pages/AuthPage'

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
    mockNavigate.mockReset()
  })

  afterEach(() => {
    cleanup()
  })

  it('shows accessible validation errors for invalid email or short password', () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthPage />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByRole('alert').textContent).toBe('Enter a valid email address.')
    expect(mockNavigate).not.toHaveBeenCalled()

    const emailInput = screen.getByLabelText('Email') as HTMLInputElement
    const passwordInput = screen.getByLabelText('Password') as HTMLInputElement
    fireEvent.change(emailInput, { target: { value: 'alex@example.com' } })
    expect(screen.queryByRole('alert')).toBeNull()

    fireEvent.change(passwordInput, { target: { value: '12345' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByRole('alert').textContent).toBe('Password must be at least 6 characters.')
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it('navigates to dashboard when valid credentials are submitted and toggles mode', () => {
    render(
      <MemoryRouter initialEntries={['/signup']}>
        <AuthPage />
      </MemoryRouter>,
    )

    expect(screen.getByRole('heading', { name: 'Start a new board.' })).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: ' alex@example.com ' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret12' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))

    expect(mockNavigate).toHaveBeenCalledWith('/dashboard')

    fireEvent.click(screen.getByRole('button', { name: 'Already have an account? Sign in' }))
    expect(mockNavigate).toHaveBeenCalledWith('/login')
  })
})
