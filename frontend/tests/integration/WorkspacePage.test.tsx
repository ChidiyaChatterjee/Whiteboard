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

  it('inserts a library shape, edits its label via Enter without firing shortcuts/delete, and persists the label', async () => {
    render(
      <MemoryRouter initialEntries={['/board/board-1']}>
        <Routes>
          <Route path="/board/:id" element={<WorkspacePage />} />
        </Routes>
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Shape library' }))
    fireEvent.click(screen.getByRole('button', { name: 'Process' }))
    expect(useCanvasStore.getState().objects).toHaveLength(1)

    fireEvent.keyDown(window, { key: 'Enter' })
    const editor = screen.getByRole('textbox', { name: 'Shape text' }) as HTMLTextAreaElement
    expect(editor.value).toBe('Process')

    // Shortcuts and deletion keys while editor is focused must not switch tools or delete the shape
    for (const key of ['v', 'h', 'r', 'o', 'a', 'p', 't', 'e', 'Delete', 'Backspace']) {
      fireEvent.keyDown(editor, { key })
      fireEvent.keyDown(window, { key })
    }
    expect(useCanvasStore.getState().activeTool).toBe('select')
    expect(useCanvasStore.getState().objects).toHaveLength(1)

    fireEvent.change(editor, { target: { value: 'Auth Service' } })
    fireEvent.keyDown(editor, { key: 'Enter' })

    expect(useCanvasStore.getState().objects[0]?.text).toBe('Auth Service')

    await act(async () => {
      vi.advanceTimersByTime(600)
      await Promise.resolve()
    })

    expect(loadBoards()[0]?.objects[0]?.text).toBe('Auth Service')
    expect(persistence.savePersistedBoard).toHaveBeenCalled()
  })
})
