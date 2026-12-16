// @vitest-environment jsdom
import { StrictMode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DashboardPage } from '../../src/features/dashboard/pages/DashboardPage'
import * as boardApi from '../../src/features/workspace/boardApi'
import * as authService from '../../src/services/authService'
import { LEGACY_STORAGE_KEY, loadBoards, saveBoards } from '../../src/services/boardStorage'
import * as persistence from '../../src/services/persistence'
import type { BoardDocument } from '../../src/types/canvas'

const mockNavigate = vi.fn()

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  }
})

function sampleBoard(overrides: Partial<BoardDocument> = {}): BoardDocument {
  return {
    id: overrides.id ?? 'board-1',
    title: overrides.title ?? 'System map',
    objects: overrides.objects ?? [],
    createdAt: overrides.createdAt ?? '2026-01-01T00:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-01-01T00:00:00.000Z',
    ...(overrides.seedKey ? { seedKey: overrides.seedKey } : {}),
  }
}

describe('DashboardPage', () => {
  beforeEach(() => {
    localStorage.clear()
    authService.setWorkspaceScope({ mode: 'guest' })
    mockNavigate.mockReset()
    vi.restoreAllMocks()
    vi.spyOn(authService, 'getSessionUser').mockResolvedValue(null)
    vi.spyOn(boardApi, 'fetchAccountBoards').mockResolvedValue([])
    vi.spyOn(boardApi, 'upsertAccountBoard').mockImplementation(async (board) => board)
    vi.spyOn(boardApi, 'deleteAccountBoard').mockResolvedValue()
  })

  afterEach(() => {
    cleanup()
  })

  it('does not create duplicate entries under StrictMode or when hydrating from IndexedDB', async () => {
    const board = sampleBoard({ id: 'board-1', seedKey: 'template:system' })
    saveBoards([board])
    vi.spyOn(persistence, 'loadPersistedBoards').mockResolvedValue([board])
    vi.spyOn(persistence, 'savePersistedBoards').mockResolvedValue()

    render(
      <StrictMode>
        <MemoryRouter>
          <DashboardPage />
        </MemoryRouter>
      </StrictMode>,
    )

    await waitFor(() => {
      expect(persistence.loadPersistedBoards).toHaveBeenCalled()
    })

    expect(screen.getAllByText('System map')).toHaveLength(1)
    expect(screen.getByText('01 BOARD')).toBeTruthy()
  })

  it('restores boards from IndexedDB when localStorage is empty without duplicating on refresh', async () => {
    const board = sampleBoard({ id: 'persisted-1', title: 'Persisted board' })
    vi.spyOn(persistence, 'loadPersistedBoards').mockResolvedValue([board, board])
    vi.spyOn(persistence, 'savePersistedBoards').mockResolvedValue()

    const { unmount } = render(
      <StrictMode>
        <MemoryRouter>
          <DashboardPage />
        </MemoryRouter>
      </StrictMode>,
    )

    await waitFor(() => {
      expect(screen.getByText('Persisted board')).toBeTruthy()
    })
    expect(screen.getAllByText('Persisted board')).toHaveLength(1)

    unmount()
    render(
      <StrictMode>
        <MemoryRouter>
          <DashboardPage />
        </MemoryRouter>
      </StrictMode>,
    )

    await waitFor(() => {
      expect(screen.getAllByText('Persisted board')).toHaveLength(1)
    })
  })

  it('duplicates a board with a clear (Copy) suffix and deletes unwanted duplicates from both stores', async () => {
    const board = sampleBoard({ id: 'board-1', title: 'Project brief' })
    saveBoards([board])
    vi.spyOn(persistence, 'loadPersistedBoards').mockResolvedValue([board])
    const saveOneSpy = vi.spyOn(persistence, 'savePersistedBoard').mockResolvedValue()
    const deleteOneSpy = vi.spyOn(persistence, 'deletePersistedBoard').mockResolvedValue()
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Actions for Project brief' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }))

    expect(screen.getByText('Project brief')).toBeTruthy()
    expect(screen.getByText('Project brief (Copy)')).toBeTruthy()
    expect(saveOneSpy).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Actions for Project brief (Copy)' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }))

    expect(screen.queryByText('Project brief (Copy)')).toBeNull()
    expect(screen.getByText('Project brief')).toBeTruthy()
    expect(deleteOneSpy).toHaveBeenCalledTimes(1)
  })

  it('guards rapid double-clicks on New board so only one board is created', () => {
    vi.spyOn(persistence, 'loadPersistedBoards').mockResolvedValue([])
    vi.spyOn(persistence, 'savePersistedBoard').mockResolvedValue()

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    )

    const newButton = screen.getByRole('button', { name: /New board/i })
    fireEvent.click(newButton)
    fireEvent.click(newButton)

    expect(mockNavigate).toHaveBeenCalledTimes(1)
  })

  it('auto-numbers new blank boards sequentially and avoids rename collisions', () => {
    saveBoards([
      sampleBoard({ id: 'b-1', title: 'Untitled board' }),
      sampleBoard({ id: 'b-2', title: 'Project brief' }),
    ])
    vi.spyOn(persistence, 'loadPersistedBoards').mockResolvedValue([])
    vi.spyOn(persistence, 'savePersistedBoard').mockResolvedValue()
    vi.spyOn(window, 'prompt').mockReturnValue('Project brief')

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: /New board/i }))
    expect(loadBoards()[0].title).toBe('Untitled board 2')

    fireEvent.click(screen.getByRole('button', { name: 'Actions for Untitled board 2' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))

    expect(screen.getByText('Project brief 2')).toBeTruthy()
  })

  it('uses singular 1 ELEMENT for 1 object and plural ELEMENTS otherwise', () => {
    const oneObj = {
      id: 'obj-1',
      type: 'rectangle' as const,
      x: 0,
      y: 0,
      width: 40,
      height: 40,
      rotation: 0,
      fill: '#fff',
      stroke: '#000',
      strokeWidth: 2,
    }
    saveBoards([
      sampleBoard({ id: 'b-zero', title: 'Empty', objects: [] }),
      sampleBoard({ id: 'b-one', title: 'Single', objects: [oneObj] }),
      sampleBoard({ id: 'b-two', title: 'Pair', objects: [oneObj, { ...oneObj, id: 'obj-2' }] }),
    ])
    vi.spyOn(persistence, 'loadPersistedBoards').mockResolvedValue([])

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    )

    expect(screen.getByText(/0 ELEMENTS/)).toBeTruthy()
    expect(screen.getByText(/1 ELEMENT$/)).toBeTruthy()
    expect(screen.getByText(/2 ELEMENTS/)).toBeTruthy()
  })

  it('renders freehand board thumbnails without mixing pressure values into coordinates', () => {
    const strokeBoard = sampleBoard({
      id: 'b-freehand',
      title: 'Sketch board',
      objects: [
        {
          id: 'free-1',
          type: 'freehand',
          x: 100,
          y: 200,
          width: 40,
          height: 30,
          rotation: 0,
          fill: 'transparent',
          stroke: '#08090B',
          strokeWidth: 2,
          pointsFormat: 'xy-pressure-v1',
          points: [0, 0, 0.5, 20, 10, 0.5, 40, 30, 0.5],
        },
      ],
    })
    saveBoards([strokeBoard])
    vi.spyOn(persistence, 'loadPersistedBoards').mockResolvedValue([strokeBoard])

    const { container } = render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    )

    const polyline = container.querySelector('.board-thumbnail-art polyline')
    expect(polyline).toBeTruthy()
    expect(polyline?.getAttribute('points')).toBe('100,200 120,210 140,230')
  })

  it('toggles chronological and alphabetical sorting cleanly via Sort control', () => {
    saveBoards([
      sampleBoard({ id: 'b-zeta', title: 'Zeta flow' }),
      sampleBoard({ id: 'b-alpha', title: 'Alpha diagram' }),
    ])
    vi.spyOn(persistence, 'loadPersistedBoards').mockResolvedValue([])

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    )

    const sortButton = screen.getByRole('button', { name: /Sort: Recent/i })
    expect(screen.getByText('RECENT')).toBeTruthy()

    fireEvent.click(sortButton)
    expect(screen.getByRole('button', { name: /Sort: A–Z/i }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('ALPHABETICAL')).toBeTruthy()
    const openLinks = screen.getAllByRole('button', { name: /^Open /i })
    expect(openLinks[0].getAttribute('aria-label')).toBe('Open Alpha diagram')
    expect(openLinks[1].getAttribute('aria-label')).toBe('Open Zeta flow')
  })

  it('surfaces a dismissible status notice when browser database sync fails', async () => {
    saveBoards([sampleBoard({ id: 'b-1', title: 'Local cache board' })])
    vi.spyOn(persistence, 'loadPersistedBoards').mockRejectedValue(new Error('IndexedDB blocked'))

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByRole('status')).toBeTruthy()
    })
    expect(screen.getByText(/Browser database unavailable/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss storage notice' }))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('shows Guest workspace quota, isolates Guest/User A/User B across logout & switch, and preserves unsynced boards', async () => {
    // Seed 3 guest boards and an untagged legacy board
    saveBoards(
      [
        sampleBoard({ id: 'g-1', title: 'Guest 1' }),
        sampleBoard({ id: 'g-2', title: 'Guest 2' }),
        sampleBoard({ id: 'g-3', title: 'Guest 3' }),
      ],
      { mode: 'guest' },
    )
    localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify([sampleBoard({ id: 'leg-1', title: 'Legacy Draft' })]))
    vi.spyOn(persistence, 'loadPersistedBoards').mockResolvedValue([])

    const guestView = render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText(/3 \/ 3 boards/i)).toBeTruthy()
    })
    expect(screen.getByText('Guest 1')).toBeTruthy()
    expect(screen.queryByText('Legacy Draft')).toBeNull()

    // Guest cannot create a 4th board and gets an upgrade prompt while preserving all 3 boards
    fireEvent.click(screen.getByRole('button', { name: /New board/i }))
    expect(screen.getByRole('alert').textContent).toContain('up to 3 boards')
    expect(mockNavigate).not.toHaveBeenCalled()
    expect(loadBoards({ mode: 'guest' })).toHaveLength(3)
    guestView.unmount()

    // User A logs in: sees only User A's boards (not guest boards) + unsynced local account edit preserved
    const userA = { id: 'user-a', email: 'a@example.com', created_at: '2026-12-15T10:00:00+00:00' }
    const userAUnsynced = sampleBoard({
      id: 'a-local-1',
      title: 'User A Unsynced',
      scope: 'account',
      ownerId: 'user-a',
      updatedAt: '2026-12-16T02:00:00.000Z',
    })
    saveBoards([userAUnsynced], { mode: 'account', userId: 'user-a' })
    vi.spyOn(authService, 'getSessionUser').mockResolvedValue(userA)
    vi.spyOn(boardApi, 'fetchAccountBoards').mockResolvedValue([
      sampleBoard({ id: 'a-srv-1', title: 'User A Server Board', scope: 'account', ownerId: 'user-a' }),
    ])
    vi.spyOn(authService, 'logoutUser').mockImplementation(async () => {
      authService.setWorkspaceScope({ mode: 'guest' })
    })

    const userAView = render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText('a@example.com')).toBeTruthy()
      expect(screen.getByText('User A Server Board')).toBeTruthy()
      expect(screen.getByText('User A Unsynced')).toBeTruthy()
    })
    expect(screen.queryByText('Guest 1')).toBeNull()
    expect(boardApi.upsertAccountBoard).toHaveBeenCalledWith(expect.objectContaining({ id: 'a-local-1' }))

    // User A logs out: clears User A's boards immediately and returns to guest mode showing Guest boards
    fireEvent.click(screen.getByRole('button', { name: /Sign out/i }))
    await waitFor(() => {
      expect(screen.getByText('Guest 1')).toBeTruthy()
      expect(screen.queryByText('User A Server Board')).toBeNull()
      expect(screen.queryByText('User A Unsynced')).toBeNull()
    })
    userAView.unmount()

    // User B logs in: sees only User B's boards (neither User A's nor Guest's)
    vi.spyOn(authService, 'getSessionUser').mockResolvedValue({
      id: 'user-b',
      email: 'b@example.com',
      created_at: '2026-12-15T10:00:00+00:00',
    })
    vi.spyOn(boardApi, 'fetchAccountBoards').mockResolvedValue([
      sampleBoard({ id: 'b-srv-1', title: 'User B Board', scope: 'account', ownerId: 'user-b' }),
    ])

    const userBView = render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText('User B Board')).toBeTruthy()
    })
    expect(screen.queryByText('User A Server Board')).toBeNull()
    expect(screen.queryByText('Guest 1')).toBeNull()
    userBView.unmount()

    // User A logs back in: original boards (server + unsynced local) remain intact
    vi.spyOn(authService, 'getSessionUser').mockResolvedValue(userA)
    vi.spyOn(boardApi, 'fetchAccountBoards').mockResolvedValue([
      sampleBoard({ id: 'a-srv-1', title: 'User A Server Board', scope: 'account', ownerId: 'user-a' }),
    ])

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText('User A Server Board')).toBeTruthy()
      expect(screen.getByText('User A Unsynced')).toBeTruthy()
    })
  })
})
