import { memo, useEffect, useId, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { computeEdgeSegment, type DiagramEdge } from './diagramGeometry'

interface MeasuredEdge {
  id: string
  from: string
  to: string
  x1: number
  y1: number
  x2: number
  y2: number
  length: number
  animated?: boolean
  delayMs?: number
}

interface DiagramConnectorLayerProps {
  containerRef: RefObject<HTMLElement | null>
  edges: readonly DiagramEdge[]
  className?: string
  activeIndex?: number
  activeNodeId?: string | null
  replayKey?: number | string
  layoutVersion?: number
  reducedMotion?: boolean
}

export const DiagramConnectorLayer = memo(function DiagramConnectorLayer({
  containerRef,
  edges,
  className = 'diagram-connector-svg',
  activeIndex,
  activeNodeId = null,
  replayKey = 0,
  layoutVersion = 0,
  reducedMotion = false,
}: DiagramConnectorLayerProps) {
  const markerId = useId().replace(/:/g, '')
  const activeMarkerId = `${markerId}-active`
  const limeMarkerId = `${markerId}-lime`
  const [measurement, setMeasurement] = useState<{
    width: number
    height: number
    lines: MeasuredEdge[]
  }>({ width: 0, height: 0, lines: [] })

  const scheduleMeasureRef = useRef<() => void>(() => {})

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let frameId = 0
    const measure = () => {
      const containerRect = container.getBoundingClientRect()
      if (containerRect.width === 0 || containerRect.height === 0) return

      const nodeMap = new Map<string, DOMRect>()
      const nodes = container.querySelectorAll<HTMLElement>('[data-node-id]')
      nodes.forEach((node) => {
        const nodeId = node.dataset.nodeId
        if (nodeId) nodeMap.set(nodeId, node.getBoundingClientRect())
      })

      const lines: MeasuredEdge[] = []
      for (const edge of edges) {
        const fromRect = nodeMap.get(edge.from)
        const toRect = nodeMap.get(edge.to)
        if (!fromRect || !toRect) continue
        const segment = computeEdgeSegment(fromRect, toRect, {
          left: containerRect.left,
          top: containerRect.top,
        })
        if (!segment) continue
        lines.push({
          id: edge.id,
          from: edge.from,
          to: edge.to,
          ...segment,
          length: Math.max(1, Math.ceil(Math.hypot(segment.x2 - segment.x1, segment.y2 - segment.y1))),
          animated: edge.animated,
          delayMs: edge.delayMs,
        })
      }

      setMeasurement((prev) => {
        if (
          prev.width === containerRect.width &&
          prev.height === containerRect.height &&
          prev.lines.length === lines.length &&
          prev.lines.every((item, idx) => {
            const nextItem = lines[idx]
            return (
              item.id === nextItem.id &&
              item.x1 === nextItem.x1 &&
              item.y1 === nextItem.y1 &&
              item.x2 === nextItem.x2 &&
              item.y2 === nextItem.y2
            )
          })
        ) {
          return prev
        }
        return {
          width: containerRect.width,
          height: containerRect.height,
          lines,
        }
      })
    }

    const scheduleMeasure = () => {
      window.cancelAnimationFrame(frameId)
      frameId = window.requestAnimationFrame(measure)
    }
    scheduleMeasureRef.current = scheduleMeasure

    scheduleMeasure()

    let observer: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(scheduleMeasure)
      observer.observe(container)
      container.querySelectorAll<HTMLElement>('[data-node-id]').forEach((node) => {
        observer?.observe(node)
      })
    }

    window.addEventListener('resize', scheduleMeasure)
    document.fonts?.ready?.then(scheduleMeasure).catch(() => {})

    return () => {
      scheduleMeasureRef.current = () => {}
      window.cancelAnimationFrame(frameId)
      observer?.disconnect()
      window.removeEventListener('resize', scheduleMeasure)
    }
  }, [containerRef, edges])

  useEffect(() => {
    scheduleMeasureRef.current()
  }, [replayKey, layoutVersion])

  return (
    <svg
      className={className}
      viewBox={measurement.width > 0 ? `0 0 ${measurement.width} ${measurement.height}` : '0 0 100 100'}
      aria-hidden="true"
    >
      <defs>
        <marker
          id={markerId}
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path
            d="M 1.5 1.5 L 9 5 L 1.5 8.5"
            fill="none"
            stroke="#222522"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </marker>
        <marker
          id={activeMarkerId}
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path
            d="M 1.5 1.5 L 9 5 L 1.5 8.5"
            fill="none"
            stroke="#D6533B"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </marker>
        <marker
          id={limeMarkerId}
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path
            d="M 1.5 1.5 L 9 5 L 1.5 8.5"
            fill="none"
            stroke="#3C6B14"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </marker>
      </defs>
      {measurement.lines.map((line, index) => {
        const isNodeHighlighted = Boolean(
          activeNodeId && (line.from === activeNodeId || line.to === activeNodeId),
        )
        const isActive = activeIndex === index
        const shouldAnimate = Boolean(line.animated && !reducedMotion)
        const strokeColor = isActive ? '#D6533B' : isNodeHighlighted ? '#3C6B14' : '#222522'
        const markerUrl = isActive
          ? `url(#${activeMarkerId})`
          : isNodeHighlighted
            ? `url(#${limeMarkerId})`
            : `url(#${markerId})`
        const edgeStyle = shouldAnimate
          ? ({
            '--edge-length': `${line.length}`,
            animationDelay: line.delayMs ? `${line.delayMs}ms` : undefined,
          } as CSSProperties)
          : undefined
        return (
          <line
            key={`${line.id}-${replayKey}`}
            data-edge-from={line.from}
            data-edge-to={line.to}
            data-highlighted={isNodeHighlighted ? 'true' : undefined}
            x1={line.x1}
            y1={line.y1}
            x2={line.x2}
            y2={line.y2}
            stroke={strokeColor}
            strokeWidth={isActive || isNodeHighlighted ? 2.2 : 1.6}
            strokeLinecap="round"
            strokeDasharray={shouldAnimate ? line.length : undefined}
            markerEnd={markerUrl}
            className={shouldAnimate ? 'diagram-edge-animated' : undefined}
            style={edgeStyle}
          />
        )
      })}
    </svg>
  )
})

