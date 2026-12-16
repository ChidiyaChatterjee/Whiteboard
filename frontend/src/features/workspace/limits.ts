function readConfiguredPositiveInt(envValue: unknown, fallback: number): number {
  if (typeof envValue === 'string' && envValue.trim()) {
    const parsed = Number.parseInt(envValue.trim(), 10)
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed
    }
  }
  return fallback
}

export const GUEST_MAX_BOARDS = readConfiguredPositiveInt(
  import.meta.env.VITE_GUEST_MAX_BOARDS,
  3,
)

export const GUEST_MAX_ELEMENTS_PER_BOARD = readConfiguredPositiveInt(
  import.meta.env.VITE_GUEST_MAX_ELEMENTS_PER_BOARD,
  50,
)
