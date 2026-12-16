import type { CanvasObject } from '../../../types/canvas'
import { canvasObjectSchema } from '../../editor/validation/boardDocumentSchema'
import type { ValidatedAIOperation } from '../types/aiAgent'

export interface StagedPreviewResult {
  nextObjects: CanvasObject[]
  createdObjects: CanvasObject[]
  createdIds: string[]
  updatedIds: string[]
  deletedIds: string[]
  skippedCount: number
}

function makeUniqueId(requestedId: string, usedIds: Set<string>): string {
  if (!usedIds.has(requestedId)) {
    usedIds.add(requestedId)
    return requestedId
  }
  const fallback = `${requestedId}-${crypto.randomUUID().slice(0, 8)}`
  usedIds.add(fallback)
  return fallback
}

/**
 * Purely compiles validated AI operations against the current canvas objects without mutating
 * Zustand state. Returns validated `CanvasObject[]` ready for SVG preview and explicit approval.
 */
export function stageAiOperations(
  currentObjects: CanvasObject[],
  operations: ValidatedAIOperation[],
): StagedPreviewResult {
  const working: CanvasObject[] = currentObjects.map((obj) => ({ ...obj }))
  const usedIds = new Set(working.map((obj) => obj.id))
  const createdObjects: CanvasObject[] = []
  const createdIds: string[] = []
  const updatedIdSet = new Set<string>()
  const deletedIdSet = new Set<string>()
  let skippedCount = 0

  for (const op of operations) {
    if (op.kind === 'create') {
      const id = makeUniqueId(op.object_id, usedIds)
      const props = op.properties
      const candidate: CanvasObject = canvasObjectSchema.parse({
        id,
        type: op.object_type,
        x: props.x,
        y: props.y,
        width: props.width,
        height: props.height,
        rotation: props.rotation,
        fill: props.fill,
        stroke: props.stroke,
        strokeWidth: props.strokeWidth,
        ...(props.text !== undefined ? { text: props.text } : {}),
        ...(props.label !== undefined ? { label: props.label } : {}),
        ...(props.opacity !== undefined ? { opacity: props.opacity } : {}),
        ...(props.groupId !== undefined ? { groupId: props.groupId } : {}),
        ...(props.textColor !== undefined ? { textColor: props.textColor } : {}),
        ...(props.fontSize !== undefined ? { fontSize: props.fontSize } : {}),
        ...(props.textAlign !== undefined ? { textAlign: props.textAlign } : {}),
        ...(props.fontWeight !== undefined ? { fontWeight: props.fontWeight } : {}),
        ...(props.fontStyle !== undefined ? { fontStyle: props.fontStyle } : {}),
        ...(props.points !== undefined ? { points: [...props.points] } : {}),
      })
      working.push(candidate)
      createdObjects.push(candidate)
      createdIds.push(candidate.id)
      continue
    }

    if (op.kind === 'update') {
      const index = working.findIndex((item) => item.id === op.object_id)
      if (index === -1 || working[index].locked) {
        skippedCount += 1
        continue
      }
      const merged: Record<string, unknown> = {
        ...working[index],
        ...op.properties,
      }
      if (op.properties.groupId === null) {
        delete merged.groupId
      }
      const next = canvasObjectSchema.parse(merged)
      working[index] = next
      updatedIdSet.add(next.id)
      continue
    }

    if (op.kind === 'delete') {
      const target = working.find((item) => item.id === op.object_id)
      if (!target || target.locked) {
        skippedCount += 1
        continue
      }
      deletedIdSet.add(target.id)
      continue
    }

    if (op.kind === 'layout') {
      const positions = op.properties.positions
      for (const id of op.properties.object_ids) {
        const index = working.findIndex((item) => item.id === id)
        const nextPos = positions[id]
        if (index === -1 || !nextPos || working[index].locked) {
          skippedCount += 1
          continue
        }
        const next = canvasObjectSchema.parse({
          ...working[index],
          x: nextPos.x,
          y: nextPos.y,
        })
        working[index] = next
        updatedIdSet.add(id)
      }
    }
  }

  const finalObjects = working.filter((obj) => !deletedIdSet.has(obj.id))

  return {
    nextObjects: finalObjects,
    createdObjects,
    createdIds,
    updatedIds: [...updatedIdSet],
    deletedIds: [...deletedIdSet],
    skippedCount,
  }
}
