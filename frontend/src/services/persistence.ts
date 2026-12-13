import { deduplicateBoards, normalizeBoard } from './boardStorage'
import type { BoardDocument } from '../types/canvas'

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

export async function loadPersistedBoards(): Promise<BoardDocument[]> {
  if (!isIndexedDbAvailable()) return []
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readonly')
    const request = transaction.objectStore(STORE_NAME).getAll()
    let boards: BoardDocument[] = []
    request.onsuccess = () => {
      boards = deduplicateBoards((request.result as BoardDocument[]) ?? [])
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

export async function savePersistedBoard(board: BoardDocument): Promise<void> {
  if (!isIndexedDbAvailable()) return
  const normalized = normalizeBoard(board)
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    const store = transaction.objectStore(STORE_NAME)
    if (normalized.seedKey) {
      const existingRequest = store.getAll()
      existingRequest.onsuccess = () => {
        const existing = (existingRequest.result as BoardDocument[]) ?? []
        const duplicateSeed = existing.some(
          (item) => item.seedKey === normalized.seedKey && item.id !== normalized.id,
        )
        if (!duplicateSeed) {
          store.put(normalized)
        }
      }
    } else {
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

export async function savePersistedBoards(boards: BoardDocument[]): Promise<void> {
  if (!isIndexedDbAvailable() || !boards.length) return
  const deduped = deduplicateBoards(boards)
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    const store = transaction.objectStore(STORE_NAME)
    const existingRequest = store.getAll()
    existingRequest.onsuccess = () => {
      const existing = (existingRequest.result as BoardDocument[]) ?? []
      const existingSeedKeys = new Map<string, string>()
      for (const item of existing) {
        if (item.seedKey) existingSeedKeys.set(item.seedKey, item.id)
      }
      for (const board of deduped) {
        const existingSeedOwner = board.seedKey ? existingSeedKeys.get(board.seedKey) : undefined
        if (existingSeedOwner && existingSeedOwner !== board.id) continue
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

export async function deletePersistedBoard(boardId: string): Promise<void> {
  if (!isIndexedDbAvailable()) return
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    transaction.objectStore(STORE_NAME).delete(boardId)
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
      reject(transaction.error ?? new Error('IndexedDB deletion was aborted.'))
    }
  })
}

