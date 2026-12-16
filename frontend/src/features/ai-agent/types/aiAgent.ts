export type AIMode = 'generate' | 'modify' | 'explain'

export type DiagramTypeHint = 'auto' | 'flowchart' | 'mindmap' | 'architecture' | 'wireframe' | 'sticky_board'

export type DiagramKind =
  | 'flowchart'
  | 'mindmap'
  | 'architecture'
  | 'wireframe'
  | 'sticky_board'
  | 'custom'
  | 'explanation'

export type AllowedAIObjectType =
  | 'rectangle'
  | 'ellipse'
  | 'diamond'
  | 'line'
  | 'arrow'
  | 'text'
  | 'sticky'
  | 'frame'

export interface AICreateProperties {
  x: number
  y: number
  width: number
  height: number
  rotation: number
  fill: string
  stroke: string
  strokeWidth: number
  text?: string
  label?: string
  opacity?: number
  groupId?: string
  textColor?: string
  fontSize?: number
  textAlign?: 'left' | 'center' | 'right'
  fontWeight?: 'normal' | 'bold'
  fontStyle?: 'normal' | 'italic'
  points?: [number, number, number, number]
}

export interface AIUpdateProperties {
  x?: number
  y?: number
  width?: number
  height?: number
  rotation?: number
  fill?: string
  stroke?: string
  strokeWidth?: number
  text?: string
  label?: string
  opacity?: number
  groupId?: string | null
  textColor?: string
  fontSize?: number
  textAlign?: 'left' | 'center' | 'right'
  fontWeight?: 'normal' | 'bold'
  fontStyle?: 'normal' | 'italic'
}

export interface AILayoutProperties {
  arrangement:
    | 'row'
    | 'column'
    | 'grid'
    | 'radial'
    | 'align_left'
    | 'align_center'
    | 'align_right'
    | 'align_top'
    | 'align_middle'
    | 'align_bottom'
    | 'distribute_horizontal'
    | 'distribute_vertical'
  object_ids: string[]
  positions: Record<string, { x: number; y: number }>
}

export type ValidatedAIOperation =
  | {
      kind: 'create'
      object_id: string
      object_type: AllowedAIObjectType
      properties: AICreateProperties
    }
  | {
      kind: 'update'
      object_id: string
      object_type?: AllowedAIObjectType | null
      properties: AIUpdateProperties
    }
  | {
      kind: 'delete'
      object_id: string
      object_type?: AllowedAIObjectType | null
      properties?: Record<string, never>
    }
  | {
      kind: 'layout'
      object_id?: string | null
      object_type?: AllowedAIObjectType | null
      properties: AILayoutProperties
    }

export interface AIResponsePayload {
  explanation: string
  diagram_kind: DiagramKind
  operations: ValidatedAIOperation[]
  preview_required: true
}

export interface AIConversationTurn {
  id: string
  role: 'user' | 'assistant'
  text: string
  mode: AIMode
  diagramKind?: DiagramKind
  summary?: string
  status?: 'pending' | 'applied' | 'rejected' | 'info'
  createdIds?: string[]
}
