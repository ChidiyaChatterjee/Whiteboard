// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TemplatesPage } from '../../src/features/templates/pages/TemplatesPage'
import * as authService from '../../src/services/authService'
import { createBoard, loadBoards, saveBoards } from '../../src/services/boardStorage'
import * as persistence from '../../src/services/persistence'

const mockNavigate = vi.fn()

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  }
})

describe('TemplatesPage', () => {
  beforeEach(() => {
    localStorage.clear()
    authService.setWorkspaceScope({ mode: 'guest' })
    mockNavigate.mockReset()
    vi.restoreAllMocks()
    vi.spyOn(authService, 'getSessionUser').mockResolvedValue(null)
  })

  afterEach(() => {
    cleanup()
  })

  it('guards rapid double-click so only one template board is created per click', () => {
    const saveSpy = vi.spyOn(persistence, 'savePersistedBoard').mockResolvedValue()

    render(
      <MemoryRouter>
        <TemplatesPage />
      </MemoryRouter>,
    )

    const card = screen.getByRole('button', { name: /System map/i })
    fireEvent.click(card)
    fireEvent.click(card)

    const boards = loadBoards()
    expect(boards).toHaveLength(1)
    expect(boards[0].title).toBe('System map')
    expect(saveSpy).toHaveBeenCalledTimes(1)
    expect(mockNavigate).toHaveBeenCalledTimes(1)
  })

  it('appends a (Copy) suffix when creating another board from an already-used template', () => {
    saveBoards([
      {
        id: 'existing-system-map',
        title: 'System map',
        objects: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ])
    vi.spyOn(persistence, 'savePersistedBoard').mockResolvedValue()

    render(
      <MemoryRouter>
        <TemplatesPage />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: /System map/i }))

    const boards = loadBoards()
    expect(boards).toHaveLength(2)
    expect(boards[0].title).toBe('System map (Copy)')
    expect(boards[0].id).not.toBe('existing-system-map')
  })

  it('opens an enlarged template preview modal and creates a board from inside it', () => {
    vi.spyOn(persistence, 'savePersistedBoard').mockResolvedValue()

    render(
      <MemoryRouter>
        <TemplatesPage />
      </MemoryRouter>,
    )

    const previewTriggers = screen.getAllByRole('button', { name: 'Enlarge schematic preview' })
    fireEvent.click(previewTriggers[1])
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Workshop flow' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Use this template/i }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(loadBoards()[0].title).toBe('Workshop flow')
    expect(mockNavigate).toHaveBeenCalledTimes(1)
  })

  it('blocks template board creation when the guest 3-board limit is reached', () => {
    saveBoards([createBoard('G1'), createBoard('G2'), createBoard('G3')], { mode: 'guest' })

    render(
      <MemoryRouter>
        <TemplatesPage />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: /System map/i }))
    expect(screen.getByRole('alert').textContent).toContain('up to 3 boards')
    expect(loadBoards({ mode: 'guest' })).toHaveLength(3)
    expect(mockNavigate).not.toHaveBeenCalled()
  })
})
