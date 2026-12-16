// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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

  it('renders user-centered five-section layout and interactive whiteboard controls without technical jargon', async () => {
    const { container } = render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    )

    expect(screen.getByRole('heading', { name: 'Make Your Ideas Visible.' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Explore' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'How it works' })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'My boards' })).toHaveLength(2)
    expect(screen.getByText('How It Works')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'From first thought to clear plan.' })).toBeTruthy()
    expect(screen.getByText('See Ideas Come Together')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'How does the internet work?' })).toBeTruthy()
    expect(screen.getByText('What You Can Do')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Everything you need on one canvas.' })).toBeTruthy()
    expect(screen.getByText('Ready to Start?')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Give your ideas room to grow.' })).toBeTruthy()
    expect(screen.getByText('A simple space to think, draw, and connect ideas.')).toBeTruthy()
    expect(screen.queryByText(/SHEET 00|SCHEMA V2|OBSIDIAN COMMAND|HUD ACCENT|INDEXEDDB STORAGE|EDGE ROUTING|PROMPT ENGINE|WORKBENCH STAGE|NODE STATUS|CONCEPT VERIFIED/i)).toBeNull()
    expect(container.querySelectorAll('.diagram-connector-svg')).toHaveLength(4)

    fireEvent.click(screen.getByRole('button', { name: 'Explore' }))
    expect(screen.getByText('See a board evolve in five steps')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('button', { name: 'Explore' }).getAttribute('aria-expanded')).toBe('false')
    await waitFor(() => {
      expect(screen.queryByText('See a board evolve in five steps')).toBeNull()
    })

    fireEvent.click(screen.getByRole('button', { name: /STEP 2/i }))
    expect(screen.getByText('Diagram — group connected steps together in one view.')).toBeTruthy()

    const draggableNode = screen.getByRole('button', { name: /STEP 1/i })
    fireEvent.pointerDown(draggableNode, { button: 0, clientX: 50, clientY: 50 })
    fireEvent.pointerMove(window, { clientX: 85, clientY: 75 })
    fireEvent.pointerUp(window)
    expect(draggableNode.style.transform).not.toBe('')
    expect(screen.getByRole('button', { name: 'Reset' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Replay' }))

    fireEvent.click(screen.getByRole('button', { name: /Arrange into structure/i }))
    expect(screen.getByText('STEP 4 OF 5')).toBeTruthy()

    expect(screen.queryByRole('tab', { name: 'Connect ideas' })).toBeNull()
    expect(screen.queryByRole('tab', { name: 'Add notes' })).toBeNull()
    expect(screen.queryByRole('tab', { name: 'Organize your work' })).toBeNull()
    expect(container.querySelectorAll('.obsidian-cap-stage')).toHaveLength(4)
    expect(screen.getByText('Use lines and arrows to show how different elements relate.')).toBeTruthy()
    expect(screen.getByText('Place sticky notes and text alongside your diagrams.')).toBeTruthy()
    expect(screen.getByText('Move, edit, and arrange elements to make your ideas easier to understand.')).toBeTruthy()

    const toolBtn = screen.getByRole('button', { name: /Tool:/i })
    fireEvent.click(toolBtn)
    expect(screen.getByRole('button', { name: 'Tool: Shapes' })).toBeTruthy()

    fireEvent.click(screen.getByRole('tab', { name: '03 Connect' }))
    expect(screen.getByRole('tab', { name: '03 Connect' }).getAttribute('aria-selected')).toBe('true')
  })

  it('supports interactive examples, editing preview, route transitions, and legal dialogs', () => {
    vi.useFakeTimers()
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Product launch' }))
    expect(screen.getByText('What steps lead to launch day?')).toBeTruthy()
    expect(screen.getByText('Build & Test')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Team review' }))
    expect(screen.getByText('Team Notes')).toBeTruthy()

    const draftBtn = screen.getByRole('button', { name: 'Draft idea' })
    const finalBtn = screen.getByRole('button', { name: 'Final note' })
    expect(finalBtn.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(draftBtn)
    expect(draftBtn.getAttribute('aria-pressed')).toBe('true')
    expect(finalBtn.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(screen.getByRole('button', { name: '2. Update text in place' }))
    expect(screen.getByText('2 / 3')).toBeTruthy()

    const clickAndFlush = (element: HTMLElement) => {
      fireEvent.click(element)
      vi.advanceTimersByTime(200)
    }

    clickAndFlush(screen.getAllByRole('button', { name: 'Templates' })[0])
    expect(screen.getByText('OPENING TEMPLATES')).toBeTruthy()
    clickAndFlush(screen.getAllByRole('button', { name: 'My boards' })[0])
    expect(screen.getByText('OPENING MY BOARDS')).toBeTruthy()
    clickAndFlush(screen.getByRole('button', { name: 'Sign in' }))
    clickAndFlush(screen.getByRole('button', { name: 'Start creating' }))
    clickAndFlush(screen.getByRole('button', { name: 'Open your canvas' }))
    clickAndFlush(screen.getByRole('button', { name: 'Try it in a board' }))
    clickAndFlush(screen.getByRole('button', { name: 'Create your first board' }))
    clickAndFlush(screen.getByRole('button', { name: 'Canvas' }))

    expect(mockNavigate).toHaveBeenCalledWith('/login')
    expect(mockNavigate).toHaveBeenCalledWith('/templates')
    expect(mockNavigate).toHaveBeenCalledWith('/dashboard')
    expect(screen.getByRole('link', { name: 'Contact' }).getAttribute('href')).toBe('mailto:hello@whiteboard.local')

    fireEvent.click(screen.getByRole('button', { name: 'Privacy' }))
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByText('Privacy Policy')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close legal notice' }))
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Terms' }))
    expect(screen.getByText('Terms of Use')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  }, 15000)
})
