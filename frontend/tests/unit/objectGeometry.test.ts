import { describe, expect, it } from 'vitest'
import type { CanvasObject } from '../../src/types/canvas'
import {
  getObjectBounds,
  getSelectionHandles,
  hitTestObject,
  resizeCanvasObject,
} from '../../src/features/canvas/geometry/objectGeometry'

describe('canvas object geometry', () => {
  it('hit-tests rotated shapes in their transformed coordinate system', () => {
    const rectangle: CanvasObject = {
      id: 'rotated',
      type: 'rectangle',
      x: 10,
      y: 20,
      width: 100,
      height: 50,
      rotation: 90,
      fill: '#fff',
      stroke: '#000',
      strokeWidth: 1,
    }

    expect(hitTestObject(rectangle, -15, 70)).toBe(true)
    expect(hitTestObject(rectangle, 60, 45)).toBe(false)
    const bounds = getObjectBounds(rectangle)
    expect(bounds.x).toBeCloseTo(-40)
    expect(bounds.y).toBeCloseTo(20)
    expect(bounds.width).toBeCloseTo(50)
    expect(bounds.height).toBeCloseTo(100)
  })

  it('resizes line endpoints rather than only changing their unused dimensions', () => {
    const line: CanvasObject = {
      id: 'line',
      type: 'line',
      x: 100,
      y: 100,
      width: 100,
      height: 0,
      rotation: 0,
      fill: 'transparent',
      stroke: '#000',
      strokeWidth: 1,
      points: [0, 0, 100, 0],
    }
    const handle = getSelectionHandles(line).find((item) => item.name === 'se')
    if (!handle) throw new Error('Expected southeast resize handle.')

    const resized = resizeCanvasObject(
      line,
      'se',
      handle,
      { x: handle.x + 50, y: handle.y + 30 },
    )

    expect(resized.points).toEqual([0, 15, 150, 15])
  })

  it('hit-tests line geometry near its segment and rejects distant points', () => {
    const arrow: CanvasObject = {
      id: 'arrow',
      type: 'arrow',
      x: 20,
      y: 30,
      width: 80,
      height: 40,
      rotation: 0,
      fill: 'transparent',
      stroke: '#000',
      strokeWidth: 2,
      points: [0, 0, 80, 40],
    }

    expect(hitTestObject(arrow, 60, 50)).toBe(true)
    expect(hitTestObject(arrow, 20, 90)).toBe(false)
  })

  it('resizes freehand samples while retaining their pressure values', () => {
    const stroke: CanvasObject = {
      id: 'stroke',
      type: 'freehand',
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      rotation: 0,
      fill: 'transparent',
      stroke: '#000',
      strokeWidth: 2,
      points: [10, 10, 0.2, 50, 10, 0.8],
      pointsFormat: 'xy-pressure-v1',
    }
    const handle = getSelectionHandles(stroke).find((item) => item.name === 'se')
    if (!handle) throw new Error('Expected southeast resize handle.')

    const resized = resizeCanvasObject(
      stroke,
      'se',
      handle,
      { x: handle.x + 20, y: handle.y + 20 },
    )

    expect(resized.points).toEqual([10, 20, 0.2, 70, 20, 0.8])
    expect(resized.width).toBe(60)
    expect(resized.height).toBe(20)
  })
})
