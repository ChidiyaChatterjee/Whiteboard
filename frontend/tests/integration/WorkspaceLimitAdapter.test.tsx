// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkspacePage } from '../../src/features/canvas/pages/WorkspacePage'
import { WorkspaceLimitAdapter } from '../../src/features/workspace/WorkspaceLimitAdapter'
import * as boardApi from '../../src/features/workspace/boardApi'
import { GUEST_MAX_ELEMENTS_PER_BOARD } from '../../src/features/workspace/limits'
import * as authService from '../../src/services/authService'
import { saveBoards } from '../../src/services/boardStorage'
import * as persistence from '../../src/services/persistence'
import { useCanvasStore } from '../../src/stores/canvasStore'
import { useSettingsStore } from '../../src/stores/settingsStore'
import type { BoardDocument, CanvasObject } from '../../src/types/canvas'

function makeObject(index: number): CanvasObject {
  return {
    id: `el-${index}`,
    type: 'rectangle',
    x: index * 12,
    y: 20,
    width: 60,
    height: 40,
    rotation: 0,
    fill: '#FAF9F5',
    stroke: '#20211F',
    strokeWidth: 2,
  }
}

function makeBoard(id: string, title: string, objects: CanvasObject[] = []): BoardDocument {
  return {
    id,
    title,
    objects,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

describe('WorkspaceLimitAdapter', () => {
  beforeEach(() => {
    window.localStorage.clear()
    authService.setWorkspaceScope({ mode: 'guest' })
    useSettingsStore.getState().hydrateSettings()
    useCanvasStore.getState().reset([])
    vi.restoreAllMocks()
    vi.spyOn(authService, 'getSessionUser').mockResolvedValue(null)
    vi.spyOn(boardApi, 'fetchAccountBoards').mockResolvedValue([])
    vi.spyOn(boardApi, 'upsertAccountBoard').mockImplementation(async (b) => b)
    vi.spyOn(persistence, 'loadPersistedBoards').mockResolvedValue([])
    vi.spyOn(persistence, 'savePersistedBoard').mockResolvedValue()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    window.localStorage.clear()
  })

  it('allows up to 50 elements on a guest board, blocks the 51st without touching WorkspacePage, and lifts limit for signed-in users', async () => {
    saveBoards([makeBoard('guest-1', 'Guest Board')], { mode: 'guest' })

    const guestView = render(
      <MemoryRouter initialEntries={['/board/guest-1']}>
        <Routes>
          <Route
            path="/board/:id"
            element={
              <WorkspaceLimitAdapter>
                <WorkspacePage />
              </WorkspaceLimitAdapter>
            }
          />
        </Routes>
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByLabelText('Board title')).toBeTruthy()
    })

    const fifty = Array.from({ length: GUEST_MAX_ELEMENTS_PER_BOARD }, (_, i) => makeObject(i))
    act(() => {
      useCanvasStore.getState().commitObjects(fifty)
    })
    expect(useCanvasStore.getState().objects).toHaveLength(50)
    expect(screen.queryByRole('alert')).toBeNull()

    // Adding a 51st element is reverted cleanly and opens the upgrade prompt
    act(() => {
      useCanvasStore.getState().commitObjects([...fifty, makeObject(50)])
    })
    expect(useCanvasStore.getState().objects).toHaveLength(50)
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Guest element limit reached (50 / 50)')
    })
    guestView.unmount()

    // Signed-in user can add > 50 elements with no guest restriction
    const user = { id: 'user-a', email: 'a@example.com', created_at: '2026-12-16T00:00:00Z' }
    authService.setWorkspaceScope({ mode: 'account', userId: user.id })
    vi.spyOn(authService, 'getSessionUser').mockResolvedValue(user)
    saveBoards([makeBoard('acc-1', 'Account Board', [],)], { mode: 'account', userId: user.id })

    render(
      <MemoryRouter initialEntries={['/board/acc-1']}>
        <Routes>
          <Route
            path="/board/:id"
            element={
              <WorkspaceLimitAdapter>
                <WorkspacePage />
              </WorkspaceLimitAdapter>
            }
          />
        </Routes>
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByLabelText('Board title')).toBeTruthy()
    })

    const fiftyOne = Array.from({ length: 51 }, (_, i) => makeObject(i))
    act(() => {
      useCanvasStore.getState().commitObjects(fiftyOne)
    })
    expect(useCanvasStore.getState().objects).toHaveLength(51)
  })

  it('prevents bypassing the 3-board guest cap via direct URL navigation', async () => {
    saveBoards(
      [
        makeBoard('g-1', 'Board 1'),
        makeBoard('g-2', 'Board 2'),
        makeBoard('g-3', 'Board 3'),
      ],
      { mode: 'guest' },
    )

    render(
      <MemoryRouter initialEntries={['/board/g-new-4']}>
        <Routes>
          <Route
            path="/board/:id"
            element={
              <WorkspaceLimitAdapter>
                <WorkspacePage />
              </WorkspaceLimitAdapter>
            }
          />
        </Routes>
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Maximum of 3 guest boards reached.' })).toBeTruthy()
    })
    expect(screen.queryByLabelText('Board title')).toBeNull()
  })
})
