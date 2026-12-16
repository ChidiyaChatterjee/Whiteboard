import { AuthApiError, type AuthUser } from '../../../services/authService'

export interface VerifiedAuthUser extends AuthUser {
  email_verified: boolean
}

export interface RegisterVerificationResponse {
  user: VerifiedAuthUser
  verification_required: boolean
  message: string
}

export interface VerifyEmailResponse {
  email_verified: boolean
  message: string
}

export interface ResendVerificationResponse {
  message: string
}

const REQUEST_TIMEOUT_MS = 12000

function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL
  if (typeof configured === 'string' && configured.trim()) {
    return configured.trim().replace(/\/+$/, '')
  }
  return ''
}

function extractDetail(payload: unknown, fallback: string): { message: string; code?: string } {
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

async function verificationFetch<T>(path: string, bodyPayload: unknown): Promise<T> {
  const url = `${getApiBaseUrl()}${path}`
  const controller = new AbortController()
  const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  let response: Response

  try {
    response = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyPayload),
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new AuthApiError(
        'Request timed out. Ensure the backend server is running and try again.',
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

  const parsed: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const fallbackMessage =
      response.status >= 502 && response.status <= 504 && parsed === null
        ? `Authentication server error (${response.status}). Try again shortly.`
        : `Authentication request failed (${response.status}).`
    const { message, code } = extractDetail(parsed, fallbackMessage)
    throw new AuthApiError(message, response.status, code)
  }

  return parsed as T
}

export function registerWithVerification(
  email: string,
  password: string,
): Promise<RegisterVerificationResponse> {
  return verificationFetch<RegisterVerificationResponse>('/api/auth/register', { email, password })
}

export function verifyEmailToken(token: string): Promise<VerifyEmailResponse> {
  return verificationFetch<VerifyEmailResponse>('/api/auth/verify-email', { token })
}

export function resendVerificationEmail(email: string): Promise<ResendVerificationResponse> {
  return verificationFetch<ResendVerificationResponse>('/api/auth/resend-verification', { email })
}
