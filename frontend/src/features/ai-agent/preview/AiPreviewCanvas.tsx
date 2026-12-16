import type { CanvasObject } from '../../../types/canvas'

interface AiPreviewCanvasProps {
  objects: CanvasObject[]
  highlightedIds: string[]
}

function getBounds(objects: CanvasObject[]) {
  if (!objects.length) {
    return { minX: 0, minY: 0, width: 420, height: 220 }
  }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const obj of objects) {
    if (obj.type === 'line' || obj.type === 'arrow') {
      const pts = obj.points ?? [0, 0, obj.width, obj.height]
      const x1 = obj.x + pts[0]
      const y1 = obj.y + pts[1]
      const x2 = obj.x + pts[2]
      const y2 = obj.y + pts[3]
      minX = Math.min(minX, x1, x2)
      minY = Math.min(minY, y1, y2)
      maxX = Math.max(maxX, x1, x2)
      maxY = Math.max(maxY, y1, y2)
    } else {
      minX = Math.min(minX, obj.x)
      minY = Math.min(minY, obj.y)
      maxX = Math.max(maxX, obj.x + Math.max(20, Math.abs(obj.width)))
      maxY = Math.max(maxY, obj.y + Math.max(20, Math.abs(obj.height)))
    }
  }

  const pad = 28
  return {
    minX: minX - pad,
    minY: minY - pad,
    width: Math.max(240, maxX - minX + pad * 2),
    height: Math.max(150, maxY - minY + pad * 2),
  }
}

export function AiPreviewCanvas({ objects, highlightedIds }: AiPreviewCanvasProps) {
  const highlightedSet = new Set(highlightedIds)
  const previewTargets = objects.filter((obj) => highlightedSet.has(obj.id))
  const renderList = previewTargets.length > 0 ? objects : objects
  const bounds = getBounds(previewTargets.length > 0 ? previewTargets : objects)

  return (
    <div className="ai-preview-stage" aria-label="Generated diagram preview">
      <svg
        viewBox={`${bounds.minX} ${bounds.minY} ${bounds.width} ${bounds.height}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`Diagram preview with ${renderList.length} canvas objects`}
      >
        <defs>
          <marker
            id="ai-preview-arrowhead"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M 1 1.5 L 8.5 5 L 1 8.5" fill="none" stroke="#222522" strokeWidth="1.8" strokeLinecap="round" />
          </marker>
        </defs>

        {renderList.map((obj) => {
          const isHighlighted = highlightedSet.has(obj.id)
          if (obj.type === 'line' || obj.type === 'arrow') {
            const pts = obj.points ?? [0, 0, obj.width, obj.height]
            return (
              <line
                key={obj.id}
                x1={obj.x + pts[0]}
                y1={obj.y + pts[1]}
                x2={obj.x + pts[2]}
                y2={obj.y + pts[3]}
                stroke={obj.stroke || '#222522'}
                strokeWidth={Math.max(1.5, obj.strokeWidth)}
                markerEnd={obj.type === 'arrow' ? 'url(#ai-preview-arrowhead)' : undefined}
              />
            )
          }

          if (obj.type === 'ellipse') {
            return (
              <g key={obj.id}>
                <ellipse
                  cx={obj.x + obj.width / 2}
                  cy={obj.y + obj.height / 2}
                  rx={Math.max(8, obj.width / 2)}
                  ry={Math.max(8, obj.height / 2)}
                  fill={obj.fill || '#FAF9F5'}
                  stroke={isHighlighted ? '#4D6B22' : obj.stroke || '#222522'}
                  strokeWidth={obj.strokeWidth || 2}
                />
                {obj.text && (
                  <text
                    x={obj.x + obj.width / 2}
                    y={obj.y + obj.height / 2}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize="12"
                    fill="#20211F"
                  >
                    {obj.text.slice(0, 42)}
                  </text>
                )}
              </g>
            )
          }

          if (obj.type === 'diamond') {
            const cx = obj.x + obj.width / 2
            const cy = obj.y + obj.height / 2
            const pts = `${cx},${obj.y} ${obj.x + obj.width},${cy} ${cx},${obj.y + obj.height} ${obj.x},${cy}`
            return (
              <g key={obj.id}>
                <polygon
                  points={pts}
                  fill={obj.fill || '#FAF9F5'}
                  stroke={isHighlighted ? '#4D6B22' : obj.stroke || '#222522'}
                  strokeWidth={obj.strokeWidth || 2}
                />
                {obj.text && (
                  <text
                    x={cx}
                    y={cy}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize="12"
                    fill="#20211F"
                  >
                    {obj.text.slice(0, 36)}
                  </text>
                )}
              </g>
            )
          }

          const fill =
            obj.type === 'sticky'
              ? (obj.fill && obj.fill !== 'transparent' ? obj.fill : '#E9C86A')
              : obj.type === 'frame' || obj.type === 'text'
                ? 'transparent'
                : obj.fill || '#FAF9F5'
          const stroke =
            obj.type === 'text'
              ? 'transparent'
              : obj.type === 'sticky'
                ? (isHighlighted ? '#4D6B22' : fill)
                : isHighlighted && obj.type !== 'frame'
                  ? '#4D6B22'
                  : obj.stroke || '#222522'
          const textLines = obj.text ? obj.text.split('\n').slice(0, 4) : []
          const previewFontSize = obj.fontSize
            ? Math.max(9, Math.min(20, Math.round(obj.fontSize * 0.75)))
            : obj.type === 'sticky'
              ? 12
              : 12
          const textColor = obj.textColor || '#20211F'
          const textAlign =
            obj.textAlign ?? (obj.type === 'frame' || obj.type === 'sticky' || obj.type === 'text' ? 'left' : 'center')
          const textAnchor =
            textAlign === 'center' ? 'middle' : textAlign === 'right' ? 'end' : 'start'
          const leftOrigin = obj.type === 'frame' || obj.type === 'sticky' || obj.type === 'text'

          return (
            <g key={obj.id}>
              <rect
                x={obj.x}
                y={obj.y}
                width={Math.max(12, obj.width)}
                height={Math.max(12, obj.height)}
                rx={obj.type === 'sticky' ? 2 : 1}
                fill={fill}
                stroke={stroke}
                strokeWidth={obj.type === 'text' ? 0 : obj.strokeWidth || 2}
                strokeDasharray={obj.type === 'frame' ? '7 4' : undefined}
              />
              {textLines.length > 0 && (
                leftOrigin ? (
                  <text
                    x={
                      textAlign === 'center'
                        ? obj.x + obj.width / 2
                        : textAlign === 'right'
                          ? obj.x + Math.max(12, obj.width - 10)
                          : obj.x + 10
                    }
                    y={obj.y + 18}
                    textAnchor={textAnchor}
                    fontSize={previewFontSize}
                    fontWeight={obj.fontWeight ?? (obj.type === 'frame' ? '600' : '500')}
                    fontStyle={obj.fontStyle ?? 'normal'}
                    fill={textColor}
                  >
                    {textLines.map((line, lineIdx) => (
                      <tspan
                        key={lineIdx}
                        x={
                          textAlign === 'center'
                            ? obj.x + obj.width / 2
                            : textAlign === 'right'
                              ? obj.x + Math.max(12, obj.width - 10)
                              : obj.x + 10
                        }
                        dy={lineIdx === 0 ? 0 : 14}
                      >
                        {line.slice(0, 42)}
                      </tspan>
                    ))}
                  </text>
                ) : (
                  <text
                    x={
                      textAlign === 'left'
                        ? obj.x + 10
                        : textAlign === 'right'
                          ? obj.x + obj.width - 10
                          : obj.x + obj.width / 2
                    }
                    y={obj.y + obj.height / 2}
                    textAnchor={textAnchor}
                    dominantBaseline="central"
                    fontSize={previewFontSize}
                    fontWeight={obj.fontWeight ?? '500'}
                    fontStyle={obj.fontStyle ?? 'normal'}
                    fill={textColor}
                  >
                    {obj.text?.slice(0, 48)}
                  </text>
                )
              )}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
