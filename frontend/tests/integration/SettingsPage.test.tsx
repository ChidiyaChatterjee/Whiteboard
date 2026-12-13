// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SettingsPage } from '../../src/features/settings/pages/SettingsPage'
import { SETTINGS_STORAGE_KEY, useSettingsStore } from '../../src/stores/settingsStore'

const mockNavigate = vi.fn()

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  }
})

describe('SettingsPage', () => {
  beforeEach(() => {
    mockNavigate.mockReset()
    window.localStorage.clear()
    useSettingsStore.getState().hydrateSettings()
  })

  afterEach(() => {
    cleanup()
    window.localStorage.clear()
  })

  it('renders custom stamp-box toggles with ON/OFF state labels and Storage & Engine metadata', () => {
    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>,
    )

    const gridToggle = screen.getByLabelText(/Canvas grid/i) as HTMLInputElement
    const autosaveToggle = screen.getByLabelText(/Local autosave/i) as HTMLInputElement

    expect(gridToggle.checked).toBe(true)
    expect(autosaveToggle.checked).toBe(true)
    expect(screen.getAllByText('ON')).toHaveLength(2)
    expect(screen.getByText('STORAGE: INDEXEDDB LOCAL · SCHEMA V2')).toBeTruthy()

    fireEvent.click(gridToggle)
    expect(gridToggle.checked).toBe(false)
    expect(screen.getByText('OFF')).toBeTruthy()
    expect(screen.getByText('ON')).toBeTruthy()

    fireEvent.click(autosaveToggle)
    expect(autosaveToggle.checked).toBe(false)
    expect(screen.getAllByText('OFF')).toHaveLength(2)

    expect(JSON.parse(window.localStorage.getItem(SETTINGS_STORAGE_KEY) ?? '{}')).toEqual({
      canvasGrid: false,
      localAutosave: false,
    })
  })

  it('restores persisted settings across reloads', () => {
    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ canvasGrid: false, localAutosave: false }),
    )
    useSettingsStore.getState().hydrateSettings()

    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>,
    )

    const gridToggle = screen.getByLabelText(/Canvas grid/i) as HTMLInputElement
    const autosaveToggle = screen.getByLabelText(/Local autosave/i) as HTMLInputElement
    expect(gridToggle.checked).toBe(false)
    expect(autosaveToggle.checked).toBe(false)
    expect(screen.getAllByText('OFF')).toHaveLength(2)
  })

  it('navigates back on Close and to dashboard on wordmark click', () => {
    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(mockNavigate).toHaveBeenCalledWith(-1)

    fireEvent.click(screen.getByRole('button', { name: /WHITEBOARD/i }))
    expect(mockNavigate).toHaveBeenCalledWith('/dashboard')
  })
})
