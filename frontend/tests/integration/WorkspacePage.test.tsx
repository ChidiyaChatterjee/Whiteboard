// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkspacePage } from '../../src/features/canvas/pages/WorkspacePage'
import { loadBoards, saveBoards } from '../../src/services/boardStorage'
import * as persistence from '../../src/services/persistence'
import { useCanvasStore } from '../../src/stores/canvasStore'
import { useSettingsStore } from '../../src/stores/settingsStore'

describe('WorkspacePage local autosave setting', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    useSettingsStore.getState().hydrateSettings()
    useCanvasStore.getState().reset([])
    saveBoards([
      {
        id: 'board-1',
        title: 'Initial Title',
        objects: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ])
    vi.spyOn(persistence, 'loadPersistedBoards').mockResolvedValue([])
    vi.spyOn(persistence, 'savePersistedBoard').mockResolvedValue(undefined)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      disconnect() {}
    })
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    window.localStorage.clear()
  })

  it('pauses automatic saving when localAutosave is disabled and resumes when re-enabled', async () => {
    useSettingsStore.getState().setLocalAutosave(false)

    render(
      <MemoryRouter initialEntries={['/board/board-1']}>
        <Routes>
          <Route path="/board/:id" element={<WorkspacePage />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(screen.getByText('PAUSED')).toBeTruthy()

    const titleInput = screen.getByLabelText('Board title')
    fireEvent.change(titleInput, { target: { value: 'Unsaved Edit' } })

    await act(async () => {
      vi.advanceTimersByTime(1000)
      await Promise.resolve()
    })

    expect(loadBoards()[0]?.title).toBe('Initial Title')
    expect(persistence.savePersistedBoard).not.toHaveBeenCalled()

    act(() => {
      useSettingsStore.getState().setLocalAutosave(true)
    })

    await act(async () => {
      vi.advanceTimersByTime(600)
      await Promise.resolve()
    })

    expect(loadBoards()[0]?.title).toBe('Unsaved Edit')
    expect(persistence.savePersistedBoard).toHaveBeenCalledTimes(1)
    expect(screen.getByText('SAVED')).toBeTruthy()
  })
})
