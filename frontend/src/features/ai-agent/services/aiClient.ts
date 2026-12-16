import type { CanvasObject } from '../../../types/canvas'
import { aiResponseSchema } from '../schemas/aiResponseSchema'
import type { AIMode, AIResponsePayload, DiagramTypeHint } from '../types/aiAgent'

export class AiClientError extends Error {
  status: number
  code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'AiClientError'
    this.status = status
    this.code = code
  }
}

function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL
  if (typeof configured === 'string' && configured.trim()) {
    return configured.trim().replace(/\/+$/, '')
  }
  return ''
}

function extractErrorDetail(payload: unknown, fallback: string): { message: string; code?: string } {
  if (!payload || typeof payload !== 'object') {
    return { message: fallback }
  }
  const detail = (payload as { detail?: unknown }).detail
  if (typeof detail === 'string' && detail.trim()) {
    return { message: detail }
  }
  if (Array.isArray(detail) && detail.length > 0) {
    const first = detail[0] as { msg?: unknown }
    if (typeof first?.msg === 'string') {
      return { message: first.msg }
    }
  }
  if (detail && typeof detail === 'object') {
    const obj = detail as { message?: unknown; code?: unknown }
    return {
      message: typeof obj.message === 'string' && obj.message.trim() ? obj.message : fallback,
      code: typeof obj.code === 'string' ? obj.code : undefined,
    }
  }
  return { message: fallback }
}

export interface RequestAiDiagramParams {
  prompt: string
  mode: AIMode
  diagramType: DiagramTypeHint
  selectedIds: string[]
  objects: CanvasObject[]
  signal?: AbortSignal
}

export async function requestAiDiagram({
  prompt,
  mode,
  diagramType,
  selectedIds,
  objects,
  signal,
}: RequestAiDiagramParams): Promise<AIResponsePayload> {
  const safeObjects = objects.slice(0, 80).map((obj) => ({
    id: obj.id,
    type: obj.type,
    x: Number.isFinite(obj.x) ? obj.x : 0,
    y: Number.isFinite(obj.y) ? obj.y : 0,
    width: Number.isFinite(obj.width) ? obj.width : 0,
    height: Number.isFinite(obj.height) ? obj.height : 0,
    ...(obj.text ? { text: obj.text.slice(0, 500) } : {}),
    locked: Boolean(obj.locked),
    ...(obj.fill ? { fill: obj.fill } : {}),
    ...(obj.stroke ? { stroke: obj.stroke } : {}),
    ...(obj.groupId ? { groupId: obj.groupId } : {}),
    ...(obj.textColor ? { textColor: obj.textColor } : {}),
    ...(obj.fontSize !== undefined ? { fontSize: obj.fontSize } : {}),
    ...(obj.textAlign ? { textAlign: obj.textAlign } : {}),
    ...(obj.fontWeight ? { fontWeight: obj.fontWeight } : {}),
    ...(obj.fontStyle ? { fontStyle: obj.fontStyle } : {}),
  }))

  let response: Response
  try {
    response = await fetch(`${getApiBaseUrl()}/api/ai/generate`, {
      method: 'POST',
      credentials: 'include',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        mode,
        diagram_type: diagramType,
        selected_object_ids: selectedIds.slice(0, 200),
        canvas_context: {
          object_count: objects.length,
          viewport_center: { x: 540, y: 340 },
          objects: safeObjects,
        },
      }),
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new AiClientError('Generation cancelled.', 0, 'CANCELLED')
    }
    throw new AiClientError(
      'Unable to reach the AI backend server. Ensure FastAPI is running.',
      0,
      'NETWORK_ERROR',
    )
  }

  const parsedBody: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const fallback =
      response.status >= 502 && response.status <= 504 && parsedBody === null
        ? `AI backend unavailable (HTTP ${response.status}).`
        : `AI generation failed (${response.status}).`
    const { message, code } = extractErrorDetail(parsedBody, fallback)
    throw new AiClientError(message, response.status, code)
  }

  const validated = aiResponseSchema.safeParse(parsedBody)
  if (!validated.success) {
    throw new AiClientError(
      'The AI response failed schema validation and was not applied.',
      502,
      'INVALID_CLIENT_SCHEMA',
    )
  }

  return validated.data
}
