import { AuthApiError } from '../../services/authService'
import type { BoardDocument } from '../../types/canvas'

const BOARD_API_TIMEOUT_MS = 12000

function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL
  if (typeof configured === 'string' && configured.trim()) {
    return configured.trim().replace(/\/+$/, '')
  }
  return ''
}

function extractBoardError(payload: unknown, fallback: string): { message: string; code?: string } {
  if (!payload || typeof payload !== 'object') {
    return { message: fallback }
  }
  const detail = (payload as { detail?: unknown }).detail
  if (typeof detail === 'string' && detail.trim()) {
    return { message: detail }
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

async function boardFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${getApiBaseUrl()}${path}`
  const controller = new AbortController()
  const timeoutId = window.setTimeout(() => controller.abort(), BOARD_API_TIMEOUT_MS)
  let response: Response

  try {
    response = await fetch(url, {
      credentials: 'include',
      signal: controller.signal,
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new AuthApiError('Board sync timed out.', 0, 'TIMEOUT')
    }
    throw new AuthApiError('Board server is unavailable.', 0, 'NETWORK_ERROR')
  } finally {
    window.clearTimeout(timeoutId)
  }

  if (response.status === 204) {
    return undefined as T
  }

  const parsed: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const { message, code } = extractBoardError(parsed, `Board request failed (${response.status}).`)
    throw new AuthApiError(message, response.status, code)
  }
  return parsed as T
}

export async function fetchAccountBoards(): Promise<BoardDocument[]> {
  const result = await boardFetch<{ boards: BoardDocument[] }>('/api/boards', { method: 'GET' })
  return result.boards.map((board) => ({ ...board, scope: 'account' as const }))
}

export async function upsertAccountBoard(board: BoardDocument): Promise<BoardDocument> {
  const result = await boardFetch<{ board: BoardDocument }>('/api/boards', {
    method: 'POST',
    body: JSON.stringify({
      id: board.id,
      title: board.title,
      objects: board.objects,
      seed_key: board.seedKey ?? null,
      created_at: board.createdAt,
      updated_at: board.updatedAt,
    }),
  })
  return { ...result.board, scope: 'account' as const }
}

export async function deleteAccountBoard(boardId: string): Promise<void> {
  await boardFetch<void>(`/api/boards/${encodeURIComponent(boardId)}`, {
    method: 'DELETE',
  })
}
