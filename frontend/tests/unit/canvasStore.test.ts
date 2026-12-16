import { beforeEach, describe, expect, it } from 'vitest'
import { useCanvasStore } from '../../src/stores/canvasStore'

describe('canvasStore', () => {
  beforeEach(() => {
    useCanvasStore.getState().reset([])
  })

  it('supports undo and redo after a committed change', () => {
    useCanvasStore.getState().commitObjects([
      {
        id: 'one',
        type: 'rectangle',
        x: 10,
        y: 20,
        width: 100,
        height: 60,
        rotation: 0,
        fill: '#fffefa',
        stroke: '#25251f',
        strokeWidth: 2,
      },
    ])

    useCanvasStore.getState().undo()
    expect(useCanvasStore.getState().objects).toEqual([])

    useCanvasStore.getState().redo()
    expect(useCanvasStore.getState().objects).toHaveLength(1)
  })

  it('records the gesture start as the undo baseline after live canvas updates', () => {
    const initial = [
      { id: 'one', type: 'rectangle' as const, x: 0, y: 0, width: 20, height: 20, rotation: 0, fill: '#fff', stroke: '#000', strokeWidth: 1 },
    ]
    const changed = [
      { ...initial[0], x: 30 },
    ]
    useCanvasStore.getState().reset(initial)
    useCanvasStore.getState().setObjects(changed)
    useCanvasStore.getState().commitObjects(changed, initial)

    useCanvasStore.getState().undo()
    expect(useCanvasStore.getState().objects).toEqual(initial)
    useCanvasStore.getState().redo()
    expect(useCanvasStore.getState().objects).toEqual(changed)
  })

  it('deletes only selected objects', () => {
    useCanvasStore.getState().commitObjects([
      { id: 'one', type: 'rectangle', x: 0, y: 0, width: 20, height: 20, rotation: 0, fill: '#fff', stroke: '#000', strokeWidth: 1 },
      { id: 'two', type: 'ellipse', x: 40, y: 40, width: 20, height: 20, rotation: 0, fill: '#fff', stroke: '#000', strokeWidth: 1 },
    ])
    useCanvasStore.getState().setSelectedIds(['one'])
    useCanvasStore.getState().deleteSelected()

    expect(useCanvasStore.getState().objects.map((object) => object.id)).toEqual(['two'])
  })

  it('aligns selected objects to the left', () => {
    useCanvasStore.getState().commitObjects([
      { id: 'one', type: 'rectangle', x: 20, y: 0, width: 40, height: 20, rotation: 0, fill: '#fff', stroke: '#000', strokeWidth: 1 },
      { id: 'two', type: 'rectangle', x: 80, y: 30, width: 40, height: 20, rotation: 0, fill: '#fff', stroke: '#000', strokeWidth: 1 },
    ])
    useCanvasStore.getState().setSelectedIds(['one', 'two'])
    useCanvasStore.getState().alignSelected('left')

    expect(useCanvasStore.getState().objects.every((object) => object.x === 20)).toBe(true)
  })

  it('aligns freehand strokes using their point bounds instead of placeholder dimensions', () => {
    useCanvasStore.getState().commitObjects([
      {
        id: 'stroke',
        type: 'freehand',
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        rotation: 0,
        fill: 'transparent',
        stroke: '#000',
        strokeWidth: 1,
        points: [100, 50, 0.5, 140, 50, 0.5],
        pointsFormat: 'xy-pressure-v1',
      },
      { id: 'rectangle', type: 'rectangle', x: 200, y: 40, width: 20, height: 20, rotation: 0, fill: '#fff', stroke: '#000', strokeWidth: 1 },
    ])
    useCanvasStore.getState().setSelectedIds(['stroke', 'rectangle'])
    useCanvasStore.getState().alignSelected('left')

    expect(useCanvasStore.getState().objects.find((object) => object.id === 'rectangle')?.x).toBe(100)
  })

  it('locks and unlocks the selected objects', () => {
    useCanvasStore.getState().commitObjects([
      { id: 'one', type: 'rectangle', x: 0, y: 0, width: 20, height: 20, rotation: 0, fill: '#fff', stroke: '#000', strokeWidth: 1 },
    ])
    useCanvasStore.getState().setSelectedIds(['one'])
    useCanvasStore.getState().toggleSelectedLock()
    expect(useCanvasStore.getState().objects[0].locked).toBe(true)
  })

  it('groups and ungroups unlocked selected objects with undo support while preserving locked items', () => {
    useCanvasStore.getState().reset([
      { id: 'a', type: 'rectangle', x: 0, y: 0, width: 40, height: 30, rotation: 0, fill: '#fff', stroke: '#000', strokeWidth: 1 },
      { id: 'b', type: 'rectangle', x: 80, y: 0, width: 40, height: 30, rotation: 0, fill: '#fff', stroke: '#000', strokeWidth: 1 },
      { id: 'locked-c', type: 'rectangle', x: 160, y: 0, width: 40, height: 30, rotation: 0, fill: '#fff', stroke: '#000', strokeWidth: 1, locked: true },
    ])

    useCanvasStore.getState().setSelectedIds(['a', 'b', 'locked-c'])
    useCanvasStore.getState().groupSelected()

    const grouped = useCanvasStore.getState().objects
    expect(grouped[0].groupId).toBeTruthy()
    expect(grouped[1].groupId).toBe(grouped[0].groupId)
    expect(grouped[2].groupId).toBeUndefined()

    useCanvasStore.getState().ungroupSelected()
    expect(useCanvasStore.getState().objects.every((obj) => obj.groupId === undefined)).toBe(true)

    useCanvasStore.getState().undo()
    expect(useCanvasStore.getState().objects[0].groupId).toBeTruthy()
    expect(useCanvasStore.getState().objects[1].groupId).toBe(useCanvasStore.getState().objects[0].groupId)
  })
})
