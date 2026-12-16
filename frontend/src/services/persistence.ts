import { GUEST_MAX_BOARDS, GUEST_MAX_ELEMENTS_PER_BOARD } from '../features/workspace/limits'
import type { BoardDocument } from '../types/canvas'
import { getWorkspaceScope, type WorkspaceScope } from './authService'
import {
  deduplicateBoards,
  normalizeBoard,
  stampBoardScope,
} from './boardStorage'

const DATABASE_NAME = 'whiteboard.documents'
const STORE_NAME = 'boards'
const DATABASE_VERSION = 2

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined'
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)
    request.onupgradeneeded = (event) => {
      const database = request.result
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'id' })
      }
      if (request.transaction && event.oldVersion < 2 && database.objectStoreNames.contains(STORE_NAME)) {
        const store = request.transaction.objectStore(STORE_NAME)
        const cursorRequest = store.openCursor()
        cursorRequest.onsuccess = () => {
          const cursor = cursorRequest.result
          if (!cursor) return
          const board = cursor.value as BoardDocument
          board.objects = board.objects.map((object) =>
            object.type === 'freehand' && !object.pointsFormat
              ? { ...object, pointsFormat: 'xy-pressure-v1' }
              : object,
          )
          cursor.update(board)
          cursor.continue()
        }
      }
    }
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close()
      resolve(request.result)
    }
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('IndexedDB upgrade is blocked by another open connection.'))
  })
}

function recordMatchesScope(record: BoardDocument, scope: WorkspaceScope): boolean {
  if (scope.mode === 'account') {
    return record.scope === 'account' && record.ownerId === scope.userId
  }
  return record.scope === 'guest' && !record.ownerId
}

function isLegacyUntaggedRecord(record: BoardDocument): boolean {
  return !record.scope && !record.ownerId
}

function clampGuestBoard(board: BoardDocument, scope: WorkspaceScope): BoardDocument {
  if (scope.mode !== 'guest') return board
  return {
    ...board,
    objects:
      board.objects.length > GUEST_MAX_ELEMENTS_PER_BOARD
        ? board.objects.slice(0, GUEST_MAX_ELEMENTS_PER_BOARD)
        : board.objects,
  }
}

export async function loadPersistedBoards(
  scope: WorkspaceScope = getWorkspaceScope(),
): Promise<BoardDocument[]> {
  if (!isIndexedDbAvailable()) return []
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readonly')
    const request = transaction.objectStore(STORE_NAME).getAll()
    let boards: BoardDocument[] = []
    request.onsuccess = () => {
      const all = (request.result as BoardDocument[]) ?? []
      const scoped = all.filter((item) => recordMatchesScope(item, scope))
      const deduped = deduplicateBoards(scoped).map((item) => clampGuestBoard(item, scope))
      boards = scope.mode === 'guest' ? deduped.slice(0, GUEST_MAX_BOARDS) : deduped
    }
    transaction.oncomplete = () => {
      database.close()
      resolve(boards)
    }
    transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? request.error)
    }
    transaction.onabort = () => {
      database.close()
      reject(transaction.error ?? new Error('IndexedDB read was aborted.'))
    }
  })
}

export async function loadLegacyPersistedBoards(): Promise<BoardDocument[]> {
  if (!isIndexedDbAvailable()) return []
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readonly')
    const request = transaction.objectStore(STORE_NAME).getAll()
    let boards: BoardDocument[] = []
    request.onsuccess = () => {
      const all = (request.result as BoardDocument[]) ?? []
      boards = deduplicateBoards(all.filter(isLegacyUntaggedRecord))
    }
    transaction.oncomplete = () => {
      database.close()
      resolve(boards)
    }
    transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? request.error)
    }
    transaction.onabort = () => {
      database.close()
      reject(transaction.error ?? new Error('IndexedDB read was aborted.'))
    }
  })
}

export async function clearLegacyPersistedBoards(boardIds?: string[]): Promise<void> {
  if (!isIndexedDbAvailable()) return
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    const store = transaction.objectStore(STORE_NAME)
    const request = store.getAll()
    request.onsuccess = () => {
      const all = (request.result as BoardDocument[]) ?? []
      for (const item of all) {
        if (!isLegacyUntaggedRecord(item)) continue
        if (!boardIds || boardIds.includes(item.id)) {
          store.delete(item.id)
        }
      }
    }
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onerror = () => {
      database.close()
      reject(transaction.error)
    }
    transaction.onabort = () => {
      database.close()
      reject(transaction.error ?? new Error('IndexedDB cleanup was aborted.'))
    }
  })
}

export async function savePersistedBoard(
  board: BoardDocument,
  scope: WorkspaceScope = getWorkspaceScope(),
): Promise<void> {
  if (!isIndexedDbAvailable()) return
  const normalized = clampGuestBoard(stampBoardScope(normalizeBoard(board), scope), scope)
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    const store = transaction.objectStore(STORE_NAME)
    const existingRequest = store.getAll()
    existingRequest.onsuccess = () => {
      const existingAll = (existingRequest.result as BoardDocument[]) ?? []
      const existingSameId = existingAll.find((item) => item.id === normalized.id)
      // Never overwrite a board owned by a different scope/user or untagged legacy work
      if (existingSameId && !recordMatchesScope(existingSameId, scope)) {
        return
      }

      const existingInScope = existingAll.filter((item) => recordMatchesScope(item, scope))
      if (!existingSameId && scope.mode === 'guest' && existingInScope.length >= GUEST_MAX_BOARDS) {
        return
      }

      if (normalized.seedKey) {
        const duplicateSeed = existingInScope.some(
          (item) => item.seedKey === normalized.seedKey && item.id !== normalized.id,
        )
        if (duplicateSeed) return
      }

      store.put(normalized)
    }
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onerror = () => {
      database.close()
      reject(transaction.error)
    }
    transaction.onabort = () => {
      database.close()
      reject(transaction.error ?? new Error('IndexedDB save was aborted.'))
    }
  })
}

export async function savePersistedBoards(
  boards: BoardDocument[],
  scope: WorkspaceScope = getWorkspaceScope(),
): Promise<void> {
  if (!isIndexedDbAvailable() || !boards.length) return
  const deduped = deduplicateBoards(boards).map((item) =>
    clampGuestBoard(stampBoardScope(item, scope), scope),
  )
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    const store = transaction.objectStore(STORE_NAME)
    const existingRequest = store.getAll()
    existingRequest.onsuccess = () => {
      const existingAll = (existingRequest.result as BoardDocument[]) ?? []
      const existingById = new Map(existingAll.map((item) => [item.id, item]))
      const existingInScope = existingAll.filter((item) => recordMatchesScope(item, scope))
      const existingSeedKeys = new Map<string, string>()
      for (const item of existingInScope) {
        if (item.seedKey) existingSeedKeys.set(item.seedKey, item.id)
      }
      let scopedCount = existingInScope.length
      for (const board of deduped) {
        const existingSameId = existingById.get(board.id)
        if (existingSameId && !recordMatchesScope(existingSameId, scope)) continue
        if (!existingSameId && scope.mode === 'guest' && scopedCount >= GUEST_MAX_BOARDS) {
          continue
        }
        const existingSeedOwner = board.seedKey ? existingSeedKeys.get(board.seedKey) : undefined
        if (existingSeedOwner && existingSeedOwner !== board.id) continue
        if (!existingSameId) scopedCount += 1
        store.put(board)
      }
    }
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onerror = () => {
      database.close()
      reject(transaction.error)
    }
    transaction.onabort = () => {
      database.close()
      reject(transaction.error ?? new Error('IndexedDB batch save was aborted.'))
    }
  })
}

export async function deletePersistedBoard(
  boardId: string,
  scope: WorkspaceScope = getWorkspaceScope(),
): Promise<void> {
  if (!isIndexedDbAvailable()) return
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    const store = transaction.objectStore(STORE_NAME)
    const getReq = store.get(boardId)
    getReq.onsuccess = () => {
      const record = getReq.result as BoardDocument | undefined
      if (record && recordMatchesScope(record, scope)) {
        store.delete(boardId)
      }
    }
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onerror = () => {
      database.close()
      reject(transaction.error)
    }
    transaction.onabort = () => {
      database.close()
      reject(transaction.error ?? new Error('IndexedDB delete was aborted.'))
    }
  })
}
