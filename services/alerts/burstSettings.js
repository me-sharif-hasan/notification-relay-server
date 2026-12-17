export const DEFAULT_WAIT_MINUTES = [5, 15, 60, 360]
export const DEFAULT_QUIET_MINUTES = 15

const isPositive = n => Number.isFinite(n) && n > 0

export function burstOptions(settings = {}) {
  const { alertBurstControl, alertBurstMinutes, alertQuietMinutes } = settings
  const custom = Array.isArray(alertBurstMinutes) && alertBurstMinutes.length > 0 && alertBurstMinutes.every(isPositive)
  return {
    enabled: alertBurstControl !== false,
    waitsMs: (custom ? alertBurstMinutes : DEFAULT_WAIT_MINUTES).map(m => m * 60_000),
    quietMs: (isPositive(alertQuietMinutes) ? alertQuietMinutes : DEFAULT_QUIET_MINUTES) * 60_000
  }
}
