// @vitest-environment jsdom
import { StrictMode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DashboardPage } from '../../src/features/dashboard/pages/DashboardPage'
import { loadBoards, saveBoards } from '../../src/services/boardStorage'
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
    mockNavigate.mockReset()
    vi.restoreAllMocks()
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
})
