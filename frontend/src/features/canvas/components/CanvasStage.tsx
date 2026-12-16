import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useCanvasStore } from '../../../stores/canvasStore'
import { useSettingsStore } from '../../../stores/settingsStore'
import type { CanvasObject } from '../../../types/canvas'
import {
  readFreehandPoints,
  splitFreehandBySweptCircle,
  type FreehandPoint,
} from '../geometry/freehand'
import {
  getObjectBounds,
  getSelectionBounds,
  getSelectionHandles,
  hitTestObject,
  resizeCanvasObject,
} from '../geometry/objectGeometry'

const imageCache = new Map<string, HTMLImageElement>()

interface Camera {
  x: number
  y: number
  zoom: number
}

function pointInPolygon(point: { x: number; y: number }, polygon: Array<{ x: number; y: number }>) {
  let inside = false
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
    const currentPoint = polygon[index]
    const previousPoint = polygon[previous]
    const crosses = (currentPoint.y > point.y) !== (previousPoint.y > point.y) &&
      point.x < (previousPoint.x - currentPoint.x) *
        (point.y - currentPoint.y) / (previousPoint.y - currentPoint.y) + currentPoint.x
    if (crosses) inside = !inside
  }
  return inside
}

function getCombinedSelectionBounds(objects: CanvasObject[], selectedIds: string[]) {
  if (selectedIds.length < 2) return null
  const selected = objects.filter((object) => selectedIds.includes(object.id))
  if (selected.length < 2) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const object of selected) {
    const bounds = getObjectBounds(object)
    minX = Math.min(minX, bounds.x)
    minY = Math.min(minY, bounds.y)
    maxX = Math.max(maxX, bounds.x + bounds.width)
    maxY = Math.max(maxY, bounds.y + bounds.height)
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

function rectIntersectsRect(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) {
  return (
    a.x <= b.x + b.width &&
    a.x + a.width >= b.x &&
    a.y <= b.y + b.height &&
    a.y + a.height >= b.y
  )
}

function expandSelectionWithGroups(objects: CanvasObject[], baseIds: string[]) {
  const baseSet = new Set(baseIds)
  const groupIds = new Set(
    objects
      .filter((object) => !object.locked && baseSet.has(object.id) && object.groupId)
      .map((object) => object.groupId!),
  )
  return objects
    .filter((object) => !object.locked && (baseSet.has(object.id) || (object.groupId ? groupIds.has(object.groupId) : false)))
    .map((object) => object.id)
}

interface DragState {
  startWorld: { x: number; y: number }
  changed?: boolean
  initialObjects?: CanvasObject[]
  startObject?: CanvasObject
  startObjects?: CanvasObject[]
  resizeHandle?: 'nw' | 'ne' | 'sw' | 'se'
  panStart?: { x: number; y: number; camera: Camera }
}

interface TextEditorState {
  type: 'text' | 'sticky' | 'rectangle' | 'diamond' | 'ellipse' | 'frame'
  x: number
  y: number
  width: number
  height: number
  screenX: number
  screenY: number
  zoom: number
  value: string
  objectId?: string
  fill?: string
  textColor?: string
  fontSize?: number
  textAlign?: CanvasObject['textAlign']
  fontWeight?: CanvasObject['fontWeight']
  fontStyle?: CanvasObject['fontStyle']
}

function isTextEditableType(type: CanvasObject['type']): type is TextEditorState['type'] {
  return (
    type === 'text' ||
    type === 'sticky' ||
    type === 'rectangle' ||
    type === 'diamond' ||
    type === 'ellipse' ||
    type === 'frame'
  )
}

function timestampNow() {
  return Date.now()
}

function wrapCanvasText(
  context: Pick<CanvasRenderingContext2D, 'measureText'> | Partial<CanvasRenderingContext2D>,
  text: string,
  maxWidth: number,
): string[] {
  const measure = (value: string) =>
    typeof context.measureText === 'function' ? context.measureText(value).width : value.length * 7.5

  if (maxWidth <= 0) return text.split('\n')

  const wrapped: string[] = []
  for (const paragraph of text.split('\n')) {
    if (!paragraph) {
      wrapped.push('')
      continue
    }

    const tokens = paragraph.match(/\S+\s*|\s+/g) ?? [paragraph]
    let currentLine = ''

    for (const token of tokens) {
      const candidate = currentLine + token
      if (measure(candidate) <= maxWidth) {
        currentLine = candidate
        continue
      }

      const cleanCurrent = currentLine.trimEnd()
      if (cleanCurrent) {
        wrapped.push(cleanCurrent)
      }
      currentLine = ''

      const trimmedToken = token.trimEnd()
      if (!trimmedToken) continue

      if (measure(trimmedToken) <= maxWidth) {
        currentLine = token
        continue
      }

      for (const char of token) {
        if (currentLine && measure(currentLine + char) > maxWidth) {
          wrapped.push(currentLine)
          currentLine = char.trim() ? char : ''
        } else {
          currentLine += char
        }
      }
    }

    if (currentLine.trimEnd() || wrapped.length === 0) {
      wrapped.push(currentLine.trimEnd())
    }
  }

  return wrapped
}

function drawFreehand(
  context: CanvasRenderingContext2D,
  points: FreehandPoint[],
  strokeWidth: number,
  color: string,
) {
  if (!points.length) return
  context.strokeStyle = color
  context.fillStyle = color
  context.lineCap = 'round'
  context.lineJoin = 'round'
  if (points.length === 1) {
    context.beginPath()
    context.arc(points[0].x, points[0].y, strokeWidth * points[0].pressure / 2, 0, Math.PI * 2)
    context.fill()
    return
  }
  for (let index = 1; index < points.length; index += 1) {
    const start = points[index - 1]
    const end = points[index]
    context.lineWidth = strokeWidth * Math.max(0.15, (start.pressure + end.pressure) / 2)
    context.beginPath()
    context.moveTo(start.x, start.y)
    context.lineTo(end.x, end.y)
    context.stroke()
  }
}

export function CanvasStage() {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sizeRef = useRef({ width: 1200, height: 800 })
  const cameraRef = useRef<Camera>({ x: 0, y: 0, zoom: 1 })
  const pointerRef = useRef({ x: 0, y: 0 })
  const dragRef = useRef<DragState | null>(null)
  const eraseGestureRef = useRef<{ initialObjects: CanvasObject[]; changed: boolean } | null>(null)
  const lassoRef = useRef<Array<{ x: number; y: number }> | null>(null)
  const marqueeRef = useRef<{
    start: { x: number; y: number }
    current: { x: number; y: number }
    baseIds: string[]
    shiftKey: boolean
  } | null>(null)
  const laserRef = useRef<{ points: Array<{ x: number; y: number }>; startedAt: number } | null>(null)
  const laserTimeoutRef = useRef<number | null>(null)
  const draftRef = useRef<{ start: { x: number; y: number }; current: { x: number; y: number }; points: number[] } | null>(null)
  const spaceRef = useRef(false)
  const frameRef = useRef<number>(0)
  const [textEditor, setTextEditor] = useState<TextEditorState | null>(null)
  const textEditorRef = useRef<TextEditorState | null>(null)
  const textInputRef = useRef<HTMLTextAreaElement>(null)
  const textEditorIsOpen = textEditor !== null

  const {
    objects,
    selectedIds,
    activeTool,
    setObjects,
    commitObjects,
    setSelectedIds,
    setActiveTool,
    setZoom,
  } = useCanvasStore()
  const canvasGrid = useSettingsStore((state) => state.canvasGrid)

  useLayoutEffect(() => {
    if (!textEditorIsOpen) return
    const textarea = textInputRef.current
    if (!textarea) return
    textarea.focus()
    textarea.setSelectionRange(textarea.value.length, textarea.value.length)
  }, [textEditorIsOpen])

  const updateTextEditor = useCallback((next: TextEditorState | null) => {
    textEditorRef.current = next
    setTextEditor(next)
  }, [])

  const openObjectTextEditor = useCallback((object: CanvasObject) => {
    if (!isTextEditableType(object.type)) return
    const zoom = cameraRef.current.zoom
    const rawX = object.x * zoom + cameraRef.current.x
    const rawY = object.y * zoom + cameraRef.current.y
    const boxWidth = Math.max(object.width, 120) * zoom
    const boxHeight = Math.max(object.height, 48) * zoom
    const stageWidth = sizeRef.current.width
    const stageHeight = sizeRef.current.height
    const screenX = stageWidth > 0 ? Math.max(8, Math.min(rawX, Math.max(8, stageWidth - boxWidth - 8))) : rawX
    const screenY = stageHeight > 0 ? Math.max(8, Math.min(rawY, Math.max(8, stageHeight - boxHeight - 8))) : rawY
    updateTextEditor({
      type: object.type,
      x: object.x,
      y: object.y,
      width: object.width,
      height: object.height,
      screenX,
      screenY,
      zoom,
      value: object.text ?? '',
      objectId: object.id,
      fill: object.fill,
      textColor: object.textColor,
      fontSize: object.fontSize,
      textAlign: object.textAlign,
      fontWeight: object.fontWeight,
      fontStyle: object.fontStyle,
    })
  }, [updateTextEditor])

  const finishTextEditor = (save: boolean) => {
    const editor = textEditorRef.current
    if (!editor) return
    updateTextEditor(null)
    if (!save || (!editor.objectId && editor.type === 'text' && !editor.value.trim())) return

    if (editor.objectId) {
      const currentObjects = useCanvasStore.getState().objects
      commitObjects(currentObjects.map((object) =>
        object.id === editor.objectId ? { ...object, text: editor.value } : object,
      ))
      setSelectedIds([editor.objectId])
      setActiveTool('select')
      return
    }

    const object: CanvasObject = {
      id: crypto.randomUUID(),
      type: editor.type,
      x: editor.x,
      y: editor.y,
      width: editor.type === 'sticky' ? 180 : 220,
      height: editor.type === 'sticky' ? 140 : 48,
      rotation: 0,
      fill: editor.type === 'sticky' ? '#E9C86A' : '#FFFFFF',
      stroke: editor.type === 'sticky' ? '#E9C86A' : '#20211F',
      strokeWidth: 1,
      text: editor.value,
    }
    commitObjects([...useCanvasStore.getState().objects, object])
    setSelectedIds([object.id])
    setActiveTool('select')
  }

  const worldPoint = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!rect) return { x: 0, y: 0 }
    const camera = cameraRef.current
    return {
      x: (clientX - rect.left - camera.x) / camera.zoom,
      y: (clientY - rect.top - camera.y) / camera.zoom,
    }
  }

  useEffect(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container) return
    const resize = () => {
      const width = container.clientWidth
      const height = container.clientHeight
      const dpr = window.devicePixelRatio || 1
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      sizeRef.current = { width, height }
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(container)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const isInteractiveElement = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.isContentEditable || target.matches('input, textarea, select, button, a, [contenteditable="true"]'))

    const keyDown = (event: KeyboardEvent) => {
      const isEditingDom = isInteractiveElement(event.target) || isInteractiveElement(document.activeElement)
      if (event.code === 'Space' && !isEditingDom && !textEditorRef.current) {
        event.preventDefault()
        spaceRef.current = true
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'g' && !isEditingDom && !textEditorRef.current) {
        event.preventDefault()
        if (event.shiftKey) {
          useCanvasStore.getState().ungroupSelected()
        } else {
          useCanvasStore.getState().groupSelected()
        }
        return
      }
      if (event.key === 'Escape' && !isEditingDom && !textEditorRef.current) {
        const state = useCanvasStore.getState()
        if (state.selectedIds.length > 0) {
          state.clearSelection()
        }
        return
      }
      if (
        event.key === 'Enter' &&
        !event.shiftKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !textEditorRef.current &&
        !isEditingDom
      ) {
        const state = useCanvasStore.getState()
        if (state.selectedIds.length === 1) {
          const selected = state.objects.find((item) => item.id === state.selectedIds[0])
          if (selected && isTextEditableType(selected.type)) {
            event.preventDefault()
            openObjectTextEditor(selected)
          }
        }
      }
    }
    const keyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') spaceRef.current = false
    }
    window.addEventListener('keydown', keyDown)
    window.addEventListener('keyup', keyUp)
    return () => {
      window.removeEventListener('keydown', keyDown)
      window.removeEventListener('keyup', keyUp)
    }
  }, [openObjectTextEditor])

  useEffect(() => {
    const exportPng = () => {
      const canvas = canvasRef.current
      if (!canvas) return
      const link = document.createElement('a')
      link.href = canvas.toDataURL('image/png')
      link.download = 'whiteboard.png'
      link.click()
    }
    const fitCanvas = () => {
      cameraRef.current = { x: 0, y: 0, zoom: 1 }
      setZoom(1)
    }
    const zoomBy = (event: Event) => {
      const { delta } = (event as CustomEvent<{ delta: number }>).detail ?? {}
      if (typeof delta !== 'number' || !Number.isFinite(delta)) return
      const camera = cameraRef.current
      const zoom = Math.max(0.2, Math.min(3, camera.zoom + delta))
      const screenX = sizeRef.current.width / 2
      const screenY = sizeRef.current.height / 2
      const worldX = (screenX - camera.x) / camera.zoom
      const worldY = (screenY - camera.y) / camera.zoom
      cameraRef.current = {
        zoom,
        x: screenX - worldX * zoom,
        y: screenY - worldY * zoom,
      }
      setZoom(zoom)
    }
    window.addEventListener('whiteboard:export-png', exportPng)
    window.addEventListener('whiteboard:fit-canvas', fitCanvas)
    window.addEventListener('whiteboard:zoom-by', zoomBy)
    return () => {
      window.removeEventListener('whiteboard:export-png', exportPng)
      window.removeEventListener('whiteboard:fit-canvas', fitCanvas)
      window.removeEventListener('whiteboard:zoom-by', zoomBy)
    }
  }, [setZoom])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const context = canvas.getContext('2d')
    if (!context) return
    const dpr = window.devicePixelRatio || 1

    const draw = () => {
      const { width, height } = sizeRef.current
      const camera = cameraRef.current
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      context.clearRect(0, 0, width, height)
      context.fillStyle = '#FAF9F5'
      context.fillRect(0, 0, width, height)

      context.save()
      context.translate(camera.x, camera.y)
      context.scale(camera.zoom, camera.zoom)

      const gridSize = 20
      context.fillStyle = 'rgba(32,33,31,.12)'
      const startX = Math.floor(-camera.x / camera.zoom / gridSize) * gridSize
      const endX = startX + Math.ceil(width / camera.zoom / gridSize) * gridSize + gridSize
      const startY = Math.floor(-camera.y / camera.zoom / gridSize) * gridSize
      const endY = startY + Math.ceil(height / camera.zoom / gridSize) * gridSize + gridSize
      for (let x = startX; x <= endX; x += gridSize) {
        for (let y = startY; y <= endY; y += gridSize) {
          context.beginPath()
          context.arc(x, y, 0.75, 0, Math.PI * 2)
          context.fill()
        }
      }

      objects.forEach((object) => {
        context.save()
        context.translate(object.x, object.y)
        context.rotate((object.rotation * Math.PI) / 180)
        context.globalAlpha = object.opacity ?? 1
        context.strokeStyle = object.stroke
        context.fillStyle = object.fill
        context.lineWidth = object.strokeWidth
        context.lineCap = 'round'
        context.lineJoin = 'round'

        if (object.type === 'rectangle' || object.type === 'sticky' || object.type === 'frame') {
          if (object.type === 'sticky') {
            context.fillStyle = object.fill && object.fill !== 'transparent' ? object.fill : '#E9C86A'
          }
          if (object.type === 'frame') {
            context.setLineDash([10 / camera.zoom, 6 / camera.zoom])
            context.strokeRect(0, 0, object.width, object.height)
          } else {
            context.fillRect(0, 0, object.width, object.height)
            if (object.type !== 'sticky') context.strokeRect(0, 0, object.width, object.height)
          }
        } else if (object.type === 'ellipse') {
          context.beginPath()
          context.ellipse(object.width / 2, object.height / 2, object.width / 2, object.height / 2, 0, 0, Math.PI * 2)
          context.fill()
          context.stroke()
        } else if (object.type === 'diamond') {
          context.beginPath()
          context.moveTo(object.width / 2, 0)
          context.lineTo(object.width, object.height / 2)
          context.lineTo(object.width / 2, object.height)
          context.lineTo(0, object.height / 2)
          context.closePath()
          context.fill()
          context.stroke()
        } else if (object.type === 'freehand') {
          drawFreehand(context, readFreehandPoints(object), object.strokeWidth, object.stroke)
        } else if (object.type === 'line' || object.type === 'arrow') {
          let points = object.points ?? [0, 0, object.width, object.height]
          if (object.sourceId && object.targetId) {
            const source = objects.find((item) => item.id === object.sourceId)
            const target = objects.find((item) => item.id === object.targetId)
            if (source && target) {
              points = [
                source.x + source.width / 2 - object.x,
                source.y + source.height / 2 - object.y,
                target.x + target.width / 2 - object.x,
                target.y + target.height / 2 - object.y,
              ]
            }
          }
          context.beginPath()
          context.moveTo(points[0], points[1])
          context.lineTo(points[2], points[3])
          context.stroke()
          if (object.type === 'arrow') {
            const angle = Math.atan2(points[3] - points[1], points[2] - points[0])
            context.beginPath()
            context.moveTo(points[2], points[3])
            context.lineTo(points[2] - 12 * Math.cos(angle - Math.PI / 6), points[3] - 12 * Math.sin(angle - Math.PI / 6))
            context.moveTo(points[2], points[3])
            context.lineTo(points[2] - 12 * Math.cos(angle + Math.PI / 6), points[3] - 12 * Math.sin(angle + Math.PI / 6))
            context.stroke()
          }
        } else if (object.type === 'image' && object.imageUrl) {
          let image = imageCache.get(object.imageUrl)
          if (!image) {
            image = new Image()
            image.src = object.imageUrl
            imageCache.set(object.imageUrl, image)
          }
          if (image.complete) context.drawImage(image, 0, 0, object.width, object.height)
        }

        if (object.text && textEditorRef.current?.objectId !== object.id) {
          context.save()
          context.fillStyle = object.textColor || '#20211F'
          const defaultFontSize = object.type === 'sticky' ? 16 : 14
          const fontSize = object.fontSize ?? defaultFontSize
          const fontStyle = object.fontStyle === 'italic' ? 'italic ' : ''
          const fontWeight = object.fontWeight === 'bold' ? 'bold ' : ''
          const fontFamily = object.type === 'sticky' ? 'Caveat' : 'Instrument Sans'
          context.font = `${fontStyle}${fontWeight}${fontSize}px ${fontFamily}`
          const lineHeight =
            object.fontSize && object.fontSize !== defaultFontSize
              ? Math.max(14, Math.round(object.fontSize * 1.18))
              : 18
          const centeredShape = object.type === 'rectangle' ||
            object.type === 'ellipse' ||
            object.type === 'diamond'
          if (centeredShape) {
            const horizontalPadding = object.type === 'diamond' ? object.width * 0.2 : object.width * 0.12
            const verticalPadding = Math.max(8, object.strokeWidth + 4)
            const innerWidth = Math.max(24, object.width - horizontalPadding * 2)
            const lines = wrapCanvasText(context, object.text, innerWidth)
            context.beginPath()
            if (object.type === 'ellipse') {
              context.ellipse(
                object.width / 2,
                object.height / 2,
                Math.max(0, object.width / 2 - Math.min(horizontalPadding * 0.5, 6)),
                Math.max(0, object.height / 2 - verticalPadding * 0.5),
                0,
                0,
                Math.PI * 2,
              )
            } else if (object.type === 'diamond') {
              const inset = Math.min(8, object.width * 0.08, object.height * 0.08)
              context.moveTo(object.width / 2, inset)
              context.lineTo(Math.max(object.width / 2, object.width - inset), object.height / 2)
              context.lineTo(object.width / 2, Math.max(object.height / 2, object.height - inset))
              context.lineTo(Math.min(object.width / 2, inset), object.height / 2)
              context.closePath()
            } else {
              context.rect(
                horizontalPadding,
                verticalPadding,
                Math.max(0, object.width - horizontalPadding * 2),
                Math.max(0, object.height - verticalPadding * 2),
              )
            }
            context.clip()
            const align = object.textAlign ?? 'center'
            context.textAlign = align
            context.textBaseline = 'middle'
            const textX =
              align === 'left'
                ? horizontalPadding
                : align === 'right'
                  ? object.width - horizontalPadding
                  : object.width / 2
            const firstLineY = Math.max(
              verticalPadding + lineHeight / 2,
              (object.height - lines.length * lineHeight) / 2 + lineHeight / 2,
            )
            lines.forEach((line, index) => {
              context.fillText(line, textX, firstLineY + index * lineHeight)
            })
          } else {
            const padding = object.type === 'sticky' ? 18 : 10
            const innerWidth = Math.max(40, object.width - padding * 2)
            const lines = wrapCanvasText(context, object.text, innerWidth)
            if (object.type === 'sticky' || object.type === 'frame') {
              context.beginPath()
              context.rect(
                padding,
                padding,
                Math.max(0, object.width - padding * 2),
                Math.max(0, object.height - padding * 2),
              )
              context.clip()
            }
            const align = object.textAlign ?? 'left'
            context.textAlign = align
            context.textBaseline = 'top'
            const textX =
              align === 'center'
                ? object.width / 2
                : align === 'right'
                  ? object.width - padding
                  : padding
            lines.forEach((line, index) => {
              context.fillText(line, textX, padding + index * lineHeight)
            })
          }
          context.restore()
        }

        if (selectedIds.includes(object.id)) {
          const bounds = getSelectionBounds(object)
          context.setLineDash([])
          context.strokeStyle = '#526B91'
          context.lineWidth = (selectedIds.length > 1 ? 1 : 1.5) / camera.zoom
          context.strokeRect(bounds.x - 4, bounds.y - 4, bounds.width + 8, bounds.height + 8)
          if (selectedIds.length === 1) {
            const handles = [
              [bounds.x - 4, bounds.y - 4], [bounds.x + bounds.width + 4, bounds.y - 4],
              [bounds.x - 4, bounds.y + bounds.height + 4], [bounds.x + bounds.width + 4, bounds.y + bounds.height + 4],
            ]
            handles.forEach(([x, y]) => {
              context.fillStyle = '#FFFFFF'
              context.strokeStyle = '#526B91'
              context.fillRect(x - 4 / camera.zoom, y - 4 / camera.zoom, 8 / camera.zoom, 8 / camera.zoom)
              context.strokeRect(x - 4 / camera.zoom, y - 4 / camera.zoom, 8 / camera.zoom, 8 / camera.zoom)
            })
          }
        }
        context.restore()
      })

      const groupBounds = getCombinedSelectionBounds(objects, selectedIds)
      if (groupBounds) {
        const pad = 8 / camera.zoom
        context.save()
        context.strokeStyle = '#526B91'
        context.lineWidth = 1.5 / camera.zoom
        context.setLineDash([6 / camera.zoom, 4 / camera.zoom])
        context.strokeRect(
          groupBounds.x - pad,
          groupBounds.y - pad,
          groupBounds.width + pad * 2,
          groupBounds.height + pad * 2,
        )
        context.setLineDash([])
        const corners = [
          [groupBounds.x - pad, groupBounds.y - pad],
          [groupBounds.x + groupBounds.width + pad, groupBounds.y - pad],
          [groupBounds.x - pad, groupBounds.y + groupBounds.height + pad],
          [groupBounds.x + groupBounds.width + pad, groupBounds.y + groupBounds.height + pad],
        ]
        corners.forEach(([cx, cy]) => {
          context.fillStyle = '#C5FF70'
          context.strokeStyle = '#526B91'
          context.fillRect(cx - 4 / camera.zoom, cy - 4 / camera.zoom, 8 / camera.zoom, 8 / camera.zoom)
          context.strokeRect(cx - 4 / camera.zoom, cy - 4 / camera.zoom, 8 / camera.zoom, 8 / camera.zoom)
        })
        context.restore()
      }

      if (marqueeRef.current) {
        const { start, current } = marqueeRef.current
        const rx = Math.min(start.x, current.x)
        const ry = Math.min(start.y, current.y)
        const rw = Math.abs(current.x - start.x)
        const rh = Math.abs(current.y - start.y)
        context.save()
        context.fillStyle = 'rgba(82, 107, 145, 0.12)'
        context.fillRect(rx, ry, rw, rh)
        context.strokeStyle = '#526B91'
        context.lineWidth = 1.5 / camera.zoom
        context.setLineDash([6 / camera.zoom, 4 / camera.zoom])
        context.strokeRect(rx, ry, rw, rh)
        context.restore()
      }

      if (lassoRef.current?.length) {
        context.save()
        context.strokeStyle = '#526B91'
        context.lineWidth = 1.5 / camera.zoom
        context.setLineDash([6 / camera.zoom, 4 / camera.zoom])
        context.beginPath()
        lassoRef.current.forEach((point, index) => {
          if (index === 0) context.moveTo(point.x, point.y)
          else context.lineTo(point.x, point.y)
        })
        context.stroke()
        context.restore()
      }

      if (laserRef.current?.points.length) {
        const age = Date.now() - laserRef.current.startedAt
        context.save()
        context.globalAlpha = Math.max(0, 1 - age / 1200)
        context.strokeStyle = '#D6533B'
        context.lineWidth = 3 / camera.zoom
        context.lineCap = 'round'
        context.lineJoin = 'round'
        context.beginPath()
        laserRef.current.points.forEach((point, index) => {
          if (index === 0) context.moveTo(point.x, point.y)
          else context.lineTo(point.x, point.y)
        })
        context.stroke()
        context.restore()
      }

      if (draftRef.current) {
        const draft = draftRef.current
        context.strokeStyle = '#D6533B'
        context.fillStyle = 'rgba(214,83,59,.08)'
        context.setLineDash([6, 4])
        context.lineWidth = 1.5
        if (activeTool === 'pencil') {
          drawFreehand(context, readFreehandPoints({
            id: 'draft',
            type: 'freehand',
            x: 0,
            y: 0,
            width: 0,
            height: 0,
            rotation: 0,
            fill: 'transparent',
            stroke: '#D6533B',
            strokeWidth: 1.5,
            points: draft.points,
            pointsFormat: 'xy-pressure-v1',
          }), 1.5, '#D6533B')
        } else if (activeTool === 'ellipse') {
          const cx = (draft.start.x + draft.current.x) / 2
          const cy = (draft.start.y + draft.current.y) / 2
          context.beginPath()
          context.ellipse(cx, cy, Math.abs(draft.current.x - draft.start.x) / 2, Math.abs(draft.current.y - draft.start.y) / 2, 0, 0, Math.PI * 2)
          context.fill()
          context.stroke()
        } else if (activeTool === 'line' || activeTool === 'arrow') {
          context.beginPath()
          context.moveTo(draft.start.x, draft.start.y)
          context.lineTo(draft.current.x, draft.current.y)
          context.stroke()
          if (activeTool === 'arrow') {
            const angle = Math.atan2(draft.current.y - draft.start.y, draft.current.x - draft.start.x)
            context.beginPath()
            context.moveTo(draft.current.x, draft.current.y)
            context.lineTo(draft.current.x - 12 * Math.cos(angle - Math.PI / 6), draft.current.y - 12 * Math.sin(angle - Math.PI / 6))
            context.moveTo(draft.current.x, draft.current.y)
            context.lineTo(draft.current.x - 12 * Math.cos(angle + Math.PI / 6), draft.current.y - 12 * Math.sin(angle + Math.PI / 6))
            context.stroke()
          }
        } else if (activeTool === 'diamond') {
          const cx = (draft.start.x + draft.current.x) / 2
          const cy = (draft.start.y + draft.current.y) / 2
          context.beginPath()
          context.moveTo(cx, draft.start.y)
          context.lineTo(draft.current.x, cy)
          context.lineTo(cx, draft.current.y)
          context.lineTo(draft.start.x, cy)
          context.closePath()
          context.fill()
          context.stroke()
        } else {
          const width = draft.current.x - draft.start.x
          const height = draft.current.y - draft.start.y
          context.fillRect(Math.min(draft.start.x, draft.current.x), Math.min(draft.start.y, draft.current.y), Math.abs(width), Math.abs(height))
          context.strokeRect(Math.min(draft.start.x, draft.current.x), Math.min(draft.start.y, draft.current.y), Math.abs(width), Math.abs(height))
        }
      }

      context.restore()
      frameRef.current = requestAnimationFrame(draw)
    }
    frameRef.current = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frameRef.current)
  }, [objects, selectedIds, activeTool])

  useEffect(() => () => {
    if (laserTimeoutRef.current !== null) window.clearTimeout(laserTimeoutRef.current)
  }, [])

  const pointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeTool === 'text' || activeTool === 'sticky') return
    event.currentTarget.setPointerCapture(event.pointerId)
    const world = worldPoint(event.clientX, event.clientY)
    pointerRef.current = world
    if (spaceRef.current || activeTool === 'hand') {
      dragRef.current = {
        startWorld: world,
        panStart: {
          x: event.clientX,
          y: event.clientY,
          camera: { ...cameraRef.current },
        },
      }
      return
    }
    if (activeTool === 'lasso') {
      dragRef.current = null
      lassoRef.current = [world]
      setSelectedIds([])
      return
    }
    if (activeTool === 'laser') {
      dragRef.current = null
      if (laserTimeoutRef.current !== null) window.clearTimeout(laserTimeoutRef.current)
      laserRef.current = { points: [world], startedAt: timestampNow() }
      return
    }
    if (activeTool === 'select') {
      if (selectedIds.length === 1) {
        const selected = objects.find((object) => object.id === selectedIds[0])
        if (selected && !selected.locked) {
          const handleSize = 12 / cameraRef.current.zoom
          const handle = getSelectionHandles(selected).find((item) =>
            Math.abs(world.x - item.x) <= handleSize &&
            Math.abs(world.y - item.y) <= handleSize,
          )
          if (handle) {
            dragRef.current = {
              startWorld: world,
              initialObjects: objects,
              startObject: selected,
              startObjects: [selected],
              resizeHandle: handle.name,
            }
            return
          }
        }
      }
      const hit = [...objects].reverse().find((object) => hitTestObject(object, world.x, world.y))
      if (hit) {
        const hitIds = expandSelectionWithGroups(objects, [hit.id])
        let nextIds: string[]
        if (event.shiftKey) {
          const hitIdSet = new Set(hitIds)
          nextIds = selectedIds.includes(hit.id)
            ? selectedIds.filter((id) => !hitIdSet.has(id))
            : Array.from(new Set([...selectedIds, ...hitIds]))
        } else if (selectedIds.includes(hit.id) && selectedIds.length > 1) {
          nextIds = selectedIds
        } else {
          nextIds = hitIds
        }
        setSelectedIds(nextIds)
        const nextSet = new Set(nextIds)
        const startObjects = objects.filter((object) => !object.locked && nextSet.has(object.id))
        if (startObjects.length > 0 && nextSet.has(hit.id)) {
          dragRef.current = { startWorld: world, initialObjects: objects, startObject: hit, startObjects }
        } else {
          dragRef.current = { startWorld: world }
        }
      } else {
        const groupBounds = getCombinedSelectionBounds(objects, selectedIds)
        const pad = 8 / cameraRef.current.zoom
        const insideGroupBounds =
          !event.shiftKey &&
          groupBounds !== null &&
          world.x >= groupBounds.x - pad &&
          world.x <= groupBounds.x + groupBounds.width + pad &&
          world.y >= groupBounds.y - pad &&
          world.y <= groupBounds.y + groupBounds.height + pad

        if (insideGroupBounds) {
          const selectedSet = new Set(selectedIds)
          const startObjects = objects.filter((object) => !object.locked && selectedSet.has(object.id))
          if (startObjects.length > 0) {
            dragRef.current = {
              startWorld: world,
              initialObjects: objects,
              startObject: startObjects[0],
              startObjects,
            }
            return
          }
        }

        if (!event.shiftKey) {
          setSelectedIds([])
        }
        marqueeRef.current = {
          start: world,
          current: world,
          baseIds: event.shiftKey ? selectedIds : [],
          shiftKey: event.shiftKey,
        }
        dragRef.current = { startWorld: world }
      }
      return
    }
    if (activeTool === 'eraser') {
      eraseGestureRef.current = {
        initialObjects: useCanvasStore.getState().objects,
        changed: false,
      }
      eraseAt(world.x, world.y)
      return
    }
    draftRef.current = { start: world, current: world, points: [world.x, world.y, event.pressure || 0.5] }
  }

  const placeTextEditor = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (activeTool !== 'text' && activeTool !== 'sticky') return
    const world = worldPoint(event.clientX, event.clientY)
    updateTextEditor({
      type: activeTool,
      x: world.x,
      y: world.y,
      width: activeTool === 'sticky' ? 180 : 220,
      height: activeTool === 'sticky' ? 140 : 72,
      screenX: world.x * cameraRef.current.zoom + cameraRef.current.x,
      screenY: world.y * cameraRef.current.zoom + cameraRef.current.y,
      zoom: cameraRef.current.zoom,
      value: '',
    })
  }

  const editTextObject = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const world = worldPoint(event.clientX, event.clientY)
    const object = [...objects].reverse().find((item) =>
      isTextEditableType(item.type) && hitTestObject(item, world.x, world.y),
    )
    if (!object) return
    openObjectTextEditor(object)
  }

  const pointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const world = worldPoint(event.clientX, event.clientY)
    const previousPointer = pointerRef.current
    pointerRef.current = world
    if (lassoRef.current && event.buttons === 1) {
      const points = lassoRef.current
      const previous = points[points.length - 1]
      if (Math.hypot(world.x - previous.x, world.y - previous.y) >= 2 / cameraRef.current.zoom) {
        points.push(world)
      }
      return
    }
    if (laserRef.current && event.buttons === 1) {
      laserRef.current.points.push(world)
      return
    }
    if (dragRef.current?.panStart) {
      const pan = dragRef.current.panStart
      cameraRef.current = {
        ...pan.camera,
        x: pan.camera.x + event.clientX - pan.x,
        y: pan.camera.y + event.clientY - pan.y,
      }
      return
    }
    if (marqueeRef.current && activeTool === 'select') {
      marqueeRef.current.current = world
      return
    }
    if (dragRef.current?.startObject && activeTool === 'select') {
      const drag = dragRef.current
      const dx = world.x - drag.startWorld.x
      const dy = world.y - drag.startWorld.y
      if (dx !== 0 || dy !== 0) drag.changed = true
      if (drag.resizeHandle && drag.startObject) {
        const original = drag.startObject
        const resized = resizeCanvasObject(original, drag.resizeHandle, drag.startWorld, world)
        setObjects(useCanvasStore.getState().objects.map((object) =>
          object.id === original.id ? resized : object,
        ))
      } else if (drag.startObjects) {
        setObjects(useCanvasStore.getState().objects.map((object) => {
          const original = drag.startObjects?.find((item) => item.id === object.id)
          return original ? { ...object, x: original.x + dx, y: original.y + dy } : object
        }))
      }
    }
    if (draftRef.current) {
      draftRef.current.current = world
      if (activeTool === 'pencil') draftRef.current.points.push(world.x, world.y, event.pressure || 0.5)
    }
    if (activeTool === 'eraser' && event.buttons === 1) eraseAt(world.x, world.y, previousPointer)
  }

  const eraseAt = (x: number, y: number, sweepStart?: { x: number; y: number }) => {
    const current = useCanvasStore.getState().objects
    const erased: CanvasObject[] = []
    let changed = false
    current.forEach((object) => {
      if (object.type === 'freehand') {
        const segments = splitFreehandBySweptCircle(
          object,
          sweepStart ?? { x, y },
          { x, y },
          10,
        )
        if (
          segments.length === 1 &&
          segments[0].length === (object.points ?? []).length &&
          segments[0].every((point, index) => point === object.points?.[index])
        ) {
          erased.push(object)
          return
        }
        changed = true
        segments.forEach((points) => {
          erased.push({
            ...object,
            id: crypto.randomUUID(),
            points,
          })
        })
        return
      }
      if (hitTestObject(object, x, y)) changed = true
      else erased.push(object)
    })
    if (changed) {
      if (eraseGestureRef.current) eraseGestureRef.current.changed = true
      setObjects(erased)
    }
  }

  const pointerUp = () => {
    if (lassoRef.current) {
      const polygon = lassoRef.current
      lassoRef.current = null
      if (polygon.length >= 3) {
        setSelectedIds(objects.filter((object) => {
          const bounds = getObjectBounds(object)
          return pointInPolygon(
            { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 },
            polygon,
          )
        }).map((object) => object.id))
      }
      return
    }
    if (laserRef.current) {
      laserTimeoutRef.current = window.setTimeout(() => {
        laserRef.current = null
        laserTimeoutRef.current = null
      }, 1200)
      return
    }
    if (marqueeRef.current && activeTool === 'select') {
      const marquee = marqueeRef.current
      marqueeRef.current = null
      dragRef.current = null
      const rect = {
        x: Math.min(marquee.start.x, marquee.current.x),
        y: Math.min(marquee.start.y, marquee.current.y),
        width: Math.abs(marquee.current.x - marquee.start.x),
        height: Math.abs(marquee.current.y - marquee.start.y),
      }
      const minDrag = 4 / cameraRef.current.zoom
      if (rect.width >= minDrag || rect.height >= minDrag) {
        const currentObjects = useCanvasStore.getState().objects
        const enclosedIds = currentObjects
          .filter((object) => !object.locked && rectIntersectsRect(getObjectBounds(object), rect))
          .map((object) => object.id)
        const expanded = expandSelectionWithGroups(currentObjects, enclosedIds)
        const nextIds = marquee.shiftKey
          ? Array.from(new Set([...marquee.baseIds, ...expanded]))
          : expanded
        setSelectedIds(nextIds)
      }
      return
    }
    if (dragRef.current?.startObject && dragRef.current.changed && activeTool === 'select') {
      commitObjects(useCanvasStore.getState().objects, dragRef.current.initialObjects)
    }
    if (dragRef.current?.panStart) {
      dragRef.current = null
      return
    }
    dragRef.current = null
    if (activeTool === 'eraser') {
      const gesture = eraseGestureRef.current
      if (gesture?.changed) {
        commitObjects(useCanvasStore.getState().objects, gesture.initialObjects)
      }
      eraseGestureRef.current = null
      return
    }
    const draft = draftRef.current
    if (!draft) return
    const dx = draft.current.x - draft.start.x
    const dy = draft.current.y - draft.start.y
    if (activeTool !== 'pencil' && Math.abs(dx) < 8 && Math.abs(dy) < 8) {
      draftRef.current = null
      return
    }
    let object: CanvasObject
    const id = crypto.randomUUID()
    if (activeTool === 'pencil') {
      object = { id, type: 'freehand', x: 0, y: 0, width: 1, height: 1, rotation: 0, fill: 'transparent', stroke: '#20211F', strokeWidth: 2.5, points: draft.points, pointsFormat: 'xy-pressure-v1' }
    } else if (activeTool === 'line' || activeTool === 'arrow') {
      object = { id, type: activeTool, x: draft.start.x, y: draft.start.y, width: dx, height: dy, rotation: 0, fill: 'transparent', stroke: '#20211F', strokeWidth: 2, points: [0, 0, dx, dy] }
    } else if (activeTool === 'ellipse') {
      object = { id, type: 'ellipse', x: Math.min(draft.start.x, draft.current.x), y: Math.min(draft.start.y, draft.current.y), width: Math.abs(dx), height: Math.abs(dy), rotation: 0, fill: '#FFFFFF', stroke: '#20211F', strokeWidth: 2 }
    } else if (activeTool === 'diamond') {
      object = { id, type: 'diamond', x: Math.min(draft.start.x, draft.current.x), y: Math.min(draft.start.y, draft.current.y), width: Math.abs(dx), height: Math.abs(dy), rotation: 0, fill: '#FAF9F5', stroke: '#20211F', strokeWidth: 2 }
    } else if (activeTool === 'frame') {
      object = { id, type: 'frame', x: Math.min(draft.start.x, draft.current.x), y: Math.min(draft.start.y, draft.current.y), width: Math.abs(dx), height: Math.abs(dy), rotation: 0, fill: 'transparent', stroke: '#84927B', strokeWidth: 1 }
    } else {
      object = { id, type: 'rectangle', x: Math.min(draft.start.x, draft.current.x), y: Math.min(draft.start.y, draft.current.y), width: Math.abs(dx), height: Math.abs(dy), rotation: 0, fill: '#FFFFFF', stroke: '#20211F', strokeWidth: 2 }
    }
    commitObjects([...objects, object])
    setSelectedIds([id])
    setActiveTool('select')
    draftRef.current = null
  }

  const pointerCancel = () => {
    if (eraseGestureRef.current?.changed) {
      setObjects(eraseGestureRef.current.initialObjects)
    }
    if (dragRef.current?.changed && dragRef.current.initialObjects) {
      setObjects(dragRef.current.initialObjects)
    }
    eraseGestureRef.current = null
    lassoRef.current = null
    marqueeRef.current = null
    laserRef.current = null
    if (laserTimeoutRef.current !== null) {
      window.clearTimeout(laserTimeoutRef.current)
      laserTimeoutRef.current = null
    }
    dragRef.current = null
    draftRef.current = null
  }

  const wheel = (event: React.WheelEvent<HTMLCanvasElement>) => {
    event.preventDefault()
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!rect) return
    const screenX = event.clientX - rect.left
    const screenY = event.clientY - rect.top
    const camera = cameraRef.current
    const factor = event.deltaY > 0 ? 0.92 : 1.08
    const zoom = Math.max(0.2, Math.min(3, camera.zoom * factor))
    const worldX = (screenX - camera.x) / camera.zoom
    const worldY = (screenY - camera.y) / camera.zoom
    cameraRef.current = {
      zoom,
      x: screenX - worldX * zoom,
      y: screenY - worldY * zoom,
    }
    setZoom(zoom)
  }

  const isShapeEditor = Boolean(
    textEditor && (
      textEditor.type === 'rectangle' ||
      textEditor.type === 'diamond' ||
      textEditor.type === 'ellipse' ||
      textEditor.type === 'frame'
    ),
  )

  return (
    <div className={`canvas-stage${canvasGrid ? '' : ' is-grid-hidden'}`} ref={containerRef}>
      <canvas
        ref={canvasRef}
        onPointerDown={pointerDown}
        onPointerMove={pointerMove}
        onPointerUp={pointerUp}
        onPointerCancel={pointerCancel}
        onClick={placeTextEditor}
        onDoubleClick={editTextObject}
        onWheel={wheel}
      />
      {textEditor && (
        <textarea
          ref={textInputRef}
          className={`canvas-text-editor${textEditor.type === 'sticky' ? ' is-sticky' : ''}${isShapeEditor ? ' is-shape' : ''}`}
          aria-label={
            textEditor.type === 'sticky'
              ? 'Sticky note text'
              : isShapeEditor
                ? 'Shape text'
                : 'Canvas text'
          }
          placeholder={textEditor.type === 'text' ? 'Type something' : undefined}
          spellCheck={false}
          value={textEditor.value}
          style={{
            left: textEditor.screenX,
            top: textEditor.screenY,
            width: Math.max(textEditor.width, 120) * textEditor.zoom,
            height: Math.max(textEditor.height, 48) * textEditor.zoom,
            fontSize: (textEditor.fontSize ?? (textEditor.type === 'sticky' ? 16 : 14)) * textEditor.zoom,
            ...(textEditor.type === 'sticky' && textEditor.fill && textEditor.fill !== 'transparent'
              ? { backgroundColor: textEditor.fill }
              : {}),
            ...(textEditor.textColor ? { color: textEditor.textColor } : {}),
            ...(textEditor.textAlign ? { textAlign: textEditor.textAlign } : {}),
            ...(textEditor.fontWeight ? { fontWeight: textEditor.fontWeight } : {}),
            ...(textEditor.fontStyle ? { fontStyle: textEditor.fontStyle } : {}),
          }}
          onChange={(event) => {
            const current = textEditorRef.current
            if (current) updateTextEditor({ ...current, value: event.target.value })
          }}
          onKeyDown={(event) => {
            event.stopPropagation()
            if (event.key === 'Escape') {
              event.preventDefault()
              finishTextEditor(false)
            } else if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              finishTextEditor(true)
            }
          }}
          onBlur={() => finishTextEditor(true)}
        />
      )}
    </div>
  )
}
