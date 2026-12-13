// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TemplatesPage } from '../../src/features/templates/pages/TemplatesPage'
import { loadBoards, saveBoards } from '../../src/services/boardStorage'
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
    mockNavigate.mockReset()
    vi.restoreAllMocks()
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
})
