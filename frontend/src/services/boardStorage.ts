import type { BoardDocument, CanvasObject } from '../types/canvas'

const STORAGE_KEY = 'whiteboard.boards.v1'

function normalizeBoardObjects(objects: CanvasObject[]): CanvasObject[] {
  const seen = new Set<string>()
  return objects.map((object) => {
    const normalized = object.type === 'freehand' && !object.pointsFormat
      ? { ...object, pointsFormat: 'xy-pressure-v1' as const }
      : object
    if (!seen.has(object.id)) {
      seen.add(object.id)
      return normalized
    }
    const uniqueId = `${object.id}-${crypto.randomUUID()}`
    seen.add(uniqueId)
    return { ...normalized, id: uniqueId }
  })
}

export function normalizeBoard(board: BoardDocument): BoardDocument {
  return {
    ...board,
    objects: normalizeBoardObjects(Array.isArray(board.objects) ? board.objects : []),
  }
}

function boardTimestamp(board: BoardDocument): number {
  const parsed = Date.parse(board.updatedAt)
  return Number.isNaN(parsed) ? 0 : parsed
}

/** Deduplicate boards by ID and optional seedKey, keeping the most recently updated entry. */
export function deduplicateBoards(boards: BoardDocument[]): BoardDocument[] {
  const result: BoardDocument[] = []
  const byId = new Map<string, number>()
  const bySeedKey = new Map<string, number>()

  for (const rawBoard of boards) {
    if (!rawBoard || typeof rawBoard.id !== 'string' || !rawBoard.id) continue
    const board = normalizeBoard(rawBoard)
    const existingIndex =
      byId.get(board.id) ?? (board.seedKey ? bySeedKey.get(board.seedKey) : undefined)

    if (existingIndex === undefined) {
      const nextIndex = result.length
      result.push(board)
      byId.set(board.id, nextIndex)
      if (board.seedKey) bySeedKey.set(board.seedKey, nextIndex)
      continue
    }

    const existing = result[existingIndex]
    if (boardTimestamp(board) > boardTimestamp(existing)) {
      if (existing.id !== board.id) byId.delete(existing.id)
      if (existing.seedKey && existing.seedKey !== board.seedKey) {
        bySeedKey.delete(existing.seedKey)
      }
      result[existingIndex] = board
      byId.set(board.id, existingIndex)
      if (board.seedKey) bySeedKey.set(board.seedKey, existingIndex)
    }
  }

  return result
}

export function hasLocalBoardsCache(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== null
  } catch {
    return false
  }
}

export function loadBoards(): BoardDocument[] {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    if (!value) return []
    const parsed = JSON.parse(value)
    if (!Array.isArray(parsed)) return []
    const boards = deduplicateBoards(parsed as BoardDocument[])
    if (boards.length !== parsed.length) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(boards))
    }
    return boards
  } catch {
    return []
  }
}

export function saveBoards(boards: BoardDocument[]) {
  const deduped = deduplicateBoards(boards)
  localStorage.setItem(STORAGE_KEY, JSON.stringify(deduped))
}

export function createBoard(title = 'Untitled board', seedKey?: string): BoardDocument {
  const now = new Date().toISOString()
  return {
    id: crypto.randomUUID(),
    title,
    objects: [],
    createdAt: now,
    updatedAt: now,
    ...(seedKey ? { seedKey } : {}),
  }
}

/** Insert or update a board without creating duplicate IDs or duplicate seedKey records. */
export function upsertBoard(board: BoardDocument): BoardDocument[] {
  const normalized = normalizeBoard(board)
  const current = loadBoards()
  const existingById = current.findIndex((item) => item.id === normalized.id)
  if (existingById >= 0) {
    const next = current.map((item, index) => (index === existingById ? normalized : item))
    saveBoards(next)
    return next
  }
  if (normalized.seedKey && current.some((item) => item.seedKey === normalized.seedKey)) {
    return current
  }
  const next = [normalized, ...current]
  saveBoards(next)
  return next
}

/** Idempotently seed initial boards, skipping any whose ID or seedKey already exists. */
export function seedBoardsIdempotent(seeds: BoardDocument[]): BoardDocument[] {
  const current = loadBoards()
  const existingIds = new Set(current.map((board) => board.id))
  const existingSeedKeys = new Set(
    current.map((board) => board.seedKey).filter((key): key is string => Boolean(key)),
  )
  const additions: BoardDocument[] = []

  for (const rawSeed of seeds) {
    const seed = normalizeBoard(rawSeed)
    if (existingIds.has(seed.id)) continue
    if (seed.seedKey && existingSeedKeys.has(seed.seedKey)) continue
    existingIds.add(seed.id)
    if (seed.seedKey) existingSeedKeys.add(seed.seedKey)
    additions.push(seed)
  }

  if (!additions.length) return current
  const next = [...additions, ...current]
  saveBoards(next)
  return next
}

function stripCopySuffix(title: string): string {
  const trimmed = title.trim() || 'Untitled board'
  const match = trimmed.match(/^(.*?)\s+\(Copy(?:\s+\d+)?\)$/i)
  return match?.[1]?.trim() || trimmed
}

export function getUniqueCopyTitle(
  sourceTitle: string,
  existingBoards: Pick<BoardDocument, 'title'>[],
): string {
  const base = stripCopySuffix(sourceTitle)
  const existingTitles = new Set(existingBoards.map((board) => board.title.trim().toLowerCase()))
  const firstCandidate = `${base} (Copy)`
  if (!existingTitles.has(firstCandidate.toLowerCase())) return firstCandidate

  let counter = 2
  while (existingTitles.has(`${base} (Copy ${counter})`.toLowerCase())) {
    counter += 1
  }
  return `${base} (Copy ${counter})`
}

export function getUniqueSequentialTitle(
  desiredTitle: string,
  existingBoards: Pick<BoardDocument, 'title'>[],
): string {
  const trimmed = desiredTitle.trim() || 'Untitled board'
  const existingTitles = new Set(existingBoards.map((board) => board.title.trim().toLowerCase()))
  if (!existingTitles.has(trimmed.toLowerCase())) return trimmed

  const match = trimmed.match(/^(.*?)\s+(\d+)$/)
  const base = match?.[1]?.trim() || trimmed
  let counter = match ? Math.max(2, Number(match[2]) + 1) : 2
  while (existingTitles.has(`${base} ${counter}`.toLowerCase())) {
    counter += 1
  }
  return `${base} ${counter}`
}

export function getUniqueTemplateTitle(
  templateTitle: string,
  existingBoards: Pick<BoardDocument, 'title'>[],
): string {
  const normalizedTitle = templateTitle.trim()
  const hasConflict = existingBoards.some(
    (board) => board.title.trim().toLowerCase() === normalizedTitle.toLowerCase(),
  )
  return hasConflict ? getUniqueCopyTitle(normalizedTitle, existingBoards) : normalizedTitle
}

export function duplicateBoardDocument(
  source: BoardDocument,
  existingBoards: BoardDocument[],
): BoardDocument {
  const now = new Date().toISOString()
  const idMap = new Map<string, string>()
  for (const object of source.objects) {
    idMap.set(object.id, crypto.randomUUID())
  }
  const objects = source.objects.map((object) => ({
    ...object,
    id: idMap.get(object.id) ?? crypto.randomUUID(),
    ...(object.points ? { points: [...object.points] } : {}),
    ...(object.sourceId && idMap.has(object.sourceId) ? { sourceId: idMap.get(object.sourceId) } : {}),
    ...(object.targetId && idMap.has(object.targetId) ? { targetId: idMap.get(object.targetId) } : {}),
  }))

  return {
    id: crypto.randomUUID(),
    title: getUniqueCopyTitle(source.title, existingBoards),
    objects,
    createdAt: now,
    updatedAt: now,
  }
}

export function reconcileBoardsWithPersisted(
  localBoards: BoardDocument[],
  persistedBoards: BoardDocument[],
  hasLocalCache: boolean,
  excludedIds?: ReadonlySet<string>,
): BoardDocument[] {
  const activePersisted = deduplicateBoards(
    persistedBoards.filter((board) => !excludedIds?.has(board.id)),
  )
  if (!hasLocalCache) {
    return activePersisted
  }

  const persistedById = new Map(activePersisted.map((board) => [board.id, board]))
  const reconciled = localBoards
    .filter((board) => !excludedIds?.has(board.id))
    .map((local) => {
      const persisted = persistedById.get(local.id)
      if (persisted && boardTimestamp(persisted) > boardTimestamp(local)) {
        return persisted
      }
      return local
    })

  return deduplicateBoards(reconciled)
}

