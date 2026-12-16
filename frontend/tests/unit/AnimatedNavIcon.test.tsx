// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AnimatedNavIcon, type NavIconKind } from '../../src/components/ui/AnimatedNavIcon'

describe('AnimatedNavIcon', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    cleanup()
  })

  it.each<[NavIconKind, string]>([
    ['boards', 'rect, path'],
    ['templates', 'rect'],
    ['settings', 'path, circle'],
    ['signin', 'path'],
    ['signout', 'path'],
  ])('renders Lucide SVG primitives for %s with active and reduced-motion states', (kind, selector) => {
    const { container, rerender } = render(<AnimatedNavIcon kind={kind} active />)
    const wrapper = container.querySelector('.nav-icon-motion')
    expect(wrapper?.getAttribute('data-nav-icon')).toBe(kind)
    expect(wrapper?.getAttribute('data-active')).toBe('true')
    expect(wrapper?.getAttribute('aria-hidden')).toBe('true')
    expect(wrapper?.querySelector('svg')).toBeTruthy()
    expect(wrapper?.querySelectorAll(selector).length).toBeGreaterThan(0)

    rerender(<AnimatedNavIcon kind={kind} active={false} />)
    expect(wrapper?.getAttribute('data-active')).toBeNull()
  })

  it('respects prefers-reduced-motion media query', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    )

    const { container } = render(<AnimatedNavIcon kind="settings" />)
    const wrapper = container.querySelector('.nav-icon-motion')
    expect(wrapper?.getAttribute('data-reduced-motion')).toBe('true')
    vi.unstubAllGlobals()
  })
})
