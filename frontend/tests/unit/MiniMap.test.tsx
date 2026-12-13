// @vitest-environment jsdom
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MiniMap } from '../../src/features/canvas/components/MiniMap'

describe('MiniMap', () => {
  it('uses freehand bounds and renders the actual stroke path', () => {
    const { container } = render(
      <MiniMap
        objects={[{
          id: 'stroke',
          type: 'freehand',
          x: 40,
          y: 50,
          width: 1,
          height: 1,
          rotation: 0,
          fill: 'transparent',
          stroke: '#20211F',
          strokeWidth: 2,
          points: [0, 0, 0.5, 100, 100, 0.5],
          pointsFormat: 'xy-pressure-v1',
        }]}
      />,
    )
    const svg = container.querySelector('svg')
    const path = container.querySelector('polyline')

    expect(svg?.getAttribute('viewBox')).toBe('0 10 180 180')
    expect(path?.getAttribute('points')).toBe('0,0 100,100')
    expect(path?.getAttribute('transform')).toBe('translate(40 50) rotate(0)')
  })
})
