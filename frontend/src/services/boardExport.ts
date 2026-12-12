import { getObjectBounds } from '../features/canvas/geometry/objectGeometry'
import { readFreehandPoints } from '../features/canvas/geometry/freehand'
import type { BoardDocument, CanvasObject } from '../types/canvas'

type ExportBoard = Pick<BoardDocument, 'title' | 'objects'> & Partial<Pick<BoardDocument, 'id' | 'updatedAt'>>

export function serializeBoardJson(board: ExportBoard) {
  return JSON.stringify({
    version: 2,
    id: board.id,
    title: board.title,
    objects: board.objects.map((object) => object.type === 'freehand' && !object.pointsFormat
      ? { ...object, pointsFormat: 'xy-pressure-v1' as const }
      : object),
    updatedAt: board.updatedAt ?? new Date().toISOString(),
  }, null, 2)
}

export function serializeBoardSvg(board: Pick<BoardDocument, 'title' | 'objects'>) {
  const bounds = board.objects.map(getObjectBounds)
  const minX = bounds.length ? Math.min(...bounds.map((item) => item.x)) - 40 : 0
  const minY = bounds.length ? Math.min(...bounds.map((item) => item.y)) - 40 : 0
  const maxX = bounds.length
    ? Math.max(...bounds.map((item) => item.x + item.width)) + 40
    : 1600
  const maxY = bounds.length
    ? Math.max(...bounds.map((item) => item.y + item.height)) + 40
    : 1000
  const viewWidth = Math.max(1, maxX - minX)
  const viewHeight = Math.max(1, maxY - minY)
  const elements = board.objects.map(serializeObjectSvg).join('')

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000" viewBox="${number(minX)} ${number(minY)} ${number(viewWidth)} ${number(viewHeight)}"><title>${escapeXml(board.title)}</title><defs><marker id="arrow" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto"><path d="M0,0 L0,6 L9,3 z" fill="#20211F"/></marker></defs>${elements}</svg>`
}

function serializeObjectSvg(object: CanvasObject) {
  const transform = `transform="translate(${number(object.x)} ${number(object.y)}) rotate(${number(object.rotation)})"`
  const stroke = escapeXml(object.stroke)
  const fill = escapeXml(object.fill)
  const opacity = object.opacity === undefined ? '' : ` opacity="${number(object.opacity)}"`
  const width = number(object.strokeWidth)

  if (object.type === 'ellipse') {
    return `<ellipse cx="${number(object.width / 2)}" cy="${number(object.height / 2)}" rx="${number(object.width / 2)}" ry="${number(object.height / 2)}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"${opacity} ${transform}/>`
  }
  if (object.type === 'line' || object.type === 'arrow') {
    const points = object.points ?? [0, 0, object.width, object.height]
    const marker = object.type === 'arrow' ? ' marker-end="url(#arrow)"' : ''
    return `<line x1="${number(points[0])}" y1="${number(points[1])}" x2="${number(points[2])}" y2="${number(points[3])}" fill="none" stroke="${stroke}" stroke-width="${width}"${marker}${opacity} ${transform}/>`
  }
  if (object.type === 'freehand') {
    return serializeFreehandSvg(object, transform, stroke, opacity)
  }
  if (object.type === 'image') {
    const imageUrl = object.imageUrl
    if (!imageUrl || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(imageUrl)) {
      throw new Error(`Image object "${object.id}" has no supported embedded image data.`)
    }
    return `<image x="0" y="0" width="${number(object.width)}" height="${number(object.height)}" href="${escapeXml(imageUrl)}" ${transform}/>`
  }
  if (object.type === 'text') return serializeTextSvg(object, transform)
  if (object.type === 'diamond') {
    return `<polygon points="${number(object.width / 2)},0 ${number(object.width)},${number(object.height / 2)} ${number(object.width / 2)},${number(object.height)} 0,${number(object.height / 2)}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"${opacity} ${transform}/>${serializeTextSvg(object, transform)}`
  }

  const dash = object.type === 'frame' ? ' stroke-dasharray="10 6"' : ''
  return `<rect width="${number(object.width)}" height="${number(object.height)}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"${dash}${opacity} ${transform}/>${serializeTextSvg(object, transform)}`
}

function serializeFreehandSvg(object: CanvasObject, transform: string, stroke: string, opacity: string) {
  const points = readFreehandPoints(object)
  if (points.length === 1) {
    return `<circle cx="${number(points[0].x)}" cy="${number(points[0].y)}" r="${number(object.strokeWidth * points[0].pressure / 2)}" fill="${stroke}"${opacity} ${transform}/>`
  }
  return points.slice(1).map((point, index) => {
    const previous = points[index]
    const segmentWidth = object.strokeWidth * Math.max(0.15, (previous.pressure + point.pressure) / 2)
    return `<path d="M ${number(previous.x)} ${number(previous.y)} L ${number(point.x)} ${number(point.y)}" fill="none" stroke="${stroke}" stroke-width="${number(segmentWidth)}" stroke-linecap="round" stroke-linejoin="round"${opacity} ${transform}/>`
  }).join('')
}

function serializeTextSvg(object: CanvasObject, transform: string) {
  if (!object.text) return ''
  const lines = object.text.split(/\r?\n/)
  const x = object.type === 'sticky' ? 18 : 10
  const y = object.type === 'sticky' ? 18 : 24
  const fontSize = object.type === 'sticky' ? 16 : 14
  const text = lines.map((line, index) =>
    `<tspan x="${x}" dy="${index === 0 ? 0 : 18}">${escapeXml(line)}</tspan>`,
  ).join('')
  return `<text x="${x}" y="${y}" fill="#20211F" font-family="Instrument Sans" font-size="${fontSize}" ${transform}>${text}</text>`
}

function number(value: number) {
  if (!Number.isFinite(value)) throw new Error('Cannot export a non-finite canvas coordinate.')
  return String(value)
}

function escapeXml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;',
  })[character]!)
}
