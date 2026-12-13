import { describe, expect, it } from 'vitest'
import { migrateBoardDocument } from '../../src/features/editor/validation/boardDocumentSchema'

const board = (version: 0 | 1 | 2, pointsFormat?: 'xy-v1' | 'xy-pressure-v1', points = [0, 0, 0.5, 10, 0, 0.5]) => ({
  version,
  title: 'Format migration',
  objects: [{
    id: 'stroke',
    type: 'freehand' as const,
    x: 0,
    y: 0,
    width: 10,
    height: 1,
    rotation: 0,
    fill: 'transparent',
    stroke: '#20211F',
    strokeWidth: 2,
    points,
    ...(pointsFormat ? { pointsFormat } : {}),
  }],
})

describe('boardImportSchema freehand formats', () => {
  it('accepts version 0 pair data and preserves its declared format', () => {
    const parsed = migrateBoardDocument(board(0, undefined, [0, 0, 10, 0]))

    expect(parsed.objects[0].pointsFormat).toBe('xy-v1')
  })

  it('accepts version 1 pressure points and version 2 explicit formats', () => {
    expect(migrateBoardDocument(board(1)).objects[0].pointsFormat).toBe('xy-pressure-v1')
    expect(migrateBoardDocument(board(2, 'xy-pressure-v1')).objects[0].pointsFormat).toBe('xy-pressure-v1')
  })

  it('rejects ambiguous version 2 strokes and malformed point tuples', () => {
    expect(() => migrateBoardDocument(board(2))).toThrow()
    expect(() => migrateBoardDocument(board(2, 'xy-v1', [0, 0, 10]))).toThrow()
  })
})
