import type { BoardDocument } from '../types/canvas'

const STORAGE_KEY = 'whiteboard.boards.v1'

export function loadBoards(): BoardDocument[] {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    if (!value) return []
    const boards = JSON.parse(value) as BoardDocument[]
    return boards.map((board) => {
      const seen = new Set<string>()
      const objects = board.objects.map((object) => {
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
      return { ...board, objects }
    })
  } catch {
    return []
  }
}

export function saveBoards(boards: BoardDocument[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(boards))
}

export function createBoard(title = 'Untitled board'): BoardDocument {
  const now = new Date().toISOString()
  return {
    id: crypto.randomUUID(),
    title,
    objects: [],
    createdAt: now,
    updatedAt: now,
  }
}
