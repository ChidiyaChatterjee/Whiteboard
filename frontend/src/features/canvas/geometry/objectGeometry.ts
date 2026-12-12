import type { CanvasObject } from '../../../types/canvas'
import {
  encodeFreehandPoints,
  hitTestFreehand,
  readFreehandPoints,
} from './freehand'

export interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

export type ResizeHandle = 'nw' | 'ne' | 'sw' | 'se'

export function getLocalObjectBounds(object: CanvasObject): Bounds {
  if (object.type === 'freehand') {
    const points = readFreehandPoints(object)
    if (!points.length) return { x: 0, y: 0, width: 0, height: 0 }
    const xs = points.map((point) => point.x)
    const ys = points.map((point) => point.y)
    return {
      x: Math.min(...xs),
      y: Math.min(...ys),
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
    }
  }
  if (object.type === 'line' || object.type === 'arrow') {
    const points = object.points ?? [0, 0, object.width, object.height]
    return {
      x: Math.min(points[0], points[2]),
      y: Math.min(points[1], points[3]),
      width: Math.abs(points[2] - points[0]),
      height: Math.abs(points[3] - points[1]),
    }
  }
  return {
    x: Math.min(0, object.width),
    y: Math.min(0, object.height),
    width: Math.abs(object.width),
    height: Math.abs(object.height),
  }
}

export function getSelectionBounds(object: CanvasObject): Bounds {
  const bounds = getLocalObjectBounds(object)
  const width = Math.max(12, bounds.width)
  const height = Math.max(12, bounds.height)
  return {
    x: bounds.x - (width - bounds.width) / 2,
    y: bounds.y - (height - bounds.height) / 2,
    width,
    height,
  }
}

export function getObjectBounds(object: CanvasObject): Bounds {
  const bounds = getLocalObjectBounds(object)
  const corners = [
    transformLocalPoint(object, bounds.x, bounds.y),
    transformLocalPoint(object, bounds.x + bounds.width, bounds.y),
    transformLocalPoint(object, bounds.x, bounds.y + bounds.height),
    transformLocalPoint(object, bounds.x + bounds.width, bounds.y + bounds.height),
  ]
  const xs = corners.map((point) => point.x)
  const ys = corners.map((point) => point.y)
  return {
    x: Math.min(...xs),
    y: Math.min(...ys),
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
  }
}

export function getSelectionHandles(object: CanvasObject) {
  const bounds = getSelectionBounds(object)
  return [
    { name: 'nw' as const, ...transformLocalPoint(object, bounds.x, bounds.y) },
    { name: 'ne' as const, ...transformLocalPoint(object, bounds.x + bounds.width, bounds.y) },
    { name: 'sw' as const, ...transformLocalPoint(object, bounds.x, bounds.y + bounds.height) },
    { name: 'se' as const, ...transformLocalPoint(object, bounds.x + bounds.width, bounds.y + bounds.height) },
  ]
}

export function hitTestObject(object: CanvasObject, x: number, y: number) {
  if (object.locked) return false
  const local = inverseTransformPoint(object, x, y)

  if (object.type === 'freehand') {
    return hitTestFreehand(object, object.x + local.x, object.y + local.y)
  }
  if (object.type === 'line' || object.type === 'arrow') {
    const points = object.points ?? [0, 0, object.width, object.height]
    return pointSegmentDistance(local.x, local.y, points[0], points[1], points[2], points[3]) <= 8
  }

  const bounds = getLocalObjectBounds(object)
  return local.x >= bounds.x && local.x <= bounds.x + bounds.width &&
    local.y >= bounds.y && local.y <= bounds.y + bounds.height
}

export function resizeCanvasObject(
  object: CanvasObject,
  handle: ResizeHandle,
  startWorld: { x: number; y: number },
  currentWorld: { x: number; y: number },
): CanvasObject {
  const bounds = getLocalObjectBounds(object)
  const start = inverseTransformPoint(object, startWorld.x, startWorld.y)
  const current = inverseTransformPoint(object, currentWorld.x, currentWorld.y)
  const dx = current.x - start.x
  const dy = current.y - start.y
  let left = bounds.x
  let top = bounds.y
  let right = bounds.x + bounds.width
  let bottom = bounds.y + bounds.height

  if (handle.includes('e')) right = Math.max(left + 12, right + dx)
  if (handle.includes('s')) bottom = Math.max(top + 12, bottom + dy)
  if (handle.includes('w')) left = Math.min(right - 12, left + dx)
  if (handle.includes('n')) top = Math.min(bottom - 12, top + dy)

  const width = right - left
  const height = bottom - top
  const shiftedOrigin = rotateVector(object, left - bounds.x, top - bounds.y)
  const resized: CanvasObject = {
    ...object,
    x: object.x + shiftedOrigin.x,
    y: object.y + shiftedOrigin.y,
    width,
    height,
  }

  if (object.type === 'freehand') {
    const points = readFreehandPoints(object).map((point) => ({
      ...point,
      x: mapCoordinate(point.x, bounds.x, bounds.width, left, width),
      y: mapCoordinate(point.y, bounds.y, bounds.height, top, height),
    }))
    resized.points = encodeFreehandPoints(points, object.pointsFormat)
  } else if (object.type === 'line' || object.type === 'arrow') {
    const points = object.points ?? [0, 0, object.width, object.height]
    resized.points = [
      mapCoordinate(points[0], bounds.x, bounds.width, left, width),
      mapCoordinate(points[1], bounds.y, bounds.height, top, height),
      mapCoordinate(points[2], bounds.x, bounds.width, left, width),
      mapCoordinate(points[3], bounds.y, bounds.height, top, height),
    ]
  }

  return resized
}

function mapCoordinate(value: number, oldStart: number, oldLength: number, newStart: number, newLength: number) {
  if (oldLength <= 0) return newStart + newLength / 2
  return newStart + (value - oldStart) * newLength / oldLength
}

function transformLocalPoint(object: CanvasObject, x: number, y: number) {
  const transformed = rotateVector(object, x, y)
  return { x: object.x + transformed.x, y: object.y + transformed.y }
}

function inverseTransformPoint(object: CanvasObject, x: number, y: number) {
  const radians = (object.rotation * Math.PI) / 180
  const dx = x - object.x
  const dy = y - object.y
  return {
    x: dx * Math.cos(radians) + dy * Math.sin(radians),
    y: -dx * Math.sin(radians) + dy * Math.cos(radians),
  }
}

function rotateVector(object: CanvasObject, x: number, y: number) {
  const radians = (object.rotation * Math.PI) / 180
  return {
    x: x * Math.cos(radians) - y * Math.sin(radians),
    y: x * Math.sin(radians) + y * Math.cos(radians),
  }
}

function pointSegmentDistance(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1
  const dy = y2 - y1
  const lengthSquared = dx * dx + dy * dy
  if (!lengthSquared) return Math.hypot(px - x1, py - y1)
  const amount = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lengthSquared))
  return Math.hypot(px - x1 - amount * dx, py - y1 - amount * dy)
}
