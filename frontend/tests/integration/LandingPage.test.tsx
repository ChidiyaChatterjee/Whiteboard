// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computeEdgeSegment } from '../../src/features/marketing/components/diagramGeometry'
import { LandingPage } from '../../src/features/marketing/pages/LandingPage'

const mockNavigate = vi.fn()

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  }
})

describe('computeEdgeSegment', () => {
  it('connects exact horizontal, vertical, and diagonal box edges', () => {
    const horizontal = computeEdgeSegment(
      { left: 100, top: 100, width: 100, height: 60 },
      { left: 300, top: 100, width: 100, height: 60 },
      { left: 0, top: 0 },
    )
    expect(horizontal).toEqual({ x1: 200, y1: 130, x2: 299.5, y2: 130 })

    const vertical = computeEdgeSegment(
      { left: 100, top: 100, width: 100, height: 60 },
      { left: 100, top: 260, width: 100, height: 60 },
      { left: 0, top: 0 },
    )
    expect(vertical).toEqual({ x1: 150, y1: 160, x2: 150, y2: 259.5 })

    const diagonal = computeEdgeSegment(
      { left: 10, top: 10, width: 100, height: 50 },
      { left: 210, top: 110, width: 100, height: 50 },
      { left: 10, top: 10 },
    )
    // Relative centers: (50, 25) -> (250, 125), dx=200, dy=100, t=0.25 => start (100, 50), end (200, 100) minus 0.5px unit vector
    expect(diagonal?.x1).toBeCloseTo(100, 5)
    expect(diagonal?.y1).toBeCloseTo(50, 5)
    expect(diagonal?.x2).toBeLessThan(200)
    expect(diagonal?.x2).toBeGreaterThan(199)
    expect(diagonal?.y2).toBeLessThan(100)
    expect(diagonal?.y2).toBeGreaterThan(99)
  })
})

describe('LandingPage', () => {
  beforeEach(() => {
    mockNavigate.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    cleanup()
  })

  it('renders structured hero mini-board and minimal shell around From question to clarity without filler sections', () => {
    const { container } = render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    )

    expect(screen.getByText('SHEET 00 // STUDIO')).toBeTruthy()
    expect(screen.getByText('REV 01')).toBeTruthy()
    expect(screen.getByText('LIVE SKETCH // BOARD 01')).toBeTruthy()
    expect(screen.getByText('NODE 02 // EDGE MAP · ACTIVE')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Workflow' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Boards' })).toBeTruthy()
    expect(screen.getByText('SCALE 1:1 — UNBOUNDED')).toBeTruthy()
    expect(screen.getByText('From question to clarity.')).toBeTruthy()
    expect(screen.getByText('Start with a question.')).toBeTruthy()
    expect(screen.getByText('Draw & connect ideas.')).toBeTruthy()
    expect(screen.getByText('Edit & explain every step.')).toBeTruthy()
    expect(container.querySelector('.atelier-features')).toBeNull()
    expect(container.querySelectorAll('.diagram-connector-svg')).toHaveLength(4)

    fireEvent.click(screen.getByRole('button', { name: /03 SYSTEM/i }))
    expect(screen.getByText('NODE 03 // GRAPH CORE · LINKED')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Replay' }))

    fireEvent.click(screen.getByRole('tab', { name: '02 Draw & Connect' }))
    expect(screen.getByRole('tab', { name: '02 Draw & Connect' }).getAttribute('aria-selected')).toBe('true')
  })

  it('supports interactive story panels, route transitions, and legal dialogs', () => {
    vi.useFakeTimers()
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'JWT auth' }))
    expect(screen.getByText('> How does JWT auth work?')).toBeTruthy()
    expect(screen.getByText('AUTH API')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Webhooks' }))
    expect(screen.getByText('POST /HOOK')).toBeTruthy()

    const conceptBtn = screen.getByRole('button', { name: 'Concept' })
    const verifiedBtn = screen.getByRole('button', { name: 'VERIFIED' })
    expect(verifiedBtn.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(conceptBtn)
    expect(conceptBtn.getAttribute('aria-pressed')).toBe('true')
    expect(verifiedBtn.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(screen.getByRole('button', { name: '2. Logic validates token' }))
    expect(screen.getByText('2 / 3')).toBeTruthy()

    const clickAndFlush = (element: HTMLElement) => {
      fireEvent.click(element)
      vi.advanceTimersByTime(200)
    }

    clickAndFlush(screen.getAllByRole('button', { name: 'Templates' })[0])
    expect(screen.getByText('OPENING TEMPLATE LIBRARY')).toBeTruthy()
    clickAndFlush(screen.getByRole('button', { name: 'Boards' }))
    clickAndFlush(screen.getByRole('button', { name: 'Log in' }))
    clickAndFlush(screen.getByRole('button', { name: 'Start creating' }))
    clickAndFlush(screen.getByRole('button', { name: 'Open your canvas' }))
    clickAndFlush(screen.getByRole('button', { name: 'Try in workspace' }))
    clickAndFlush(screen.getByRole('button', { name: 'Create your first board' }))
    clickAndFlush(screen.getByRole('button', { name: 'Canvas' }))
    clickAndFlush(screen.getByRole('button', { name: 'Settings' }))

    expect(mockNavigate).toHaveBeenCalledWith('/templates')
    expect(mockNavigate).toHaveBeenCalledWith('/login')
    expect(mockNavigate).toHaveBeenCalledWith('/dashboard')
    expect(mockNavigate).toHaveBeenCalledWith('/settings')

    fireEvent.click(screen.getByRole('button', { name: 'Privacy' }))
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByText('Privacy Policy')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close legal notice' }))
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Terms' }))
    expect(screen.getByText('Terms of Use')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
