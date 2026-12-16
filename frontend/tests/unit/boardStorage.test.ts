// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { setWorkspaceScope } from '../../src/services/authService'
import {
  GUEST_STORAGE_KEY,
  GuestLimitError,
  LEGACY_STORAGE_KEY,
  createBoard,
  deduplicateBoards,
  duplicateBoardDocument,
  getUniqueCopyTitle,
  getUniqueSequentialTitle,
  getUniqueTemplateTitle,
  loadBoards,
  loadLegacyLocalBoards,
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
    setWorkspaceScope({ mode: 'guest' })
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

  it('cleans up existing duplicate records from guest localStorage on loadBoards', () => {
    const first = makeBoard({ id: 'dup-1', title: 'First', updatedAt: '2026-01-01T00:00:00.000Z' })
    const second = makeBoard({ id: 'dup-1', title: 'Second', updatedAt: '2026-01-02T00:00:00.000Z' })
    localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify([first, second]))

    const loaded = loadBoards()
    expect(loaded).toHaveLength(1)
    expect(loaded[0].title).toBe('Second')
    expect(JSON.parse(localStorage.getItem(GUEST_STORAGE_KEY) ?? '[]')).toHaveLength(1)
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

  it('enforces guest limits (3 boards, 50 elements) and keeps guest, legacy, and user namespaces isolated', () => {
    localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify([makeBoard({ id: 'legacy-1', title: 'Legacy Board' })]))

    for (let i = 1; i <= 3; i += 1) {
      upsertBoard(createBoard(`Guest ${i}`))
    }
    expect(loadBoards()).toHaveLength(3)
    expect(() => upsertBoard(createBoard('Guest 4'))).toThrow(GuestLimitError)

    const objects50 = Array.from({ length: 50 }, (_, idx) => ({
      id: `obj-${idx}`,
      type: 'rectangle' as const,
      x: idx * 10,
      y: 10,
      width: 40,
      height: 40,
      rotation: 0,
      fill: '#fff',
      stroke: '#000',
      strokeWidth: 1,
    }))
    const firstGuest = loadBoards()[0]
    upsertBoard({ ...firstGuest, objects: objects50 })
    expect(loadBoards()[0].objects).toHaveLength(50)

    const objects51 = [...objects50, { ...objects50[0], id: 'obj-51' }]
    expect(() => upsertBoard({ ...firstGuest, objects: objects51 })).toThrow(GuestLimitError)

    // Even if storage is manually tampered with, loadBoards clamps back to guest limits on reload
    localStorage.setItem(
      GUEST_STORAGE_KEY,
      JSON.stringify([
        ...loadBoards().map((b, i) => (i === 0 ? { ...b, objects: objects51 } : b)),
        makeBoard({ id: 'tampered-4', title: 'Tampered 4th' }),
      ]),
    )
    const reloadedGuest = loadBoards()
    expect(reloadedGuest).toHaveLength(3)
    expect(reloadedGuest[0].objects).toHaveLength(50)

    // Switching to User A isolates boards and lifts guest limits cleanly
    setWorkspaceScope({ mode: 'account', userId: 'user-a' })
    expect(loadBoards()).toHaveLength(0)
    for (let i = 1; i <= 4; i += 1) {
      upsertBoard(createBoard(`User A ${i}`))
    }
    expect(loadBoards()).toHaveLength(4)

    // Switching to User B hides User A and Guest boards
    setWorkspaceScope({ mode: 'account', userId: 'user-b' })
    expect(loadBoards()).toHaveLength(0)
    upsertBoard(createBoard('User B 1'))

    // Returning to Guest shows original 3 Guest boards cleanly; legacy stays preserved untouched
    setWorkspaceScope({ mode: 'guest' })
    expect(loadBoards()).toHaveLength(3)
    expect(loadLegacyLocalBoards().map((b) => b.title)).toEqual(['Legacy Board'])

    // Returning to User A preserves all 4 User A boards
    setWorkspaceScope({ mode: 'account', userId: 'user-a' })
    expect(loadBoards()).toHaveLength(4)
  })
})
