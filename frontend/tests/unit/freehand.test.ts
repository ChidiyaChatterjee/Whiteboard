import { describe, expect, it } from 'vitest'
import type { CanvasObject } from '../../src/types/canvas'
import {
  hitTestFreehand,
  readFreehandPoints,
  splitFreehandBySweptCircle,
} from '../../src/features/canvas/geometry/freehand'

function stroke(points: number[], pointsFormat: CanvasObject['pointsFormat'] = 'xy-pressure-v1'): CanvasObject {
  return {
    id: 'stroke',
    type: 'freehand',
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    rotation: 0,
    fill: 'transparent',
    stroke: '#20211F',
    strokeWidth: 2,
    points,
    pointsFormat,
  }
}

describe('freehand geometry', () => {
  it('splits a sparse segment at the swept-circle boundary and interpolates pressure', () => {
    const segments = splitFreehandBySweptCircle(
      stroke([0, 0, 0.1, 100, 0, 0.9]),
      { x: 50, y: -20 },
      { x: 50, y: 20 },
      5,
    )

    expect(segments).toHaveLength(2)
    expect(segments[0][segments[0].length - 3]).toBeCloseTo(45)
    expect(segments[0][segments[0].length - 1]).toBeCloseTo(0.46)
    expect(segments[1][0]).toBeCloseTo(55)
    expect(segments[1][2]).toBeCloseTo(0.54)
    expect(segments[0].slice(0, 3)).toEqual([0, 0, 0.1])
    expect(segments[1].slice(-3)).toEqual([100, 0, 0.9])
  })

  it('discards fragments shorter than four world units', () => {
    const segments = splitFreehandBySweptCircle(
      stroke([0, 0, 0.5, 8, 0, 0.5]),
      { x: 4, y: -10 },
      { x: 4, y: 10 },
      3,
    )

    expect(segments).toEqual([])
  })

  it('keeps a short stroke intact when the eraser sweep does not touch it', () => {
    const original = [0, 0, 0.5, 2, 0, 0.5]
    const segments = splitFreehandBySweptCircle(
      stroke(original),
      { x: 20, y: -10 },
      { x: 20, y: 10 },
      3,
    )

    expect(segments).toEqual([original])
  })

  it('preserves explicitly marked legacy x-y strokes without guessing their stride', () => {
    const legacy = stroke([0, 0, 10, 0, 20, 0], 'xy-v1')
    const segments = splitFreehandBySweptCircle(
      legacy,
      { x: 10, y: -5 },
      { x: 10, y: 5 },
      2,
    )

    expect(segments).toHaveLength(2)
    expect(segments.every((points) => points.length % 2 === 0)).toBe(true)
    expect(readFreehandPoints(legacy).map((point) => point.pressure)).toEqual([0.5, 0.5, 0.5])
  })

  it('hit-tests the path instead of the placeholder object bounds', () => {
    const path = stroke([20, 30, 0.5, 80, 30, 0.5])

    expect(hitTestFreehand(path, 50, 30)).toBe(true)
    expect(hitTestFreehand(path, 50, 48)).toBe(false)
  })

  it('clips rotated freehand paths using their world-space geometry', () => {
    const rotated = {
      ...stroke([0, 0, 0.1, 100, 0, 0.9]),
      x: 50,
      y: 50,
      rotation: 90,
    }
    const segments = splitFreehandBySweptCircle(
      rotated,
      { x: 30, y: 100 },
      { x: 70, y: 100 },
      5,
    )

    expect(segments).toHaveLength(2)
    expect(segments[0][segments[0].length - 3]).toBeCloseTo(45)
    expect(segments[0][segments[0].length - 2]).toBeCloseTo(0)
    expect(segments[0][segments[0].length - 1]).toBeCloseTo(0.46)
    expect(segments[1][0]).toBeCloseTo(55)
    expect(segments[1][1]).toBeCloseTo(0)
    expect(segments[1][2]).toBeCloseTo(0.54)
  })
})
