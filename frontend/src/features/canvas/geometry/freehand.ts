import type { CanvasObject, FreehandPointFormat } from '../../../types/canvas'

export interface FreehandPoint {
  x: number
  y: number
  pressure: number
}

interface Point {
  x: number
  y: number
}

type Interval = [number, number]

const EPSILON = 1e-8
const MIN_FRAGMENT_LENGTH = 4

export function readFreehandPoints(object: CanvasObject): FreehandPoint[] {
  const values = object.points ?? []
  const stride = object.pointsFormat === 'xy-v1' ? 2 : 3
  const result: FreehandPoint[] = []

  for (let index = 0; index + 1 < values.length; index += stride) {
    result.push({
      x: values[index],
      y: values[index + 1],
      pressure: stride === 3 ? values[index + 2] : 0.5,
    })
  }
  return result
}

export function encodeFreehandPoints(
  points: FreehandPoint[],
  format: FreehandPointFormat = 'xy-pressure-v1',
): number[] {
  return points.flatMap(({ x, y, pressure }) =>
    format === 'xy-v1' ? [x, y] : [x, y, pressure],
  )
}

export function freehandBounds(object: CanvasObject) {
  const points = readFreehandPoints(object)
  if (!points.length) return { x: object.x, y: object.y, width: 0, height: 0 }

  const xs = points.map((point) => point.x + object.x)
  const ys = points.map((point) => point.y + object.y)
  return {
    x: Math.min(...xs),
    y: Math.min(...ys),
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
  }
}

export function hitTestFreehand(object: CanvasObject, x: number, y: number, tolerance = 8) {
  if (object.locked) return false
  const points = readFreehandPoints(object)
  if (!points.length) return false
  const radius = Math.max(tolerance, object.strokeWidth / 2)

  if (points.length === 1) {
    return Math.hypot(points[0].x + object.x - x, points[0].y + object.y - y) <= radius
  }
  for (let index = 1; index < points.length; index += 1) {
    if (pointSegmentDistance(
      x,
      y,
      points[index - 1].x + object.x,
      points[index - 1].y + object.y,
      points[index].x + object.x,
      points[index].y + object.y,
    ) <= radius) return true
  }
  return false
}

export function splitFreehandBySweptCircle(
  object: CanvasObject,
  sweepStart: Point,
  sweepEnd: Point,
  radius: number,
): number[][] {
  const source = readFreehandPoints(object)
  if (!source.length) return []
  if (source.length === 1) {
    const point = toWorldPoint(object, source[0])
    const touched = pointSegmentDistance(
      point.x,
      point.y,
      sweepStart.x,
      sweepStart.y,
      sweepEnd.x,
      sweepEnd.y,
    ) <= radius
    return touched ? [] : [encodeFreehandPoints(source, object.pointsFormat)]
  }

  const result: FreehandPoint[][] = []
  let fragment: FreehandPoint[] = []
  let touched = false

  const flush = () => {
    if (fragment.length >= 2 && polylineLength(fragment) >= MIN_FRAGMENT_LENGTH) {
      result.push(fragment)
    }
    fragment = []
  }

  for (let index = 1; index < source.length; index += 1) {
    const start = source[index - 1]
    const end = source[index]
    const erased = capsuleIntervals(toWorldPoint(object, start), toWorldPoint(object, end), sweepStart, sweepEnd, radius)
    if (erased.some(([from, to]) => to - from > EPSILON)) touched = true
    const kept = complementIntervals(erased)

    if (!kept.length) {
      flush()
      continue
    }

    kept.forEach(([from, to], keptIndex) => {
      if (from > EPSILON || keptIndex > 0) flush()
      appendPoint(fragment, interpolate(start, end, from))
      appendPoint(fragment, interpolate(start, end, to))
      if (to < 1 - EPSILON) flush()
    })
  }

  flush()
  if (!touched) return [encodeFreehandPoints(source, object.pointsFormat)]
  return result.map((points) => encodeFreehandPoints(points, object.pointsFormat))
}

function capsuleIntervals(
  start: Point,
  end: Point,
  capsuleStart: Point,
  capsuleEnd: Point,
  radius: number,
): Interval[] {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const vx = capsuleEnd.x - capsuleStart.x
  const vy = capsuleEnd.y - capsuleStart.y
  const capsuleLength = Math.hypot(vx, vy)

  if (capsuleLength <= EPSILON) {
    const interval = circleInterval(start, dx, dy, capsuleStart, radius)
    return interval ? [interval] : []
  }

  const ux = vx / capsuleLength
  const uy = vy / capsuleLength
  const nx = -uy
  const ny = ux
  const relativeX = start.x - capsuleStart.x
  const relativeY = start.y - capsuleStart.y

  const along = clipLinearRange(
    [0, 1],
    relativeX * ux + relativeY * uy,
    dx * ux + dy * uy,
    0,
    capsuleLength,
  )
  const across = along && clipLinearRange(
    along,
    relativeX * nx + relativeY * ny,
    dx * nx + dy * ny,
    -radius,
    radius,
  )
  const intervals = [circleInterval(start, dx, dy, capsuleStart, radius),
    circleInterval(start, dx, dy, capsuleEnd, radius)]
  if (across) intervals.push(across)
  return mergeIntervals(intervals.filter((interval): interval is Interval => interval !== null))
}

function circleInterval(
  start: Point,
  dx: number,
  dy: number,
  center: Point,
  radius: number,
): Interval | null {
  const ox = start.x - center.x
  const oy = start.y - center.y
  const a = dx * dx + dy * dy
  if (a <= EPSILON) return Math.hypot(ox, oy) <= radius ? [0, 1] : null

  const b = 2 * (ox * dx + oy * dy)
  const c = ox * ox + oy * oy - radius * radius
  const discriminant = b * b - 4 * a * c
  if (discriminant < 0) return null

  const root = Math.sqrt(discriminant)
  const from = Math.max(0, (-b - root) / (2 * a))
  const to = Math.min(1, (-b + root) / (2 * a))
  return from <= to ? [from, to] : null
}

function clipLinearRange(
  initial: Interval,
  valueAtZero: number,
  delta: number,
  minimum: number,
  maximum: number,
): Interval | null {
  if (Math.abs(delta) <= EPSILON) {
    return valueAtZero >= minimum && valueAtZero <= maximum ? initial : null
  }
  const first = (minimum - valueAtZero) / delta
  const second = (maximum - valueAtZero) / delta
  const from = Math.max(initial[0], Math.min(first, second))
  const to = Math.min(initial[1], Math.max(first, second))
  return from <= to ? [from, to] : null
}

function mergeIntervals(intervals: Interval[]): Interval[] {
  intervals.sort((first, second) => first[0] - second[0])
  const merged: Interval[] = []
  intervals.forEach(([from, to]) => {
    const previous = merged[merged.length - 1]
    if (previous && from <= previous[1] + EPSILON) previous[1] = Math.max(previous[1], to)
    else merged.push([from, to])
  })
  return merged
}

function complementIntervals(erased: Interval[]): Interval[] {
  if (!erased.length) return [[0, 1]]
  const kept: Interval[] = []
  let cursor = 0
  erased.forEach(([from, to]) => {
    if (from > cursor + EPSILON) kept.push([cursor, from])
    cursor = Math.max(cursor, to)
  })
  if (cursor < 1 - EPSILON) kept.push([cursor, 1])
  return kept
}

function interpolate(start: FreehandPoint, end: FreehandPoint, amount: number): FreehandPoint {
  return {
    x: start.x + (end.x - start.x) * amount,
    y: start.y + (end.y - start.y) * amount,
    pressure: start.pressure + (end.pressure - start.pressure) * amount,
  }
}

function appendPoint(points: FreehandPoint[], point: FreehandPoint) {
  const previous = points[points.length - 1]
  if (previous && Math.hypot(previous.x - point.x, previous.y - point.y) <= EPSILON) {
    previous.pressure = point.pressure
    return
  }
  points.push(point)
}

function polylineLength(points: FreehandPoint[]) {
  let length = 0
  for (let index = 1; index < points.length; index += 1) {
    length += Math.hypot(
      points[index].x - points[index - 1].x,
      points[index].y - points[index - 1].y,
    )
  }
  return length
}

function toWorldPoint(object: CanvasObject, point: FreehandPoint): Point {
  const radians = (object.rotation * Math.PI) / 180
  return {
    x: object.x + point.x * Math.cos(radians) - point.y * Math.sin(radians),
    y: object.y + point.x * Math.sin(radians) + point.y * Math.cos(radians),
  }
}

function pointSegmentDistance(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1
  const dy = y2 - y1
  const lengthSquared = dx * dx + dy * dy
  if (!lengthSquared) return Math.hypot(px - x1, py - y1)
  const amount = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lengthSquared))
  return Math.hypot(px - (x1 + amount * dx), py - (y1 + amount * dy))
}
