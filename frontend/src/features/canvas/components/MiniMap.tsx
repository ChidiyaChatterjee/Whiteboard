import { useMemo } from 'react'
import type { CanvasObject } from '../../../types/canvas'
import { getObjectBounds } from '../geometry/objectGeometry'
import { readFreehandPoints } from '../geometry/freehand'

export function MiniMap({ objects }: { objects: CanvasObject[] }) {
  const bounds = useMemo(() => {
    if (!objects.length) return { minX: 0, minY: 0, width: 1, height: 1 }
    const objectBounds = objects.map(getObjectBounds)
    const minX = Math.min(...objectBounds.map((item) => item.x))
    const minY = Math.min(...objectBounds.map((item) => item.y))
    const maxX = Math.max(...objectBounds.map((item) => item.x + item.width))
    const maxY = Math.max(...objectBounds.map((item) => item.y + item.height))
    return {
      minX,
      minY,
      width: Math.max(1, maxX - minX),
      height: Math.max(1, maxY - minY),
    }
  }, [objects])

  return (
    <div className="minimap" aria-label="Canvas minimap">
      <svg viewBox={`${bounds.minX - 40} ${bounds.minY - 40} ${bounds.width + 80} ${bounds.height + 80}`}>
        {objects.map((object) => {
          const transform = `translate(${object.x} ${object.y}) rotate(${object.rotation})`
          if (object.type === 'freehand') {
            const points = readFreehandPoints(object)
              .map((point) => `${point.x},${point.y}`)
              .join(' ')
            return <polyline key={object.id} transform={transform} points={points} fill="none" />
          }
          if (object.type === 'line' || object.type === 'arrow') {
            const points = object.points ?? [0, 0, object.width, object.height]
            return (
              <line
                key={object.id}
                transform={transform}
                x1={points[0]}
                y1={points[1]}
                x2={points[2]}
                y2={points[3]}
              />
            )
          }
          return (
            <rect
              key={object.id}
              transform={transform}
              width={object.width}
              height={object.height}
            />
          )
        })}
      </svg>
    </div>
  )
}
