export interface AuthUser {
  id: string
  email: string
  created_at: string
  email_verified?: boolean
}

export type WorkspaceScope =
  | { mode: 'guest' }
  | { mode: 'account'; userId: string }

let activeWorkspaceScope: WorkspaceScope = { mode: 'guest' }
const scopeListeners = new Set<() => void>()

function notifyScopeListeners() {
  for (const listener of scopeListeners) {
    listener()
  }
}

export function getWorkspaceScope(): WorkspaceScope {
  return activeWorkspaceScope
}

export function setWorkspaceScope(nextScope: WorkspaceScope): void {
  const unchanged =
    activeWorkspaceScope.mode === nextScope.mode &&
    (activeWorkspaceScope.mode === 'guest' ||
      (nextScope.mode === 'account' && activeWorkspaceScope.userId === nextScope.userId))
  if (unchanged) return
  activeWorkspaceScope = nextScope
  notifyScopeListeners()
}

export function subscribeWorkspaceScope(listener: () => void): () => void {
  scopeListeners.add(listener)
  return () => {
    scopeListeners.delete(listener)
  }
}

export class AuthApiError extends Error {
  status: number
  code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'AuthApiError'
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

const AUTH_REQUEST_TIMEOUT_MS = 12000

async function authFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${getApiBaseUrl()}${path}`
  const controller = new AbortController()
  const timeoutId = window.setTimeout(() => controller.abort(), AUTH_REQUEST_TIMEOUT_MS)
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
      throw new AuthApiError(
        'Authentication request timed out. Ensure the backend and PostgreSQL are running.',
        0,
        'TIMEOUT',
      )
    }
    throw new AuthApiError(
      'Unable to reach the authentication server. Ensure the backend service is running.',
      0,
      'NETWORK_ERROR',
    )
  } finally {
    window.clearTimeout(timeoutId)
  }

  if (response.status === 204) {
    return undefined as T
  }

  const body: unknown = await response.json().catch(() => null)

  if (!response.ok) {
    const fallbackMessage =
      response.status >= 502 && response.status <= 504 && body === null
        ? `Authentication server is unavailable (HTTP ${response.status}). Start the backend API server on port 8000 and try again.`
        : `Authentication request failed (${response.status}).`
    const { message, code } = extractErrorDetail(body, fallbackMessage)
    throw new AuthApiError(message, response.status, code)
  }

  return body as T
}

export async function registerUser(email: string, password: string): Promise<AuthUser> {
  const result = await authFetch<{ user: AuthUser }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })
  return result.user
}

export async function loginUser(email: string, password: string): Promise<AuthUser> {
  const result = await authFetch<{ user: AuthUser }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })
  setWorkspaceScope({ mode: 'account', userId: result.user.id })
  return result.user
}

export async function logoutUser(): Promise<void> {
  try {
    await authFetch<void>('/api/auth/logout', {
      method: 'POST',
    })
  } finally {
    setWorkspaceScope({ mode: 'guest' })
  }
}

export async function getSessionUser(): Promise<AuthUser | null> {
  try {
    const result = await authFetch<{ user: AuthUser }>('/api/auth/me', {
      method: 'GET',
    })
    setWorkspaceScope({ mode: 'account', userId: result.user.id })
    return result.user
  } catch (error) {
    if (error instanceof AuthApiError && (error.status === 401 || error.status === 403)) {
      setWorkspaceScope({ mode: 'guest' })
      return null
    }
    setWorkspaceScope({ mode: 'guest' })
    return null
  }
}
