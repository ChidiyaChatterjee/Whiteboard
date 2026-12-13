export interface DiagramEdge {
  id: string
  from: string
  to: string
  animated?: boolean
  delayMs?: number
}

function getEdgeIntersection(
  centerX: number,
  centerY: number,
  halfW: number,
  halfH: number,
  dx: number,
  dy: number,
) {
  const tx = dx !== 0 ? halfW / Math.abs(dx) : Infinity
  const ty = dy !== 0 ? halfH / Math.abs(dy) : Infinity
  const t = Math.min(tx, ty)
  return {
    x: centerX + dx * t,
    y: centerY + dy * t,
  }
}

export function computeEdgeSegment(
  fromRect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  toRect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  containerOffset: { left: number; top: number },
) {
  const ax = fromRect.left - containerOffset.left + fromRect.width / 2
  const ay = fromRect.top - containerOffset.top + fromRect.height / 2
  const bx = toRect.left - containerOffset.left + toRect.width / 2
  const by = toRect.top - containerOffset.top + toRect.height / 2
  const dx = bx - ax
  const dy = by - ay
  const distance = Math.hypot(dx, dy)
  if (distance < 1) return null

  const start = getEdgeIntersection(ax, ay, fromRect.width / 2, fromRect.height / 2, dx, dy)
  const end = getEdgeIntersection(bx, by, toRect.width / 2, toRect.height / 2, -dx, -dy)

  // Pull the arrowhead tip 0.5px back from the target border so it kisses the stroke cleanly.
  const ux = dx / distance
  const uy = dy / distance
  return {
    x1: start.x,
    y1: start.y,
    x2: end.x - ux * 0.5,
    y2: end.y - uy * 0.5,
  }
}
