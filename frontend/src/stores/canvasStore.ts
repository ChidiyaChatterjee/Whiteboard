import { create } from 'zustand'
import { getObjectBounds } from '../features/canvas/geometry/objectGeometry'
import type { CanvasObject, CanvasTool } from '../types/canvas'

interface CanvasState {
  objects: CanvasObject[]
  selectedIds: string[]
  activeTool: CanvasTool
  zoom: number
  history: CanvasObject[][]
  future: CanvasObject[][]
  setObjects: (objects: CanvasObject[]) => void
  commitObjects: (objects: CanvasObject[], previousObjects?: CanvasObject[]) => void
  setSelectedIds: (ids: string[]) => void
  setActiveTool: (tool: CanvasTool) => void
  setZoom: (zoom: number) => void
  undo: () => void
  redo: () => void
  clearSelection: () => void
  deleteSelected: () => void
  duplicateSelected: () => void
  reset: (objects?: CanvasObject[]) => void
  updateSelectedStyle: (patch: Partial<CanvasObject>) => void
  alignSelected: (alignment: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') => void
  toggleSelectedLock: () => void
  groupSelected: () => void
  ungroupSelected: () => void
}

export const useCanvasStore = create<CanvasState>((set, get) => ({
  objects: [],
  selectedIds: [],
  activeTool: 'select',
  zoom: 1,
  history: [],
  future: [],
  setObjects: (objects) => set({ objects }),
  commitObjects: (objects, previousObjects) =>
    set((state) => ({
      history: [...state.history.slice(-49), previousObjects ?? state.objects],
      future: [],
      objects,
    })),
  setSelectedIds: (selectedIds) => set({ selectedIds }),
  setActiveTool: (activeTool) => set({ activeTool }),
  setZoom: (zoom) => set({ zoom: Math.max(0.2, Math.min(3, zoom)) }),
  undo: () => {
    const state = get()
    if (!state.history.length) return
    const previous = state.history[state.history.length - 1]
    set({
      objects: previous,
      history: state.history.slice(0, -1),
      future: [state.objects, ...state.future],
      selectedIds: [],
    })
  },
  redo: () => {
    const state = get()
    if (!state.future.length) return
    const next = state.future[0]
    set({
      objects: next,
      history: [...state.history, state.objects],
      future: state.future.slice(1),
      selectedIds: [],
    })
  },
  clearSelection: () => set({ selectedIds: [] }),
  deleteSelected: () => {
    const state = get()
    if (!state.selectedIds.length) return
    state.commitObjects(
      state.objects.filter((object) => !state.selectedIds.includes(object.id)),
    )
    set({ selectedIds: [] })
  },
  duplicateSelected: () => {
    const state = get()
    const duplicates = state.objects
      .filter((object) => state.selectedIds.includes(object.id))
      .map((object) => ({
        ...object,
        id: crypto.randomUUID(),
        x: object.x + 24,
        y: object.y + 24,
      }))
    if (!duplicates.length) return
    state.commitObjects([...state.objects, ...duplicates])
    set({ selectedIds: duplicates.map((object) => object.id) })
  },
  reset: (objects = []) =>
    set({
      objects,
      selectedIds: [],
      activeTool: 'select',
      zoom: 1,
      history: [],
      future: [],
    }),
  updateSelectedStyle: (patch) => {
    const state = get()
    if (!state.selectedIds.length) return
    state.commitObjects(
      state.objects.map((object) =>
        state.selectedIds.includes(object.id) ? { ...object, ...patch } : object,
      ),
    )
  },
  alignSelected: (alignment) => {
    const state = get()
    const selected = state.objects.filter((object) => state.selectedIds.includes(object.id))
    if (selected.length < 2) return
    const bounds = new Map(selected.map((object) => [object.id, getObjectBounds(object)]))
    const selectedBounds = [...bounds.values()]
    const minX = Math.min(...selectedBounds.map((item) => item.x))
    const maxX = Math.max(...selectedBounds.map((item) => item.x + item.width))
    const minY = Math.min(...selectedBounds.map((item) => item.y))
    const maxY = Math.max(...selectedBounds.map((item) => item.y + item.height))
    const centerX = (minX + maxX) / 2
    const centerY = (minY + maxY) / 2
    state.commitObjects(
      state.objects.map((object) => {
        if (!state.selectedIds.includes(object.id)) return object
        const objectBounds = bounds.get(object.id)
        if (!objectBounds) return object
        if (alignment === 'left') return { ...object, x: object.x + minX - objectBounds.x }
        if (alignment === 'right') {
          return { ...object, x: object.x + maxX - objectBounds.x - objectBounds.width }
        }
        if (alignment === 'center') {
          return { ...object, x: object.x + centerX - objectBounds.x - objectBounds.width / 2 }
        }
        if (alignment === 'top') return { ...object, y: object.y + minY - objectBounds.y }
        if (alignment === 'bottom') {
          return { ...object, y: object.y + maxY - objectBounds.y - objectBounds.height }
        }
        return { ...object, y: object.y + centerY - objectBounds.y - objectBounds.height / 2 }
      }),
    )
  },
  toggleSelectedLock: () => {
    const state = get()
    if (!state.selectedIds.length) return
    const selected = state.objects.filter((object) => state.selectedIds.includes(object.id))
    const shouldLock = selected.some((object) => !object.locked)
    state.commitObjects(
      state.objects.map((object) =>
        state.selectedIds.includes(object.id) ? { ...object, locked: shouldLock } : object,
      ),
    )
  },

  groupSelected: () => {
    const state = get()
    const selectedSet = new Set(state.selectedIds)
    const eligible = state.objects.filter((object) => !object.locked && selectedSet.has(object.id))
    if (eligible.length < 2) return
    const eligibleSet = new Set(eligible.map((object) => object.id))
    const groupId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `group-${crypto.randomUUID().slice(0, 8)}`
        : `group-${Date.now().toString(36)}`
    state.commitObjects(
      state.objects.map((object) => (eligibleSet.has(object.id) ? { ...object, groupId } : object)),
    )
  },

  ungroupSelected: () => {
    const state = get()
    const selectedSet = new Set(state.selectedIds)
    const groupIds = new Set(
      state.objects
        .filter((object) => !object.locked && selectedSet.has(object.id) && object.groupId)
        .map((object) => object.groupId!),
    )
    if (groupIds.size === 0) return
    state.commitObjects(
      state.objects.map((object) => {
        if (object.locked || !object.groupId || !groupIds.has(object.groupId)) {
          return object
        }
        const next = { ...object }
        delete next.groupId
        return next
      }),
    )
  },
}))
