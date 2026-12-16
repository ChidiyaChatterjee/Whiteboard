// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AnimatedToolIcon, type ToolIconKind } from '../../src/components/ui/AnimatedToolIcon'

const ALL_TOOL_KINDS: ToolIconKind[] = [
  'select',
  'hand',
  'lasso',
  'rectangle',
  'ellipse',
  'diamond',
  'line',
  'arrow',
  'pencil',
  'text',
  'eraser',
  'sticky',
  'frame',
  'image',
  'laser',
  'library',
]

describe('AnimatedToolIcon', () => {
  const originalMatchMedia = window.matchMedia

  afterEach(() => {
    cleanup()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: originalMatchMedia,
    })
    vi.restoreAllMocks()
  })

  it.each(ALL_TOOL_KINDS)(
    'renders the %s tool icon wrapper with aria-hidden and SVG primitives',
    (kind) => {
      const { container } = render(<AnimatedToolIcon kind={kind} />)
      const wrapper = container.querySelector('.tool-icon-motion')
      expect(wrapper).toBeTruthy()
      expect(wrapper?.getAttribute('data-tool-icon')).toBe(kind)
      expect(wrapper?.getAttribute('aria-hidden')).toBe('true')
      expect(wrapper?.getAttribute('data-active')).toBeNull()

      const svg = wrapper?.querySelector('svg')
      expect(svg).toBeTruthy()
      expect(svg?.getAttribute('width')).toBe('17')
      expect(svg?.getAttribute('height')).toBe('17')
    },
  )

  it('marks data-active="true" only for active tools and disables tap motion under reduced-motion', () => {
    const matchMediaMock = vi.fn().mockImplementation(
      (query: string) =>
        ({
          matches: query === '(prefers-reduced-motion: reduce)',
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }) as unknown as MediaQueryList,
    )
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: matchMediaMock,
    })

    const { container } = render(<AnimatedToolIcon kind="pencil" active />)
    const wrapper = container.querySelector('.tool-icon-motion')
    expect(wrapper?.getAttribute('data-active')).toBe('true')
    expect(wrapper?.getAttribute('data-reduced-motion')).toBe('true')
    expect(matchMediaMock).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)')
  })
})
