export const PASSWORD_MIN_LENGTH = 12
export const PASSWORD_MAX_LENGTH = 128

export type PasswordStrengthLabel = 'Weak' | 'Fair' | 'Good' | 'Strong'

export interface PasswordChecks {
  minLength: boolean
  withinMax: boolean
  notCommon: boolean
  hasLower: boolean
  hasUpper: boolean
  hasNumber: boolean
  hasSymbol: boolean
}

export interface PasswordEvaluation {
  label: PasswordStrengthLabel
  score: 1 | 2 | 3 | 4
  isValid: boolean
  error: string | null
  checks: PasswordChecks
}

const COMMON_PASSWORDS = new Set([
  '123456789012',
  '1234567890123',
  '000000000000',
  '111111111111',
  'password1234',
  'password12345',
  'password123456',
  'passw0rd1234',
  'qwerty123456',
  'qwertyuiop12',
  'qwertyuiopasdf',
  'admin1234567',
  'administrator',
  'welcome12345',
  'letmein12345',
  'iloveyou1234',
  'football1234',
  'monkey123456',
  'dragon123456',
  'abc123456789',
  'changeme1234',
  'trustno12345',
  'whiteboard12',
  'whiteboard123',
  'correcthorse',
])

const SEQUENTIAL_RUNS = [
  '01234567890123456789',
  '98765432109876543210',
  'abcdefghijklmnopqrstuvwxyz',
  'zyxwvutsrqponmlkjihgfedcba',
  'qwertyuiopasdfghjklzxcvbnm',
]

function isSimplePattern(password: string): boolean {
  const lowered = password.toLowerCase()
  if (new Set(lowered).size <= 2) {
    return true
  }
  return SEQUENTIAL_RUNS.some((run) => run.includes(lowered))
}

export function evaluatePasswordStrength(password: string): PasswordEvaluation {
  const minLength = password.length >= PASSWORD_MIN_LENGTH
  const withinMax = password.length <= PASSWORD_MAX_LENGTH
  const lowered = password.toLowerCase()
  const strippedLowered = password.trim().toLowerCase()
  const isCommon =
    password.length > 0 &&
    (COMMON_PASSWORDS.has(lowered) ||
      COMMON_PASSWORDS.has(strippedLowered) ||
      isSimplePattern(password))
  const notCommon = password.length === 0 ? false : !isCommon

  const hasLower = /[a-z]/.test(password)
  const hasUpper = /[A-Z]/.test(password)
  const hasNumber = /\d/.test(password)
  const hasSymbol = /[^A-Za-z0-9]/.test(password)

  const checks: PasswordChecks = {
    minLength,
    withinMax,
    notCommon,
    hasLower,
    hasUpper,
    hasNumber,
    hasSymbol,
  }

  let error: string | null = null
  if (password.length > 0) {
    if (!minLength) {
      error = `Password must be at least ${PASSWORD_MIN_LENGTH} characters long.`
    } else if (!withinMax) {
      error = `Password must be ${PASSWORD_MAX_LENGTH} characters or fewer.`
    } else if (!notCommon) {
      error = 'Choose a less common, harder-to-guess password.'
    }
  }

  const isValid = minLength && withinMax && notCommon

  if (!isValid) {
    return {
      label: 'Weak',
      score: 1,
      isValid: false,
      error,
      checks,
    }
  }

  const varietyScore =
    Number(hasLower) +
    Number(hasUpper) +
    Number(hasNumber) +
    Number(hasSymbol) +
    (password.length >= 16 ? 1 : 0) +
    (password.length >= 20 ? 1 : 0)

  if (varietyScore <= 2) {
    return { label: 'Fair', score: 2, isValid: true, error: null, checks }
  }
  if (varietyScore <= 4) {
    return { label: 'Good', score: 3, isValid: true, error: null, checks }
  }
  return { label: 'Strong', score: 4, isValid: true, error: null, checks }
}
