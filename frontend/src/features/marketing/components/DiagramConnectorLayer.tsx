import { useEffect, useId, useState, type CSSProperties, type RefObject } from 'react'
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
  replayKey?: number | string
  reducedMotion?: boolean
}

export function DiagramConnectorLayer({
  containerRef,
  edges,
  className = 'diagram-connector-svg',
  activeIndex,
  replayKey = 0,
  reducedMotion = false,
}: DiagramConnectorLayerProps) {
  const markerId = useId().replace(/:/g, '')
  const activeMarkerId = `${markerId}-active`
  const [measurement, setMeasurement] = useState<{
    width: number
    height: number
    lines: MeasuredEdge[]
  }>({ width: 0, height: 0, lines: [] })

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

      setMeasurement({
        width: containerRect.width,
        height: containerRect.height,
        lines,
      })
    }

    const scheduleMeasure = () => {
      window.cancelAnimationFrame(frameId)
      frameId = window.requestAnimationFrame(measure)
    }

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
      window.cancelAnimationFrame(frameId)
      observer?.disconnect()
      window.removeEventListener('resize', scheduleMeasure)
    }
  }, [containerRef, edges, replayKey])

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
      </defs>
      {measurement.lines.map((line, index) => {
        const isActive = activeIndex === index
        const shouldAnimate = Boolean(line.animated && !reducedMotion)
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
            x1={line.x1}
            y1={line.y1}
            x2={line.x2}
            y2={line.y2}
            stroke={isActive ? '#D6533B' : '#222522'}
            strokeWidth={isActive ? 2.1 : 1.6}
            strokeLinecap="round"
            strokeDasharray={shouldAnimate ? line.length : undefined}
            markerEnd={`url(#${isActive ? activeMarkerId : markerId})`}
            className={shouldAnimate ? 'diagram-edge-animated' : undefined}
            style={edgeStyle}
          />
        )
      })}
    </svg>
  )
}

