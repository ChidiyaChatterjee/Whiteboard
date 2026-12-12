import type { BoardDocument } from '../types/canvas'

const DATABASE_NAME = 'whiteboard.documents'
const STORE_NAME = 'boards'
const DATABASE_VERSION = 2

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
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readonly')
    const request = transaction.objectStore(STORE_NAME).getAll()
    let boards: BoardDocument[] = []
    request.onsuccess = () => {
      boards = request.result as BoardDocument[]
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
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    transaction.objectStore(STORE_NAME).put(board)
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

export async function deletePersistedBoard(boardId: string): Promise<void> {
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
