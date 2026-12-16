import { GUEST_MAX_BOARDS, GUEST_MAX_ELEMENTS_PER_BOARD } from '../features/workspace/limits'
import type { BoardDocument, CanvasObject } from '../types/canvas'
import { getWorkspaceScope, type WorkspaceScope } from './authService'

export const LEGACY_STORAGE_KEY = 'whiteboard.boards.v1'
export const GUEST_STORAGE_KEY = 'whiteboard.guest.boards.v1'

export function accountStorageKey(userId: string): string {
  return `whiteboard.account.${userId}.boards.v1`
}

function resolveStorageKey(scope: WorkspaceScope = getWorkspaceScope()): string {
  return scope.mode === 'account' ? accountStorageKey(scope.userId) : GUEST_STORAGE_KEY
}

export class GuestLimitError extends Error {
  limitType: 'boards' | 'elements'
  limit: number

  constructor(limitType: 'boards' | 'elements', limit: number, message: string) {
    super(message)
    this.name = 'GuestLimitError'
    this.limitType = limitType
    this.limit = limit
  }
}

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

export function stampBoardScope(
  board: BoardDocument,
  scope: WorkspaceScope = getWorkspaceScope(),
): BoardDocument {
  if (scope.mode === 'account') {
    return { ...board, scope: 'account', ownerId: scope.userId }
  }
  const rest = { ...board }
  delete rest.ownerId
  return { ...rest, scope: 'guest' }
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

function boardBelongsToScope(board: BoardDocument, scope: WorkspaceScope): boolean {
  if (scope.mode === 'account') {
    if (board.scope === 'guest') return false
    if (board.ownerId && board.ownerId !== scope.userId) return false
    return true
  }
  return board.scope !== 'account' && !board.ownerId
}

function enforceGuestStorageConstraints(
  boards: BoardDocument[],
  scope: WorkspaceScope,
): BoardDocument[] {
  if (scope.mode !== 'guest') return boards
  return boards.slice(0, GUEST_MAX_BOARDS).map((board) => ({
    ...board,
    objects:
      board.objects.length > GUEST_MAX_ELEMENTS_PER_BOARD
        ? board.objects.slice(0, GUEST_MAX_ELEMENTS_PER_BOARD)
        : board.objects,
  }))
}

export function hasLocalBoardsCache(scope: WorkspaceScope = getWorkspaceScope()): boolean {
  try {
    return localStorage.getItem(resolveStorageKey(scope)) !== null
  } catch {
    return false
  }
}

export function loadBoards(scope: WorkspaceScope = getWorkspaceScope()): BoardDocument[] {
  const storageKey = resolveStorageKey(scope)
  try {
    const value = localStorage.getItem(storageKey)
    if (!value) return []
    const parsed = JSON.parse(value)
    if (!Array.isArray(parsed)) return []
    const filtered = (parsed as BoardDocument[]).filter((item) => boardBelongsToScope(item, scope))
    const deduped = deduplicateBoards(filtered).map((item) => stampBoardScope(item, scope))
    const constrained = enforceGuestStorageConstraints(deduped, scope)
    if (constrained.length !== parsed.length || filtered.length !== parsed.length) {
      localStorage.setItem(storageKey, JSON.stringify(constrained))
    }
    return constrained
  } catch {
    return []
  }
}

export function saveBoards(
  boards: BoardDocument[],
  scope: WorkspaceScope = getWorkspaceScope(),
) {
  const storageKey = resolveStorageKey(scope)
  const filtered = boards.filter((item) => boardBelongsToScope(item, scope))
  const deduped = deduplicateBoards(filtered).map((item) => stampBoardScope(item, scope))
  const constrained = enforceGuestStorageConstraints(deduped, scope)
  localStorage.setItem(storageKey, JSON.stringify(constrained))
}

export function assertCanCreateBoard(
  existingBoards: BoardDocument[],
  scope: WorkspaceScope = getWorkspaceScope(),
): void {
  if (scope.mode === 'guest' && existingBoards.length >= GUEST_MAX_BOARDS) {
    throw new GuestLimitError(
      'boards',
      GUEST_MAX_BOARDS,
      `Guest mode supports up to ${GUEST_MAX_BOARDS} boards. Sign up or log in to create unlimited boards.`,
    )
  }
}

export function assertCanPersistBoardObjects(
  board: Pick<BoardDocument, 'objects'>,
  scope: WorkspaceScope = getWorkspaceScope(),
): void {
  if (scope.mode === 'guest' && board.objects.length > GUEST_MAX_ELEMENTS_PER_BOARD) {
    throw new GuestLimitError(
      'elements',
      GUEST_MAX_ELEMENTS_PER_BOARD,
      `Guest boards support up to ${GUEST_MAX_ELEMENTS_PER_BOARD} canvas elements. Sign up or log in to add more.`,
    )
  }
}

export function createBoard(title = 'Untitled board', seedKey?: string): BoardDocument {
  const now = new Date().toISOString()
  return stampBoardScope({
    id: crypto.randomUUID(),
    title,
    objects: [],
    createdAt: now,
    updatedAt: now,
    ...(seedKey ? { seedKey } : {}),
  })
}

/** Insert or update a board without creating duplicate IDs or duplicate seedKey records. */
export function upsertBoard(
  board: BoardDocument,
  scope: WorkspaceScope = getWorkspaceScope(),
): BoardDocument[] {
  const normalized = stampBoardScope(normalizeBoard(board), scope)
  const current = loadBoards(scope)
  const existingById = current.findIndex((item) => item.id === normalized.id)
  if (existingById >= 0) {
    assertCanPersistBoardObjects(normalized, scope)
    const next = current.map((item, index) => (index === existingById ? normalized : item))
    saveBoards(next, scope)
    return next
  }
  if (normalized.seedKey && current.some((item) => item.seedKey === normalized.seedKey)) {
    return current
  }
  assertCanCreateBoard(current, scope)
  assertCanPersistBoardObjects(normalized, scope)
  const next = [normalized, ...current]
  saveBoards(next, scope)
  return next
}

/** Idempotently seed initial boards, skipping any whose ID or seedKey already exists. */
export function seedBoardsIdempotent(
  seeds: BoardDocument[],
  scope: WorkspaceScope = getWorkspaceScope(),
): BoardDocument[] {
  const current = loadBoards(scope)
  const existingIds = new Set(current.map((board) => board.id))
  const existingSeedKeys = new Set(
    current.map((board) => board.seedKey).filter((key): key is string => Boolean(key)),
  )
  const additions: BoardDocument[] = []

  for (const rawSeed of seeds) {
    if (scope.mode === 'guest' && current.length + additions.length >= GUEST_MAX_BOARDS) {
      break
    }
    const seed = stampBoardScope(normalizeBoard(rawSeed), scope)
    if (existingIds.has(seed.id)) continue
    if (seed.seedKey && existingSeedKeys.has(seed.seedKey)) continue
    existingIds.add(seed.id)
    if (seed.seedKey) existingSeedKeys.add(seed.seedKey)
    additions.push(seed)
  }

  if (!additions.length) return current
  const next = [...additions, ...current]
  saveBoards(next, scope)
  return next
}

export function loadLegacyLocalBoards(): BoardDocument[] {
  try {
    const value = localStorage.getItem(LEGACY_STORAGE_KEY)
    if (!value) return []
    const parsed = JSON.parse(value)
    if (!Array.isArray(parsed)) return []
    return deduplicateBoards(parsed as BoardDocument[])
  } catch {
    return []
  }
}

export function clearLegacyLocalBoards(): void {
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY)
  } catch {
    // Ignore storage quota / security errors cleanly
  }
}

export function loadGuestBoardsSnapshot(): BoardDocument[] {
  return loadBoards({ mode: 'guest' })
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

  return stampBoardScope({
    id: crypto.randomUUID(),
    title: getUniqueCopyTitle(source.title, existingBoards),
    objects,
    createdAt: now,
    updatedAt: now,
  })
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
