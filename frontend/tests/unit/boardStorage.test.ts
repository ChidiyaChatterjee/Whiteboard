// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import {
  createBoard,
  deduplicateBoards,
  duplicateBoardDocument,
  getUniqueCopyTitle,
  getUniqueSequentialTitle,
  getUniqueTemplateTitle,
  loadBoards,
  reconcileBoardsWithPersisted,
  saveBoards,
  seedBoardsIdempotent,
  upsertBoard,
} from '../../src/services/boardStorage'
import type { BoardDocument } from '../../src/types/canvas'

function makeBoard(overrides: Partial<BoardDocument> = {}): BoardDocument {
  return {
    id: overrides.id ?? crypto.randomUUID(),
    title: overrides.title ?? 'Sample board',
    objects: overrides.objects ?? [],
    createdAt: overrides.createdAt ?? '2026-01-01T00:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-01-01T00:00:00.000Z',
    ...(overrides.seedKey ? { seedKey: overrides.seedKey } : {}),
  }
}

describe('boardStorage', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('deduplicates boards by id and seedKey, keeping the newer updatedAt record', () => {
    const olderSameId = makeBoard({ id: 'b-1', title: 'Old', updatedAt: '2026-01-01T00:00:00.000Z' })
    const newerSameId = makeBoard({ id: 'b-1', title: 'New', updatedAt: '2026-01-02T00:00:00.000Z' })
    const olderSeed = makeBoard({ id: 's-1', seedKey: 'seed:welcome', title: 'Seed 1', updatedAt: '2026-01-01T00:00:00.000Z' })
    const newerSeed = makeBoard({ id: 's-2', seedKey: 'seed:welcome', title: 'Seed 2', updatedAt: '2026-01-03T00:00:00.000Z' })

    const deduped = deduplicateBoards([olderSameId, olderSeed, newerSameId, newerSeed])

    expect(deduped).toHaveLength(2)
    expect(deduped[0]).toMatchObject({ id: 'b-1', title: 'New' })
    expect(deduped[1]).toMatchObject({ id: 's-2', seedKey: 'seed:welcome', title: 'Seed 2' })
  })

  it('cleans up existing duplicate records from localStorage on loadBoards', () => {
    const first = makeBoard({ id: 'dup-1', title: 'First', updatedAt: '2026-01-01T00:00:00.000Z' })
    const second = makeBoard({ id: 'dup-1', title: 'Second', updatedAt: '2026-01-02T00:00:00.000Z' })
    localStorage.setItem('whiteboard.boards.v1', JSON.stringify([first, second]))

    const loaded = loadBoards()
    expect(loaded).toHaveLength(1)
    expect(loaded[0].title).toBe('Second')
    expect(JSON.parse(localStorage.getItem('whiteboard.boards.v1') ?? '[]')).toHaveLength(1)
  })

  it('makes upsertBoard and seedBoardsIdempotent idempotent across duplicate calls', () => {
    const seedA = createBoard('System map', 'template:system')
    const seedB = createBoard('Workshop flow', 'template:flow')

    const firstPass = seedBoardsIdempotent([seedA, seedB])
    const secondPass = seedBoardsIdempotent([
      { ...seedA, id: crypto.randomUUID() },
      { ...seedB, id: crypto.randomUUID() },
    ])

    expect(firstPass).toHaveLength(2)
    expect(secondPass).toHaveLength(2)
    expect(upsertBoard({ ...seedA, id: crypto.randomUUID() })).toHaveLength(2)
  })

  it('generates clean (Copy) suffixes without stacking (Copy) (Copy)', () => {
    const existing = [
      { title: 'System map' },
      { title: 'System map (Copy)' },
    ]

    expect(getUniqueCopyTitle('System map', [{ title: 'System map' }])).toBe('System map (Copy)')
    expect(getUniqueCopyTitle('System map (Copy)', existing)).toBe('System map (Copy 2)')
    expect(getUniqueTemplateTitle('Decision tree', existing)).toBe('Decision tree')
    expect(getUniqueTemplateTitle('System map', existing)).toBe('System map (Copy 2)')
  })

  it('duplicates boards with fresh object IDs, remapped links, and no seedKey', () => {
    const source = makeBoard({
      id: 'orig-1',
      title: 'Architecture',
      seedKey: 'seed:arch',
      objects: [
        {
          id: 'node-a',
          type: 'rectangle',
          x: 10,
          y: 20,
          width: 100,
          height: 60,
          rotation: 0,
          fill: '#fff',
          stroke: '#000',
          strokeWidth: 2,
        },
        {
          id: 'arrow-1',
          type: 'arrow',
          x: 110,
          y: 50,
          width: 40,
          height: 0,
          rotation: 0,
          fill: 'transparent',
          stroke: '#000',
          strokeWidth: 2,
          sourceId: 'node-a',
          points: [0, 0, 40, 0],
        },
      ],
    })

    const copy = duplicateBoardDocument(source, [source])

    expect(copy.id).not.toBe(source.id)
    expect(copy.title).toBe('Architecture (Copy)')
    expect(copy.seedKey).toBeUndefined()
    expect(copy.objects[0].id).not.toBe('node-a')
    expect(copy.objects[1].id).not.toBe('arrow-1')
    expect(copy.objects[1].sourceId).toBe(copy.objects[0].id)
  })

  it('reconciles persisted IndexedDB boards without resurrecting deleted boards', () => {
    const kept = makeBoard({ id: 'b-1', title: 'Local', updatedAt: '2026-01-01T00:00:00.000Z' })
    const newerInDb = makeBoard({ id: 'b-1', title: 'Updated in IDB', updatedAt: '2026-01-05T00:00:00.000Z' })
    const deletedOrphan = makeBoard({ id: 'b-deleted', title: 'Deleted earlier' })

    saveBoards([kept])
    const withCache = reconcileBoardsWithPersisted([kept], [newerInDb, deletedOrphan], true)
    expect(withCache).toHaveLength(1)
    expect(withCache[0].title).toBe('Updated in IDB')

    const restoredWhenEmpty = reconcileBoardsWithPersisted([], [newerInDb, deletedOrphan], false)
    expect(restoredWhenEmpty).toHaveLength(2)
  })

  it('auto-numbers sequential default titles and prevents rename collisions', () => {
    expect(getUniqueSequentialTitle('Untitled board', [])).toBe('Untitled board')
    expect(getUniqueSequentialTitle('Untitled board', [{ title: 'Untitled board' }])).toBe('Untitled board 2')
    expect(
      getUniqueSequentialTitle('Untitled board', [
        { title: 'Untitled board' },
        { title: 'Untitled board 2' },
      ]),
    ).toBe('Untitled board 3')
    expect(
      getUniqueSequentialTitle('Roadmap', [
        { title: 'Roadmap' },
        { title: 'Roadmap 2' },
      ]),
    ).toBe('Roadmap 3')
  })
})
