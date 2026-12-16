export type CanvasTool =
  | 'select'
  | 'hand'
  | 'rectangle'
  | 'ellipse'
  | 'diamond'
  | 'line'
  | 'arrow'
  | 'text'
  | 'sticky'
  | 'pencil'
  | 'eraser'
  | 'lasso'
  | 'laser'
  | 'frame'
  | 'image'

export type CanvasObjectType =
  | 'rectangle'
  | 'ellipse'
  | 'diamond'
  | 'line'
  | 'arrow'
  | 'text'
  | 'sticky'
  | 'freehand'
  | 'frame'
  | 'image'

export type FreehandPointFormat = 'xy-v1' | 'xy-pressure-v1'

export interface CanvasObject {
  id: string
  type: CanvasObjectType
  x: number
  y: number
  width: number
  height: number
  rotation: number
  fill: string
  stroke: string
  strokeWidth: number
  text?: string
  points?: number[]
  pointsFormat?: FreehandPointFormat
  locked?: boolean
  groupId?: string
  opacity?: number
  textColor?: string
  fontSize?: number
  textAlign?: 'left' | 'center' | 'right'
  fontWeight?: 'normal' | 'bold'
  fontStyle?: 'normal' | 'italic'
  sourceId?: string
  targetId?: string
  label?: string
  imageUrl?: string
  pressure?: number
}

export type BoardScope = 'guest' | 'account'

export interface BoardDocument {
  id: string
  title: string
  objects: CanvasObject[]
  updatedAt: string
  createdAt: string
  seedKey?: string
  scope?: BoardScope
  ownerId?: string
}
